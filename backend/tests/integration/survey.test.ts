import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { DEV_PRODUCERS } from '../../src/db/devSeed.js';
import { closePool, getPool } from '../../src/db/pool.js';
import { withProducerTx } from '../../src/db/tx.js';
import { fetchSubmissions, KoboError } from '../../src/modules/survey/kobo.client.js';
import { surveyService } from '../../src/modules/survey/survey.service.js';
import { api, login } from '../support/api.js';
import { resetData } from '../support/db.js';
import { producerSubmission } from '../support/survey.js';

const [A] = DEV_PRODUCERS;

/** An interview that only says which souks she goes to. */
const goesTo = (id: number, ...souks: [string, string][]) =>
  producerSubmission(id, {
    ventes: [],
    's5/distillations': [],
    's8/souks_frequentes': souks.map(([souk, jour]) =>
      souk.startsWith('autre:')
        ? { 's8/souks_frequentes/k_souk': 'autre', 's8/souks_frequentes/k_souk_autre': souk.slice(6), 's8/souks_frequentes/k_jour': jour }
        : { 's8/souks_frequentes/k_souk': souk, 's8/souks_frequentes/k_jour': jour }),
  });

/** An interview that only describes sales: [channel, product, volume, price]. */
const sold = (id: number, ...sales: [string, string, string, string][]) =>
  producerSubmission(id, {
    's8/souks_frequentes': [],
    ventes: sales.map(([canal, produit, volume, prix]) => ({
      'ventes/v_canal': canal, 'ventes/v_produit': produit, 'ventes/v_volume': volume, 'ventes/v_prix_dt': prix,
    })),
  });

const surveyEvents = async () =>
  (
    await getPool().query<{ name_ar: string; name_fr: string; weekday: number; cited_by: number; to_confirm: boolean; survey_key: string }>(
      `SELECT name_ar, name_fr, weekday, cited_by, to_confirm, survey_key FROM qatra.market_events
        WHERE survey_key IS NOT NULL ORDER BY survey_key, weekday`,
    )
  ).rows;

describe('Field survey: KoboToolbox mirror (§2.1) and its two "where to sell" rules (§2.6)', () => {
  let tokenA: string;
  const whereToSell = (product = 'zhar') =>
    api().get(`/api/v1/where-to-sell?product=${product}`).set({ Authorization: `Bearer ${tokenA}` });

  beforeEach(async () => {
    await resetData();
    tokenA = await login(A.code);
  });
  afterAll(closePool);

  it('imports producer interviews with their blocks, and mirrors Kobo on the next sync', async () => {
    expect(await surveyService.importProducers([producerSubmission(101), producerSubmission(102, { 's1/village': 'korba' })]))
      .toEqual({ received: 2, skipped: 0, created: 2, updated: 0, deleted: 0 });
    const db = getPool();
    const one = await db.query(
      `SELECT i.village, i.answers, (SELECT count(*)::int FROM research.interview_distillations d WHERE d.interview_id = i.id) AS distillations,
              (SELECT count(*)::int FROM research.interview_sales s WHERE s.interview_id = i.id) AS sales
         FROM research.producer_interviews i WHERE kobo_id = 101`,
    );
    expect(one.rows[0]).toMatchObject({ village: 'dar_chaabane', distillations: 2, sales: 2 });
    expect(one.rows[0].answers).not.toHaveProperty('enqueteur');

    // 101 corrected in Kobo (one distillation left), 102 deleted in Kobo
    const corrected = producerSubmission(101, {
      's5/distillations': [{ 's5/distillations/d_produit': 'zhar', 's5/distillations/d_fleurs_kg': '10', 's5/distillations/d_eau_l': '10' }],
    });
    expect(await surveyService.importProducers([corrected])).toEqual({ received: 1, skipped: 0, created: 0, updated: 1, deleted: 1 });
    const left = await db.query(
      `SELECT kobo_id, d.ratio_l_per_kg::text AS ratio FROM research.producer_interviews i
         JOIN research.interview_distillations d ON d.interview_id = i.id`,
    );
    expect(left.rows).toEqual([{ kobo_id: 101, ratio: '1.000' }]);
  });

  it('never keeps an interview without consent, even one stored before', async () => {
    await surveyService.importProducers([producerSubmission(101)]);
    const r = await surveyService.importProducers([producerSubmission(101, { 's1/consentement': 'non' }), producerSubmission(103)]);
    expect(r).toEqual({ received: 2, skipped: 1, created: 1, updated: 0, deleted: 1 });
    const ids = (await getPool().query('SELECT kobo_id FROM research.producer_interviews')).rows.map((x) => x.kobo_id);
    expect(ids).toEqual([103]);
  });

  it('imports buyer interviews and mirrors them too', async () => {
    const buyer = (id: number, extra = {}) => ({
      _id: id, 'b1/consentement': 'oui', 'b1/souk': 'Nabeul', 'b2/produit': 'zhar', 'b2/volume': '500', 'b2/prix_dt': '15', 'b3/payer_plus': '2', ...extra,
    });
    expect(await surveyService.importBuyers([buyer(1), buyer(2), buyer(3, { 'b1/consentement': 'non' })]))
      .toEqual({ received: 3, skipped: 1, created: 2, updated: 0, deleted: 0 });
    expect(await surveyService.importBuyers([buyer(2, { 'b2/prix_dt': '16' })]))
      .toEqual({ received: 1, skipped: 0, created: 0, updated: 1, deleted: 1 });
    const row = (await getPool().query('SELECT price_per_litre_tnd::text AS l, pay_more_tnd::text AS more FROM research.buyer_interviews')).rows;
    expect(row).toEqual([{ l: '32.000', more: '2.000' }]);
  });

  it('puts in the calendar a souk day cited by at least 2 surveyed producers, and takes it out when no longer', async () => {
    await surveyService.importProducers([
      goesTo(1, ['nabeul', 'ven'], ['korba', 'sam']),
      goesTo(2, ['nabeul', 'ven'], ['autre:Souk Tazarka', 'mar']),
      goesTo(3, ['autre:tazarka', 'mar'], ['nabeul', 'lun']),
      goesTo(4, ['nabeul', 'ven'], ['nabeul', 'ven']), // the same souk day twice in one interview counts once
    ]);
    expect(await surveyService.refreshCalendar()).toEqual({ souks: 2, added: 2, removed: 0 });
    expect(await surveyEvents()).toEqual([
      { survey_key: 'nabeul', name_ar: 'سوق نابل', name_fr: 'Souk de Nabeul', weekday: 5, cited_by: 3, to_confirm: false },
      { survey_key: 'tazarka', name_ar: 'سوق Tazarka', name_fr: 'Souk de Tazarka', weekday: 2, cited_by: 2, to_confirm: true },
    ]);

    // She sees them in her calendar, as weekly souks
    const cal = (await whereToSell()).body.calendar as { name_ar: string; weekday: number; recurring: boolean; cited_by: number | null }[];
    const fromSurvey = cal.filter((e) => e.cited_by);
    expect(fromSurvey).toHaveLength(2);
    expect(fromSurvey).toEqual(expect.arrayContaining([
      expect.objectContaining({ name_ar: 'سوق نابل', weekday: 5, recurring: true, cited_by: 3 }),
      expect.objectContaining({ name_ar: 'سوق Tazarka', weekday: 2, recurring: true, cited_by: 2 }),
    ]));

    // Interview 3 deleted in Kobo: Tazarka is cited once only, it leaves the calendar
    await surveyService.importProducers([goesTo(1, ['nabeul', 'ven']), goesTo(2, ['nabeul', 'ven'], ['autre:Tazarka', 'mar']), goesTo(4, ['nabeul', 'ven'])]);
    expect(await surveyService.refreshCalendar()).toEqual({ souks: 1, added: 0, removed: 1 });
    expect((await surveyEvents()).map((e) => [e.survey_key, e.cited_by])).toEqual([['nabeul', 3]]);
  });

  it('never touches calendar entries entered by hand', async () => {
    const before = (await getPool().query('SELECT count(*)::int AS n FROM qatra.market_events WHERE survey_key IS NULL')).rows[0].n;
    await surveyService.importProducers([goesTo(1, ['korba', 'sam']), goesTo(2, ['korba', 'sam'])]);
    await surveyService.refreshCalendar();
    await surveyService.importProducers([]);
    expect(await surveyService.refreshCalendar()).toEqual({ souks: 0, added: 0, removed: 1 });
    const after = (await getPool().query('SELECT count(*)::int AS n FROM qatra.market_events WHERE survey_key IS NULL')).rows[0].n;
    expect(after).toBe(before);
  });

  it('shows a channel survey price only once 3 sales support it (median per litre)', async () => {
    await surveyService.importProducers([
      sold(1, ['intermediaire', 'zhar', '1000', '20'], ['intermediaire', 'zhar', '500', '11']),
      sold(2, ['intermediaire', 'zhar', '1000', '24'], ['patissier', 'zhar', '1000', '30']),
      sold(3, ['patissier', 'zhar', '1000', '34'], ['intermediaire', 'ward', '1000', '40'], ['diaspora', 'zhar', 'autre', '']),
    ]);
    const res = await whereToSell('zhar');
    expect(res.status).toBe(200);
    // middleman: 20, 22, 24 per litre → 22; pastry cooks: only 2 sales → hidden; no price → not a sale
    expect(res.body.survey_channel_prices).toEqual([{ channel: 'intermediaire', median_per_litre_millimes: 22000, sales: 3 }]);
    expect((await whereToSell('ward')).body.survey_channel_prices).toEqual([]);
  });

  it('keeps the survey closed to the producer role', async () => {
    await surveyService.importProducers([producerSubmission(101)]);
    await expect(
      withProducerTx(A.id, (db) => db.query('SELECT * FROM research.producer_interviews')),
    ).rejects.toThrow(/permission denied/);
  });
});

describe('Kobo API client', () => {
  const page = (results: object[], next: string | null) =>
    new Response(JSON.stringify({ results, next }), { status: 200, headers: { 'content-type': 'application/json' } });

  it('follows the pages and sends the token', async () => {
    const seen: { url: string; auth: string | null }[] = [];
    const fake: typeof fetch = async (url, init) => {
      seen.push({ url: String(url), auth: new Headers(init?.headers).get('authorization') });
      return seen.length === 1 ? page([{ _id: 1 }], 'https://kf.kobotoolbox.org/api/v2/assets/aX/data/?page=2') : page([{ _id: 2 }], null);
    };
    const subs = await fetchSubmissions('https://kf.kobotoolbox.org', 'tok', 'aX', fake);
    expect(subs.map((s) => s._id)).toEqual([1, 2]);
    expect(seen[0]).toEqual({ url: 'https://kf.kobotoolbox.org/api/v2/assets/aX/data/?format=json&limit=1000', auth: 'Token tok' });
    expect(seen[1]!.auth).toBe('Token tok');
  });

  it('never sends the token to another host', async () => {
    let calls = 0;
    const fake: typeof fetch = async () => {
      calls += 1;
      return page([], 'https://evil.example/steal');
    };
    await expect(fetchSubmissions('https://kf.kobotoolbox.org', 'tok', 'aX', fake)).rejects.toThrow(KoboError);
    expect(calls).toBe(1);
  });

  it('explains a refused token and an unknown form', async () => {
    await expect(fetchSubmissions('https://kf.kobotoolbox.org', 't', 'a', async () => new Response('', { status: 401 })))
      .rejects.toThrow(/KOBO_TOKEN/);
    await expect(fetchSubmissions('https://kf.kobotoolbox.org', 't', 'a', async () => new Response('', { status: 404 })))
      .rejects.toThrow(/Form not found/);
  });
});

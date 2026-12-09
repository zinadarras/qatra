import { describe, expect, it } from 'vitest';
import { buyerInterview, flatten, num, perLitre, producerInterview, soukDays, soukKey } from '../../src/modules/survey/survey.parse.js';
import { producerSubmission } from '../support/survey.js';

describe('Kobo submission parsing (§2.1)', () => {
  it('flattens group paths, splits multiple choices, drops metadata and the interviewer name', () => {
    const { answers, repeats } = flatten(producerSubmission());
    expect(answers.village).toBe('dar_chaabane');
    expect(answers.produits).toEqual(['zhar', 'ward']);
    expect(answers.mois_saison).toEqual(['3', '4']);
    expect(answers).not.toHaveProperty('enqueteur');
    expect(answers).not.toHaveProperty('instanceID');
    expect(answers).not.toHaveProperty('uuid');
    expect(answers).not.toHaveProperty('start');
    // repeated blocks, nested in a group or not, lose their path and prefix
    expect(repeats.distillations![0]!.fleurs_kg).toBe('12');
    expect(repeats.ventes![1]!.volume_autre_ml).toBe('330');
    expect(repeats.souks_frequentes![1]!.souk_autre).toBe('Souk Tazarka');
  });

  it('reads numbers written with a comma, and refuses negatives and text', () => {
    expect(num('13,2')).toBe(13.2);
    expect(num(4)).toBe(4);
    expect(num('')).toBeNull();
    expect(num('-3')).toBeNull();
    expect(num('beaucoup')).toBeNull();
    expect(perLitre(16, 500)).toBe(32);
    expect(perLitre(6.6, 330)).toBe(20);
    expect(perLitre(null, 500)).toBeNull();
  });

  it('builds a producer interview: distillations with their ratio, sales per litre, souk days', () => {
    const p = producerInterview(producerSubmission())!;
    expect(p.kobo_id).toBe(101);
    expect(p.submitted_at).toBe('2026-10-30T09:15:02.000Z');
    expect(p.interview_date).toBe('2026-10-30');
    expect(p.village).toBe('dar_chaabane');
    const [d1, d2] = p.distillations;
    expect(d1).toMatchObject({ n: 1, product_type: 'zhar', month: 4, flowers_kg: 12, water_l: 13.2, ratio_l_per_kg: 1.1, water_changes: 3 });
    expect(d2).toMatchObject({ n: 2, product_type: 'ward', water_l: null, ratio_l_per_kg: null });
    const [v1, v2] = p.sales;
    expect(v1).toMatchObject({ product_type: 'zhar', volume_ml: 500, price_tnd: 16, price_per_litre_tnd: 32, channel: 'souk', period: 'ramadan', month: 3 });
    expect(v2).toMatchObject({ product_type: 'ward', volume_ml: 330, price_per_litre_tnd: 20, channel: 'intermediaire' });
    expect(p.souks).toEqual([
      { souk_key: 'nabeul', souk_name: 'سوق نابل', weekday: 5 },
      { souk_key: 'tazarka', souk_name: 'Tazarka', weekday: 2 },
    ]);
  });

  it('keeps nothing without consent, or without a Kobo id', () => {
    expect(producerInterview(producerSubmission(1, { 's1/consentement': 'non' }))).toBeNull();
    expect(producerInterview(producerSubmission(1, { 's1/consentement': undefined }))).toBeNull();
    const { _id, ...noId } = producerSubmission();
    expect(producerInterview(noId)).toBeNull();
  });

  it('ignores products and channels outside the form', () => {
    const p = producerInterview(producerSubmission(1, {
      ventes: [{ 'ventes/v_produit': 'menthe', 'ventes/v_volume': '1000', 'ventes/v_prix_dt': '9', 'ventes/v_canal': 'marche_noir' }],
    }))!;
    expect(p.sales[0]).toMatchObject({ product_type: null, channel: null, price_per_litre_tnd: 9 });
  });

  it('gives one key to the same souk written in different ways', () => {
    expect(soukKey('Souk Dar Chaâbane')).toBe('dar_chaabane');
    expect(soukKey('dar  chaabane')).toBe('dar_chaabane');
    expect(soukKey('سوق دار شعبان')).toBe('dar_chaabane');
    expect(soukKey('Tazarka')).toBe(soukKey('souk tazarka'));
    expect(soukKey('سوق تازركة')).toBe('تازركة');
  });

  it('counts a souk day once per interview, and skips blocks without a day', () => {
    expect(
      soukDays([
        { souk: 'korba', jour: 'sam' },
        { souk: 'korba', jour: 'sam' },
        { souk: 'korba' },
        { souk: 'autre', jour: 'lun' }, // no name typed
        { souk: 'inconnu', jour: 'lun' },
      ]),
    ).toEqual([{ souk_key: 'korba', souk_name: 'سوق قربة', weekday: 6 }]);
  });

  it('builds a buyer interview with the price per litre and the extra she would pay', () => {
    const b = buyerInterview({
      _id: 7, _submission_time: '2026-11-02T10:00:00Z',
      'b1/enqueteur': 'X', 'b1/date': '2026-11-02', 'b1/souk': ' Nabeul ', 'b1/consentement': 'oui',
      'b2/produit': 'ward', 'b2/volume': '1000', 'b2/prix_dt': '40', 'b2/usage': 'patisserie cadeau', 'b3/payer_plus': '5',
    })!;
    expect(b).toMatchObject({ kobo_id: 7, souk: 'Nabeul', product_type: 'ward', volume_ml: 1000, price_per_litre_tnd: 40, pay_more_tnd: 5 });
    expect(b.answers.usage).toEqual(['patisserie', 'cadeau']);
    expect(b.answers).not.toHaveProperty('enqueteur');
    expect(buyerInterview({ _id: 8, 'b2/produit': 'aucun', 'b1/consentement': 'oui' })!.product_type).toBeNull();
  });
});

import { PRODUCT_TYPES, type ProductType } from '../../domain/productTypes.js';

/**
 * Reading one KoboToolbox submission (API v2 JSON) of the two QATRA field
 * questionnaires (§2.1). Pure functions: no database, no network.
 *
 * Kobo sends answers under their group path ("s1/village"), numbers as text,
 * multiple choices as "a b c", and repeated blocks as arrays of objects whose
 * keys carry the block path and a short prefix ("distillations/d_fleurs_kg").
 */

export type Submission = Record<string, unknown>;

/** Multiple-choice questions: Kobo joins the choices with spaces. */
const MULTIPLE = new Set([
  'produits', 'mois_saison', 'signe_eau', 'stock_lieu', 'pics', 'preuve',
  'irrigation', 'cultures_arbres', 'usage', 'periodes', 'juge',
]);
/** Repeated blocks, and the prefix their questions carry. */
const REPEATS: Record<string, string> = { distillations: 'd_', ventes: 'v_', souks_frequentes: 'k_' };
/** Never stored: the interviewer's own name (not needed for any rule). */
const DROPPED = new Set(['enqueteur']);

const isMeta = (path: string) =>
  path.startsWith('_') || path.startsWith('meta/') || path.startsWith('formhub/') ||
  ['__version__', 'start', 'end', 'today', 'deviceid'].includes(path);

/** "s5/distillations/d_fleurs_kg" → "fleurs_kg" (prefix dropped inside its block). */
function keyOf(path: string): string {
  const parts = path.split('/');
  const name = parts[parts.length - 1]!;
  const parent = parts[parts.length - 2];
  const prefix = parent ? REPEATS[parent] : undefined;
  return prefix && name.startsWith(prefix) ? name.slice(prefix.length) : name;
}

export interface Flat {
  answers: Record<string, unknown>;
  repeats: Record<string, Record<string, unknown>[]>;
}

/** Simple answers by question name, and the repeated blocks apart. */
export function flatten(s: Submission): Flat {
  const answers: Record<string, unknown> = {};
  const repeats: Record<string, Record<string, unknown>[]> = {};
  for (const [path, value] of Object.entries(s)) {
    if (isMeta(path)) continue;
    const name = path.split('/').pop()!;
    if (Array.isArray(value) && name in REPEATS) {
      repeats[name] = value
        .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object' && !Array.isArray(item))
        .map((item) => Object.fromEntries(Object.entries(item).map(([k, v]) => [keyOf(k), v])));
      continue;
    }
    const key = keyOf(path);
    if (DROPPED.has(key)) continue;
    answers[key] = MULTIPLE.has(key) && typeof value === 'string' ? value.split(/\s+/).filter(Boolean) : value;
  }
  return { answers, repeats };
}

/** "12", "12,5" or 12 → number; empty, negative or not a number → null. */
export function num(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const x = typeof v === 'number' ? v : Number(String(v).trim().replace(',', '.'));
  return Number.isFinite(x) && x >= 0 ? x : null;
}

export function int(v: unknown): number | null {
  const x = num(v);
  return x === null ? null : Math.round(x);
}

const round3 = (x: number) => Math.round(x * 1000) / 1000;

export function product(v: unknown): ProductType | null {
  return (PRODUCT_TYPES as readonly string[]).includes(String(v)) ? (v as ProductType) : null;
}

export function month(v: unknown): number | null {
  const m = int(v);
  return m !== null && m >= 1 && m <= 12 ? m : null;
}

/** Bottle size: one of the listed sizes, or the size typed after "autre". */
export function volumeMl(item: Record<string, unknown>): number | null {
  const v = item.volume === 'autre' ? int(item.volume_autre_ml) : int(item.volume);
  return v && v > 0 ? v : null;
}

/** Price of one bottle → per litre (TND, 3 decimals). */
export function perLitre(priceTnd: number | null, ml: number | null): number | null {
  return priceTnd && ml ? round3((priceTnd * 1000) / ml) : null;
}

/** Kobo date-times without a zone are UTC. */
export function koboTime(v: unknown): string | null {
  if (typeof v !== 'string' || !v) return null;
  const t = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(v) ? v : `${v}Z`);
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}

export function isoDate(v: unknown): string | null {
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
}

const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().replace(/\s+/g, ' ').slice(0, max) : null);

/** Consent is read aloud first (§2.1): without a clear "oui" nothing is kept. */
export const consented = (answers: Record<string, unknown>) => answers.consentement === 'oui';

// ---------------------------------------------------------------------------
// Souks and their day
// ---------------------------------------------------------------------------

const WEEKDAYS: Record<string, number> = { lun: 1, mar: 2, mer: 3, jeu: 4, ven: 5, sam: 6, dim: 7 };

/** The souks listed in the form, with their names in the three app languages. */
export const FORM_SOUKS: Record<string, { ar: string; fr: string; en: string }> = {
  nabeul: { ar: 'سوق نابل', fr: 'Souk de Nabeul', en: 'Nabeul souk' },
  dar_chaabane: { ar: 'سوق دار شعبان', fr: 'Souk de Dar Chaâbane', en: 'Dar Chaabane souk' },
  beni_khiar: { ar: 'سوق بني خيار', fr: 'Souk de Béni Khiar', en: 'Beni Khiar souk' },
  korba: { ar: 'سوق قربة', fr: 'Souk de Korba', en: 'Korba souk' },
  menzel_temime: { ar: 'سوق منزل تميم', fr: 'Souk de Menzel Temime', en: 'Menzel Temime souk' },
  hammamet: { ar: 'سوق الحمامات', fr: 'Souk de Hammamet', en: 'Hammamet souk' },
  kelibia: { ar: 'سوق قليبية', fr: 'Souk de Kélibia', en: 'Kelibia souk' },
  grombalia: { ar: 'سوق قرمبالية', fr: 'Souk de Grombalia', en: 'Grombalia souk' },
};

/** Names typed under "autre" that are in fact a listed souk. */
const ALIASES: Record<string, string> = {
  nabeul: 'nabeul', 'نابل': 'nabeul', darchaabane: 'dar_chaabane', darchabane: 'dar_chaabane', 'دارشعبان': 'dar_chaabane',
  benikhiar: 'beni_khiar', 'بنيخيار': 'beni_khiar', korba: 'korba', 'قربة': 'korba', menzeltemime: 'menzel_temime',
  'منزلتميم': 'menzel_temime', hammamet: 'hammamet', 'الحمامات': 'hammamet', kelibia: 'kelibia', 'قليبية': 'kelibia',
  grombalia: 'grombalia', 'قرمبالية': 'grombalia',
};

/** "Souk Dar Chaâbane", "dar chaabane" and "سوق دار شعبان" give the same key. */
export function soukKey(name: string): string {
  const stripped = name.trim().replace(/^(souk|سوق)\s+/i, '');
  const latin = stripped.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const key = latin || stripped.replace(/\s+/g, '');
  return (ALIASES[key] ?? key).slice(0, 80);
}

export interface SoukDay {
  souk_key: string;
  souk_name: string; // display name typed by the interviewer (or the form's)
  weekday: number;   // ISO 1 = Monday
}

/** The (souk, day) pairs of one interview, without duplicates. */
export function soukDays(blocks: Record<string, unknown>[]): SoukDay[] {
  const out = new Map<string, SoukDay>();
  for (const b of blocks) {
    const weekday = WEEKDAYS[String(b.jour)];
    if (!weekday) continue;
    let key: string;
    let name: string;
    if (b.souk === 'autre') {
      const typed = text(b.souk_autre, 80);
      if (!typed) continue;
      key = soukKey(typed);
      name = typed.replace(/^(souk|سوق)\s+/i, '');
    } else if (typeof b.souk === 'string' && b.souk in FORM_SOUKS) {
      key = b.souk;
      name = FORM_SOUKS[b.souk]!.ar;
    } else continue;
    if (!key) continue;
    out.set(`${key}|${weekday}`, { souk_key: key, souk_name: name, weekday });
  }
  return [...out.values()];
}

// ---------------------------------------------------------------------------
// Whole interviews
// ---------------------------------------------------------------------------

export interface ProducerInterview {
  kobo_id: number;
  submitted_at: string | null;
  interview_date: string | null;
  village: string | null;
  answers: Record<string, unknown>;
  distillations: {
    n: number; product_type: ProductType | null; month: number | null; flowers_kg: number | null; water_l: number | null;
    ratio_l_per_kg: number | null; duration_h: number | null; water_changes: number | null; quality: string | null;
  }[];
  sales: {
    n: number; product_type: ProductType | null; volume_ml: number | null; price_tnd: number | null;
    price_per_litre_tnd: number | null; quantity: number | null; channel: string | null; period: string | null; month: number | null;
  }[];
  souks: SoukDay[];
}

const CHANNELS = new Set(['souk', 'maison', 'intermediaire', 'patissier', 'magasin', 'diaspora', 'autre']);
const positive = (x: number | null) => (x && x > 0 ? x : null);

/** null when the submission has no Kobo id or no consent. */
export function producerInterview(s: Submission): ProducerInterview | null {
  const id = int(s._id);
  if (id === null) return null;
  const { answers, repeats } = flatten(s);
  if (!consented(answers)) return null;
  return {
    kobo_id: id,
    submitted_at: koboTime(s._submission_time),
    interview_date: isoDate(answers.date),
    village: answers.village === 'autre' ? text(answers.village_autre, 80) : text(answers.village, 80),
    answers,
    distillations: (repeats.distillations ?? []).map((d, i) => {
      const flowers = positive(num(d.fleurs_kg));
      const water = positive(num(d.eau_l));
      return {
        n: i + 1,
        product_type: product(d.produit),
        month: month(d.mois),
        flowers_kg: flowers,
        water_l: water,
        ratio_l_per_kg: flowers && water ? round3(water / flowers) : null,
        duration_h: num(d.duree_h),
        water_changes: int(d.changements),
        quality: text(d.qualite, 20),
      };
    }),
    sales: (repeats.ventes ?? []).map((v, i) => {
      const ml = volumeMl(v);
      const price = positive(num(v.prix_dt));
      return {
        n: i + 1,
        product_type: product(v.produit),
        volume_ml: ml,
        price_tnd: price,
        price_per_litre_tnd: perLitre(price, ml),
        quantity: int(v.quantite),
        channel: CHANNELS.has(String(v.canal)) ? String(v.canal) : null,
        period: text(v.periode, 20),
        month: month(v.mois),
      };
    }),
    souks: soukDays(repeats.souks_frequentes ?? []),
  };
}

export interface BuyerInterview {
  kobo_id: number;
  submitted_at: string | null;
  interview_date: string | null;
  souk: string | null;
  product_type: ProductType | null;
  volume_ml: number | null;
  price_tnd: number | null;
  price_per_litre_tnd: number | null;
  pay_more_tnd: number | null;
  answers: Record<string, unknown>;
}

export function buyerInterview(s: Submission): BuyerInterview | null {
  const id = int(s._id);
  if (id === null) return null;
  const { answers } = flatten(s);
  if (!consented(answers)) return null;
  const ml = volumeMl(answers);
  const price = positive(num(answers.prix_dt));
  return {
    kobo_id: id,
    submitted_at: koboTime(s._submission_time),
    interview_date: isoDate(answers.date),
    souk: text(answers.souk, 80),
    product_type: product(answers.produit),
    volume_ml: ml,
    price_tnd: price,
    price_per_litre_tnd: perLitre(price, ml),
    pay_more_tnd: num(answers.payer_plus),
    answers,
  };
}

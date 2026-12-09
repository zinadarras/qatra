import { CALIBRATION } from '../../config/calibration.js';

/** Pure rules of the "where to sell" screen. Every result is indicative advice. */

export interface MarketEvent {
  name_ar: string;
  name_fr: string;
  name_en: string;
  kind: 'souk' | 'festival' | 'fair' | 'peak';
  place: string | null;
  weekday: number | null; // ISO 1 = Monday … 7 = Sunday
  starts_on: string | null; // YYYY-MM-DD
  ends_on: string | null;
  note: string | null;
  to_confirm: boolean;
  /** souks from the field survey: how many surveyed producers cite this souk and day; null otherwise */
  cited_by?: number | null;
}

export interface CalendarEntry extends MarketEvent {
  /** next date it happens (today if under way); null when the date is not known */
  date: string | null;
  recurring: boolean;
}

const DAY = 86_400_000;
const toTime = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const toIso = (t: number) => new Date(t).toISOString().slice(0, 10);
export const daysBetween = (from: string, to: string) => Math.round((toTime(to) - toTime(from)) / DAY);
const isoWeekday = (iso: string) => ((new Date(toTime(iso)).getUTCDay() + 6) % 7) + 1;

/** Upcoming events within the horizon, soonest first; undated ones last. */
export function buildCalendar(events: MarketEvent[], today: string, horizonDays = CALIBRATION.calendarHorizonDays): CalendarEntry[] {
  const end = toIso(toTime(today) + horizonDays * DAY);
  const out: CalendarEntry[] = [];
  for (const e of events) {
    if (e.weekday) {
      const delta = (e.weekday - isoWeekday(today) + 7) % 7;
      out.push({ ...e, date: toIso(toTime(today) + delta * DAY), recurring: true });
    } else if (e.starts_on) {
      const last = e.ends_on ?? e.starts_on;
      if (last >= today && e.starts_on <= end) {
        out.push({ ...e, date: e.starts_on > today ? e.starts_on : today, recurring: false });
      }
    } else {
      out.push({ ...e, date: null, recurring: false });
    }
  }
  return out.sort((a, b) => (a.date === b.date ? 0 : a.date === null ? 1 : b.date === null ? -1 : a.date < b.date ? -1 : 1));
}

export type Advice =
  | { kind: 'sell_now'; reason: 'peak_now'; event: MarketEvent }
  | { kind: 'keep_some'; reason: 'peak_soon'; event: MarketEvent; days: number }
  | { kind: 'sell_now'; reason: 'searched_now'; month: number; index: number }
  | { kind: 'keep_some'; reason: 'searched_next_month'; month: number; index: number }
  | { kind: 'any_time'; reason: 'no_peak' };

/**
 * Sell now or keep some for later (reference: conseil_vendre_stocker):
 * 1. a demand peak under way → sell now;
 * 2. a peak starting within the window → keep some for it;
 * 3. many more online searches this month → sell now; next month → keep some;
 * 4. otherwise sell at her own pace.
 */
export function sellOrKeepAdvice(
  peaks: MarketEvent[],
  today: string,
  monthIndex: Record<string, number> | null,
): Advice {
  const dated = peaks.filter((p) => p.kind === 'peak' && p.starts_on);
  const now = dated.find((p) => p.starts_on! <= today && (p.ends_on ?? p.starts_on!) >= today);
  if (now) return { kind: 'sell_now', reason: 'peak_now', event: now };
  const next = dated.filter((p) => p.starts_on! > today).sort((a, b) => (a.starts_on! < b.starts_on! ? -1 : 1))[0];
  if (next) {
    const days = daysBetween(today, next.starts_on!);
    if (days <= CALIBRATION.peakKeepWindowDays) return { kind: 'keep_some', reason: 'peak_soon', event: next, days };
  }
  if (monthIndex) {
    const month = Number(today.slice(5, 7));
    const nextMonth = (month % 12) + 1;
    const here = monthIndex[String(month)];
    const later = monthIndex[String(nextMonth)];
    if (here !== undefined && here >= CALIBRATION.trendStrongIndex) return { kind: 'sell_now', reason: 'searched_now', month, index: here };
    if (later !== undefined && later >= CALIBRATION.trendStrongIndex) {
      return { kind: 'keep_some', reason: 'searched_next_month', month: nextMonth, index: later };
    }
  }
  return { kind: 'any_time', reason: 'no_peak' };
}

/** Median of integers (millimes), rounded to the millime. */
export function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : Math.round((s[m - 1]! + s[m]!) / 2);
}

/** Price of a bottle → price per litre, in millimes. */
export const perLitre = (bottleMillimes: number, volumeMl: number) => Math.round((bottleMillimes * 1000) / volumeMl);

/** Market names typed by different people: group "Souk  Nabeul" and "souk nabeul". */
export const marketKey = (name: string) => name.trim().replace(/\s+/g, ' ').toLocaleLowerCase();

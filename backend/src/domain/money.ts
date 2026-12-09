/**
 * Money is handled in millimes (1 TND = 1000 millimes) as integers, so totals
 * never suffer floating-point error. The database stores NUMERIC(10,3) TND.
 */
export function tndToMillimes(tnd: number): number {
  if (!Number.isFinite(tnd) || tnd < 0) throw new RangeError('price must be a positive amount');
  const m = Math.round(tnd * 1000);
  if (Math.abs(m - tnd * 1000) > 1e-6) throw new RangeError('at most 3 decimals (millimes)');
  return m;
}

export function millimesToTndString(m: number): string {
  const sign = m < 0 ? '-' : '';
  const a = Math.abs(m);
  return `${sign}${Math.floor(a / 1000)}.${String(a % 1000).padStart(3, '0')}`;
}

/** NUMERIC string from the database → millimes. */
export function numericToMillimes(v: string | null): number {
  if (v === null) return 0;
  const [i, f = ''] = v.split('.');
  const sign = i!.startsWith('-') ? -1 : 1;
  return sign * (Math.abs(Number(i)) * 1000 + Number((f + '000').slice(0, 3)));
}

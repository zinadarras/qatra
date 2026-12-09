import { checkRatio, type RatioCheckReason } from '../../domain/dilution.js';
import type { BatchRow, MeasurementRow } from './batches.repository.js';

/** API shape of a batch. Numbers are converted from NUMERIC strings here, once. */
export interface BatchDto {
  id: string;
  batch_code: string;
  product_type: BatchRow['product_type'];
  distilled_on: string;
  status: BatchRow['status'];
  origin: BatchRow['origin'];
  flowers_kg: number | null;
  floral_water_kg: number | null;
  /** floral water (kg) / flowers (kg) — indicative, never a certificate */
  ratio: number | null;
  ratio_indicative: true;
  ratio_formula_version: number | null;
  created_at: string;
  completed_at: string | null;
  /** the producer's choice: sell this batch or keep it */
  sale_decision: BatchRow['sale_decision'];
  bottles_count: number;
  /**
   * "To check" flag (§2.6), for the producer only (never on public pages):
   * the ratio leaves the product's range, or lies more than 2.5 SD from her own
   * history (at least 5 other complete batches of this product). `high`: higher
   * than expected, which suggests added water.
   */
  ratio_check: {
    flagged: boolean;
    reason: RatioCheckReason | null;
    high: boolean;
    range: { min: number | null; max: number | null };
    usual: { batches: number; mean: number | null };
  };
}

export interface MeasurementDto {
  id: string;
  kind: MeasurementRow['kind'];
  value: number;
  unit: MeasurementRow['unit'];
  source: MeasurementRow['source'];
  measured_at: string | null;
  time_quality: MeasurementRow['time_quality'];
  is_current: boolean;
  created_at: string;
}

const num = (v: string | null): number | null => (v === null ? null : Number(v));

export function toBatchDto(b: BatchRow): BatchDto {
  return {
    id: b.id,
    batch_code: b.batch_code,
    product_type: b.product_type,
    distilled_on: b.distilled_on,
    status: b.status,
    origin: b.origin,
    flowers_kg: num(b.flowers_kg),
    floral_water_kg: num(b.floral_water_kg),
    ratio: num(b.ratio),
    ratio_indicative: true,
    ratio_formula_version: b.ratio_formula_version,
    created_at: b.created_at.toISOString(),
    completed_at: b.completed_at?.toISOString() ?? null,
    sale_decision: b.sale_decision,
    bottles_count: b.bottles_count,
    ratio_check: ratioCheckOf(b),
  };
}

export function toMeasurementDto(m: MeasurementRow): MeasurementDto {
  return {
    id: m.id,
    kind: m.kind,
    value: Number(m.value),
    unit: m.unit,
    source: m.source,
    measured_at: m.measured_at?.toISOString() ?? null,
    time_quality: m.time_quality,
    is_current: m.is_current,
    created_at: m.created_at.toISOString(),
  };
}

function ratioCheckOf(b: BatchRow): BatchDto['ratio_check'] {
  const range = { min: num(b.ratio_min), max: num(b.ratio_max) };
  const history = { batches: b.hist_n ?? 0, mean: num(b.hist_mean), sd: num(b.hist_sd) };
  const mean = history.mean === null ? null : Math.round(history.mean * 10_000) / 10_000;
  return { ...checkRatio(num(b.ratio), range, history), range, usual: { batches: history.batches, mean } };
}

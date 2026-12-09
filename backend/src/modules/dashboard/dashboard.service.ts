import { withProducerTx } from '../../db/tx.js';
import { toBatchDto, type BatchDto } from '../batches/batches.dto.js';
import { batchesRepository } from '../batches/batches.repository.js';
import { stockRepository } from '../stock/stock.repository.js';
import { workshopsRepository } from '../workshops/workshops.repository.js';
import { workshopsService } from '../workshops/workshops.service.js';
import { dashboardRepository as repo } from './dashboard.repository.js';

export interface DashboardDto {
  workshop: { id: string; name: string; public_locality: string | null };
  recent_batches: BatchDto[];
  totals: { batches: number; flowers_kg: number; floral_water_kg: number };
  by_product: Array<{ product_type: string; batches: number; floral_water_kg: number; avg_ratio: number | null }>;
  stock: { bottles_in_stock: number };
  /** what needs her attention */
  attention: { batches_to_decide: number; new_orders: number; souk_open: boolean };
}

const RECENT = 5;

export const dashboardService = {
  async get(producerId: string): Promise<DashboardDto> {
    return withProducerTx(producerId, async (db) => {
      const workshopId = await workshopsService.requireCurrentWorkshopId(db);
      const workshop = (await workshopsRepository.findById(db, workshopId))!;
      const recent = await batchesRepository.list(db, workshopId, { limit: RECENT });
      const totals = await repo.totals(db, workshopId);
      const byProduct = await repo.byProduct(db, workshopId);
      const inStock = await stockRepository.countInStock(db, workshopId);
      const attention = await repo.attention(db, workshopId);
      return {
        workshop: { id: workshop.id, name: workshop.name, public_locality: workshop.public_locality },
        recent_batches: recent.map(toBatchDto),
        totals: {
          batches: totals.batches,
          flowers_kg: Number(totals.flowers_kg),
          floral_water_kg: Number(totals.floral_water_kg),
        },
        by_product: byProduct.map((p) => ({
          product_type: p.product_type,
          batches: p.batches,
          floral_water_kg: Number(p.floral_water_kg),
          avg_ratio: p.avg_ratio === null ? null : Number(p.avg_ratio),
        })),
        stock: { bottles_in_stock: inStock },
        attention,
      };
    });
  },
};

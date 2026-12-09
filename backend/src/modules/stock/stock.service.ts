import { withProducerTx } from '../../db/tx.js';
import { workshopsService } from '../workshops/workshops.service.js';
import { stockRepository as repo, type StockByProductRow } from './stock.repository.js';

export interface StockDto {
  bottles_in_stock: number;
  by_product: StockByProductRow[];
  bottles: Array<{
    id: string;
    bottle_code: string;
    volume_ml: number;
    status: string;
    product_type: string;
    batch: { id: string; batch_code: string };
    created_at: string;
  }>;
}

export const stockService = {
  async overview(producerId: string): Promise<StockDto> {
    return withProducerTx(producerId, async (db) => {
      const workshopId = await workshopsService.requireCurrentWorkshopId(db);
      const [count, byProduct, bottles] = [
        await repo.countInStock(db, workshopId),
        await repo.byProduct(db, workshopId),
        await repo.recentBottles(db, workshopId, 50),
      ];
      return {
        bottles_in_stock: count,
        by_product: byProduct,
        bottles: bottles.map((b) => ({
          id: b.id,
          bottle_code: b.bottle_code,
          volume_ml: b.volume_ml,
          status: b.status,
          product_type: b.product_type,
          batch: { id: b.batch_id, batch_code: b.batch_code },
          created_at: b.created_at.toISOString(),
        })),
      };
    });
  },
};

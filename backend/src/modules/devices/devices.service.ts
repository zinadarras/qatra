import { withProducerTx } from '../../db/tx.js';
import { TARE_ANSWER_TIMEOUT_S, tareStatus, type TareStatus } from '../../domain/tare.js';
import { Errors } from '../../shared/errors.js';
import { mqttService } from '../mqtt/mqtt.service.js';
import { myDevicesRepository as boxes, type BoxRow } from './devices.repository.js';
import { tareRepository as tares, type TareRow } from './tare.repository.js';

export interface TareDto {
  id: string;
  /** `app`: asked from the phone; `box`: the box's own tare button. */
  source: 'app' | 'box';
  status: TareStatus;
  requested_at: string;
  answered_at: string | null;
  /** Weight that was on the scale and became the zero (the empty container), g. */
  removed_g: number | null;
  reason: string | null;
}

export interface BoxDto {
  id: string;
  label: string | null;
  online: boolean;
  last_seen_at: string | null;
  last_tare: TareDto | null;
}

const tareDto = (t: TareRow, now = new Date()): TareDto => ({
  id: t.id,
  source: t.source,
  status: tareStatus(t.status, t.requested_at, now),
  requested_at: t.requested_at.toISOString(),
  answered_at: t.answered_at?.toISOString() ?? null,
  removed_g: t.removed_g,
  reason: t.reason,
});

const boxDto = (b: BoxRow, last: TareRow | undefined): BoxDto => ({
  id: b.id,
  label: b.label,
  online: b.online,
  last_seen_at: b.last_seen_at?.toISOString() ?? null,
  last_tare: last ? tareDto(last) : null,
});

export const TARE_HISTORY_LIMIT = 30;

export const devicesService = {
  /** Her still boxes, with their last tare. */
  async list(producerId: string): Promise<BoxDto[]> {
    return withProducerTx(producerId, async (db) => {
      const mine = await boxes.stillBoxes(db);
      const latest = new Map((await tares.latest(db, mine.map((b) => b.id))).map((t) => [t.device_id, t]));
      return mine.map((b) => boxDto(b, latest.get(b.id)));
    });
  },

  /**
   * Asks her box to zero its scale. Recorded first (history), then sent to the
   * box after the commit. Asking again while the box has not answered returns
   * the same request instead of sending a second one.
   */
  async tare(producerId: string, deviceId: string): Promise<TareDto> {
    const { box, request, fresh } = await withProducerTx(producerId, async (db) => {
      const box = await boxes.stillBox(db, deviceId);
      if (!box) throw Errors.notFound('Device');
      if (!box.online) throw Errors.conflict('BOX_OFFLINE', 'err_box_offline', 'The box is not connected');
      const waiting = await tares.pending(db, box.id, TARE_ANSWER_TIMEOUT_S);
      if (waiting) return { box, request: waiting, fresh: false };
      return { box, request: await tares.request(db, { deviceId: box.id, workshopId: box.workshop_id }), fresh: true };
    });
    if (fresh) mqttService.sendCommand(box.mqtt_username, { v: 1, type: 'tare', request_id: request.id });
    return tareDto(request);
  },

  /** Every tare of this box, newest first: asked from the phone or done on the box. */
  async tareHistory(producerId: string, deviceId: string): Promise<TareDto[]> {
    return withProducerTx(producerId, async (db) => {
      const box = await boxes.stillBox(db, deviceId);
      if (!box) throw Errors.notFound('Device');
      const now = new Date();
      return (await tares.history(db, box.id, TARE_HISTORY_LIMIT)).map((t) => tareDto(t, now));
    });
  },
};

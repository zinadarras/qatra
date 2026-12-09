import { describe, expect, it } from 'vitest';
import { Envelope } from '../../src/modules/ingestion/envelope.js';
import { parseTopic, topics } from '../../src/modules/mqtt/mqtt.topics.js';

describe('MQTT contract v1', () => {
  it('builds and parses device topics', () => {
    expect(topics.up('sim-box-001')).toBe('qatra/v1/dev/sim-box-001/up');
    expect(parseTopic('qatra/v1/dev/sim-box-001/up')).toEqual({ device: 'sim-box-001', channel: 'up' });
    expect(parseTopic('qatra/v1/dev/sim-box-001/status')).toEqual({ device: 'sim-box-001', channel: 'status' });
  });

  it.each(['qatra/v2/dev/x/up', 'qatra/v1/dev/x/other', 'qatra/v1/dev/a/b/up', 'qatra/v1/dev//up', 'random'])(
    'ignores foreign topic %s',
    (t) => expect(parseTopic(t)).toBeNull(),
  );

  it('defaults: no clock, live message', () => {
    const e = Envelope.parse({ v: 1, msg_id: '3-1', type: 'heartbeat' });
    expect(e).toMatchObject({ ts: null, clock: 'none', backlog: false });
  });

  it('accepts weights in whole grams only', () => {
    const base = { v: 1, msg_id: '3-2', type: 'measurement', batch_ref: '3-1', kind: 'flower_weight', unit: 'g' };
    expect(Envelope.safeParse({ ...base, value: 12450 }).success).toBe(true);
    expect(Envelope.safeParse({ ...base, value: 12.45 }).success).toBe(false);
    expect(Envelope.safeParse({ ...base, value: 0 }).success).toBe(false);
  });

  it('accepts only the three products in batch_start', () => {
    const base = { v: 1, msg_id: '3-3', type: 'event', event: 'batch_start', batch_ref: '3-1' };
    expect(Envelope.safeParse({ ...base, product_type: 'atarchia' }).success).toBe(true);
    expect(Envelope.safeParse(base).success).toBe(true);
    expect(Envelope.safeParse({ ...base, product_type: 'jasmine' }).success).toBe(false);
  });
});

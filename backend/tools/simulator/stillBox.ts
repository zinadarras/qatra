import '../../src/config/loadEnv.js';
import mqtt from 'mqtt';

/**
 * Simulates the ESP32 smart still box over MQTT (contract v1, docs/MQTT.md),
 * until the real hardware is available.
 *
 *   npm run simulate                     one live distillation (orange blossom)
 *   npm run simulate -- --product ward   choose the floral water
 *   npm run simulate -- --offline        distil while "offline" (no clock), then flush the backlog
 *   npm run simulate -- --no-product     screen-less box: product unknown, batch stays open
 *   npm run simulate -- --listen         stay connected and answer commands (remote tare), until Ctrl+C
 *   npm run simulate -- --listen --tare-fails   ... and refuse to tare (scale moving)
 *
 * Every message is resent once to show that the server ignores duplicates.
 */
const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const opt = (name: string, def: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1]! : def;
};

const device = process.env.SIM_DEVICE_USERNAME ?? 'sim-box-001';
const password = process.env.SIM_DEVICE_PASSWORD;
const url = process.env.MQTT_URL ?? 'mqtt://localhost:1883';
const product = opt('product', 'zhar');
const offline = flag('offline');
const noProduct = flag('no-product');
const listen = flag('listen');
const tareFails = flag('tare-fails');

const boot = Math.floor(Date.now() / 1000) % 1_000_000; // stands in for the NVS boot counter
let seq = 0;
const batchRef = `${boot}-1`;
const up = `qatra/v1/dev/${device}/up`;

const rnd = (min: number, max: number) => Math.round(min + Math.random() * (max - min));
const flowersG = rnd(8_000, 15_000);
const waterG = Math.round(flowersG * (0.9 + Math.random() * 0.3));

function envelope(body: object): Record<string, unknown> {
  seq += 1;
  return {
    v: 1,
    msg_id: `${boot}-${seq}`,
    ts: offline ? null : Math.floor(Date.now() / 1000),
    clock: offline ? 'none' : 'ntp',
    uptime_ms: Math.round(process.uptime() * 1000),
    ...(offline ? { backlog: true } : {}),
    ...body,
  };
}

const messages = [
  envelope({ type: 'event', event: 'batch_start', batch_ref: batchRef, ...(noProduct ? {} : { product_type: product }) }),
  envelope({ type: 'measurement', batch_ref: batchRef, kind: 'flower_weight', unit: 'g', value: flowersG }),
  ...[3500, 4200, 4900, 5600].map((t) =>
    envelope({ type: 'measurement', batch_ref: batchRef, kind: 'cooling_water_temp', unit: 'c_centi', value: t + rnd(-80, 80) }),
  ),
  envelope({ type: 'measurement', batch_ref: batchRef, kind: 'floral_water_weight', unit: 'g', value: waterG }),
];

const client = mqtt.connect(url, {
  clientId: `${device}-sim`,
  username: device,
  password,
  will: { topic: `qatra/v1/dev/${device}/status`, payload: JSON.stringify({ v: 1, state: 'offline' }), qos: 1, retain: true },
});

const acks = new Map<string, string>();
const pending = new Set(messages.map((m) => m.msg_id as string));

client.on('error', (err) => {
  console.error(`MQTT error: ${err.message}`);
  process.exit(1);
});

client.on('connect', async () => {
  console.log(`[${device}] connected to ${url}`);
  await client.subscribeAsync([`qatra/v1/dev/${device}/ack`, `qatra/v1/dev/${device}/cmd`], { qos: 1 });
  await client.publishAsync(`qatra/v1/dev/${device}/status`, JSON.stringify({ v: 1, state: 'online', firmware: 'sim-0.1' }), {
    qos: 1,
    retain: true,
  });

  if (listen) {
    console.log(`[${device}] listening for commands (Ctrl+C to stop)`);
    return;
  }
  console.log(`[${device}] batch ${batchRef}: flowers ${flowersG} g, floral water ${waterG} g${offline ? ' (offline backlog)' : ''}`);
  for (const m of messages) {
    await client.publishAsync(up, JSON.stringify(m), { qos: 1 });
    if (!offline) await new Promise((r) => setTimeout(r, 150));
  }
  // Resend everything once: e.g. the box rebooted before receiving the acks.
  for (const m of messages) await client.publishAsync(up, JSON.stringify(m), { qos: 1 });
});

client.on('message', (topic, payload) => {
  const msg = JSON.parse(payload.toString());
  if (topic.endsWith('/cmd')) {
    if (msg.type === 'tare') {
      // A real box waits for a stable reading, then makes it the new zero.
      console.log(`[${device}] ◀ tare request ${msg.request_id}`);
      setTimeout(() => {
        const answer = tareFails
          ? envelope({ type: 'tare_result', request_id: msg.request_id, status: 'failed', reason: 'unstable' })
          : envelope({ type: 'tare_result', request_id: msg.request_id, status: 'done', removed_g: rnd(600, 1400) });
        console.log(`[${device}] ▶ tare ${answer.status}${answer.removed_g ? ` (${answer.removed_g} g on the scale is the new zero)` : ''}`);
        void client.publishAsync(up, JSON.stringify(answer), { qos: 1 });
      }, 1_200);
      return;
    }
    console.log(`[${device}] ◀ command: ${JSON.stringify(msg)}  (DFPlayer would play "${msg.voice_key}")`);
    return;
  }
  acks.set(msg.msg_id, msg.status);
  pending.delete(msg.msg_id);
  console.log(`[${device}] ◀ ack ${msg.msg_id}: ${msg.status}${msg.reason ? ` (${msg.reason})` : ''}`);
});

async function goOffline(): Promise<void> {
  // A clean disconnect does not trigger the LWT: announce "offline" explicitly, as the firmware must.
  await client.publishAsync(`qatra/v1/dev/${device}/status`, JSON.stringify({ v: 1, state: 'offline' }), { qos: 1, retain: true });
  await client.endAsync();
}

if (listen) {
  process.on('SIGINT', () => void goOffline().then(() => process.exit(0)));
  process.on('SIGTERM', () => void goOffline().then(() => process.exit(0)));
}

if (!listen) setTimeout(async () => {
  const statuses = [...acks.values()];
  console.log(
    `\n[${device}] summary: ${messages.length} messages sent twice; ` +
      `acks: ${statuses.filter((s) => s === 'accepted').length} accepted, ` +
      `${statuses.filter((s) => s === 'duplicate').length} duplicate (last ack per msg), ${pending.size} unacknowledged`,
  );
  console.log(`expected ratio ≈ ${(waterG / flowersG).toFixed(4)} (calculated by the server, not by the box)`);
  await goOffline();
  process.exit(pending.size === 0 ? 0 : 1);
}, 4_000);

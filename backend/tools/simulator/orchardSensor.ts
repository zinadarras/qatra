import '../../src/config/loadEnv.js';
import mqtt from 'mqtt';

/**
 * Simulates the ESP32 orchard sensor over MQTT (contract v1, docs/MQTT.md):
 * capacitive soil moisture (raw 12-bit ADC, RISES as the soil dries) and a
 * DHT22 (air temperature and humidity), solar powered, deep sleep between
 * readings. Each wake: connect, read the retained config, send one reading,
 * wait for its ack, go back to sleep.
 *
 *   npm run simulate:orchard                 one wake, moist soil
 *   npm run simulate:orchard -- --dry        one wake, dry soil (above the usual thresholds)
 *   npm run simulate:orchard -- --soil 2700  one wake with this raw soil value
 *   npm run simulate:orchard -- --no-air     the DHT22 did not answer: soil only
 *   npm run simulate:orchard -- --every 30   wake every 30 s until Ctrl+C
 *
 * Dev login: sim-orchard-001 with SIM_DEVICE_PASSWORD (npm run mqtt:passwd).
 */
const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const opt = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};

const device = process.env.SIM_ORCHARD_USERNAME ?? 'sim-orchard-001';
const password = process.env.SIM_DEVICE_PASSWORD;
const url = process.env.MQTT_URL ?? 'mqtt://localhost:1883';
const every = opt('every') ? Number(opt('every')) : null;
const fixedSoil = opt('soil') ? Number(opt('soil')) : null;
const dry = flag('dry');
const noAir = flag('no-air');

const boot = Math.floor(Date.now() / 1000) % 1_000_000; // stands in for the NVS boot counter
let seq = 0;
const rnd = (min: number, max: number) => Math.round(min + Math.random() * (max - min));
const status = (state: 'online' | 'offline') => JSON.stringify({ v: 1, state, ...(state === 'online' ? { firmware: 'sim-orchard-0.1' } : {}) });

async function wake(): Promise<void> {
  const client = await mqtt.connectAsync(url, {
    clientId: `${device}-sim`,
    username: device,
    password,
    will: { topic: `qatra/v1/dev/${device}/status`, payload: status('offline'), qos: 1, retain: true },
  });
  const acked = new Promise<string>((resolve) => {
    client.on('message', (topic, payload) => {
      const msg = JSON.parse(payload.toString() || 'null');
      if (topic.endsWith('/config')) {
        console.log(`[${device}] ◀ config: moisture threshold ${msg?.moisture_threshold_raw ?? 'not set'}`);
      } else if (topic.endsWith('/ack')) {
        resolve(`${msg.status}${msg.reason ? ` (${msg.reason})` : ''}`);
      }
    });
  });
  await client.subscribeAsync([`qatra/v1/dev/${device}/ack`, `qatra/v1/dev/${device}/config`], { qos: 1 });
  await client.publishAsync(`qatra/v1/dev/${device}/status`, status('online'), { qos: 1, retain: true });

  seq += 1;
  const soil = fixedSoil ?? (dry ? rnd(2900, 3200) : rnd(1400, 1900));
  const reading = {
    v: 1,
    msg_id: `${boot}-${seq}`,
    ts: Math.floor(Date.now() / 1000),
    clock: 'ntp',
    type: 'reading',
    soil_moisture_raw: soil,
    ...(noAir ? {} : { air_temp_c_centi: rnd(1800, 2900), air_humidity_pct_centi: rnd(3500, 7500) }),
  };
  await client.publishAsync(`qatra/v1/dev/${device}/up`, JSON.stringify(reading), { qos: 1 });
  const air = noAir ? 'no air reading' : `air ${reading.air_temp_c_centi! / 100} °C, ${reading.air_humidity_pct_centi! / 100} %`;
  console.log(`[${device}] ▶ reading ${reading.msg_id}: soil ${soil} (raw), ${air}`);

  const result = await Promise.race([acked, new Promise<string>((r) => setTimeout(() => r('no ack (kept for next wake)'), 5_000))]);
  console.log(`[${device}] ◀ ack: ${result}`);
  // A clean disconnect does not trigger the LWT: announce "offline" explicitly before sleeping.
  await client.publishAsync(`qatra/v1/dev/${device}/status`, status('offline'), { qos: 1, retain: true });
  await client.endAsync();
}

try {
  await wake();
  if (every !== null) {
    console.log(`[${device}] sleeping ${every} s between readings (Ctrl+C to stop)`);
    setInterval(() => void wake().catch((e) => console.error(`wake failed: ${(e as Error).message}`)), every * 1000);
  } else {
    console.log(`[${device}] deep sleep`);
  }
} catch (e) {
  console.error(`MQTT error: ${(e as Error).message}`);
  process.exit(1);
}

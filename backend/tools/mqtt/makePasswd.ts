import '../../src/config/loadEnv.js';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Writes infra/mosquitto/passwd for the dev broker: the backend account and
 * the simulators (still box, orchard sensor), hashed by mosquitto_passwd itself (run in Docker).
 * Real devices will be provisioned per box (later: Mosquitto dynamic-security).
 */
const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.resolve(here, '../../../infra/mosquitto');
const users: Array<[string | undefined, string | undefined]> = [
  [process.env.MQTT_USERNAME, process.env.MQTT_PASSWORD],
  [process.env.SIM_DEVICE_USERNAME, process.env.SIM_DEVICE_PASSWORD],
  // The orchard-sensor simulator (dev only) shares the simulator password.
  ['sim-orchard-001', process.env.SIM_DEVICE_PASSWORD],
];
const missing = users.filter(([u, p]) => !u || !p);
if (missing.length) throw new Error('Set MQTT_USERNAME/MQTT_PASSWORD and SIM_DEVICE_USERNAME/SIM_DEVICE_PASSWORD in .env');

mkdirSync(dir, { recursive: true });
// Add or update these accounts only: boxes added with `npm run admin -- device add` stay.
if (!existsSync(path.join(dir, 'passwd'))) writeFileSync(path.join(dir, 'passwd'), '');
const script = users.map(([u, p]) => `mosquitto_passwd -b /work/passwd '${u}' '${p}'`).join(' && ');
execFileSync('docker', ['run', '--rm', '-v', `${dir}:/work`, 'eclipse-mosquitto:2', 'sh', '-c', script], {
  stdio: 'inherit',
});
console.log(`wrote ${path.join(dir, 'passwd')} for: ${users.map(([u]) => u).join(', ')}`);

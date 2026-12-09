import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../../..');
const passwdDir = path.join(repo, 'infra/mosquitto');

/**
 * Adds (or updates) a box account in the dev broker's password file, hashed by
 * mosquitto_passwd itself, then tells Mosquitto to reload it (SIGHUP).
 * Production: use the broker's own provisioning (dynamic security) instead.
 */
export function addBrokerAccount(username: string, password: string): void {
  if (!/^[a-z0-9-]{1,64}$/.test(username)) throw new Error('unexpected box username');
  execFileSync(
    'docker',
    ['run', '--rm', '-v', `${passwdDir}:/work`, 'eclipse-mosquitto:2', 'mosquitto_passwd', '-b', '/work/passwd', username, password],
    { stdio: 'ignore' },
  );
  // SIGHUP only reloads the password file: the broker keeps running (compose prints "Killed" anyway, so stay quiet).
  execFileSync('docker', ['compose', 'kill', '-s', 'SIGHUP', 'mosquitto'], { cwd: repo, stdio: 'ignore' });
}

/**
 * Sends the device its settings now, on its retained `config` topic, with the
 * backend's broker account (MQTT_URL / MQTT_USERNAME / MQTT_PASSWORD). A
 * sleeping orchard sensor reads it at its next wake. False when the broker
 * could not be reached: the device then gets it when it next comes online.
 */
export async function pushDeviceConfig(username: string, config: object): Promise<boolean> {
  const { connectAsync } = await import('mqtt');
  try {
    const client = await connectAsync(process.env.MQTT_URL ?? 'mqtt://localhost:1883', {
      clientId: `qatra-admin-${process.pid}`,
      username: process.env.MQTT_USERNAME,
      password: process.env.MQTT_PASSWORD,
      connectTimeout: 5_000,
      reconnectPeriod: 0,
    });
    await client.publishAsync(`qatra/v1/dev/${username}/config`, JSON.stringify(config), { qos: 1, retain: true });
    await client.endAsync();
    return true;
  } catch {
    return false;
  }
}

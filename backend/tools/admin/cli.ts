import '../../src/config/loadEnv.js';
import os from 'node:os';
import { parseArgs } from 'node:util';
import { closePool } from '../../src/db/pool.js';
import { AdminError, adminService as admin, setOperator } from '../../src/modules/admin/admin.service.js';
import { withSystemTx } from '../../src/db/tx.js';
import { devicesRepository } from '../../src/modules/devices/devices.repository.js';
import { addBrokerAccount, pushDeviceConfig } from './broker.js';

const HELP = `QATRA admin  —  npm run admin -- <command> [options]

Producers
  producer add --name <name> [--workshop <name>] [--locality <place>]
                                     new producer + workshop + access code (printed once)
  producer list
  producer new-code <producer>       lost/stolen card: new code, old one and open sessions stop
  producer suspend <producer>        her code and sessions stop working; nothing is deleted
  producer activate <producer>
  workshop set <producer> [--name <name>] [--locality <place>|--no-locality]

Devices (still boxes and orchard sensors)
  device add --hardware-id <chip id/MAC> [--kind box|sensor] [--label <text>] [--producer <producer>] [--no-broker]
                                     registers a still box (default) or an orchard sensor; prints its
                                     MQTT login once and adds it to the dev broker (unless --no-broker)
  device assign <device> <producer>  install it in her workshop (a moved sensor loses its threshold)
  device unassign <device>
  device list

Orchard sensors (watering recommendation, §2.6)
  sensor readings <device> [--limit <n>]
                                     its latest raw readings in her soil, to choose the threshold
  sensor threshold <device> <raw|none>
                                     raw soil value (0–4095) above which the soil is too dry: watering
                                     is recommended to her, at most once every 12 hours. No default.

Products ("to check" ratio flag, price floor)
  product list
  product ratio-min <zhar|ward|atarchia> <value|none>
  product ratio-max <zhar|ward|atarchia> <value|none>
                                     the product's ratio range, from field data; none = no range check
                                     (her own-history check, 2.5 SD over 5+ batches, always applies).
                                     The range also decides "concentrated" (+5 % price): lowest third.
  product cost <zhar|ward|atarchia> <TND per litre|none>
                                     estimated production cost; suggested prices never go below × 1.10.
                                     No default: until set, no floor (the app says so)

History
  events [--limit <n>]               every change made with this tool

<producer>: id, first 8+ characters of the id, or exact name.
<device>: id, MQTT username or hardware id.`;

const fmtDate = (d: Date | null) => (d ? d.toISOString().replace('T', ' ').slice(0, 16) : '—');

function table(rows: Record<string, unknown>[]): void {
  if (rows.length === 0) {
    console.log('(none)');
    return;
  }
  const cols = Object.keys(rows[0]!);
  const cell = (v: unknown) => (v === null || v === undefined ? '—' : String(v));
  const widths = cols.map((c) => Math.max(c.length, ...rows.map((r) => cell(r[c]).length)));
  console.log(cols.map((c, i) => c.padEnd(widths[i]!)).join('  '));
  console.log(widths.map((w) => '─'.repeat(w)).join('  '));
  for (const r of rows) console.log(cols.map((c, i) => cell(r[c]).padEnd(widths[i]!)).join('  '));
}

function showCode(code: string): void {
  console.log(`\n  Access code: ${code}`);
  console.log(`  QR card:     qatra://access?c=${code}`);
  console.log('  Shown once. Print her card now; only a keyed hash is stored.\n');
}

async function run(argv: string[]): Promise<void> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      name: { type: 'string' },
      workshop: { type: 'string' },
      locality: { type: 'string' },
      'no-locality': { type: 'boolean' },
      'hardware-id': { type: 'string' },
      label: { type: 'string' },
      kind: { type: 'string' },
      producer: { type: 'string' },
      'no-broker': { type: 'boolean' },
      limit: { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  const [group, cmd, a, b] = positionals;
  const need = (v: string | undefined, what: string) => {
    if (!v) throw new AdminError(`Missing ${what}. See: npm run admin -- --help`);
    return v;
  };
  if (values.help || !group) return void console.log(HELP);

  switch (`${group} ${group === 'events' ? '' : (cmd ?? '')}`.trim()) {
    case 'producer add': {
      const r = await admin.addProducer({ name: values.name, workshop: values.workshop, locality: values.locality });
      console.log(`Producer added: ${values.name} (${r.producerId})`);
      return showCode(r.code);
    }
    case 'producer list':
      return table(
        (await admin.listProducers()).map((p) => ({
          id: p.id,
          name: p.display_name,
          status: p.status,
          workshop: p.workshop_name,
          locality: p.public_locality,
          code: p.has_code ? 'yes' : 'NO',
          'last login': fmtDate(p.last_login),
          boxes: p.boxes,
        })),
      );
    case 'producer new-code': {
      const r = await admin.newCode(need(a, '<producer>'));
      console.log(`New code for ${r.name}. Old code revoked; ${r.sessionsEnded} open session(s) ended.`);
      return showCode(r.code);
    }
    case 'producer suspend': {
      const r = await admin.setStatus(need(a, '<producer>'), 'suspended');
      return void console.log(`${r.name} suspended; ${r.sessionsEnded} open session(s) ended. Her data is kept.`);
    }
    case 'producer activate': {
      const r = await admin.setStatus(need(a, '<producer>'), 'active');
      return void console.log(`${r.name} can sign in again with her code.`);
    }
    case 'workshop set': {
      const r = await admin.updateWorkshop(need(a, '<producer>'), {
        name: values.name,
        locality: values['no-locality'] ? null : values.locality,
      });
      return void console.log(`Workshop of ${r.name} updated.`);
    }
    case 'device add': {
      const kindArg = values.kind ?? 'box';
      if (kindArg !== 'box' && kindArg !== 'sensor') throw new AdminError('--kind is box or sensor');
      const kind = kindArg === 'box' ? 'still_box' : 'orchard_sensor';
      const r = await admin.addDevice({ hardwareId: values['hardware-id'], label: values.label, producer: values.producer, kind });
      console.log(
        `${kind === 'still_box' ? 'Box' : 'Orchard sensor'} registered: ${r.mqttUsername} (${r.id})${r.workshopId ? '' : ' — not installed in a workshop yet'}`,
      );
      if (kind === 'orchard_sensor') console.log('No threshold yet: once it has sent readings in her soil, use `sensor threshold`.');
      console.log(`\n  MQTT username: ${r.mqttUsername}\n  MQTT password: ${r.password}`);
      console.log('  Shown once. Flash it into the box now.\n');
      if (values['no-broker']) return void console.log('Broker not changed (--no-broker): add this account to the broker yourself.');
      addBrokerAccount(r.mqttUsername, r.password);
      return void console.log('Added to the dev broker (infra/mosquitto/passwd) and reloaded.');
    }
    case 'device assign': {
      const r = await admin.assignDevice(need(a, '<device>'), need(b, '<producer>'));
      console.log(`${r.mqttUsername} is now in ${r.producer}'s workshop. It gets her settings when it reconnects.`);
      if (r.thresholdReset) console.log('Its moisture threshold was removed (new soil): set it again with `sensor threshold`.');
      return;
    }
    case 'device unassign': {
      const r = await admin.assignDevice(need(a, '<device>'), null);
      if (r.thresholdReset) console.log('Its moisture threshold was removed.');
      return void console.log(`${r.mqttUsername} is no longer in a workshop. Its data waits on the box until it is assigned.`);
    }
    case 'device list':
      return table(
        (await admin.listDevices()).map((d) => ({
          id: d.id,
          kind: d.kind === 'still_box' ? 'box' : 'sensor',
          mqtt: d.mqtt_username,
          hardware: d.hardware_id,
          label: d.label,
          producer: d.producer,
          online: d.online ? 'yes' : 'no',
          'last seen': fmtDate(d.last_seen_at),
        })),
      );
    case 'sensor readings': {
      const r = await admin.sensorReadings(need(a, '<device>'), values.limit ? Number(values.limit) : 20);
      console.log(
        `${r.mqttUsername}: threshold ${r.threshold ?? 'not set'}; last watering recommendation ${fmtDate(r.lastRecommendedAt)}`,
      );
      console.log('Soil raw value RISES as the soil dries (capacitive sensor).\n');
      return table(
        r.readings.map((x) => ({
          at: fmtDate(x.at),
          'soil raw': x.soil_moisture_raw,
          'air °C': x.air_temp_c,
          'air %': x.air_humidity_pct,
          dry: r.threshold === null || x.soil_moisture_raw === null ? '—' : x.soil_moisture_raw > r.threshold ? 'yes' : 'no',
        })),
      );
    }
    case 'sensor threshold': {
      const raw = need(b, '<raw|none>');
      const value = raw === 'none' ? null : Number(raw);
      if (value !== null && Number.isNaN(value)) throw new AdminError(`"${raw}" is not a number`);
      const r = await admin.setSensorThreshold(need(a, '<device>'), value);
      console.log(
        r.to === null
          ? `${r.mqttUsername}: no threshold any more; no watering recommendation.`
          : `${r.mqttUsername}: watering is recommended when the soil reads above ${r.to} (at most once every 12 hours).`,
      );
      const config = await withSystemTx((db) => devicesRepository.configFor(db, r.mqttUsername));
      if (!config) return void console.log('Not in a workshop: nothing sent to the sensor.');
      const sent = await pushDeviceConfig(r.mqttUsername, config);
      return void console.log(sent ? 'Sent to the sensor (it reads it at its next wake).' : 'Broker not reachable: the sensor gets it when it next connects.');
    }
    case 'product list':
      return table(
        (await admin.listProducts()).map((p) => ({
          product: p.code, name: p.name_fr, 'ratio min': p.ratio_min, 'ratio max': p.ratio_max, 'cost TND/L': p.cost_per_litre_tnd,
        })),
      );
    case 'product cost': {
      const product = need(a, '<product>');
      const raw = need(b, '<TND per litre|none>');
      const value = raw === 'none' ? null : Number(raw.replace(',', '.'));
      if (value !== null && Number.isNaN(value)) throw new AdminError(`"${raw}" is not a number`);
      const r = await admin.setProductCost(product, value);
      return void console.log(
        r.to === null
          ? `${product}: no production cost any more; suggested prices have no floor.`
          : `${product}: suggested prices never go below ${(r.to * 1.1).toFixed(3)} TND per litre (cost × 1.10).`,
      );
    }
    case 'product ratio-min':
    case 'product ratio-max': {
      const end = cmd === 'ratio-min' ? 'min' : 'max';
      const product = need(a, '<product>');
      const raw = need(b, '<value|none>');
      const value = raw === 'none' ? null : Number(raw.replace(',', '.'));
      if (value !== null && Number.isNaN(value)) throw new AdminError(`"${raw}" is not a number`);
      const r = await admin.setRatioLimit(product, end, value);
      return void console.log(
        r.to === null
          ? `${product}: no ${end === 'max' ? 'maximum' : 'minimum'} any more.`
          : `${product}: batches ${end === 'max' ? 'above' : 'below'} ${r.to} are flagged "to check" to the producer.`,
      );
    }
    case 'events': {
      const limit = values.limit ? Number(values.limit) : 30;
      return table(
        (await admin.events(limit)).map((e) => ({
          at: fmtDate(e.at),
          action: e.action,
          target: e.target_id?.slice(0, 8) ?? null,
          details: JSON.stringify(e.details),
          by: e.operator,
        })),
      );
    }
    default:
      throw new AdminError(`Unknown command "${positionals.join(' ')}". See: npm run admin -- --help`);
  }
}

setOperator(process.env.QATRA_OPERATOR ?? os.userInfo().username);
try {
  await run(process.argv.slice(2));
} catch (e) {
  console.error(e instanceof AdminError || (e instanceof Error && e.name === 'TypeError') ? `Error: ${e.message}` : e);
  process.exitCode = 1;
} finally {
  await closePool();
}

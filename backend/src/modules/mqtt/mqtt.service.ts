import mqtt, { type MqttClient } from 'mqtt';
import { env } from '../../config/env.js';
import { withSystemTx } from '../../db/tx.js';
import { logger } from '../../shared/logger.js';
import { devicesRepository } from '../devices/devices.repository.js';
import type { DeviceConfig } from '../../domain/cooling.js';
import type { OrchardConfig } from '../../domain/orchard.js';
import { StatusPayload } from '../ingestion/envelope.js';
import { ingestionService, type IngestOutcome } from '../ingestion/ingestion.service.js';
import { setMqttStatus } from './mqtt.status.js';
import { parseTopic, topics, type AckMessage, type CommandMessage } from './mqtt.topics.js';

/** A backlog flush is logged as ONE sync event once the device has been quiet this long. */
const BACKLOG_IDLE_MS = 5_000;

interface BacklogSession {
  startedAt: Date;
  results: IngestOutcome[];
  timer: NodeJS.Timeout;
}

let client: MqttClient | undefined;
const backlogs = new Map<string, BacklogSession>();

function publish(topic: string, payload: object, retain = false): void {
  client?.publish(topic, JSON.stringify(payload), { qos: 1, retain }, (err) => {
    if (err) logger.warn({ err, topic }, 'mqtt publish failed');
  });
}

function trackBacklog(device: string, outcome: IngestOutcome): void {
  const existing = backlogs.get(device);
  if (existing) clearTimeout(existing.timer);
  const session = existing ?? { startedAt: new Date(), results: [], timer: undefined as unknown as NodeJS.Timeout };
  session.results.push(outcome);
  session.timer = setTimeout(() => {
    backlogs.delete(device);
    ingestionService
      .recordSync(device, 'mqtt_backlog', session.results, session.startedAt)
      .catch((err) => logger.error({ err, device }, 'could not record sync event'));
  }, BACKLOG_IDLE_MS);
  backlogs.set(device, session);
}

async function onUp(device: string, payload: Buffer): Promise<void> {
  let raw: unknown;
  try {
    raw = JSON.parse(payload.toString('utf8'));
  } catch {
    raw = undefined; // rejected as invalid envelope below
  }
  const backlog = typeof raw === 'object' && raw !== null && (raw as { backlog?: unknown }).backlog === true;
  const outcome = await ingestionService.ingest(device, raw, backlog ? 'mqtt_backlog' : 'mqtt_live');
  if (backlog) trackBacklog(device, outcome);

  if (outcome.ack && outcome.msgId) {
    const ack: AckMessage = {
      v: 1,
      msg_id: outcome.msgId,
      status: outcome.status,
      ...(outcome.status === 'rejected' ? { reason: outcome.reason } : {}),
    };
    publish(topics.ack(device), ack);
  }
  if (outcome.status === 'rejected') logger.warn({ device, outcome }, 'device message rejected');

  // Voice feedback to the RIGHT box: the batch it just finished is recorded.
  if (outcome.completedBatchRef) {
    mqttService.sendCommand(device, { v: 1, type: 'play_voice', voice_key: 'batch_recorded', batch_ref: outcome.completedBatchRef });
  }
}

async function onStatus(device: string, payload: Buffer): Promise<void> {
  if (payload.length === 0) return; // retained message cleared
  let parsed;
  try {
    parsed = StatusPayload.safeParse(JSON.parse(payload.toString('utf8')));
  } catch {
    return;
  }
  if (!parsed.success) return;
  const known = await withSystemTx((db) =>
    devicesRepository.setStatus(db, device, parsed.data.state === 'online', parsed.data.firmware),
  );
  logger.info({ device, state: parsed.data.state, known }, 'device status');

  // A box coming online gets its workshop's settings again (it may have been
  // reassigned, or the setting changed while the broker lost retained state).
  if (parsed.data.state === 'online') {
    const config = await withSystemTx((db) => devicesRepository.configFor(db, device));
    if (config) mqttService.publishConfig(device, config);
  }
}

export const mqttService = {
  /**
   * Connects with a persistent session (fixed client id, clean: false):
   * QoS 1 messages published while the backend is down are queued by the
   * broker and delivered on reconnect. To run several backend instances,
   * switch to shared subscriptions ($share/qatra/...).
   */
  start(): void {
    const e = env();
    if (!e.MQTT_ENABLED) {
      setMqttStatus('disabled');
      return;
    }
    setMqttStatus('connecting');
    client = mqtt.connect(e.MQTT_URL, {
      clientId: `qatra-backend-${e.NODE_ENV}`,
      clean: false,
      username: e.MQTT_USERNAME,
      password: e.MQTT_PASSWORD,
      reconnectPeriod: 2_000,
    });
    client.on('connect', () => {
      setMqttStatus('up');
      client!.subscribe([topics.upWildcard, topics.statusWildcard], { qos: 1 }, (err) => {
        if (err) logger.error({ err }, 'mqtt subscribe failed');
        else logger.info('mqtt connected and subscribed');
      });
    });
    client.on('reconnect', () => setMqttStatus('connecting'));
    client.on('close', () => setMqttStatus('down'));
    client.on('error', (err) => logger.warn({ err: err.message }, 'mqtt error'));
    client.on('message', (topic, payload) => {
      const t = parseTopic(topic);
      if (!t) return;
      const handler = t.channel === 'up' ? onUp : t.channel === 'status' ? onStatus : undefined;
      // On failure (e.g. database down) nothing is acknowledged: the box keeps the data and resends.
      handler?.(t.device, payload).catch((err) => logger.error({ err, topic }, 'mqtt message handling failed'));
    });
  },

  sendCommand(device: string, cmd: CommandMessage): void {
    publish(topics.cmd(device), cmd);
  },

  /** Retained: the device reads it at every (re)connect or wake, and keeps working offline. */
  publishConfig(device: string, config: DeviceConfig | OrchardConfig): void {
    publish(topics.config(device), config, true);
  },

  async stop(): Promise<void> {
    for (const s of backlogs.values()) clearTimeout(s.timer);
    backlogs.clear();
    if (client) await client.endAsync();
    client = undefined;
    setMqttStatus('disabled');
  },
};


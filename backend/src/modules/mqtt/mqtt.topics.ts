/**
 * MQTT topic contract v1 (docs/MQTT.md). The device segment is the device's
 * MQTT username — never a producer id (privacy, and devices can be reassigned).
 *
 *   qatra/v1/dev/{device}/up      device → server  envelopes (QoS 1)
 *   qatra/v1/dev/{device}/status  device → server  online/offline, retained, LWT
 *   qatra/v1/dev/{device}/ack     server → device  processed msg_ids: the box may free them
 *   qatra/v1/dev/{device}/cmd     server → device  commands (e.g. play a voice message)
 *   qatra/v1/dev/{device}/config  server → device  retained settings read at each (re)connect / wake
 */
export const TOPIC_ROOT = 'qatra/v1/dev';

export const topics = {
  upWildcard: `${TOPIC_ROOT}/+/up`,
  statusWildcard: `${TOPIC_ROOT}/+/status`,
  up: (device: string) => `${TOPIC_ROOT}/${device}/up`,
  status: (device: string) => `${TOPIC_ROOT}/${device}/status`,
  ack: (device: string) => `${TOPIC_ROOT}/${device}/ack`,
  cmd: (device: string) => `${TOPIC_ROOT}/${device}/cmd`,
  config: (device: string) => `${TOPIC_ROOT}/${device}/config`,
};

/** Splits `qatra/v1/dev/{device}/{channel}`; null for anything else. */
export function parseTopic(topic: string): { device: string; channel: string } | null {
  const m = /^qatra\/v1\/dev\/([A-Za-z0-9_-]{1,64})\/(up|status|ack|cmd|config)$/.exec(topic);
  return m ? { device: m[1]!, channel: m[2]! } : null;
}

export interface AckMessage {
  v: 1;
  msg_id: string;
  status: 'accepted' | 'duplicate' | 'rejected';
  reason?: string;
}

/** Voice is sent as a stable KEY; the firmware maps keys to its own DFPlayer track numbers. */
export interface PlayVoiceCommand {
  v: 1;
  type: 'play_voice';
  voice_key: string;
  batch_ref?: string;
}

/** Zero the scale now; answer with a `tare_result` envelope carrying this `request_id`. */
export interface TareCommand {
  v: 1;
  type: 'tare';
  request_id: string;
}

export type CommandMessage = PlayVoiceCommand | TareCommand;

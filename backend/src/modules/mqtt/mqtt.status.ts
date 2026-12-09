export type MqttState = 'disabled' | 'connecting' | 'up' | 'down';

let state: MqttState = 'disabled';

export function setMqttStatus(next: MqttState): void {
  state = next;
}

export function mqttStatus(): MqttState {
  return state;
}

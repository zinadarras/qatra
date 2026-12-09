/**
 * Remote tare (group C). The box answers a tare command within seconds; one
 * that has not answered after this long is shown as "no answer" (it may still
 * answer later, and the answer is then recorded).
 */
export const TARE_ANSWER_TIMEOUT_S = 60;

export type TareStatus = 'sent' | 'done' | 'failed' | 'no_answer';

/** What she sees for a tare: a request without an answer for too long is "no answer". */
export function tareStatus(stored: 'sent' | 'done' | 'failed', requestedAt: Date, now: Date = new Date()): TareStatus {
  if (stored !== 'sent') return stored;
  return now.getTime() - requestedAt.getTime() > TARE_ANSWER_TIMEOUT_S * 1000 ? 'no_answer' : 'sent';
}

/** Reasons a box may give for not taring (free text from firmware is cut to these). */
export const TARE_FAIL_REASONS = ['unstable', 'busy', 'sensor_error', 'overload'] as const;

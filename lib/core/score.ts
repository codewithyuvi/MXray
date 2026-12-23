import type { Status } from "./types.ts";

/** Score ranges from the status table. The result always stays inside its range. */
const RANGE: Record<Status, [low: number, high: number]> = {
  valid: [90, 100],
  catch_all: [50, 70],
  risky: [30, 60],
  unknown: [20, 40],
  invalid: [0, 0],
};

export interface Signals {
  status: Status;
  accepted?: boolean;
  role?: boolean;
  catchAll?: boolean;
  disposable?: boolean;
  patternMatch?: boolean;
}

export function scoreFor(signals: Signals): number {
  const [low, high] = RANGE[signals.status];
  const clamp = (value: number) => Math.min(high, Math.max(low, value));

  let score = 50;
  if (signals.accepted) score += 40;
  if (signals.status === "invalid") score -= 50;
  if (signals.status === "unknown") score -= 20;
  if (signals.role || signals.disposable) score -= 20;
  if (signals.catchAll) score -= 15;

  // The pattern bonus goes on after clamping. Otherwise the floor of the
  // catch-all range would swallow it, and that is where it matters most.
  return clamp(clamp(score) + (signals.patternMatch ? 10 : 0));
}

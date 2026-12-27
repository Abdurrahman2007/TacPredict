/**
 * Live Up/Down share price.
 * A normal BTC wiggle should move the cents, and less time left makes the same gap matter more.
 * The winning side only fills to 99¢ in the last 20 seconds, then 100¢ at the close.
 */
export function spotShareOdds(
  current: number | null | undefined,
  beat: number | null | undefined,
  minutes = 10,
  remainingSec?: number,
): { up: number; down: number } | null {
  if (
    typeof current !== "number" ||
    typeof beat !== "number" ||
    !(current > 0) ||
    !(beat > 0) ||
    !Number.isFinite(current) ||
    !Number.isFinite(beat)
  )
    return null;
  const total = Math.max(60, minutes * 60);
  const left = typeof remainingSec === "number" ? Math.max(0, remainingSec) : total;
  const elapsed = Math.min(1, Math.max(0, (total - left) / total));
  const move = Math.log(current / beat);
  const lean = Math.tanh(move / 0.0007);
  const span = 14 + 30 * Math.pow(elapsed, 0.85);
  let up = 50 + lean * span;
  if (left > 20) {
    up += Math.sin(elapsed * 26 + move * 900) * (1.6 + Math.min(3.5, Math.abs(move) * 1800));
  } else if (left > 0) {
    const rush = (20 - left) / 20;
    const target = current >= beat ? 99 : 1;
    up = up + (target - up) * rush;
  } else {
    up = current >= beat ? 100 : 0;
  }
  const cap = left <= 0 ? 100 : 99;
  const floor = left <= 0 ? 0 : 1;
  up = Math.max(floor, Math.min(cap, up));
  const down = left <= 0 ? (up >= 100 ? 0 : 100) : 100 - up;
  return { up, down };
}

/** Shown book that grows with time left and how far spot has moved from the open. */
export function activityVolume(
  key: string,
  minutes: number,
  remainingSec: number,
  current: number | null | undefined,
  beat: number | null | undefined,
): number {
  const total = Math.max(60, minutes * 60);
  const elapsed = Math.min(1, Math.max(0, (total - Math.max(0, remainingSec)) / total));
  let hash = 2166136261;
  for (let i = 0; i < key.length; i += 1) hash = Math.imul(hash ^ key.charCodeAt(i), 16777619);
  const book = 22000 + (hash >>> 0) % 48000;
  const move =
    typeof current === "number" && typeof beat === "number" && beat > 0
      ? Math.abs(Math.log(current / beat))
      : 0;
  const heat = 1 + Math.min(2.4, move / 0.00035);
  return Math.round(book * Math.pow(Math.max(elapsed, 0.12), 0.5) * heat);
}
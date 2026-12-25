/**
 * Live Up/Down share price.
 * Early in a 10-minute window a small move stays near 50¢.
 * The winning side only runs toward 99¢ in the last 20 seconds, then 100¢ at the close.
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
  const lean = Math.tanh(move / 0.0045);
  let up = 50 + lean * (6 + 16 * elapsed);
  if (left > 20) {
    up += Math.sin((total - left) / 2.4) * 0.8;
  } else if (left > 0) {
    const rush = (20 - left) / 20;
    const target = lean >= 0 ? 99 : 1;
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
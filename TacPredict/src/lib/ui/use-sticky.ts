import { useRef } from "react";

/**
 * Keeps the last real value while a source briefly reloads (for example a query refetch or a
 * socket reconnect), so prices do not blink to "—". The value is dropped when `key` changes
 * (a new window), so a stale value is never carried into a different market.
 */
export function useSticky<T>(value: T | null | undefined, key: string | number): T | null {
  const ref = useRef<{ key: string | number; value: T | null }>({ key, value: null });
  if (ref.current.key !== key) ref.current = { key, value: null };
  if (value !== null && value !== undefined) ref.current.value = value;
  return ref.current.value;
}

/** First fallback sticks for the window. An exact open replaces it when the candle arrives. */
export function useLatched(
  exact: number | null | undefined,
  fallback: number | null | undefined,
  key: string | number,
): number | null {
  const ref = useRef<{ key: string | number; fallback: number | null }>({ key, fallback: null });
  if (ref.current.key !== key) ref.current = { key, fallback: null };
  if (ref.current.fallback == null && typeof fallback === "number" && fallback > 0) {
    ref.current.fallback = fallback;
  }
  if (typeof exact === "number" && exact > 0) return exact;
  return ref.current.fallback;
}

/**
 * Small pure rules the keeper uses so it never pays gas for a call that cannot work.
 * No network, no keys: the keeper passes everything in.
 */

/**
 * Gas limit for a transaction whose dry run estimated `estimate` gas: the estimate plus a third as margin.
 * Returns null when that is above twice `ceiling` (something is off; do not send), and never less than 21000.
 */
export function gasLimitFor(estimate, ceiling) {
  const base = BigInt(estimate);
  const limit = base + base / 3n;
  if (limit > BigInt(ceiling) * 2n) return null;
  return limit < 21_000n ? 21_000n : limit;
}

/**
 * True when a failed dry run is the contract saying "no" (a revert), false for anything else (network trouble, rate
 * limit, timeout). Only a revert is a verdict; the rest is transient and must not be counted against a market.
 */
export function isRevertError(error) {
  const name = error && typeof error === "object" && typeof error.name === "string" ? error.name : "";
  const text =
    error && typeof error === "object" && typeof error.message === "string" ? error.message : String(error ?? "");
  if (/HttpRequest|Timeout|RpcRequest|Network|RateLimit/i.test(name) && !/revert/i.test(text)) return false;
  return (
    /EstimateGasExecutionError|ExecutionReverted|ContractFunctionRevert|ContractFunctionExecution/i.test(name) ||
    /execution reverted|reverted with|\brevert/i.test(text)
  );
}

/** "create sim #2: ..." -> 2: how many dry runs of this step were refused so far (free, but never endless). */
export function simCount(note, tag) {
  if (typeof note !== "string") return 0;
  const match = new RegExp(`^${tag} #(\\d+)`).exec(note);
  return match ? Number(match[1]) : 0;
}

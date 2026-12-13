import test from "node:test";
import assert from "node:assert/strict";
import { gasLimitFor, isRevertError, simCount } from "../../src/lib/virtual-set/gas-guard.mjs";

test("the gas limit is the dry-run estimate plus a third, and a runaway estimate is refused", () => {
  assert.equal(gasLimitFor(270_000n, 350_000n), 360_000n);
  assert.equal(gasLimitFor(100_000, 350_000), 133_333n);
  assert.equal(gasLimitFor(5n, 350_000n), 21_000n, "never below a plain transfer");
  assert.equal(gasLimitFor(525_000n, 350_000n), 700_000n, "exactly twice the ceiling is still allowed");
  assert.equal(gasLimitFor(600_000n, 350_000n), null, "more than twice the ceiling: something is wrong, do not send");
});

test("only a revert is a verdict; network trouble is not", () => {
  const revert = Object.assign(new Error("Execution reverted with reason: Invalid times."), {
    name: "EstimateGasExecutionError",
  });
  assert.equal(isRevertError(revert), true);
  assert.equal(isRevertError(Object.assign(new Error("execution reverted"), { name: "Error" })), true);
  assert.equal(isRevertError(Object.assign(new Error("HTTP request failed."), { name: "HttpRequestError" })), false);
  assert.equal(isRevertError(Object.assign(new Error("The request timed out."), { name: "TimeoutError" })), false);
  assert.equal(isRevertError(new Error("429 Too Many Requests")), false);
  assert.equal(isRevertError("boom"), false);
  assert.equal(isRevertError(null), false);
});

test("dry-run refusals are counted from the note and never run away", () => {
  assert.equal(simCount(null, "create sim"), 0);
  assert.equal(simCount("create sim #2: create x: Invalid times", "create sim"), 2);
  assert.equal(simCount("split sim: not open", "create sim"), 0);
  assert.equal(simCount("create reverted (not retried) 0xabc", "create sim"), 0);
});

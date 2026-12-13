/**
 * The keeper: the one place that sends transactions from the market-maker wallet.
 *
 * Every run (cron once a minute, plus a nudge while people are on the page) does a bounded amount of work:
 *   1. keep the maker wallet's approvals in place and withdraw returned resolver bonds,
 *   2. prepare markets for the pages people are watching (create ahead, stock with shares once open),
 *   3. resolve finished markets (propose the result, wait out the 60 second challenge, finalize),
 *   4. pay out winners automatically (redeemFor is safe: funds only ever go to the holder),
 *   5. index fills from the Exchange contract.
 * A database lock makes sure two runs never share the wallet's nonce.
 *
 * Spending rules (this wallet pays real ETH gas, so none of them is optional):
 *   - Nothing is created automatically. Looking at a page spends nothing; a pair is only prepared for HOT_MINUTES after
 *     somebody taps Buy on it.
 *   - Every transaction is simulated first. A call that would revert is never sent, so it costs nothing.
 *   - A transaction that still fails on chain is final: it is never sent again. The market is marked failed instead.
 *   - Markets nobody traded in are never resolved on chain; the maker just merges its own inventory back.
 *   - At most MAX_MARKETS_PER_HOUR (default 4) and MAX_MARKETS_PER_DAY (default 12) markets are created, and a few
 *     on-chain reverts in a row pause all sending.
 */
import { encodeFunctionData, parseEventLogs, type Address, type Hex } from "viem";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  virtualConditionalPositionsAbi,
  virtualMarketFactoryAbi,
  virtualMarketRegistryAbi,
  virtualResolutionOracleAbi,
  virtualUsdcAbi,
} from "./abi";
import {
  acquireKeeperLock,
  dbError,
  patchMarket,
  readScanBlock,
  releaseKeeperLock,
  vdb,
  writeScanBlock,
  type MarketRow,
} from "./db.server";
import { fillRowsFromLogs, tradeExecutedEvent } from "./fills.server";
import { gasLimitFor, isRevertError, simCount } from "./gas-guard.mjs";
import { evidenceHashFor, marketTerms, sourceHashFor } from "./market-terms.mjs";
import {
  INVENTORY_LOW_WATER,
  INVENTORY_PER_SIDE,
  KEEPER_ADDRESS,
  MAKER_ALLOWANCE,
  VSET_CONTRACTS,
  keeperAccount,
  publicClient,
  tokenIdOf,
  walletClientFor,
  type VsetPublicClient,
} from "./onchain.server";
import {
  PROPOSE_DELAY_SEC,
  RESOLUTION_WINDOW_SEC,
  openAtFor,
  plannedWindows,
  windowOutcome,
  worthPreparing,
  type PlannedWindow,
  type VsetAsset,
} from "./schedule.mjs";

/** A pair is prepared this long after somebody tapped Buy on it. Page views do not count. */
const HOT_MINUTES = 2;
const TX_BUDGET = 8;
const LOCK_SECONDS = 25;
/** Hard ceilings on markets created, whoever is asking. Override with VSET_MAX_MARKETS_PER_HOUR / _PER_DAY. */
const DEFAULT_MAX_MARKETS_PER_HOUR = 4;
const DEFAULT_MAX_MARKETS_PER_DAY = 12;
/** This many on-chain reverts within BREAKER_MINUTES pauses all sending until the window passes. */
const BREAKER_REVERTS = 3;
const BREAKER_MINUTES = 60;
/** How long the end of a run waits for the transactions it just sent, so a fresh market is stocked in the same run. */
const SETTLE_WAIT_MS = 14_000;
const SETTLE_POLL_MS = 450;
const CHALLENGE_WAIT_SEC = 62;
/** Base txs are cheap; keep stocking while any usable gas remains (refill the keeper wallet when this trips often). */
const MIN_KEEPER_ETH = 1_000_000_000_000n; // 0.000001 ETH
const BOND_WITHDRAW_AT = 50_000_000n;
const LOW_FLOAT = 5_000_000_000n;

/** Caps stay modest: wallets need balance >= gas * maxFeePerGas to even submit on Base. */
const GAS = {
  create: 350_000n,
  split: 220_000n,
  propose: 220_000n,
  finalize: 200_000n,
  redeem: 180_000n,
  approve: 70_000n,
  withdraw: 90_000n,
  merge: 160_000n,
} as const;
/** Hard ceiling for maxFeePerGas (0.02 gwei) — Base is usually far below this. */
const MAX_FEE_CAP_WEI = 20_000_000n;

export type TickReport = {
  ok: boolean;
  skipped?: string;
  actions: string[];
  notes: string[];
  errors: string[];
  ms: number;
};

type Receipt = Awaited<ReturnType<VsetPublicClient["getTransactionReceipt"]>>;

type Ctx = {
  db: SupabaseClient;
  pub: VsetPublicClient;
  wallet: ReturnType<typeof walletClientFor>;
  nonce: number;
  maxFeePerGas: bigint;
  maxPriorityFeePerGas: bigint;
  /** Remaining ETH the keeper can spend this tick (shrinks after each send). */
  balance: bigint;
  sent: number;
  /** Markets this run may still create before the hourly ceiling is reached. */
  createsLeft: number;
  /** True while the revert circuit breaker is open: nothing is sent. */
  halted: boolean;
  /** Markets whose stocking was refused by a dry run during this run (not retried again until the next run). */
  simBlocked: Set<string>;
  report: TickReport;
  hot: Set<string>;
};

class BudgetReached extends Error {}
/** The dry run of a call failed. Nothing was sent and nothing was spent. */
class SimulationFailed extends Error {}

const iso = (sec: number) => new Date(sec * 1000).toISOString();
const secOf = (value: string) => Date.parse(value) / 1000;
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 300);
const hotKey = (asset: string, minutes: number) => `${asset}:${minutes}`;

async function send(ctx: Ctx, to: Address, data: Hex, ceiling: bigint, label: string): Promise<Hex> {
  if (ctx.halted || ctx.sent >= TX_BUDGET) throw new BudgetReached();
  // Dry run first. Simulating a call that would revert is free; sending it would burn real gas for nothing.
  let estimate: bigint;
  try {
    estimate = await ctx.pub.estimateGas({ account: KEEPER_ADDRESS, to, data });
  } catch (error) {
    if (isRevertError(error)) throw new SimulationFailed(`${label}: ${messageOf(error)}`);
    throw error;
  }
  const gas = gasLimitFor(estimate, ceiling);
  if (gas === null) throw new SimulationFailed(`${label}: gas estimate ${estimate} is above the safety ceiling`);
  const need = gas * ctx.maxFeePerGas;
  if (ctx.balance < need) {
    ctx.report.errors.push(`skipped ${label}: need ${need} wei gas headroom, have ${ctx.balance}`);
    throw new BudgetReached();
  }
  const hash = await ctx.wallet.sendTransaction({
    to,
    data,
    gas,
    nonce: ctx.nonce,
    maxFeePerGas: ctx.maxFeePerGas,
    maxPriorityFeePerGas: ctx.maxPriorityFeePerGas,
    type: "eip1559",
  });
  ctx.nonce += 1;
  ctx.sent += 1;
  // Reserve the worst-case fee locally so later sends in this tick do not over-commit.
  ctx.balance -= need;
  ctx.report.actions.push(`${label} ${hash}`);
  return hash;
}

/** `send` for housekeeping where "not possible right now" just means "skip it": returns null instead of throwing. */
async function sendIfPossible(ctx: Ctx, to: Address, data: Hex, ceiling: bigint, label: string): Promise<Hex | null> {
  try {
    return await send(ctx, to, data, ceiling, label);
  } catch (error) {
    if (!(error instanceof SimulationFailed)) throw error;
    ctx.report.notes.push(`not sent (simulation): ${error.message}`.slice(0, 300));
    return null;
  }
}

async function receiptOf(pub: VsetPublicClient, hash: string): Promise<Receipt | null> {
  try {
    return await pub.getTransactionReceipt({ hash: hash as Hex });
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Step 0: confirmations of transactions sent by earlier runs.

async function settleReceipts(ctx: Ctx, rows: MarketRow[]): Promise<void> {
  type Pending = { row: MarketRow; kind: "create" | "split" | "propose" | "finalize"; hash: string };
  const pending: Pending[] = [];
  for (const row of rows) {
    if (row.failed) continue;
    if (row.create_tx && row.market_id === null) pending.push({ row, kind: "create", hash: row.create_tx });
    if (row.split_tx && !row.inventory_ready) pending.push({ row, kind: "split", hash: row.split_tx });
    if (row.propose_tx && !row.proposed_at) pending.push({ row, kind: "propose", hash: row.propose_tx });
    if (row.finalize_tx && !row.resolved) pending.push({ row, kind: "finalize", hash: row.finalize_tx });
  }
  if (!pending.length) return;
  const receipts = await Promise.all(pending.map((item) => receiptOf(ctx.pub, item.hash)));
  for (let i = 0; i < pending.length; i += 1) {
    const item = pending[i];
    const receipt = receipts[i];
    if (!item || !receipt || item.row.failed) continue;
    const { row, kind } = item;
    if (receipt.status === "success") {
      if (kind === "create") {
        const meta = parseEventLogs({
          abi: virtualMarketFactoryAbi,
          eventName: "MetadataPublished",
          logs: receipt.logs,
        });
        const created = parseEventLogs({
          abi: virtualMarketRegistryAbi,
          eventName: "MarketCreated",
          logs: receipt.logs,
        });
        const id = meta[0]?.args.marketId ?? created[0]?.args.marketId;
        if (id === undefined) {
          row.failed = true;
          await patchMarket(ctx.db, row.key, { failed: true, last_error: "create: no market id in receipt" });
        } else {
          row.market_id = Number(id);
          await patchMarket(ctx.db, row.key, { market_id: row.market_id });
        }
      } else if (kind === "split") {
        row.inventory_ready = true;
        await patchMarket(ctx.db, row.key, { inventory_ready: true });
      } else if (kind === "propose") {
        row.proposed_at = iso(Math.floor(Date.now() / 1000));
        await patchMarket(ctx.db, row.key, { proposed_at: row.proposed_at });
      } else {
        row.resolved = true;
        await patchMarket(ctx.db, row.key, { resolved: true });
      }
      continue;
    }
    // Reverted on chain. This is final: the same step is never sent again (every send costs real gas). The market is
    // marked failed and the revert counts towards the circuit breaker. Anything that is still owed can be voided
    // through the Oracle once the resolution deadline has passed.
    const note = `${kind} reverted (not retried) ${item.hash}`;
    row.failed = true;
    row.last_error = note;
    await patchMarket(ctx.db, row.key, { failed: true, last_error: note });
    ctx.report.errors.push(`${kind} reverted for ${row.key}`);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Step 1: maker approvals and bond credit.

async function ensureMakerSetup(ctx: Ctx): Promise<{ balance: bigint }> {
  const { pub } = ctx;
  const me = KEEPER_ADDRESS;
  const c = VSET_CONTRACTS;
  const allowance = (spender: Address) =>
    pub.readContract({ address: c.usdc, abi: virtualUsdcAbi, functionName: "allowance", args: [me, spender] });
  const [toExchange, toPositions, toOracle, operator, credits, balance] = await Promise.all([
    allowance(c.exchange),
    allowance(c.positions),
    allowance(c.oracle),
    pub.readContract({
      address: c.positions,
      abi: virtualConditionalPositionsAbi,
      functionName: "isApprovedForAll",
      args: [me, c.exchange],
    }),
    pub.readContract({ address: c.oracle, abi: virtualResolutionOracleAbi, functionName: "credits", args: [me] }),
    pub.readContract({ address: c.usdc, abi: virtualUsdcAbi, functionName: "balanceOf", args: [me] }),
  ]);
  const half = MAKER_ALLOWANCE / 2n;
  for (const [current, spender] of [
    [toExchange, c.exchange],
    [toPositions, c.positions],
    [toOracle, c.oracle],
  ] as const) {
    if (current >= half) continue;
    const data = encodeFunctionData({
      abi: virtualUsdcAbi,
      functionName: "approve",
      args: [spender, MAKER_ALLOWANCE],
    });
    await sendIfPossible(ctx, c.usdc, data, GAS.approve, "approve");
  }
  if (!operator) {
    const data = encodeFunctionData({
      abi: virtualConditionalPositionsAbi,
      functionName: "setApprovalForAll",
      args: [c.exchange, true],
    });
    await sendIfPossible(ctx, c.positions, data, GAS.approve, "setApprovalForAll");
  }
  if (credits >= BOND_WITHDRAW_AT) {
    const data = encodeFunctionData({ abi: virtualResolutionOracleAbi, functionName: "withdrawBondCredit" });
    await sendIfPossible(ctx, c.oracle, data, GAS.withdraw, "withdrawBondCredit");
  }
  return { balance };
}

// ---------------------------------------------------------------------------------------------------------------
// Step 2: plan, create and stock markets for the pages people are watching.

async function planWindows(ctx: Ctx, rows: MarketRow[], nowSec: number): Promise<void> {
  const known = new Set(rows.map((row) => row.key));
  const fresh: PlannedWindow[] = [];
  for (const id of ctx.hot) {
    const [asset, minutes] = id.split(":");
    for (const window of plannedWindows(nowSec, asset as VsetAsset, Number(minutes)))
      if (!known.has(window.key)) fresh.push(window);
  }
  if (!fresh.length) return;
  const { data, error } = await ctx.db
    .from("vset_markets")
    .upsert(
      fresh.map((w) => ({
        key: w.key,
        asset: w.asset,
        minutes: w.minutes,
        start_at: iso(w.startSec),
        end_at: iso(w.endSec),
        open_at: iso(w.openAtSec),
      })),
      { onConflict: "key", ignoreDuplicates: true },
    )
    .select("*");
  if (error) throw dbError("plan windows", error);
  // Only rows that did not exist before come back; rows that were already finished or failed are left alone.
  for (const row of (data ?? []) as MarketRow[]) rows.push(row);
}

async function createMarkets(ctx: Ctx, rows: MarketRow[], nowSec: number): Promise<void> {
  // Only windows that are running or start very soon are worth gas. Planning further ahead costs nothing.
  const todo = rows
    .filter(
      (row) =>
        !row.create_tx &&
        !row.failed &&
        ctx.hot.has(hotKey(row.asset, row.minutes)) &&
        worthPreparing(secOf(row.start_at), nowSec),
    )
    .sort((a, b) => a.start_at.localeCompare(b.start_at));
  for (const row of todo) {
    if (ctx.createsLeft <= 0) {
      ctx.report.notes.push("market limit reached (hourly/daily): no new markets until it frees up");
      return;
    }
    const startSec = secOf(row.start_at);
    const endSec = secOf(row.end_at);
    // Read the clock again: the create must land before openAt, and the Registry rejects an openAt in the past.
    const openAtSec = openAtFor(startSec, Math.floor(Date.now() / 1000));
    if (endSec - Math.max(startSec, openAtSec) < 45) {
      row.failed = true;
      await patchMarket(ctx.db, row.key, { failed: true, last_error: "window passed before it could be created" });
      continue;
    }
    const window: PlannedWindow = {
      key: row.key,
      asset: row.asset,
      minutes: row.minutes,
      startSec,
      endSec,
      openAtSec,
    };
    const { terms, metadataURI } = marketTerms(window);
    const data = encodeFunctionData({
      abi: virtualMarketFactoryAbi,
      functionName: "createMarket",
      args: [terms, metadataURI],
    });
    try {
      const hash = await send(ctx, VSET_CONTRACTS.factory, data, GAS.create, `create ${row.key}`);
      ctx.createsLeft -= 1;
      row.create_tx = hash;
      row.open_at = iso(openAtSec);
      await patchMarket(ctx.db, row.key, { create_tx: hash, open_at: row.open_at });
    } catch (error) {
      if (!(error instanceof SimulationFailed)) throw error;
      // The dry run said no, so nothing was sent. A few more dry runs are free; then the market is given up.
      const tries = simCount(row.last_error, "create sim") + 1;
      const note = `create sim #${tries}: ${error.message}`.slice(0, 300);
      row.last_error = note;
      row.failed = tries >= 3;
      await patchMarket(ctx.db, row.key, { last_error: note, failed: row.failed });
      ctx.report.notes.push(`not sent (simulation): ${note}`);
    }
  }
}

/** First stock of a market: the maker splits collateral into shares so quotes can be filled. */
async function stockNew(ctx: Ctx, rows: MarketRow[], nowSec: number): Promise<MarketRow[]> {
  const stocked: MarketRow[] = [];
  const watched = rows.filter(
    (row) => row.market_id !== null && !row.failed && ctx.hot.has(hotKey(row.asset, row.minutes)),
  );
  for (const row of watched) {
    if (row.split_tx || row.market_id === null || ctx.simBlocked.has(row.key)) continue;
    if (nowSec > secOf(row.end_at) - 25) continue;
    // The Positions contract only splits once the market is open, and open_at is the time the Registry was given.
    if (nowSec < secOf(row.open_at)) continue;
    const data = encodeFunctionData({
      abi: virtualConditionalPositionsAbi,
      functionName: "split",
      args: [BigInt(row.market_id), INVENTORY_PER_SIDE],
    });
    try {
      const hash = await send(ctx, VSET_CONTRACTS.positions, data, GAS.split, `split ${row.key}`);
      row.split_tx = hash;
      stocked.push(row);
      await patchMarket(ctx.db, row.key, { split_tx: hash });
    } catch (error) {
      if (!(error instanceof SimulationFailed)) throw error;
      // Nothing was sent, so nothing was spent. It may only be that the market is not open for another instant: that
      // is dry-run again a moment later. Any other refusal is left for the next run. Never counted as a failure.
      if (!/not open/i.test(error.message)) ctx.simBlocked.add(row.key);
      const note = `split sim: ${error.message}`.slice(0, 300);
      ctx.report.notes.push(`not sent (simulation): ${note}`);
      if (row.last_error !== note) {
        row.last_error = note;
        await patchMarket(ctx.db, row.key, { last_error: note });
      }
    }
  }
  return stocked;
}

/** Top up a side that is running low in a market people are trading. */
async function topUp(ctx: Ctx, rows: MarketRow[], nowSec: number): Promise<void> {
  const trading = rows.filter(
    (row) =>
      row.market_id !== null &&
      !row.failed &&
      ctx.hot.has(hotKey(row.asset, row.minutes)) &&
      row.inventory_ready &&
      nowSec < secOf(row.end_at) - 40 &&
      nowSec >= secOf(row.start_at),
  );
  if (!trading.length) return;
  const low = await Promise.all(
    trading.map(async (row) => {
      const id = row.market_id as number;
      const [up, down] = await Promise.all([tokenIdOf(id, 0), tokenIdOf(id, 1)]);
      const read = (token: bigint) =>
        ctx.pub.readContract({
          address: VSET_CONTRACTS.positions,
          abi: virtualConditionalPositionsAbi,
          functionName: "balanceOf",
          args: [KEEPER_ADDRESS, token],
        });
      const [a, b] = await Promise.all([read(up), read(down)]);
      return a < INVENTORY_LOW_WATER || b < INVENTORY_LOW_WATER;
    }),
  );
  for (let i = 0; i < trading.length; i += 1) {
    const row = trading[i];
    if (!row || !low[i] || row.market_id === null) continue;
    const data = encodeFunctionData({
      abi: virtualConditionalPositionsAbi,
      functionName: "split",
      args: [BigInt(row.market_id), INVENTORY_PER_SIDE],
    });
    await sendIfPossible(ctx, VSET_CONTRACTS.positions, data, GAS.split, `top-up ${row.key}`);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Step 3: results.

type Prices = { open: number; close: number } | null;

async function windowPrices(rows: MarketRow[], nowSec: number): Promise<Map<string, Prices>> {
  const out = new Map<string, Prices>();
  const byAsset = new Map<VsetAsset, MarketRow[]>();
  for (const row of rows) byAsset.set(row.asset, [...(byAsset.get(row.asset) ?? []), row]);
  if (!byAsset.size) return out;
  const { spotWindowData } = await import("@/lib/updown/spot.server");
  const { windowResult } = await import("@/lib/updown/window.mjs");
  for (const [asset, list] of byAsset) {
    const oldest = Math.min(...list.map((row) => secOf(row.start_at)));
    const minutes = Math.min(290, Math.ceil((nowSec - oldest) / 60) + 3);
    try {
      const data = await spotWindowData(asset, minutes);
      for (const row of list) {
        const result = windowResult(
          data.candles,
          { start: secOf(row.start_at) * 1000, end: secOf(row.end_at) * 1000, minutes: row.minutes },
          60_000,
        );
        out.set(row.key, result ? { open: result.open, close: result.close } : null);
      }
    } catch {
      for (const row of list) out.set(row.key, null);
    }
  }
  return out;
}

/**
 * True when the maker holds every share that exists for this market, so nobody else can be owed anything.
 * (Shares always come in complete sets, so "the maker holds as many of each side as are locked" means no one else
 * holds any.) Any read that fails counts as "traded": the safe answer is to settle normally.
 */
async function isUntraded(ctx: Ctx, marketId: number): Promise<boolean> {
  try {
    const read = (token: bigint) =>
      ctx.pub.readContract({
        address: VSET_CONTRACTS.positions,
        abi: virtualConditionalPositionsAbi,
        functionName: "balanceOf",
        args: [KEEPER_ADDRESS, token],
      });
    const [upToken, downToken] = await Promise.all([tokenIdOf(marketId, 0), tokenIdOf(marketId, 1)]);
    const locked = await ctx.pub.readContract({
      address: VSET_CONTRACTS.positions,
      abi: virtualConditionalPositionsAbi,
      functionName: "collateralLocked",
      args: [BigInt(marketId)],
    });
    const up = await read(upToken);
    const down = await read(downToken);
    return up >= locked && down >= locked;
  } catch {
    return false;
  }
}

/** Gives the maker's own untouched inventory back as collateral and closes the books on the market. */
async function mergeUntraded(ctx: Ctx, row: MarketRow, nowSec: number): Promise<void> {
  const marketId = row.market_id as number;
  const locked = await ctx.pub
    .readContract({
      address: VSET_CONTRACTS.positions,
      abi: virtualConditionalPositionsAbi,
      functionName: "collateralLocked",
      args: [BigInt(marketId)],
    })
    .catch(() => null);
  if (locked === null) return;
  if (locked === 0n) {
    row.redeemed = true;
    await patchMarket(ctx.db, row.key, { redeemed: true, last_error: "untraded: nothing locked" });
    return;
  }
  const data = encodeFunctionData({
    abi: virtualConditionalPositionsAbi,
    functionName: "merge",
    args: [BigInt(marketId), locked],
  });
  const hash = await sendIfPossible(ctx, VSET_CONTRACTS.positions, data, GAS.merge, `merge ${row.key}`);
  if (!hash) {
    // Dry run refused (free). Look again next run, but not forever.
    if (nowSec > secOf(row.end_at) + 1200) {
      row.redeemed = true;
      await patchMarket(ctx.db, row.key, { redeemed: true, last_error: "untraded: merge was refused, left as is" });
    }
    return;
  }
  row.redeemed = true;
  await patchMarket(ctx.db, row.key, { redeemed: true, last_error: `untraded: inventory merged ${hash}` });
}

async function proposeAndFinalize(ctx: Ctx, rows: MarketRow[], nowSec: number): Promise<void> {
  // Finalize first: it frees the bond sooner and never needs a price.
  for (const row of rows) {
    if (row.failed || row.market_id === null || !row.proposed_at || row.finalize_tx || row.resolved) continue;
    if (nowSec < secOf(row.proposed_at) + CHALLENGE_WAIT_SEC) continue;
    const data = encodeFunctionData({
      abi: virtualResolutionOracleAbi,
      functionName: "finalize",
      args: [BigInt(row.market_id)],
    });
    const hash = await sendIfPossible(ctx, VSET_CONTRACTS.oracle, data, GAS.finalize, `finalize ${row.key}`);
    if (!hash) continue;
    row.finalize_tx = hash;
    await patchMarket(ctx.db, row.key, { finalize_tx: hash });
  }
  const ready = rows.filter(
    (row) =>
      !row.failed &&
      !row.redeemed &&
      row.market_id !== null &&
      row.split_tx &&
      !row.propose_tx &&
      nowSec >= secOf(row.end_at) + PROPOSE_DELAY_SEC,
  );
  if (!ready.length) return;
  // Markets nobody traded in need no result on chain: the maker takes its own collateral back (one cheap call)
  // instead of paying for propose + finalize. Anything somebody holds goes through the normal result below.
  const traded: MarketRow[] = [];
  for (const row of ready) {
    if (row.market_id === null) continue;
    if (await isUntraded(ctx, row.market_id)) await mergeUntraded(ctx, row, nowSec);
    else traded.push(row);
  }
  if (!traded.length) return;
  const prices = await windowPrices(traded, nowSec);
  for (const row of traded) {
    if (row.market_id === null) continue;
    if (nowSec > secOf(row.end_at) + RESOLUTION_WINDOW_SEC - 300) {
      row.failed = true;
      await patchMarket(ctx.db, row.key, { failed: true, last_error: "resolution window missed" });
      continue;
    }
    const seen = prices.get(row.key);
    if (!seen) {
      ctx.report.notes.push(`no final candle yet for ${row.key}`);
      continue;
    }
    const decided = windowOutcome(seen.open, seen.close);
    if (!decided) continue;
    const evidenceHash = evidenceHashFor({
      key: row.key,
      source: "coinbase-exchange candles 60s",
      open: seen.open,
      close: seen.close,
      outcome: decided.voided ? "void" : decided.outcome === 0 ? "Up" : "Down",
    });
    const data = encodeFunctionData({
      abi: virtualResolutionOracleAbi,
      functionName: "propose",
      args: [
        BigInt(row.market_id),
        decided.outcome,
        decided.voided,
        evidenceHash,
        sourceHashFor(row.asset),
        BigInt(Math.floor(secOf(row.end_at))),
      ],
    });
    const hash = await sendIfPossible(ctx, VSET_CONTRACTS.oracle, data, GAS.propose, `propose ${row.key}`);
    if (!hash) continue;
    row.propose_tx = hash;
    await patchMarket(ctx.db, row.key, {
      propose_tx: hash,
      outcome: decided.outcome,
      voided: decided.voided,
      strike: seen.open,
      end_price: seen.close,
    });
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Step 4: pay out winners.

async function payOut(ctx: Ctx, rows: MarketRow[], nowSec: number): Promise<void> {
  const done = rows.filter((row) => row.resolved && !row.redeemed && row.market_id !== null);
  if (!done.length) return;
  const ids = done.map((row) => row.market_id as number);
  const { data, error } = await ctx.db.from("vset_fills").select("market_id,account").in("market_id", ids);
  if (error) throw dbError("fills for payout", error);
  const holders = new Map<number, Set<string>>();
  for (const fill of (data ?? []) as { market_id: number; account: string }[]) {
    const set = holders.get(fill.market_id) ?? new Set<string>();
    set.add(fill.account);
    holders.set(fill.market_id, set);
  }
  for (const row of done) {
    const marketId = row.market_id as number;
    const accounts = [KEEPER_ADDRESS.toLowerCase(), ...(holders.get(marketId) ?? [])];
    const claims = await Promise.all(
      accounts.map((account) =>
        ctx.pub
          .readContract({
            address: VSET_CONTRACTS.positions,
            abi: virtualConditionalPositionsAbi,
            functionName: "claimable",
            args: [BigInt(marketId), account as Address],
          })
          .catch(() => 0n),
      ),
    );
    const owed = accounts.filter((_, i) => (claims[i] ?? 0n) > 0n);
    if (!owed.length) {
      row.redeemed = true;
      await patchMarket(ctx.db, row.key, { redeemed: true });
      continue;
    }
    const recently = row.redeem_sent_at && nowSec - secOf(row.redeem_sent_at) < 40;
    if (recently) continue;
    for (const account of owed) {
      const data = encodeFunctionData({
        abi: virtualConditionalPositionsAbi,
        functionName: "redeemFor",
        args: [BigInt(marketId), account as Address],
      });
      await sendIfPossible(
        ctx,
        VSET_CONTRACTS.positions,
        data,
        GAS.redeem,
        `redeem ${row.key} ${account.slice(0, 8)}`,
      );
    }
    row.redeem_sent_at = iso(nowSec);
    await patchMarket(ctx.db, row.key, { redeem_sent_at: row.redeem_sent_at });
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Step 5: index fills.

async function indexFills(ctx: Ctx, rows: MarketRow[]): Promise<void> {
  const head = Number(await ctx.pub.getBlockNumber());
  const last = await readScanBlock(ctx.db);
  if (last === null) {
    await writeScanBlock(ctx.db, head);
    return;
  }
  if (head <= last) return;
  const to = Math.min(head, last + 1500);
  const logs = await ctx.pub.getLogs({
    address: VSET_CONTRACTS.exchange,
    event: tradeExecutedEvent,
    fromBlock: BigInt(last + 1),
    toBlock: BigInt(to),
  });
  const keyOf = new Map<number, string>();
  for (const row of rows) if (row.market_id !== null) keyOf.set(row.market_id, row.key);
  const fills = fillRowsFromLogs(logs, keyOf);
  if (fills.length) {
    const { error } = await ctx.db
      .from("vset_fills")
      .upsert(fills, { onConflict: "tx_hash,log_index", ignoreDuplicates: true });
    if (error) throw dbError("index fills", error);
    ctx.report.notes.push(`indexed ${fills.length} fill(s)`);
  }
  await writeScanBlock(ctx.db, to);
}

// ---------------------------------------------------------------------------------------------------------------

function maxMarketsPerHour(): number {
  const value = Number(process.env["VSET_MAX_MARKETS_PER_HOUR"]);
  return Number.isFinite(value) && value >= 1 ? Math.floor(value) : DEFAULT_MAX_MARKETS_PER_HOUR;
}

function maxMarketsPerDay(): number {
  const value = Number(process.env["VSET_MAX_MARKETS_PER_DAY"]);
  return Number.isFinite(value) && value >= 1 ? Math.floor(value) : DEFAULT_MAX_MARKETS_PER_DAY;
}

async function createdSince(db: SupabaseClient, ms: number): Promise<number> {
  const since = new Date(Date.now() - ms).toISOString();
  const { count, error } = await db
    .from("vset_markets")
    .select("key", { count: "exact", head: true })
    .not("create_tx", "is", null)
    .gte("start_at", since);
  if (error) throw dbError("market count", error);
  return count ?? 0;
}

/** How many more markets may be created right now: the smaller of what the hourly and the daily limit still allow. */
async function createsLeftThisHour(db: SupabaseClient): Promise<number> {
  const [hour, day] = await Promise.all([createdSince(db, 3_600_000), createdSince(db, 86_400_000)]);
  return Math.max(0, Math.min(maxMarketsPerHour() - hour, maxMarketsPerDay() - day));
}

/** True when several transactions reverted on chain recently: something is wrong, so stop spending until it clears. */
async function breakerOpen(db: SupabaseClient): Promise<boolean> {
  const since = new Date(Date.now() - BREAKER_MINUTES * 60_000).toISOString();
  const { count, error } = await db
    .from("vset_markets")
    .select("key", { count: "exact", head: true })
    .eq("failed", true)
    .ilike("last_error", "%reverted (not retried)%")
    .gte("updated_at", since);
  if (error) throw dbError("revert count", error);
  return (count ?? 0) >= BREAKER_REVERTS;
}

/** Work that is one short wait away from being finished, so this run should not end before it is. */
function stillSettling(ctx: Ctx, rows: MarketRow[], nowSec: number): boolean {
  return rows.some((row) => {
    if (row.failed) return false;
    if (row.create_tx && row.market_id === null) return true;
    if (row.split_tx && !row.inventory_ready) return true;
    if (row.market_id === null || row.split_tx || ctx.simBlocked.has(row.key)) return false;
    if (!ctx.hot.has(hotKey(row.asset, row.minutes)) || nowSec > secOf(row.end_at) - 25) return false;
    // Created, not stocked yet, and opening within a few seconds (or already open).
    return secOf(row.open_at) - nowSec <= 8;
  });
}

/**
 * Waits for what this run just sent (Base confirms in about a second) and stocks each new market the moment it can
 * be, so a market that was created now is ready to trade in the same run instead of one run later.
 */
async function settleAndStock(ctx: Ctx, rows: MarketRow[], canSend: boolean): Promise<void> {
  const until = Date.now() + SETTLE_WAIT_MS;
  while (stillSettling(ctx, rows, Math.floor(Date.now() / 1000)) && Date.now() < until) {
    await new Promise((resolve) => setTimeout(resolve, SETTLE_POLL_MS));
    await settleReceipts(ctx, rows);
    if (!canSend) continue;
    try {
      await stockNew(ctx, rows, Math.floor(Date.now() / 1000));
    } catch (error) {
      if (!(error instanceof BudgetReached)) throw error;
      ctx.report.notes.push("transaction budget reached while stocking; the rest continues next run");
      return;
    }
  }
}

async function runTick(db: SupabaseClient, report: TickReport): Promise<void> {
  const nowSec = Math.floor(Date.now() / 1000);
  const pub = publicClient();
  const account = keeperAccount();

  const hotSince = new Date(Date.now() - HOT_MINUTES * 60_000).toISOString();
  const [hotResult, rowsResult] = await Promise.all([
    db.from("vset_hot").select("asset,minutes").gte("seen_at", hotSince),
    db
      .from("vset_markets")
      .select("*")
      .eq("redeemed", false)
      .eq("failed", false)
      .order("start_at", { ascending: true })
      .limit(300),
  ]);
  if (hotResult.error) throw dbError("hot pages", hotResult.error);
  if (rowsResult.error) throw dbError("open markets", rowsResult.error);
  const hot = new Set(
    ((hotResult.data ?? []) as { asset: string; minutes: number }[]).map((r) => hotKey(r.asset, r.minutes)),
  );
  const rows = (rowsResult.data ?? []) as MarketRow[];

  const [nonce, fees, balance, createsLeft, halted] = await Promise.all([
    pub.getTransactionCount({ address: account.address, blockTag: "pending" }),
    pub.estimateFeesPerGas(),
    pub.getBalance({ address: account.address }),
    createsLeftThisHour(db),
    breakerOpen(db),
  ]);
  const tip = fees.maxPriorityFeePerGas && fees.maxPriorityFeePerGas > 0n ? fees.maxPriorityFeePerGas : 1_000_000n;
  let maxFeePerGas = fees.maxFeePerGas && fees.maxFeePerGas > tip ? fees.maxFeePerGas : tip * 2n;
  if (maxFeePerGas > MAX_FEE_CAP_WEI) maxFeePerGas = MAX_FEE_CAP_WEI;
  // The fee is never squeezed to fit a dust balance: a transaction priced below the base fee just sits in the pool and
  // blocks the nonce. If the real fee for one create is out of reach, nothing is sent until the wallet is topped up.
  const oneCreate = GAS.create * maxFeePerGas;
  const ctx: Ctx = {
    db,
    pub,
    wallet: walletClientFor(account),
    nonce,
    maxFeePerGas,
    maxPriorityFeePerGas: tip < maxFeePerGas ? tip : maxFeePerGas / 2n,
    balance,
    sent: 0,
    createsLeft,
    halted,
    simBlocked: new Set(),
    report,
    hot,
  };

  await settleReceipts(ctx, rows);

  const canSend = balance >= MIN_KEEPER_ETH && balance >= oneCreate && !halted;
  if (halted) {
    report.notes.push(`paused: ${BREAKER_REVERTS}+ transactions reverted in the last ${BREAKER_MINUTES} minutes — nothing is sent`);
  } else if (!canSend) {
    // No transaction. An empty keeper must not revert on chain or take the site down.
    report.notes.push(`keeper ETH too low for one create (${balance} wei, needs ~${oneCreate}) — no transactions sent`);
  } else {
    try {
      // When ETH is tight, skip approvals/bond housekeeping and spend gas on create/stock only.
      const headroom = GAS.create * maxFeePerGas * 2n;
      if (balance >= headroom) {
        const setup = await ensureMakerSetup(ctx);
        if (setup.balance < LOW_FLOAT) report.errors.push("market maker float is low");
        await proposeAndFinalize(ctx, rows, nowSec);
        await payOut(ctx, rows, nowSec);
      } else {
        report.notes.push("low ETH: prioritizing create/stock over setup and settlement");
      }
      await planWindows(ctx, rows, nowSec);
      await createMarkets(ctx, rows, nowSec);
      await stockNew(ctx, rows, Math.floor(Date.now() / 1000));
      await topUp(ctx, rows, Math.floor(Date.now() / 1000));
    } catch (error) {
      if (!(error instanceof BudgetReached)) throw error;
      report.notes.push("transaction budget reached; the rest continues next run");
    }
  }

  // Tidy: past windows that were never stocked need nothing on chain and stop being loaded.
  for (const row of rows) {
    if (row.failed || row.redeemed || row.split_tx) continue;
    if (nowSec > secOf(row.end_at) + 60) {
      row.redeemed = true;
      await patchMarket(db, row.key, { redeemed: true, last_error: row.create_tx ? null : "window passed" });
    }
  }

  await settleAndStock(ctx, rows, canSend);
  await indexFills(ctx, rows);
}

/** Runs one keeper pass. Safe to call from anywhere: a second caller while one is running just returns "busy". */
export async function keeperTick(): Promise<TickReport> {
  const started = Date.now();
  const report: TickReport = { ok: true, actions: [], notes: [], errors: [], ms: 0 };
  let db: SupabaseClient | null = null;
  let locked = false;
  try {
    db = await vdb();
    locked = await acquireKeeperLock(db, LOCK_SECONDS);
    if (!locked) {
      report.skipped = "busy";
      return { ...report, ms: Date.now() - started };
    }
    await runTick(db, report);
  } catch (error) {
    report.ok = false;
    report.errors.push(messageOf(error));
  } finally {
    if (db && locked) await releaseKeeperLock(db).catch(() => undefined);
  }
  report.ms = Date.now() - started;
  if (report.errors.length) report.ok = false;
  return report;
}

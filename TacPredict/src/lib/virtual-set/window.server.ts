/**
 * Status of one Up/Down window for the trade sheet: is on-chain trading switched on, is this window one that trades on
 * chain, and is its market ready for a quote.
 *
 * Looking at a window NEVER spends gas: no market is created, stocked or nudged because somebody opened or refreshed a
 * page. A market is only created when a person taps Buy on it (`awaitKeeper`), and that is capped hard (keeper.server.ts).
 */
import { marketByKey, markHot, vdb } from "./db.server";
import { keeperTick } from "./keeper.server";
import { vsetServerConfigured } from "./onchain.server";
import { isVsetPair, marketKey, parseMarketKey, quoteBlocker, type VsetAsset } from "./schedule.mjs";

export type OnchainWindow = {
  /** On-chain trading is switched on for this deployment. */
  enabled: boolean;
  /** This asset and length trade on chain (5m and 15m for now). */
  supported: boolean;
  /** A quote can be requested right now. */
  ready: boolean;
  /** Why not ready yet (preparing, not_open, closing, ...), or null. */
  reason: string | null;
  key: string | null;
  marketId: number | null;
};

export const onchainEnabled = () => process.env["VSET_TRADING_ENABLED"] === "1" && vsetServerConfigured();

let nudgeInFlight: Promise<void> | null = null;

function runKeeper(): Promise<void> {
  if (nudgeInFlight) return nudgeInFlight;
  nudgeInFlight = keeperTick()
    .then((report) => {
      if (report.errors.length || report.skipped)
        console.error(
          JSON.stringify({
            job: "vset-keeper-nudge",
            skipped: report.skipped ?? null,
            errors: report.errors.slice(0, 3),
            actions: report.actions.length,
            ms: report.ms,
          }),
        );
    })
    .catch((error) => {
      console.error(
        "vset-keeper-nudge failed: " +
          String((error && (error.message || error)) || "error").slice(0, 200),
      );
    })
    .then(() => {
      nudgeInFlight = null;
    });
  return nudgeInFlight;
}

export async function onchainWindow(input: {
  asset: VsetAsset;
  minutes: number;
  start: number;
  /** When true, wait longer for create/stock (user tapped retry / about to trade). */
  awaitKeeper?: boolean | undefined;
}): Promise<OnchainWindow> {
  const off: OnchainWindow = {
    enabled: false,
    supported: false,
    ready: false,
    reason: null,
    key: null,
    marketId: null,
  };
  if (!onchainEnabled()) return off;
  const key = marketKey(input.asset, input.start, input.minutes);
  if (!isVsetPair(input.asset, input.minutes) || !parseMarketKey(key)) return { ...off, enabled: true };

  const db = await vdb();
  // Only a tap (awaitKeeper) marks the pair as wanted. A page view or a poll must never cost gas.
  if (input.awaitKeeper) await markHot(db, input.asset, input.minutes);
  const nowSec = Math.floor(Date.now() / 1000);
  const endSec = input.start / 1000 + input.minutes * 60;
  if (nowSec >= endSec) return { ...off, enabled: true, supported: true, reason: "ended", key };

  let row = await marketByKey(db, key);
  let blocker = quoteBlocker(row, nowSec);
  const needsWork =
    blocker === "no_market" ||
    blocker === "not_created" ||
    blocker === "not_ready" ||
    blocker === "not_open";
  const soon = input.start / 1000 <= nowSec + input.minutes * 60;

  if (needsWork && soon) {
    if (input.awaitKeeper) {
      // User-driven prepare: keep nudging until create/stock lands or the request budget is used.
      const deadline = Date.now() + 22_000;
      while (Date.now() < deadline) {
        const slice = Math.min(5_000, Math.max(500, deadline - Date.now()));
        await Promise.race([
          runKeeper(),
          new Promise<void>((resolve) => setTimeout(resolve, slice)),
        ]);
        row = await marketByKey(db, key);
        blocker = quoteBlocker(row, Math.floor(Date.now() / 1000));
        const stillNeeds =
          blocker === "no_market" ||
          blocker === "not_created" ||
          blocker === "not_ready";
        // not_open means the market exists — waiting longer won't open it early.
        if (!stillNeeds) break;
        await new Promise<void>((resolve) => setTimeout(resolve, 700));
      }
    }
    // No else: a passive look (page view, poll, opening the sheet) does not touch the keeper at all.
  }

  // The price to beat is fetched at quote time, so a missing strike alone does not hold the window back.
  const ready = blocker === null || blocker === "no_strike";
  // "idle": nothing exists for this window yet and nothing is happening — it opens when somebody taps Buy.
  const idleReason = !input.awaitKeeper && (blocker === "no_market" || blocker === "not_created");
  return {
    enabled: true,
    supported: true,
    ready,
    reason: ready
      ? null
      : idleReason
        ? "idle"
        : blocker === "no_market" || blocker === "not_created"
          ? "preparing"
          : blocker,
    key,
    marketId: row?.market_id ?? null,
  };
}

import { useEffect, useRef, useState } from "react";
import "@/styles/market-cards.css";
import { Link } from "@tanstack/react-router";
import type { Market } from "@/domain/markets/types";
import { CoinGeckoChart } from "@/components/updown/coingecko-chart";
import { OutcomeRow } from "@/components/outcome-row";
import { useNow } from "@/lib/updown/use-clock";
import {
  ASSETS,
  DAY_DURATION,
  DISPLAY_DURATIONS,
  durationLabel,
  formatCountdown,
  makeWindow,
  slugOf,
  windowStartFor,
  type UpDownAsset,
} from "@/lib/updown/window.mjs";
import { cryptoLogoUrl } from "@/lib/crypto-logo";
import { useQuery } from "@tanstack/react-query";
import { seriesCopyQueryOptions } from "@/lib/pool/pool-admin.functions";
import { copyFor } from "@/lib/pool/series-copy.mjs";
import { usePriceWindow } from "@/lib/updown/use-price-window";
import { useLivePrice } from "@/lib/updown/live-prices";
import { spotTickersQueryOptions } from "@/lib/updown/spot.functions";
import { activityVolume, spotShareOdds } from "@/lib/paper/spot-odds";
import { formatLiq } from "@/lib/paper/virtual-liquidity";
import { paperVolumeFor, usePaperLedger } from "@/lib/paper/ledger";
import { assetSettlementPolicy } from "@/lib/virtual/oracle-policy";
import { rememberPaperOpen, runPaperSettleTick } from "@/lib/paper/settle-robot";
import { useLatched, useSticky } from "@/lib/ui/use-sticky";

/** Paper settlement tick — settles closed windows (incl. rolling 24h) while Home is mounted. */
function PaperSettleRobot() {
  const tickers = useQuery(spotTickersQueryOptions);
  useEffect(() => {
    const getPrice = (asset: UpDownAsset) => tickers.data?.prices[asset]?.price ?? null;
    runPaperSettleTick(getPrice);
    const id = window.setInterval(() => runPaperSettleTick(getPrice), 15_000);
    return () => window.clearInterval(id);
  }, [tickers.data]);
  return null;
}

const CARDS: { asset: UpDownAsset; large: boolean }[] = [
  { asset: "bitcoin", large: true },
  { asset: "ethereum", large: true },
  { asset: "solana", large: true },
  { asset: "bnb", large: true },
];

/** World-style shimmer placeholder with the same shape as a live card. */
export function HomeCardSkeleton() {
  return (
    <div className="tp-skel-card" aria-hidden="true">
      <div className="flex items-center gap-3">
        <div className="tp-skel" style={{ width: 34, height: 34, borderRadius: 999 }} />
        <div className="tp-skel" style={{ width: "48%", height: 20 }} />
        <div className="tp-skel ml-auto" style={{ width: 70, height: 18 }} />
      </div>
      <div className="mt-6 flex justify-between gap-4">
        <div className="tp-skel" style={{ width: "38%", height: 34 }} />
        <div className="tp-skel" style={{ width: "38%", height: 34 }} />
      </div>
      <div className="tp-skel mt-5" style={{ height: 150, borderRadius: 18 }} />
      <div className="mt-5 grid grid-cols-2 gap-3">
        <div className="tp-skel" style={{ height: 56, borderRadius: 18 }} />
        <div className="tp-skel" style={{ height: 56, borderRadius: 18 }} />
      </div>
    </div>
  );
}

function dayTitle(name: string, startMs: number) {
  const stamp = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(startMs));
  return `${name} Up on ${stamp}?`;
}

function useEase(target: number | null) {
  const [shown, setShown] = useState(target);
  const shownRef = useRef(target);
  useEffect(() => {
    if (target == null) return;
    const from = shownRef.current ?? target;
    const start = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / 280);
      const eased = 1 - (1 - t) ** 3;
      const next = from + (target - from) * eased;
      shownRef.current = next;
      setShown(next);
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target]);
  return shown;
}

function AssetCard({
  asset,
  minutes,
  nowMs,
  large,
  yesNo,
}: {
  asset: UpDownAsset;
  minutes: number;
  nowMs: number;
  large: boolean;
  yesNo?: boolean;
}) {
  const info = ASSETS[asset];
  const start = windowStartFor(nowMs, minutes);
  const w = makeWindow(start, minutes);
  const copy = copyFor(useQuery(seriesCopyQueryOptions).data, asset);
  const live = useLivePrice(asset, true);
  const pw = usePriceWindow(asset, w, nowMs, true);
  const windowKey = `${asset}-${minutes}-${w.start}`;
  const spot = useSticky(pw.series.at(-1)?.price ?? live.price ?? null, windowKey);
  const beat = useLatched(
    pw.boundary ?? pw.series.find((p) => p.time >= w.start)?.price ?? null,
    live.price,
    windowKey,
  );
  const remainingSec = Math.max(0, (w.end - nowMs) / 1000);
  const odds = useSticky(spotShareOdds(spot, beat, minutes, remainingSec), windowKey);
  const easedUp = useEase(odds?.up ?? null);
  const ledger = usePaperLedger();
  const marketId = `reference-${asset}-${w.start}-${minutes}`;
  const vol = paperVolumeFor(marketId, ledger.trades) + activityVolume(marketId, minutes, remainingSec, spot, beat);
  const search = { d: minutes };
  const upCents = easedUp != null ? Math.round(easedUp) : null;
  const downCents = easedUp != null ? Math.round(Math.max(0, 100 - easedUp)) : null;
  const settlement = assetSettlementPolicy(asset, minutes);
  const title = yesNo ? dayTitle(info.name, w.start) : `${copy.title} - ${durationLabel(minutes)}`;

  useEffect(() => {
    if (beat != null) rememberPaperOpen(asset, minutes, w.start, beat);
  }, [asset, minutes, w.start, beat]);

  if (yesNo) {
    const yesOutcome = {
      id: `${marketId}-yes`,
      label: "Yes",
      probability: upCents ?? 50,
      probabilityKnown: upCents != null,
    };
    const noOutcome = {
      id: `${marketId}-no`,
      label: "No",
      probability: downCents ?? 50,
      probabilityKnown: downCents != null,
    };
    return (
      <article className="ud-home-card tp-card tp-market-card" aria-label={`${info.name} 24h Yes or No`}>
        <div className="tp-card-meta">
          <time dateTime={new Date(w.end).toISOString()}>
            Ends in {formatCountdown(w.end - nowMs)}
          </time>
        </div>
        <Link
          to="/up-down/$asset"
          params={{ asset: slugOf(asset) }}
          search={search}
          className="tp-card-title tp-card-hit"
        >
          <img
            src={cryptoLogoUrl(info.logo)}
            alt=""
            className="size-9 shrink-0 rounded-full"
          />
          <h3>{title}</h3>
        </Link>
        {large && <CoinGeckoChart asset={asset} window={w} summary dense />}
        <div className="tp-card-outcomes">
          <Link
            to="/up-down/$asset"
            params={{ asset: slugOf(asset) }}
            search={{ ...search, side: "up" }}
            className="tp-card-outcome ios-press"
          >
            <OutcomeRow outcome={yesOutcome} index={0} />
          </Link>
          <Link
            to="/up-down/$asset"
            params={{ asset: slugOf(asset) }}
            search={{ ...search, side: "down" }}
            className="tp-card-outcome ios-press"
          >
            <OutcomeRow outcome={noOutcome} index={1} />
          </Link>
        </div>
        <footer className="tp-card-footer">
          <span>Vol {formatLiq(vol)}</span>
          <span>{settlement.tier === "unavailable" ? "Charts only" : "Auto-settle 24h"}</span>
        </footer>
      </article>
    );
  }

  return (
    <article className="ud-home-card tp-card" aria-label={`${info.name} Up or Down`}>
      <div className="tp-crypto-heading">
        <img
          src={cryptoLogoUrl(info.logo)}
          alt={`${info.name} logo`}
          className="size-8 shrink-0 rounded-full"
        />
        <div className="tp-crypto-copy">
          <Link
            to="/up-down/$asset"
            params={{ asset: slugOf(asset) }}
            search={search}
            className="tp-crypto-title tp-card-hit"
          >
            <h3>{title}</h3>
          </Link>
        </div>
        <span
          className="ud-live tp-crypto-live"
          title="Time left in this window"
          aria-label={`Time left in this window: ${formatCountdown(w.end - nowMs)}`}
        >
          Ends in {formatCountdown(w.end - nowMs)}
        </span>
      </div>
      {large && <CoinGeckoChart asset={asset} window={w} summary dense />}

      <div className="tp-crypto-actions">
        <Link
          to="/up-down/$asset"
          params={{ asset: slugOf(asset) }}
          search={{ ...search, side: "up" }}
          className="ios-press flex min-h-14 items-center justify-center rounded-2xl text-base font-bold text-white ud-outcome-up"
        >
          Up {upCents != null ? `${upCents}¢` : "—"}
        </Link>
        <Link
          to="/up-down/$asset"
          params={{ asset: slugOf(asset) }}
          search={{ ...search, side: "down" }}
          className="ios-press flex min-h-14 items-center justify-center rounded-2xl text-base font-bold text-white ud-outcome-down"
        >
          Down {downCents != null ? `${downCents}¢` : "—"}
        </Link>
      </div>
      <div className="tp-crypto-footer">
        <span className="tp-live-mark">
          <span className="ud-dot" aria-hidden="true" /> {remainingSec <= 0 ? "Closed" : "Live"}
        </span>
        <span>Volume {formatLiq(vol)}</span>
      </div>
    </article>
  );
}

function windowEndLabel(endMs: number) {
  const text = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "UTC",
  }).format(new Date(endMs));
  return text.replace(",", " ·");
}

/** World-style Yes/No card for the rolling UTC day. Yes = finishes higher. */
function DayCard({ asset, nowMs }: { asset: UpDownAsset; nowMs: number }) {
  const info = ASSETS[asset];
  const minutes = DAY_DURATION;
  const start = windowStartFor(nowMs, minutes);
  const w = makeWindow(start, minutes);
  const live = useLivePrice(asset, true);
  const pw = usePriceWindow(asset, w, nowMs, true);
  const windowKey = `${asset}-${minutes}-${w.start}`;
  const spot = useSticky(pw.series.at(-1)?.price ?? live.price ?? null, windowKey);
  const beat = useLatched(
    pw.boundary ?? pw.series.find((p) => p.time >= w.start)?.price ?? null,
    live.price,
    windowKey,
  );
  const remainingSec = Math.max(0, (w.end - nowMs) / 1000);
  const odds = useSticky(spotShareOdds(spot, beat, minutes, remainingSec), windowKey);
  const ledger = usePaperLedger();
  const marketId = `reference-${asset}-${w.start}-${minutes}`;
  const vol = paperVolumeFor(marketId, ledger.trades) + activityVolume(marketId, minutes, remainingSec, spot, beat);
  const yes = odds?.up ?? 0;
  const no = odds?.down ?? 0;
  const known = Boolean(odds);

  useEffect(() => {
    if (beat != null) rememberPaperOpen(asset, minutes, w.start, beat);
  }, [asset, minutes, w.start, beat]);

  const row = (label: "Yes" | "No", probability: number, index: number, side: "up" | "down") => (
    <Link
      to="/up-down/$asset"
      params={{ asset: slugOf(asset) }}
      search={{ d: minutes, side }}
      className="tp-card-outcome ios-press"
      aria-label={`${info.short} ${label} ${known ? `${Math.round(probability)} percent` : ""}`}
    >
      <img
        src={cryptoLogoUrl(info.logo)}
        alt=""
        className="size-8 shrink-0 rounded-full"
      />
      <OutcomeRow
        outcome={{
          id: label.toLowerCase(),
          label,
          probability,
          probabilityKnown: known,
        }}
        index={index}
      />
    </Link>
  );

  return (
    <article className="ud-home-card tp-market-card tp-card" aria-label={`${info.name} 24 hour Yes or No`}>
      <div className="tp-card-meta">
        <span>
          {info.name} · 24h
        </span>
        <time dateTime={new Date(w.end).toISOString()}>{windowEndLabel(w.end)}</time>
      </div>
      <div className="tp-card-outcomes">
        {row("Yes", yes, 0, "up")}
        {row("No", no, 1, "down")}
      </div>
      <footer className="tp-card-footer">
        <span>Virtual USDC</span>
        <span>{formatLiq(vol)} Vol</span>
      </footer>
    </article>
  );
}

export function UpDownSection({
  snapshotTime,
  detailed = false,
  fixedMinutes,
  showDaily,
  initialMinutes,
}: {
  markets: Market[];
  snapshotTime: string;
  detailed?: boolean;
  fixedMinutes?: number;
  showDaily?: boolean;
  initialMinutes?: number | undefined;
}) {
  const dailyOn = showDaily ?? (detailed && fixedMinutes == null);
  const [chosenMinutes, setMinutes] = useState(initialMinutes ?? 5);
  const minutes = fixedMinutes ?? chosenMinutes;
  const nowMs = useNow(Date.parse(snapshotTime) || 0);
  if (!nowMs)
    return (
      <section className="mt-5" role="status" aria-label="Loading markets">
        <div className="mb-4 flex items-center justify-between">
          <div className="tp-skel" style={{ width: 190, height: 24 }} />
          <div className="tp-skel" style={{ width: 96, height: 40, borderRadius: 999 }} />
        </div>
        <div className="ud-home-grid grid gap-4 sm:grid-cols-2">
          {CARDS.slice(0, 2).map(({ asset }) => (
            <HomeCardSkeleton key={asset} />
          ))}
        </div>
      </section>
    );
  return (
    <section className={detailed ? "" : "mt-5"}>
      <PaperSettleRobot />
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold tracking-tight sm:text-[22px]">
          {fixedMinutes ? `Live · ${durationLabel(fixedMinutes)}` : "5m · 15m · 30m"}
        </h2>
      </div>
      {!fixedMinutes && (
        <div
          className="ud-home-durations tp-duration-segmented mb-3 flex max-w-full gap-1 overflow-x-auto rounded-full border border-border bg-card p-1"
          role="group"
          aria-label="Window length"
        >
          {DISPLAY_DURATIONS.map((d) => (
            <button
              key={d}
              type="button"
              aria-pressed={minutes === d}
              onClick={() => setMinutes(d)}
              className={`min-h-11 shrink-0 rounded-full px-4 text-sm font-semibold ${minutes === d ? "bg-[#e8edf3] text-[#0f161a]" : "text-muted-foreground"}`}
            >
              {durationLabel(d)}
            </button>
          ))}
        </div>
      )}
      <div className="ud-home-grid grid gap-4 sm:grid-cols-2">
        {CARDS.map(({ asset, large }) => (
          <AssetCard
            key={asset}
            asset={asset}
            minutes={minutes}
            nowMs={nowMs}
            large={large}
          />
        ))}
      </div>
      {dailyOn ? (
        <>
          <div className="mb-3 mt-8 flex items-center justify-between gap-3">
            <h2 className="text-lg font-semibold tracking-tight sm:text-[22px]">Daily · 24h</h2>
          </div>
          <div className="ud-home-grid grid gap-4 sm:grid-cols-2">
            {CARDS.map(({ asset }) => (
              <AssetCard
                key={`day-${asset}`}
                asset={asset}
                minutes={DAY_DURATION}
                nowMs={nowMs}
                large={false}
                yesNo
              />
            ))}
          </div>
        </>
      ) : null}
    </section>
  );
}

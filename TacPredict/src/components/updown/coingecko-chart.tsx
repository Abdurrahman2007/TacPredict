import { useEffect, useRef, useState } from "react";
import { chartView } from "@/lib/updown/chart-window.mjs";
import { usePriceWindow } from "@/lib/updown/use-price-window";
import {
  ASSETS,
  deltaInfo,
  formatUsd,
  type PricePoint,
  type UpDownAsset,
  type Win,
} from "@/lib/updown/window.mjs";
import { UpDownChart } from "./updown-chart";

/** Eases the printed price toward the latest tick so it rises and falls instead of jumping. */
function useSmoothPrice(target: number | null) {
  const [shown, setShown] = useState<number | null>(target);
  const shownRef = useRef<number | null>(target);
  useEffect(() => {
    if (target == null) return;
    const from = shownRef.current;
    if (from == null) {
      shownRef.current = target;
      setShown(target);
      return;
    }
    const start = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / 480);
      const eased = 1 - (1 - t) * (1 - t) * (1 - t);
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

/** Real source observations and live ticks. Chart data never changes locked settlement evidence. */
export function CoinGeckoChart({
  asset,
  window: selected,
  summary = false,
  evidence,
  chartType = "line",
  dense = true,
}: {
  asset: UpDownAsset;
  window: Win;
  summary?: boolean;
  dense?: boolean;
  chartType?: "line" | "candles";
  evidence?: { points: PricePoint[]; beat: number | null; source: string } | undefined;
}) {
  const feed = usePriceWindow(asset, selected, Date.now(), dense && !evidence);
  const { snapshot, history, pending } = feed;
  const { series, range } = evidence ? chartView(evidence.points, selected, Date.now()) : feed;
  const boundary = evidence ? evidence.beat : feed.boundary;
  const first = series[0];
  const last = series.at(-1);
  const reference = boundary ?? first?.price ?? null;
  const delta = deltaInfo(last?.price, reference);
  const smoothNow = useSmoothPrice(last?.price ?? null);
  return (
    <section className="cg-chart" aria-label={`${ASSETS[asset].name} price chart`}>
      {summary && (
        <dl className="tp-price-summary">
          <div>
            <dt title="Observed reference price; settlement follows the market rules">
              {boundary !== null ? "Beat:" : "Start:"}
            </dt>
            <dd>
              {reference !== null ? (
                formatUsd(reference, asset)
              ) : pending ? (
                <span className="tp-skel inline-block" style={{ width: 120, height: 26 }} />
              ) : (
                "—"
              )}
            </dd>
          </div>
          <div>
            <dt className="tp-current">Now:</dt>
            <dd className="tp-current">
              {smoothNow != null ? (
                formatUsd(smoothNow, asset)
              ) : pending ? (
                <span className="tp-skel inline-block" style={{ width: 120, height: 26 }} />
              ) : (
                "—"
              )}
              {delta && series.length > 1 && (
                <span className={delta.direction === "down" ? "ud-down" : "ud-up"}>
                  {delta.direction === "down" ? "↘" : "↗"}{" "}
                  {Math.abs(delta.abs).toLocaleString("en-US", {
                    style: "currency",
                    currency: "USD",
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </span>
              )}
            </dd>
          </div>
        </dl>
      )}
      {series.length ? (
        <UpDownChart
          w={range}
          series={series}
          compact={summary}
          chartType={chartType}
          beat={boundary}
          asset={asset}
          live={Date.now() >= selected.start && Date.now() < selected.end}
          interactive
          ohlc={feed.candles}
          source={evidence?.source ?? feed.source}
          window={selected}
        />
      ) : pending ? (
        <div
          className="tp-skel"
          role="status"
          aria-label="Loading chart"
          style={{ height: summary ? 150 : 220, borderRadius: 18, marginTop: 12 }}
        />
      ) : (
        <div className="ud-chart ud-chart-empty" role="status">
          <span>Price feed paused</span>
        </div>
      )}
      {series.length < 2 && !history.isPending && (
        <button
          type="button"
          className="cg-chart-retry"
          onClick={() => {
            void history.refetch();
            void snapshot.refetch();
          }}
        >
          Retry
        </button>
      )}
      {snapshot.data?.stale && !feed.candles?.length && evidence?.source !== "Coinbase" && (
        <span className="block text-right text-[10px] text-amber-300" role="status">
          Delayed prices
        </span>
      )}
    </section>
  );
}

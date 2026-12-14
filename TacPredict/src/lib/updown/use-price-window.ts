import { useEffect, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { cryptoHistoryQueryOptions, cryptoMarketQueryOptions } from "@/lib/market-data.functions";
import {
  boundaryObservation,
  chartWindow,
  referenceChartView,
  referenceObservation,
  mergeObservedCandles,
} from "./chart-window.mjs";
import { useLivePrice } from "./live-prices";
import { referenceWindowQueryOptions } from "./spot.functions";
import { priceToBeat, seriesForWindow, thin, type UpDownAsset, type Win } from "./window.mjs";

/** Source-coherent real chart observations; never replace a pool's reported settlement prices. */
export function usePriceWindow(asset: UpDownAsset, selected: Win, now = Date.now(), dense = true) {
  const snapshot = useQuery(cryptoMarketQueryOptions);
  const history = useQuery(cryptoHistoryQueryOptions(asset));
  const lookback =
    selected.minutes >= 1440
      ? 180
      : Math.min(
          18000,
          Math.max(
            120,
            selected.minutes,
            Math.ceil(Math.max(0, now - selected.start) / 3600000) * 60 + 60,
          ),
        );
  const spot = useQuery({
    ...referenceWindowQueryOptions(asset, lookback),
    enabled: dense && now > 0,
  });
  const live = useLivePrice(asset, dense);
  // When a new window opens, fetch its opening candle right away instead of waiting for the
  // 20-second poll; otherwise the price to beat (and share odds) are missing for a while.
  const refetchSpot = spot.refetch;
  useEffect(() => {
    if (!dense || !(now > 0) || now < selected.start) return;
    const id = window.setTimeout(() => void refetchSpot(), 2500);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected.start, dense]);
  const view = useMemo(() => {
    const useSpot = dense && Boolean(spot.data?.candles.length);
    const points = useSpot
      ? seriesForWindow({
          candles: spot.data?.candles,
          trades: spot.data?.trades,
          ticks: live.ticks,
          w: { start: now - lookback * 60000, end: Math.min(now, selected.end), minutes: lookback },
          nowMs: now,
          gran: (spot.data?.granularity ?? 60) * 1000,
        })
      : [...(history.data ?? []), ...(snapshot.data?.histories[asset] ?? [])];
    const shown = referenceChartView(points, selected, now);
    return {
      ...shown,
      series: thin(shown.series, 600),
      boundary: useSpot
        ? priceToBeat(spot.data?.candles, selected.start, (spot.data?.granularity ?? 60) * 1000)
        : referenceObservation(points, selected.start, now),
      endPrice: boundaryObservation(points, selected.end, now),
      candles: useSpot
        ? mergeObservedCandles(
            spot.data?.candles ?? [],
            live.ticks,
            (spot.data?.granularity ?? 60) * 1000,
            spot.data?.fetchedAt ?? now,
            now,
          ).filter((c) => c.time >= shown.range.start && c.time <= Math.min(now, selected.end))
        : undefined,
      source: useSpot ? "Coinbase USD observations" : "Sampled USD reference observations",
      hasWindowData: chartWindow(points, selected.start, Math.min(now, selected.end)).length > 0,
    };
  }, [dense, spot.data, live.ticks, lookback, history.data, snapshot.data, asset, selected, now]);
  return {
    ...view,
    snapshot,
    history,
    spot,
    pending: dense ? spot.isPending && snapshot.isPending : snapshot.isPending || history.isPending,
  };
}

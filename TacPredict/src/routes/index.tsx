import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { UpDownSection } from "@/components/up-down-section";
import { nativeMarketFeedQueryOptions } from "@/lib/protocol/market-feed.functions";
import { HOME_MINUTES } from "@/lib/updown/window.mjs";
import homeCss from "@/styles/home-reference.css?url";
import updownCss from "@/styles/updown.css?url";

export const Route = createFileRoute("/")({
  head: () => ({
    links: [
      { rel: "stylesheet", href: homeCss },
      { rel: "stylesheet", href: updownCss },
    ],
    meta: [
      { title: "TacPredict — Crypto Prediction Markets" },
      {
        name: "description",
        content: "Predict BTC, ETH, SOL, and BNB Up/Down with Virtual USDC on Base.",
      },
      { property: "og:title", content: "TacPredict Crypto Market" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  loader: async ({ context }) => {
    await context.queryClient.ensureQueryData(nativeMarketFeedQueryOptions);
    return { loadedAt: Date.now() };
  },
  errorComponent: ({ error }) => (
    <div role="alert" className="py-16 text-center">
      <h1 className="page-title">Markets unavailable</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        {error instanceof Error ? error.message : "Please try again."}
      </p>
    </div>
  ),
  component: HomePage,
});

function HomePage() {
  const { data: nativeFeed } = useSuspenseQuery(nativeMarketFeedQueryOptions);
  return (
    <div className="home-reference">
      <div className="home-crypto-chart">
        <UpDownSection
          detailed
          fixedMinutes={HOME_MINUTES}
          showDaily
          markets={nativeFeed.markets}
          snapshotTime={nativeFeed.updatedAt}
        />
      </div>
    </div>
  );
}

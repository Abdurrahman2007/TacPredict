import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/perp")({
  head: () => ({ meta: [{ title: "Perpetual — TacPredict" }] }),
  component: PerpPage,
});

function PerpPage() {
  return (
    <main className="perp-soon">
      <p className="perp-kicker">Perpetual</p>
      <h1>Coming soon</h1>
      <p className="perp-copy">
        Perpetual markets are not live yet. This section will open here when they are ready.
      </p>
      <div className="perp-card" aria-hidden="true">
        <span>BTC-PERP</span>
        <span>ETH-PERP</span>
        <span>SOL-PERP</span>
      </div>
    </main>
  );
}

import { useOverviewPrivacy } from "@/lib/accounts/privacy";
import { useMemo, useState } from "react";
import { Link, createFileRoute } from "@tanstack/react-router";
import { Copy, Eye, EyeOff } from "lucide-react";
import { useWalletAccess } from "@/hooks/use-wallet-access";
import { useBaseWallet } from "@/lib/onchain/use-base-wallet";
import { usePaperLedger, type PaperPosition } from "@/lib/paper/ledger";
import { useTacBalance } from "@/lib/tac-set/use-tac-balance";
import { useOpenTacPositions } from "@/lib/tac-set/book";
import { useChainFills } from "@/lib/tac-set/fills";
import "@/styles/portfolio-v2.css";

export const Route = createFileRoute("/profile")({
  head: () => ({
    meta: [{ title: "Portfolio — TacPredict" }],
  }),
  component: PortfolioPage,
});

function money(n: number, hidden: boolean) {
  if (hidden) return "••••";
  return `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function signedMoney(n: number, hidden: boolean) {
  if (hidden) return "••••";
  const sign = n > 0 ? "+" : n < 0 ? "−" : "";
  return `${sign}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function sellCents(avgCost: number) {
  return Math.max(1, Math.min(99, Math.round(avgCost * 100)));
}

function PortfolioPage() {
  const wallet = useBaseWallet();
  const access = useWalletAccess("/profile");
  const ledger = usePaperLedger();
  const chain = useOpenTacPositions(wallet.address);
  const fills = useChainFills();
  const tac = useTacBalance(wallet.address);
  const [hidden, setHidden] = useOverviewPrivacy();
  const [tab, setTab] = useState<"positions" | "history">("positions");
  const [confirm, setConfirm] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const disconnected = !wallet.address;
  const showConnect = !wallet.address && !wallet.restoring;

  const positionValue = useMemo(() => {
    const chainValue = (chain.data ?? []).reduce((sum, row) => sum + row.cost, 0);
    if (chainValue > 0) return chainValue;
    return ledger.positions.reduce((sum: number, p: PaperPosition) => sum + p.shares * p.avgCost, 0);
  }, [chain.data, ledger.positions]);
  const available = disconnected ? 0 : tac.usd;
  const openRows = chain.data ?? [];
  const openCount = disconnected ? 0 : openRows.length || ledger.positions.length;
  const volume = disconnected
    ? 0
    : fills.reduce((sum, fill) => sum + (fill.kind === "buy" ? fill.usdc : 0), 0) ||
      ledger.trades.reduce((sum, t) => sum + (t.kind === "buy" ? t.usdc : 0), 0);

  async function copyAddress() {
    if (!wallet.address) {
      void access.run();
      return;
    }
    try {
      await navigator.clipboard.writeText(wallet.address);
      setNotice("Copied");
      window.setTimeout(() => setNotice(""), 1200);
    } catch {
      setNotice("Copy unavailable");
    }
  }

  function sell(id: string) {
    const position = ledger.positions.find((p) => p.id === id);
    if (!position) return;
    if (confirm !== id) {
      setConfirm(id);
      window.setTimeout(() => setConfirm((c) => (c === id ? null : c)), 3000);
      return;
    }
    setConfirm(null);
    const res = ledger.sell(id, sellCents(position.avgCost));
    setNotice(res.ok ? `Sold · ${signedMoney(res.pnl, false)}` : res.message);
    window.setTimeout(() => setNotice(""), 2200);
  }

  return (
    <main className="pf pf-pro">
      <header className="pf-pro-top">
        <h1 className="pf-pro-title">Portfolio</h1>
        <button
          type="button"
          className="pf-pro-icon"
          onClick={() => setHidden(!hidden)}
          aria-label={hidden ? "Show balances" : "Hide balances"}
          aria-pressed={hidden}
        >
          {hidden ? <EyeOff size={18} /> : <Eye size={18} />}
        </button>
      </header>

      <section className="pf-pro-hero" aria-label="Balance">
        <p className="pf-pro-label">Balance</p>
        <h2 className="pf-pro-equity">{money(available, hidden)}</h2>
        <button type="button" className="pf-pro-addr" onClick={() => void copyAddress()}>
          {disconnected
            ? wallet.restoring
              ? "Connecting…"
              : "Not connected"
            : `${wallet.address!.slice(0, 6)}…${wallet.address!.slice(-4)}`}
          {!disconnected ? <Copy size={12} aria-hidden /> : null}
        </button>
      </section>

      <section className="pf-pro-metrics" aria-label="Portfolio summary">
        <div>
          <span>Available</span>
          <strong>{money(available, hidden)}</strong>
        </div>
        <div>
          <span>Positions</span>
          <strong>{money(disconnected ? 0 : positionValue, hidden)}</strong>
        </div>
        <div>
          <span>Volume</span>
          <strong>{money(volume, hidden)}</strong>
        </div>
      </section>

      <div className="pf-pro-cta">
        {showConnect ? (
          <button type="button" className="pf-pro-btn primary" onClick={() => void access.run()}>
            Connect wallet
          </button>
        ) : disconnected ? (
          <button type="button" className="pf-pro-btn primary" disabled>
            Connecting…
          </button>
        ) : (
          <Link to="/" className="pf-pro-btn primary">
            Trade
          </Link>
        )}
      </div>

      <section className="pf-pro-book" aria-label="Holdings">
        <div className="pf-pro-tabs" role="tablist">
          {(["positions", "history"] as const).map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              className={tab === t ? "on" : undefined}
              onClick={() => setTab(t)}
            >
              {t === "positions" ? `Positions${openCount ? ` · ${openCount}` : ""}` : "History"}
            </button>
          ))}
        </div>

        {tab === "positions" ? (
          openCount === 0 ? (
            <div className="pf-pro-empty">
              <b>No open positions</b>
              <Link to="/">Trade a live market</Link>
            </div>
          ) : openRows.length > 0 ? (
            <ul className="pf-pro-list">
              {openRows.map((p) => (
                <li key={`${p.key}-${p.side}`}>
                  <div className="pf-pro-row-main">
                    <span className="pf-pro-side" data-side={p.side}>
                      {p.side}
                    </span>
                    <div>
                      <strong>{p.title}</strong>
                      <small>
                        {p.shares.toFixed(2)} sh · {p.shares > 0 ? ((p.cost / p.shares) * 100).toFixed(0) : "0"}¢
                      </small>
                    </div>
                  </div>
                  <div className="pf-pro-row-val">
                    <b>{money(p.cost, hidden)}</b>
                    <small>On Base</small>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <ul className="pf-pro-list">
              {ledger.positions.map((p) => {
                const cost = p.shares * p.avgCost;
                return (
                  <li key={p.id}>
                    <div className="pf-pro-row-main">
                      <span className="pf-pro-side" data-side={p.side}>
                        {p.side}
                      </span>
                      <div>
                        <strong>{p.title}</strong>
                        <small>
                          {p.shares.toFixed(2)} sh · {(p.avgCost * 100).toFixed(0)}¢
                        </small>
                      </div>
                    </div>
                    <div className="pf-pro-row-val">
                      <b>{money(cost, hidden)}</b>
                      <button
                        type="button"
                        className="pf-pro-sell"
                        data-confirm={confirm === p.id || undefined}
                        onClick={() => sell(p.id)}
                      >
                        {confirm === p.id ? "Confirm" : `Sell ${sellCents(p.avgCost)}¢`}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )
        ) : (fills.length === 0 && ledger.trades.length === 0) || disconnected ? (
          <div className="pf-pro-empty">
            <b>No fills yet</b>
          </div>
        ) : fills.length > 0 ? (
          <ul className="pf-pro-list">
            {fills.slice(0, 40).map((t) => (
              <li key={t.id}>
                <div className="pf-pro-row-main">
                  <span className="pf-pro-side" data-side={t.side} data-kind={t.kind}>
                    {t.kind === "buy" ? "Buy" : "Sell"}
                  </span>
                  <div>
                    <strong>{t.title}</strong>
                    <small>
                      {t.side} · {t.shares.toFixed(2)} @ {t.priceCents.toFixed(0)}¢
                    </small>
                  </div>
                </div>
                <div className="pf-pro-row-val">
                  <b>{money(t.usdc, hidden)}</b>
                  <small>On Base</small>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <ul className="pf-pro-list">
            {ledger.trades.slice(0, 40).map((t) => (
              <li key={t.id}>
                <div className="pf-pro-row-main">
                  <span className="pf-pro-side" data-side={t.side} data-kind={t.kind}>
                    {t.kind === "buy" ? "Buy" : "Sell"}
                  </span>
                  <div>
                    <strong>{t.title}</strong>
                    <small>
                      {t.side} · {t.shares.toFixed(2)} @ {t.priceCents.toFixed(0)}¢
                    </small>
                  </div>
                </div>
                <div className="pf-pro-row-val">
                  <b>{money(t.usdc, hidden)}</b>
                  {t.realizedPnl != null ? (
                    <small className={t.realizedPnl >= 0 ? "up" : "down"}>
                      {signedMoney(t.realizedPnl, hidden)}
                    </small>
                  ) : (
                    <small>&nbsp;</small>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {notice ? (
        <p className="pf-pro-toast" role="status">
          {notice}
        </p>
      ) : null}
    </main>
  );
}

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { pushFill } from "@/lib/tac-set/fills";
import type { Market } from "@/domain/markets/types";
import { useLoginDialog } from "@/components/login-dialog";
import { usePaperLedger } from "@/lib/paper/ledger";
import { executeTacBuy, executeTacSell } from "@/lib/tac-set/actions";
import { useTacBalance } from "@/lib/tac-set/use-tac-balance";
import { requestWalletProvider } from "@/lib/onchain/pick-provider";
import { useOnchainWindow, useOptionalWallet } from "@/lib/virtual-set/use-onchain";

/** Short button text for a window that cannot take a trade yet (reason comes from the server). */
function waitLabel(reason: string | null, loading: boolean, canRetry: boolean) {
  if (loading) return "Loading…";
  if (reason === "idle") return "Tap to open market";
  if (reason === "not_open") return "Opens soon";
  if (reason === "closing" || reason === "ended") return "Closed";
  // Retry can revive a failed create/stock while the window still has time left.
  if (canRetry && (reason === "market_failed" || reason === "not_ready" || reason === "not_created" || reason === "no_market" || reason === "preparing" || !reason))
    return "Tap to retry setup";
  if (reason === "market_failed") return "Unavailable";
  if (reason === "not_ready") return "Stocking market…";
  if (reason === "not_created" || reason === "no_market" || reason === "preparing")
    return "Preparing market…";
  return "Preparing market…";
}

function money(n: number) {
  const sign = n > 0 ? "+" : n < 0 ? "−" : "";
  return `${sign}$${Math.abs(n).toFixed(2)}`;
}

/** World-style paper trade sheet — Buy/Sell · Up/Down ¢ · amount · To win / PnL. */
export function PaperAmountCard({
  market,
  selected,
  onSelect,
  tradingAllowed = true,
  settlementNote,
}: {
  market: Market;
  selected?: string | undefined;
  onSelect: (id: string) => void;
  /** False when asset/window is unavailable for paper trading. */
  tradingAllowed?: boolean;
  settlementNote?: string;
}) {
  const wallet = useOptionalWallet();
  const tacBal = useTacBalance(wallet?.address ?? null);
  const openLogin = useLoginDialog();
  const onchain = useOnchainWindow(market.id);
  // On-chain mode only for 5m/15m. A 24h Yes/No window stays on the paper ledger (gas-free, labelled paper).
  const chainMode = onchain.enabled && onchain.supported;
  const ledger = usePaperLedger({ paperOnly: !chainMode });
  const spendable = wallet?.address ? tacBal.usd : ledger.balance;
  const chainBlocked = false;
  const needsWallet = chainMode && onchain.supported && !wallet?.address;
  const waiting = chainMode && onchain.supported && !onchain.ready;
  const windowLoading = chainMode && onchain.supported && Boolean(onchain.loading);
  const [busy, setBusy] = useState(false);
  const [prepStuck, setPrepStuck] = useState(false);
  const id = useId();
  const [mode, setMode] = useState<"buy" | "sell">("buy");
  const [amount, setAmount] = useState("");
  const [notice, setNotice] = useState("");
  const [steps, setSteps] = useState<{ label: string; state: "wait" | "active" | "done" }[]>([]);
  const [popup, setPopup] = useState("");
  const [popupHref, setPopupHref] = useState("");
  const queryClient = useQueryClient();
  const tradeLock = useRef(false);

  // After a few seconds of preparing, let the user tap to nudge setup instead of a dead button.
  useEffect(() => {
    if (!waiting) {
      setPrepStuck(false);
      return;
    }
    const timer = window.setTimeout(() => setPrepStuck(true), 6_000);
    return () => window.clearTimeout(timer);
  }, [waiting, market.id]);

  // Nothing is prepared just because the sheet is open: a market is only opened when the user taps Buy.
  const outcome = market.outcomes.find((o) => o.id === selected) ?? market.outcomes[0];
  const priceCents = outcome && outcome.probabilityKnown !== false ? outcome.probability : null;
  const expired =
    Boolean(market.endsAt) && Number.isFinite(Date.parse(market.endsAt!))
      ? Date.now() >= Date.parse(market.endsAt!)
      : false;
  const usdc = Number(amount);
  // Preview follows the typed amount and the live share price only — no example amount.
  const shares = priceCents && usdc > 0 ? usdc / (priceCents / 100) : 0;
  const toWin = shares > 0 ? shares : 0;
  const profit = shares > 0 ? toWin - usdc : 0;
  const profitPct = shares > 0 && usdc > 0 ? (profit / usdc) * 100 : 0;
  const openHere = useMemo(
    () => ledger.positions.filter((p) => p.marketId === market.id),
    [ledger.positions, market.id],
  );
  const sideOnOutcome = (label: string) => (/^(up|yes)$/i.test(label) ? "Up" : "Down");

  function liveCentsFor(side: "Up" | "Down") {
    return (
      market.outcomes.find((o) => (side === "Up" ? /^up$/i.test(o.label) : /^down$/i.test(o.label)))
        ?.probability ?? null
    );
  }

  async function signerOrNotice() {
    if (!wallet?.address) {
      openLogin();
      return null;
    }
    const signer = await requestWalletProvider(wallet.provider, wallet.wallets);
    if (!signer) {
      openLogin();
      setNotice("Open your wallet to sign");
      return null;
    }
    if (signer !== wallet.provider) {
      wallet.adopt({ address: wallet.address, chainId: wallet.chainId, provider: signer });
    }
    return signer;
  }

  async function submitChainBuy(side: "Up" | "Down") {
    const signer = await signerOrNotice();
    if (!signer || !wallet?.address) return;
    setBusy(true);
    setNotice("");
    setPopupHref("");
    setSteps([]);
    setPopup("Confirm in your wallet");
    const res = await executeTacBuy({
      provider: signer,
      address: wallet.address,
      chainId: wallet.chainId,
      switchToBase: wallet.switchToBase,
      key: market.id,
      side,
      amount: usdc.toFixed(2),
      onSteps: setSteps,
      onStatus: (text) => {
        setNotice(text);
        setPopup(text);
      },
    });
    if (res.ok) {
      pushFill({
        id: res.hash || `${market.id}-${Date.now()}`,
        marketId: market.id,
        title: market.title,
        side,
        kind: "buy",
        usdc: res.usdc,
        shares: priceCents ? res.usdc / (priceCents / 100) : res.usdc,
        priceCents: priceCents ?? 50,
        at: new Date().toISOString(),
        ...(res.hash ? { hash: res.hash } : {}),
      });
      void queryClient.invalidateQueries({ queryKey: ["tac-market"] });
      void queryClient.invalidateQueries({ queryKey: ["tac-open"] });
      setSteps((current) => current.map((step) => ({ ...step, state: "done" })));
      setPopup(`Bought $${res.usdc.toFixed(2)} ${side}`);
      setPopupHref(res.hash && res.hash.length > 10 ? `https://basescan.org/tx/${res.hash}` : "");
      setAmount("");
      setMode("sell");
    } else {
      setSteps((current) => current.map((step) => ({ ...step, state: step.state === "done" ? "done" : "wait" })));
      setPopup(res.message);
    }
    setBusy(false);
  }

  async function submitChainSell(side: "Up" | "Down") {
    const signer = await signerOrNotice();
    if (!signer || !wallet?.address) return;
    setBusy(true);
    setNotice("");
    setPopupHref("");
    setPopup("Confirm the transaction in your wallet");
    const res = await executeTacSell({
      provider: signer,
      address: wallet.address,
      chainId: wallet.chainId,
      switchToBase: wallet.switchToBase,
      key: market.id,
      side,
      onStatus: (text) => {
        setNotice(text);
        setPopup(text);
      },
    });
    if (res.ok) {
      setPopup(`Sold $${res.usdc.toFixed(2)} ${side}`);
      setPopupHref(`https://basescan.org/tx/${res.hash}`);
    } else {
      setPopup(res.message);
    }
    setBusy(false);
  }

  function buyOnLedger(side: "Up" | "Down") {
    const res = ledger.buy({
      marketId: market.id,
      title: market.title,
      side,
      usdc,
      priceCents: priceCents ?? 0,
    });
    if (res.ok) {
      setPopup(`Bought ${shares.toFixed(2)} ${side} · to win $${toWin.toFixed(2)}`);
      setAmount("");
      setMode("sell");
    } else {
      setNotice(res.message);
    }
  }

  async function submitBuy() {
    if (tradeLock.current) return;
    if (!tradingAllowed) {
      setNotice(settlementNote ?? "Trading unavailable for this market");
      return;
    }
    if (!outcome || priceCents == null || !(usdc > 0)) {
      setNotice("Pick a side and amount");
      return;
    }
    if (!wallet?.address) {
      openLogin();
      return;
    }
    tradeLock.current = true;
    try {
      await submitChainBuy(sideOnOutcome(outcome.label));
    } finally {
      tradeLock.current = false;
    }
  }

  async function submitSell(positionId: string, _liveCents: number) {
    if (tradeLock.current) return;
    if (!tradingAllowed) {
      setNotice(settlementNote ?? "Trading unavailable for this market");
      return;
    }
    if (!wallet?.address) {
      openLogin();
      return;
    }
    tradeLock.current = true;
    try {
      const position = ledger.positions.find((p) => p.id === positionId);
      await submitChainSell(position?.side ?? "Up");
    } finally {
      tradeLock.current = false;
    }
  }

  return (
    <section className="pd-order" aria-label="Virtual USDC trade">
      {popup ? (
        <div className="fixed inset-0 z-[70] grid place-items-center bg-black/75 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-sm rounded-3xl bg-[#111] p-6 text-white shadow-2xl">
            {steps.length > 0 ? (
              <ol className="space-y-3">
                {steps.map((step) => (
                  <li key={step.label} className="flex items-center gap-3 text-[15px]">
                    <span
                      className={`grid size-6 place-items-center rounded-full text-xs ${
                        step.state === "done"
                          ? "bg-emerald-400 text-black"
                          : step.state === "active"
                            ? "border-2 border-white/80 border-t-transparent animate-spin"
                            : "border border-white/25"
                      }`}
                      aria-hidden
                    >
                      {step.state === "done" ? "✓" : ""}
                    </span>
                    <span className={step.state === "wait" ? "text-white/45" : "text-white"}>{step.label}</span>
                  </li>
                ))}
              </ol>
            ) : (
              <span className="mx-auto mb-3 block size-7 animate-spin rounded-full border-2 border-white/80 border-t-transparent" />
            )}
            <p className="mt-4 text-lg font-semibold">{popup}</p>
            {popupHref ? (
              <a className="mt-3 block text-sm text-white/70 underline" href={popupHref} target="_blank" rel="noreferrer">
                View transaction
              </a>
            ) : null}
            {steps.some((step) => step.state === "active") ? null : (
              <button type="button" className="mt-5 h-11 w-full rounded-full bg-white font-semibold text-black" onClick={() => { setPopup(""); setPopupHref(""); setSteps([]); }}>
                OK
              </button>
            )}
          </div>
        </div>
      ) : null}
      <div className="pd-order-controls">
        <div className="pd-mode" aria-label="Order direction">
          {(["buy", "sell"] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={mode === m}
              onClick={() => {
                setMode(m);
                setAmount("");
                setNotice("");
              }}
            >
              {m === "buy" ? "Buy" : "Sell"}
            </button>
          ))}
        </div>
        <div className="pd-order-outcomes">
          {market.outcomes.map((o) => (
            <button
              type="button"
              key={o.id}
              data-tone={
                /^(yes|up)$/i.test(o.label)
                  ? "positive"
                  : /^(no|down)$/i.test(o.label)
                    ? "negative"
                    : "neutral"
              }
              title="Share price in Virtual USDC cents"
              aria-pressed={selected === o.id || (!selected && o.id === outcome?.id)}
              onClick={() => onSelect(o.id)}
            >
              {o.label}{" "}
              <span>{o.probabilityKnown === false ? "—" : `${o.probability.toFixed(0)}¢`}</span>
            </button>
          ))}
        </div>
      </div>

      {mode === "buy" ? (
        <>
          <div className="pd-amount-panel">
            <div className="pd-balance">
              <span>${spendable.toFixed(2)}</span>
              <small>
                {wallet?.address ? "Virtual USDC · on Base" : "Virtual USDC · connect a wallet"}
              </small>
            </div>
            <label htmlFor={id} className="pd-amount-input">
              <span>$</span>
              <input
                id={id}
                type="text"
                inputMode="decimal"
                autoComplete="off"
                aria-label="Buy amount in Virtual USDC"
                value={amount}
                placeholder="0"
                disabled={!tradingAllowed || expired || chainBlocked || busy}
                style={{ width: `${Math.max(1, Math.min(12, amount.length || 1))}ch` }}
                onChange={(e) => {
                  if (/^\d{0,10}(\.\d{0,2})?$/.test(e.target.value)) setAmount(e.target.value);
                }}
              />
            </label>
            <div className="pd-presets">
              {[1, 5, 10, 50].map((n) => (
                <button
                  type="button"
                  key={n}
                  disabled={!tradingAllowed || expired || chainBlocked || busy}
                  onClick={() => {
                    const next = Math.round(((Number(amount) || 0) + n) * 100) / 100;
                    setAmount(String(next));
                  }}
                >
                  +${n}
                </button>
              ))}
              <button
                type="button"
                disabled={!tradingAllowed || expired || chainBlocked || busy || !(spendable > 0)}
                onClick={() => setAmount(String(Math.floor(spendable * 100) / 100))}
              >
                Max
              </button>
            </div>
          </div>
          <dl className="tp-paper-pnl tp-paper-pnl-v2 tp-pnl-only" aria-label="Profit if this side wins" aria-live="polite">
            <div>
              <dt>PnL if win</dt>
              <dd className={shares > 0 ? "tp-pnl-pos" : undefined}>
                {shares > 0 ? (
                  <>
                    {money(profit)} <small>+{profitPct.toFixed(0)}%</small>
                  </>
                ) : (
                  "—"
                )}
              </dd>
            </div>
          </dl>
          <button
            type="button"
            className="pd-submit"
            disabled={
              busy ||
              !tradingAllowed ||
              chainBlocked ||
              expired ||
              (needsWallet
                ? false
                : waiting
                  ? false
                  : !(usdc > 0) ||
                    usdc > spendable ||
                    priceCents == null ||
                    priceCents <= 0)
            }
            onClick={() => void submitBuy()}
          >
            {busy
              ? notice.startsWith("Setting up")
                ? "Setting up…"
                : "Confirm in wallet…"
              : !tradingAllowed
                ? "Unavailable"
                : chainBlocked
                  ? "Coming soon"
                  : expired
                ? "Expired"
                : needsWallet
                        ? "Connect wallet"
                        : usdc > spendable
                          ? "Insufficient balance"
                          : outcome
                            ? `Buy ${outcome.label}${usdc > 0 ? ` · $${usdc.toFixed(2)}` : ""}`
                            : "Trade"}
          </button>
          <p className="pd-order-note">
            {chainMode && waiting
              ? onchain.reason === "market_failed"
                ? "This window could not open on Base — wait for the next 5 or 15 min window, or tap retry."
                : onchain.reason === "not_open"
                  ? "Window opens at the start time — Buy unlocks automatically."
                  : onchain.reason === "idle"
                    ? "This window has no market yet. Tap once to open it on Base — nothing is created in the background."
                    : prepStuck
                      ? "Still setting up — tap the button to retry. Wallet confirm opens once the market is ready."
                      : "Setting up this window on Base — Buy unlocks when inventory is ready."
              : chainMode
                ? "On-chain Base trade · needs a little real ETH for gas · Virtual USDC only — no withdraw."
                : (settlementNote ??
                  "Share prices track live spot vs open. Virtual USDC only — no withdraw.")}
          </p>
        </>
      ) : (
        <div className="pd-amount-panel">
          <div className="pd-balance">
            <span>${spendable.toFixed(2)}</span>
            <small>vUSDC on Base</small>
          </div>
          <div className="pd-amount-panel" style={{ display: "grid", gap: 8 }}>
            <button type="button" className="pd-submit" disabled={busy} onClick={() => void submitChainSell("Up")}>
              Sell Up
            </button>
            <button type="button" className="pd-submit" disabled={busy} onClick={() => void submitChainSell("Down")}>
              Sell Down
            </button>
          </div>
          {openHere.length === 0 ? null : (
            <ul className="tp-paper-pos">
              {openHere.map((p) => {
                const live = liveCentsFor(p.side);
                const mark = live != null ? p.shares * (live / 100) : null;
                const cost = p.shares * p.avgCost;
                const uPnL = mark != null ? mark - cost : null;
                return (
                  <li key={p.id}>
                    <span>
                      <strong>
                        {p.side} · {p.shares.toFixed(2)}
                      </strong>
                      <small>
                        avg {(p.avgCost * 100).toFixed(0)}¢
                        {live != null ? ` · now ${Math.round(live)}¢` : ""}
                        {uPnL != null ? (
                          <>
                            {" · "}
                            <span className={uPnL >= 0 ? "tp-pnl-pos" : "tp-pnl-neg"}>
                              PnL {money(uPnL)}
                            </span>
                          </>
                        ) : null}
                      </small>
                    </span>
                    <button
                      type="button"
                      className="pd-submit"
                      style={{ width: "auto", minHeight: 40, margin: 0, padding: "0 16px" }}
                      disabled={busy}
                      onClick={() => {
                        const cents =
                          live ??
                          Math.max(1, Math.min(99, Math.round(p.avgCost * 100)));
                        submitSell(p.id, cents);
                      }}
                    >
                      Sell{" "}
                      {Math.round(live ?? Math.max(1, Math.min(99, p.avgCost * 100)))}¢
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {notice ? (
        <p role="status" className="pd-order-notice">
          {notice}
        </p>
      ) : null}
    </section>
  );
}

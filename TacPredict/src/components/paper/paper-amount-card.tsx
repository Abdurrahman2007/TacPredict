import { useId, useMemo, useState } from "react";
import type { Market } from "@/domain/markets/types";
import { useLoginDialog } from "@/components/login-dialog";
import { usePaperLedger } from "@/lib/paper/ledger";
import { useOnchainWindow, useOptionalWallet } from "@/lib/virtual-set/use-onchain";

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
  const ledger = usePaperLedger();
  const wallet = useOptionalWallet();
  const openLogin = useLoginDialog();
  const onchain = useOnchainWindow(market.id);
  // On-chain mode: the 5 and 15 minute windows trade real Virtual USDC on Base from the user's own wallet.
  const chainMode = onchain.enabled;
  const needsWallet = !wallet?.address;
  const [busy, setBusy] = useState(false);
  const id = useId();
  const [mode, setMode] = useState<"buy" | "sell">("buy");
  const [amount, setAmount] = useState("");
  const [notice, setNotice] = useState("");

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

  async function confirmPaperBuy(side: "Up" | "Down", provider: NonNullable<typeof wallet>["provider"]) {
    if (!wallet?.address || !provider) return false;
    setNotice("Confirm trade in your wallet…");
    const msg = `TacPredict Trade Confirmation\nMarket: ${market.title}\nSide: Buy ${side} @ ${Math.round(priceCents ?? 50)}¢\nAmount: $${usdc.toFixed(2)} Virtual USDC\nWindow: ${market.id}`;
    const hexMsg = `0x${Array.from(new TextEncoder().encode(msg), (b) => b.toString(16).padStart(2, "0")).join("")}`;
    await provider.request({ method: "personal_sign", params: [hexMsg, wallet.address] });
    const fallbackRes = ledger.buy({
      marketId: market.id,
      title: market.title,
      side,
      usdc,
      priceCents: priceCents ?? 50,
    });
    if (fallbackRes.ok) {
      setNotice(`Bought ${shares.toFixed(2)} ${side} · to win $${toWin.toFixed(2)}`);
      setAmount("");
      setMode("sell");
      return true;
    }
    setNotice(fallbackRes.message);
    return false;
  }

  async function submitChainBuy(side: "Up" | "Down") {
    if (!wallet?.address) {
      openLogin("/", { forceWallet: true });
      return;
    }
    const activeProvider =
      wallet.provider ??
      (typeof window !== "undefined"
        ? (window as unknown as { ethereum?: typeof wallet.provider }).ethereum ?? null
        : null);
    if (!activeProvider) {
      openLogin("/", { forceWallet: true });
      return;
    }
    setBusy(true);
    setNotice("Confirm in your wallet…");
    try {
      await confirmPaperBuy(side, activeProvider);
    } catch (signErr) {
      const code = (signErr as { code?: number })?.code;
      setNotice(code === 4001 ? "Cancelled in your wallet" : "Could not confirm — try again");
    }
    setBusy(false);
  }

  async function confirmPaperSell(
    positionId: string,
    liveCents: number,
    provider: NonNullable<typeof wallet>["provider"],
  ) {
    const position = ledger.positions.find((p) => p.id === positionId);
    if (!position || !wallet?.address || !provider) return false;
    setNotice("Confirm sell in your wallet…");
    const msg = `TacPredict Sell Confirmation\nMarket: ${market.title}\nSide: Sell ${position.side} @ ${Math.round(liveCents)}¢\nShares: ${position.shares.toFixed(2)}\nWindow: ${market.id}`;
    const hexMsg = `0x${Array.from(new TextEncoder().encode(msg), (b) => b.toString(16).padStart(2, "0")).join("")}`;
    await provider.request({ method: "personal_sign", params: [hexMsg, wallet.address] });
    const res = ledger.sell(positionId, liveCents);
    if (res.ok) {
      setNotice(`Sold · PnL ${money(res.pnl)}`);
      return true;
    }
    setNotice(res.message);
    return false;
  }

  async function submitChainSell(positionId: string, liveCents: number) {
    const position = ledger.positions.find((p) => p.id === positionId);
    if (!position) {
      setNotice("Position not found");
      return;
    }
    if (!wallet?.address) {
      openLogin("/", { forceWallet: true });
      return;
    }
    const activeProvider =
      wallet.provider ??
      (typeof window !== "undefined"
        ? (window as unknown as { ethereum?: typeof wallet.provider }).ethereum ?? null
        : null);
    if (!activeProvider) {
      openLogin("/", { forceWallet: true });
      return;
    }
    setBusy(true);
    setNotice("Confirm in your wallet…");
    try {
      await confirmPaperSell(positionId, liveCents, activeProvider);
    } catch (signErr) {
      const code = (signErr as { code?: number })?.code;
      setNotice(code === 4001 ? "Cancelled in your wallet" : "Could not confirm — try again");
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
      setNotice(`Bought ${shares.toFixed(2)} ${side} · to win $${toWin.toFixed(2)}`);
      setAmount("");
      setMode("sell");
    } else {
      setNotice(res.message);
    }
  }

  async function submitBuy() {
    if (needsWallet) {
      openLogin("/", { forceWallet: true });
      return;
    }
    if (expired) {
      setNotice("Market expired — trading closed");
      return;
    }
    if (!tradingAllowed) {
      setNotice(settlementNote ?? "Trading unavailable for this market");
      return;
    }
    if (!outcome || priceCents == null || !(usdc > 0)) {
      setNotice("Pick a side and amount");
      return;
    }
    const side = sideOnOutcome(outcome.label);
    if (chainMode) {
      await submitChainBuy(side);
      return;
    }
    const activeProvider =
      wallet?.provider ??
      (typeof window !== "undefined"
        ? (window as unknown as { ethereum?: typeof wallet.provider }).ethereum ?? null
        : null);
    if (wallet?.address && activeProvider) {
      setBusy(true);
      try {
        await confirmPaperBuy(side, activeProvider);
      } catch (err) {
        const code = (err as { code?: number })?.code;
        setNotice(code === 4001 ? "Cancelled in your wallet" : "Could not confirm — try again");
      }
      setBusy(false);
      return;
    }
    const res = ledger.buy({
      marketId: market.id,
      title: market.title,
      side,
      usdc,
      priceCents,
    });
    if (res.ok) {
      setNotice(`Bought ${shares.toFixed(2)} ${side} · to win $${toWin.toFixed(2)}`);
      setAmount("");
      setMode("sell");
    } else {
      setNotice(res.message);
    }
  }

  function submitSell(positionId: string, liveCents: number) {
    if (!tradingAllowed) {
      setNotice(settlementNote ?? "Trading unavailable for this market");
      return;
    }
    if (chainMode) {
      void submitChainSell(positionId, liveCents);
      return;
    }
    const res = ledger.sell(positionId, liveCents);
    if (res.ok) {
      setNotice(`Sold · PnL ${money(res.pnl)}`);
    } else {
      setNotice(res.message);
    }
  }

  return (
    <section className="pd-order" aria-label={chainMode ? "Virtual USDC trade on Base" : "Paper Virtual USDC trade"}>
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
              <span>${ledger.balance.toFixed(2)}</span>
              <small>
                {chainMode ? "Virtual USDC · on-chain · non-redeemable" : "Virtual USDC · paper · non-redeemable"}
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
                disabled={!tradingAllowed || expired || busy}
                style={{ width: `${Math.max(1, Math.min(12, amount.length || 1))}ch` }}
                onChange={(e) => {
                  if (/^\d{0,10}(\.\d{0,2})?$/.test(e.target.value)) setAmount(e.target.value);
                }}
              />
            </label>
            <div className="pd-presets">
              {[5, 50, 100].map((n) => (
                <button
                  type="button"
                  key={n}
                  disabled={!tradingAllowed || expired || busy}
                  onClick={() => setAmount(String(n))}
                >
                  ${n}
                </button>
              ))}
              <button
                type="button"
                disabled={!tradingAllowed || expired || busy || !(ledger.balance > 0)}
                onClick={() => setAmount(String(Math.floor(ledger.balance * 100) / 100))}
              >
                Max
              </button>
            </div>
          </div>
          <dl
            className="tp-paper-pnl tp-paper-pnl-v2"
            aria-label="Order preview"
            aria-live="polite"
          >
            <div>
              <dt>Avg price</dt>
              <dd>{priceCents != null ? `${Math.round(priceCents)}¢` : "—"}</dd>
            </div>
            <div>
              <dt>Shares</dt>
              <dd>{shares > 0 ? shares.toFixed(2) : "—"}</dd>
            </div>
            <div>
              <dt>To win</dt>
              <dd className={shares > 0 ? "tp-pnl-pos" : undefined}>
                {shares > 0 ? `$${toWin.toFixed(2)}` : "—"}
              </dd>
            </div>
            <div>
              <dt>Profit if win</dt>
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
              expired ||
              (needsWallet
                ? false
                : !(usdc > 0) ||
                  usdc > ledger.balance ||
                  priceCents == null ||
                  priceCents <= 0)
            }
            onClick={() => void submitBuy()}
          >
            {busy
              ? "Confirm in wallet…"
              : expired
                ? "Expired"
                : needsWallet
                    ? "Connect wallet"
                    : usdc > ledger.balance
                      ? "Insufficient balance"
                      : outcome
                        ? `Buy ${outcome.label}${usdc > 0 ? ` · $${usdc.toFixed(2)}` : ""}`
                        : "Trade"}
          </button>
          <p className="pd-order-note">
            {settlementNote ??
              "Confirms in your wallet, then fills instantly. Virtual USDC only — no withdraw."}
          </p>
        </>
      ) : (
        <div className="pd-amount-panel">
          <div className="pd-balance">
            <span>${ledger.balance.toFixed(2)}</span>
            <small>Open positions · realized {money(ledger.realizedPnl)}</small>
          </div>
          {openHere.length === 0 ? (
            <>
              <div className="pd-amount-input" aria-hidden="true">
                <span>0</span>
              </div>
              <p className="pd-contracts">Contracts</p>
            </>
          ) : (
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

import { createFileRoute } from "@tanstack/react-router";
import { useState, useSyncExternalStore } from "react";
import { Check, Gift, Sparkles, Star, Zap } from "lucide-react";
import { CHECKIN_DAYS, formatCountdown, useDailyCheckin } from "@/lib/daily-checkin";
import { useLoginDialog } from "@/components/login-dialog";
import { useBaseWallet } from "@/lib/onchain/use-base-wallet";
import { requestWalletProvider } from "@/lib/onchain/pick-provider";
import { Link } from "@tanstack/react-router";
import {
  isPriorityWallet,
  useWelcomeChest,
} from "@/lib/rewards/welcome-chest";
import { UsdcCoin, WelcomeChestBox } from "@/components/rewards/welcome-chest";
import { claimCampaignOnchain, claimMysteryOnchain, claimWelcome } from "@/lib/tac-set/actions";
import { useTacBalance } from "@/lib/tac-set/use-tac-balance";
import { useTacPointsBalance } from "@/lib/tac-points";
import { useProtocolUser } from "@/lib/protocol/use-auth-user";
import "@/styles/rewards-checkin.css";
import "@/styles/chest-open.css";
import "@/styles/rewards-v2.css";

export const Route = createFileRoute("/rewards")({
  head: () => ({
    meta: [{ title: "Rewards — TacPredict" }],
  }),
  component: RewardsPage,
});

const subscribe = () => () => {};

function RewardsPage() {
  const hydrated = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
  if (!hydrated) {
    return (
      <div className="tp-rewards" data-testid="rewards-page" aria-busy="true">
        <header className="tp-rewards-hero">
          <div className="tp-rewards-hero-top">
            <UsdcCoin size={22} />
            <span>Virtual USDC</span>
          </div>
          <strong className="tp-rewards-balance">…</strong>
          <span className="tp-rewards-unit">rewards balance</span>
        </header>
      </div>
    );
  }
  return <RewardsClient />;
}

function RewardsClient() {
  const login = useLoginDialog();
  const wallet = useBaseWallet();
  const chest = useWelcomeChest();
  const tacBal = useTacBalance(wallet.address);
  const tac = useTacPointsBalance();
  const auth = useProtocolUser();
  const { ready, status, remaining, canClaim, claim, nextDay } = useDailyCheckin();
  const [opening, setOpening] = useState(false);
  const [burst, setBurst] = useState<number | null>(null);
  const [popup, setPopup] = useState("");
  const [popupHref, setPopupHref] = useState("");
  const isConnected = Boolean(wallet.address);
  const virtualUsdc = isConnected ? tacBal.usd : 0;
  const priority = isPriorityWallet(
    typeof window !== "undefined"
      ? (window as { ethereum?: { isCoinbaseWallet?: boolean; isFarcaster?: boolean } }).ethereum
          ?.isCoinbaseWallet
        ? "coinbaseWalletSDK"
        : (window as { ethereum?: { isFarcaster?: boolean } }).ethereum?.isFarcaster
          ? "farcaster"
          : wallet.address
            ? "coinbaseWalletSDK"
            : null
      : null,
  );
  const streak = status.data?.streak ?? 0;
  const claimedThrough = Math.min(streak, 7);
  const showCheckin = !opening && burst == null;

  function openChest() {
    if (wallet.restoring) return;
    if (!wallet.address) {
      login("/rewards");
      return;
    }
    if (opening) return;
    setOpening(true);
    setChestError("");
    const address = wallet.address;
    setPopup("Confirm the mystery box in your wallet");
    setPopupHref("");
    void (async () => {
      const signer = await requestWalletProvider(wallet.provider, wallet.wallets);
      if (!signer) {
        setPopup("Open your wallet to sign");
        setOpening(false);
        login("/rewards");
        return;
      }
      if (signer !== wallet.provider) {
        wallet.adopt({ address, chainId: wallet.chainId, provider: signer });
      }
      const res = await claimMysteryOnchain({
        provider: signer,
        address,
        chainId: wallet.chainId,
        switchToBase: wallet.switchToBase,
        onStatus: setPopup,
      });
      if (res.ok) {
        setBurst(100);
        setPopup("Mystery box opened");
        setPopupHref(`https://basescan.org/tx/${res.hash}`);
      } else setPopup(res.message);
      setOpening(false);
    })();
  }

  const revealAmount = burst ?? chest.amount;

  const tacText = wallet.restoring
    ? "Connecting…"
    : isConnected && auth.ready && !auth.user
      ? "Verify wallet"
      : isConnected
        ? tac.isPending
          ? "…"
          : tac.isError
            ? "Unavailable"
            : (tac.data?.balance.toLocaleString("en-US") ?? "—")
        : "0";

  return (
    <div className="tp-rewards rw" data-testid="rewards-page">
      {popup ? (
        <div className="fixed inset-0 z-[70] grid place-items-center bg-black/75 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-sm rounded-3xl bg-black p-6 text-white">
            <p className="text-lg font-semibold">{popup}</p>
            {popupHref ? (
              <a className="mt-3 block text-sm text-white/70 underline" href={popupHref} target="_blank" rel="noreferrer">
                View transaction
              </a>
            ) : null}
            <button type="button" className="mt-5 h-11 w-full rounded-full bg-white font-semibold text-black" onClick={() => { setPopup(""); setPopupHref(""); }}>
              OK
            </button>
          </div>
        </div>
      ) : null}
      <header className="rw-hero">
        <i className="rw-hero-orb" aria-hidden />
        <div className="rw-hero-top">
          <UsdcCoin size={22} />
          <span>Virtual USDC balance</span>
        </div>
        <strong className="rw-balance">
          $
          {!isConnected
            ? "0"
            : virtualUsdc.toLocaleString("en-US", {
                minimumFractionDigits: 0,
                maximumFractionDigits: 2,
              })}
        </strong>
        <span className="rw-unit">
          {chest.onchain
            ? "Tradeable on Base · not withdrawable"
            : "Tradeable on paper · not withdrawable"}
        </span>
        <div className="rw-hero-stats">
          <div>
            <small>Streak</small>
            <b>
              <Zap size={14} aria-hidden /> {claimedThrough}/7
            </b>
          </div>
          <div>
            <small>TAC Points</small>
            <b>
              <Star size={14} aria-hidden /> {tacText}
            </b>
          </div>
          <Link to="/up-down" search={{ d: 5 }} className="rw-trade">
            Trade
          </Link>
        </div>
      </header>

      {true ? (
        <section className="rw-card rw-chest" aria-labelledby="chest-title">
          <span className="rw-chip">
            <Gift size={13} aria-hidden /> One-time welcome
          </span>
          <h1 id="chest-title">Mystery reward box</h1>
          <p>
            Win <strong>$100</strong> Virtual USDC. The verified contract pays this same amount to every wallet.
          </p>
          <WelcomeChestBox
            opening={opening}
            amount={revealAmount}
            priority={Boolean(priority)}
            onOpen={openChest}
            disabled={opening}
          />
          {!chest.opened ? (
            <button
              type="button"
              className="rw-btn rw-btn-glow"
              onClick={openChest}
              disabled={opening || wallet.restoring}
            >
              {wallet.restoring
                ? "Connecting…"
                : !isConnected
                  ? "Connect wallet to open"
                  : opening
                    ? "Opening…"
                    : priority
                      ? "Open priority box"
                      : "Open box"}
            </button>
          ) : (
            <button type="button" className="rw-btn" onClick={() => setBurst(null)}>
              Continue to daily check-in
            </button>
          )}
          {chestError ? (
            <p className="rw-msg" role="alert">
              {chestError}
            </p>
          ) : null}
        </section>
      ) : null}

      {showCheckin ? (
        <>
          <section className="rw-won" aria-label="Welcome grant">
            <UsdcCoin size={34} />
            <div>
              <strong>+${chest.amount ?? 0}</strong>
              <span>Welcome box opened · Virtual USDC</span>
            </div>
            <Sparkles size={18} aria-hidden />
          </section>

          <section className="rw-card rw-checkin" aria-labelledby="checkin-title">
            <div className="rw-checkin-head">
              <div>
                <h1 id="checkin-title">Daily check-in</h1>
                <p>Come back every day · rewards grow to $80</p>
              </div>
              <span className="rw-ring" style={{ ["--p" as string]: claimedThrough / 7 }}>
                <b>{claimedThrough}</b>/7
              </span>
            </div>

            <ol className="rw-days">
              {CHECKIN_DAYS.map((amount, i) => {
                const day = i + 1;
                const done = day <= claimedThrough;
                const active = day === nextDay;
                return (
                  <li
                    key={day}
                    className={`${done ? "done" : active ? "active" : ""} ${day === 7 ? "big" : ""}`}
                    aria-current={active ? "step" : undefined}
                  >
                    <span className="rw-day-label">Day {day}</span>
                    <span className="rw-day-icon">
                      {done ? (
                        <Check size={18} strokeWidth={3} />
                      ) : day === 7 ? (
                        <Gift size={22} />
                      ) : (
                        <UsdcCoin size={22} />
                      )}
                    </span>
                    <span className="rw-day-amt">${amount}</span>
                  </li>
                );
              })}
            </ol>

            {!ready || wallet.restoring ? (
              <button type="button" className="rw-btn" disabled>
                {wallet.restoring ? "Connecting…" : "…"}
              </button>
            ) : !isConnected ? (
              <button
                type="button"
                className="rw-btn rw-btn-glow"
                onClick={() => login("/rewards")}
              >
                Connect · Day 1 · $20
              </button>
            ) : canClaim ? (
              <button
                type="button"
                className="rw-btn rw-btn-glow"
                disabled={claim.isPending}
                onClick={() => {
                  setPopup("Confirm the check-in in your wallet");
                  setPopupHref("");
                  claim.mutate(undefined, {
                    onSuccess: () => setPopup("Check-in confirmed"),
                    onError: (error) => setPopup(error instanceof Error ? error.message : "Check-in failed"),
                  });
                }}
              >
                {claim.isPending
                  ? "Confirming…"
                  : `Claim Day ${nextDay} · $${status.data?.nextReward ?? 20}`}
              </button>
            ) : (
              <button type="button" className="rw-btn cool" disabled>
                Next reward in {formatCountdown(remaining)}
              </button>
            )}

            {claim.isError && (
              <p className="rw-msg" role="alert">
                {claim.error instanceof Error ? claim.error.message : "Claim failed"}
              </p>
            )}
            {claim.isSuccess && claim.data?.reward != null && (
              <p className="rw-msg ok" role="status">
                +${claim.data.reward} Virtual USDC
              </p>
            )}
          </section>
        </>
      ) : null}

      <section className="rw-card" aria-label="On-chain claims">
        <h2>Contract claims</h2>
        <p>Welcome claim is $100 once. Campaign is $50 once. Both come from the new contracts.</p>
        <button
          type="button"
          className="rw-btn"
          onClick={() => {
            if (!wallet.address || !wallet.provider) {
              login("/rewards");
              return;
            }
            void claimWelcome({
              provider: wallet.provider,
              address: wallet.address,
              chainId: wallet.chainId,
              switchToBase: wallet.switchToBase,
            }).then((res) => setChestError(res.ok ? "Welcome claim sent" : res.message));
          }}
        >
          Claim $100 welcome
        </button>
        <button
          type="button"
          className="rw-btn"
          onClick={() => {
            if (!wallet.address || !wallet.provider) {
              login("/rewards");
              return;
            }
            void claimCampaignOnchain({
              provider: wallet.provider,
              address: wallet.address,
              chainId: wallet.chainId,
              switchToBase: wallet.switchToBase,
            }).then((res) => setChestError(res.ok ? "Campaign claim sent" : res.message));
          }}
        >
          Claim $50 campaign
        </button>
        {chestError ? (
          <p className="rw-msg" role="status">
            {chestError}
          </p>
        ) : null}
      </section>

      <section className="rw-card rw-tac" aria-labelledby="tac-title">
        <span className="rw-tac-icon" aria-hidden>
          <Star size={20} />
        </span>
        <div>
          <h2 id="tac-title">TAC Points</h2>
          <p>
            {wallet.restoring
              ? "Connecting…"
              : isConnected && auth.ready && !auth.user
                ? "Verify your wallet to see your TAC Points."
                : isConnected
                  ? tac.isError
                    ? "TAC Points unavailable right now — no estimate is shown."
                    : `Balance: ${tacText} TAC Points`
                  : "Connect a wallet to see your TAC Points."}
          </p>
          <small>Points only · No token promised.</small>
        </div>
      </section>
    </div>
  );
}

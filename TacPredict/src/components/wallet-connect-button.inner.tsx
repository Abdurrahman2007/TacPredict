import { useDynamicContext } from "@dynamic-labs/sdk-react-core";
import { Link } from "@tanstack/react-router";
import { usePaperLedger } from "@/lib/paper/ledger";
import { useTacBalance } from "@/lib/tac-set/use-tac-balance";
import { useBaseWallet } from "@/lib/onchain/use-base-wallet";
import { readLastConnectedWallet } from "@/lib/onchain/siwe-attempt.mjs";
import { useLoginDialog } from "@/components/login-dialog";
import { cn } from "@/lib/utils";

function shortenAddress(address: string): string {
  return `${address.slice(0, 4)}…${address.slice(-4)}`;
}

function formatBalance(n: number): string {
  return n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Header control — Log in opens Dynamic official auth modal. */
export function WalletConnectButtonInner({ className }: { className?: string }) {
  const ledger = usePaperLedger();
  const openAuth = useLoginDialog();
  const baseWallet = useBaseWallet();
  const { user, primaryWallet, handleLogOut, setShowAuthFlow } = useDynamicContext();
  const stored = readLastConnectedWallet();
  const external = baseWallet.address ?? primaryWallet?.address ?? stored;
  const tacBal = useTacBalance(external);
  const shown = external ? tacBal.usd : ledger.balance;

  if (!user && !external) {
    return (
      <div className={cn("flex items-center gap-2", className)}>
        <button
          type="button"
          onClick={() => {
            openAuth("/");
            setShowAuthFlow(true);
          }}
          className="h-10 rounded-full bg-white px-5 text-sm font-semibold text-[#10171c] shadow-sm hover:bg-white/90"
        >
          Log in
        </button>
      </div>
    );
  }

  if (user && !external) {
    return (
      <div className={cn("flex items-center gap-2", className)}>
        <button
          type="button"
          onClick={() => {
            openAuth("/", { forceWallet: true });
            setShowAuthFlow(true);
          }}
          className="h-10 rounded-full border border-emerald-400/40 bg-emerald-400/10 px-4 text-xs font-semibold text-emerald-200"
        >
          Connect wallet
        </button>
      </div>
    );
  }

  return (
    <div className={cn("flex items-center gap-1.5", className)}>
      <Link
        to="/profile"
        className="app-account-button inline-flex h-12 max-w-[210px] shrink-0 items-center gap-2.5 rounded-full border border-white/12 bg-[#12181d] px-2.5 pr-3.5 text-left text-foreground shadow-[0_8px_24px_rgb(0_0_0/0.28)]"
        aria-label={`Wallet ${external}, open portfolio`}
      >
        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-emerald-400/15 text-sm font-semibold text-emerald-300">
          {external!.slice(2, 3).toUpperCase()}
        </span>
        <span className="min-w-0 text-left">
          <span className="block truncate text-[13px] font-semibold tabular-nums tracking-tight">
            ${formatBalance(shown)}
          </span>
          <span className="block truncate font-mono text-[10px] text-white/45">
            {shortenAddress(external!)}
          </span>
        </span>
      </Link>
      <button
        type="button"
        className="hidden h-9 rounded-full border border-white/10 px-3 text-xs text-muted-foreground sm:inline-flex"
        onClick={() => void handleLogOut()}
      >
        Log out
      </button>
    </div>
  );
}

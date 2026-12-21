import { useBaseWallet } from "@/lib/onchain/use-base-wallet";
import { useTacBalance } from "@/lib/tac-set/use-tac-balance";

/** Bottom-nav balance — live TacUSDC, not the old paper ledger. */
export function PortfolioNavLabel() {
  const wallet = useBaseWallet();
  const tac = useTacBalance(wallet.address);
  const n = wallet.address && Number.isFinite(tac.usd) ? tac.usd : 0;
  if (n <= 0) return <span className="text-[#6dce95]">$0</span>;
  if (n >= 1000) return <span className="text-[#6dce95]">${(n / 1000).toFixed(1)}k</span>;
  return <span className="text-[#6dce95]">${n.toFixed(0)}</span>;
}
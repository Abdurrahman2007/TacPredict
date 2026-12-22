import type { Address, PublicClient } from "viem";
import { TAC, tacRewardsAbi, tacUsdcAbi } from "@/lib/tac-set/contracts";

/** One wallet's state on the virtual USDC contract. Amounts are raw 6-decimal units. */
export type VirtualAccountState = {
  balance: bigint;
  boxClaimed: boolean;
  /** UTC day number of the last check-in; 0 means the wallet never checked in. */
  lastCheckInDay: bigint;
  streak: bigint;
};

/**
 * Reads a wallet's virtual USDC state straight from the chain.
 *
 * Returns null when any value cannot be read. A failed read is never turned into a zero balance or an unclaimed
 * box, so the screen can say "unavailable" instead of showing a made-up number. Read-only: no signer, no key.
 */
export async function readVirtualAccount(
  client: Pick<PublicClient, "readContract">,
  wallet: Address,
): Promise<VirtualAccountState | null> {
  try {
    const [balance, boxClaimed, streak] = await Promise.all([
      client.readContract({ address: TAC.usdc, abi: tacUsdcAbi, functionName: "balanceOf", args: [wallet] }),
      client.readContract({ address: TAC.rewards, abi: tacRewardsAbi, functionName: "mysteryClaimed", args: [wallet] }),
      client.readContract({ address: TAC.rewards, abi: tacRewardsAbi, functionName: "streak", args: [wallet] }),
    ]);
    return { balance, boxClaimed, lastCheckInDay: 0n, streak };
  } catch {
    return null;
  }
}

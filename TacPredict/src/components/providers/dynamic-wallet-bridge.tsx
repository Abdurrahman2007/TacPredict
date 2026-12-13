import { useEffect } from "react";
import { useDynamicContext } from "@dynamic-labs/sdk-react-core";
import { useBaseWallet } from "@/lib/onchain/use-base-wallet";
import type { WalletProvider } from "@/lib/onchain/wallet";
import { writeLastConnectedWallet } from "@/lib/onchain/siwe-attempt.mjs";

/**
 * Mirror Dynamic primaryWallet → BaseWallet for trading.
 * Prefers an external (non-embedded) wallet when both exist.
 */
export function DynamicWalletBridge() {
  const { user, primaryWallet } = useDynamicContext();
  const { adopt, settleWagmi, address } = useBaseWallet();

  useEffect(() => {
    const next = primaryWallet?.address ?? null;
    if (!next) {
      if (!user) settleWagmi();
      return;
    }

    writeLastConnectedWallet(next);
    const injected = (window as unknown as { ethereum?: WalletProvider }).ethereum ?? null;
    let provider: WalletProvider | null = injected;

    // Prefer the connector's EIP-1193 provider when Dynamic exposes one.
    try {
      const connector = primaryWallet?.connector as
        | { getWalletClient?: (chainId?: string) => unknown }
        | undefined;
      const client = connector?.getWalletClient?.() as
        | { transport?: { value?: WalletProvider }; request?: WalletProvider["request"] }
        | undefined;
      if (client?.request) provider = client as WalletProvider;
      else if (client?.transport?.value?.request) provider = client.transport.value;
    } catch {
      /* keep injected */
    }

    adopt({
      address: next,
      chainId: 8453,
      provider,
    });
  }, [primaryWallet, user, address, adopt, settleWagmi]);

  return null;
}

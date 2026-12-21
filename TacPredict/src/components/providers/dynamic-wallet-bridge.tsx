import { useEffect } from "react";
import { useDynamicContext } from "@dynamic-labs/sdk-react-core";
import { useBaseWallet } from "@/lib/onchain/use-base-wallet";
import type { WalletProvider } from "@/lib/onchain/wallet";
import { writeLastConnectedWallet } from "@/lib/onchain/siwe-attempt.mjs";

function asProvider(value: unknown): WalletProvider | null {
  if (!value || typeof value !== "object") return null;
  const client = value as {
    request?: WalletProvider["request"];
    transport?: { request?: WalletProvider["request"]; value?: WalletProvider };
  };
  if (typeof client.request === "function") return client as WalletProvider;
  if (typeof client.transport?.request === "function") {
    return { request: client.transport.request.bind(client.transport) };
  }
  if (client.transport?.value?.request) return client.transport.value;
  return null;
}

async function providerFromWallet(wallet: {
  connector?: { getWalletClient?: (chainId?: string) => unknown };
}): Promise<WalletProvider | null> {
  try {
    const client = await Promise.resolve(wallet.connector?.getWalletClient?.("8453"));
    const fromClient = asProvider(client);
    if (fromClient) return fromClient;
  } catch {
    /* fall through */
  }
  const injected = (window as unknown as { ethereum?: WalletProvider }).ethereum;
  return injected?.request ? injected : null;
}

/**
 * Mirror Dynamic primaryWallet → BaseWallet for trading.
 * Prefers the connector's own provider so a restored session can sign once.
 */
export function DynamicWalletBridge() {
  const { user, primaryWallet } = useDynamicContext();
  const { adopt, settleWagmi } = useBaseWallet();

  useEffect(() => {
    const next = primaryWallet?.address ?? null;
    if (!next) {
      if (!user) settleWagmi();
      return;
    }
    writeLastConnectedWallet(next);
    let cancelled = false;
    void providerFromWallet(primaryWallet ?? {}).then((provider) => {
      if (cancelled) return;
      adopt({ address: next, chainId: 8453, provider });
    });
    return () => {
      cancelled = true;
    };
  }, [primaryWallet, user, adopt, settleWagmi]);

  return null;
}

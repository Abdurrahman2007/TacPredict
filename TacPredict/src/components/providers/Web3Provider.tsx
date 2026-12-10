import { DynamicContextProvider } from "@dynamic-labs/sdk-react-core";
import { EthereumWalletConnectors } from "@dynamic-labs/ethereum";
import { DynamicWagmiConnector } from "@dynamic-labs/wagmi-connector";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { WagmiProvider } from "wagmi";
import { useEnsureBaseChain } from "@/hooks/use-ensure-base-chain";
import { useWalletSync } from "@/hooks/use-wallet-sync";
import { BRAND_LOGO_ABSOLUTE_URL, BRAND_LOGO_URL } from "@/lib/brand";
import { DYNAMIC_ENVIRONMENT_ID } from "@/lib/dynamic/dynamicClient";
import { wagmiConfig } from "@/lib/web3/config";
import { BaseWalletProvider } from "@/lib/onchain/wallet";
import { WagmiBaseBridge } from "./wagmi-base-bridge";
import { DynamicWalletBridge } from "./dynamic-wallet-bridge";

function Web3Effects() {
  useWalletSync();
  useEnsureBaseChain();
  return (
    <>
      <DynamicWalletBridge />
      <WagmiBaseBridge />
    </>
  );
}

function dynamicAppLogoUrl() {
  if (typeof window !== "undefined" && window.location?.origin)
    return `${window.location.origin}${BRAND_LOGO_URL}`;
  return BRAND_LOGO_ABSOLUTE_URL;
}

type Web3ProviderProps = {
  children: ReactNode;
  queryClient: QueryClient;
};

/**
 * Official Dynamic auth UI (DynamicContextProvider modal) + wagmi for TacPredict.
 * Login methods / branding come from Dynamic Console for this environmentId.
 */
export function Web3Provider({ children, queryClient }: Web3ProviderProps) {
  return (
    <QueryClientProvider client={queryClient}>
      <DynamicContextProvider
        settings={{
          environmentId: DYNAMIC_ENVIRONMENT_ID,
          walletConnectors: [EthereumWalletConnectors],
          initialAuthenticationMode: "connect-and-sign",
          // Official Dynamic modal styles (Console theme) via shadow DOM.
          shadowDOMEnabled: true,
          appName: "TacPredict",
          appLogoUrl: dynamicAppLogoUrl(),
        }}
      >
        <WagmiProvider config={wagmiConfig}>
          <DynamicWagmiConnector>
            <BaseWalletProvider>
              <Web3Effects />
              {children}
            </BaseWalletProvider>
          </DynamicWagmiConnector>
        </WagmiProvider>
      </DynamicContextProvider>
    </QueryClientProvider>
  );
}

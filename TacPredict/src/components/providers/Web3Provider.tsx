import { DynamicContextProvider } from "@dynamic-labs/sdk-react-core";
import { EthereumWalletConnectors } from "@dynamic-labs/ethereum";
import { DynamicWagmiConnector } from "@dynamic-labs/wagmi-connector";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ComponentProps, ReactNode } from "react";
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

type DynamicSettings = ComponentProps<typeof DynamicContextProvider>["settings"];
type EvmNetworksOverride = Extract<
  NonNullable<NonNullable<DynamicSettings["overrides"]>["evmNetworks"]>,
  (...args: never[]) => unknown
>;
type DynamicNetwork = ReturnType<EvmNetworksOverride>[number];

const BASE_CHAIN_ID = 8453;

/** Base mainnet — used when the Dynamic dashboard list does not already carry it. */
const BASE_MAINNET: DynamicNetwork = {
  name: "Base",
  vanityName: "Base",
  chainId: BASE_CHAIN_ID,
  networkId: BASE_CHAIN_ID,
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: ["https://mainnet.base.org"],
  blockExplorerUrls: ["https://basescan.org"],
  iconUrls: ["https://app.dynamic.xyz/assets/networks/base.svg"],
};

/**
 * Base only: whatever else is enabled in the Dynamic dashboard, the modal and
 * wallets only ever see Base mainnet (8453). Module-level so the reference is
 * stable — Dynamic re-initialises when this callback changes identity.
 */
const baseOnlyNetworks: EvmNetworksOverride = (dashboardNetworks) => {
  const base = dashboardNetworks.find((n) => Number(n.chainId) === BASE_CHAIN_ID);
  return [base ?? BASE_MAINNET];
};

/**
 * Official modal, centred on screen on every device with a dimmed + blurred backdrop.
 * Dynamic's own stylesheet turns the modal into a bottom sheet at <= 640px
 * (`.modal{bottom:0;top:auto}`), so those rules are overridden here (SDK 5.17 class names,
 * injected into Dynamic's shadow DOM via `cssOverrides`).
 */
const DYNAMIC_MODAL_CSS = `
.modal-component__backdrop {
  background: rgba(6, 9, 13, 0.72) !important;
  -webkit-backdrop-filter: blur(10px) !important;
  backdrop-filter: blur(10px) !important;
}
@media (max-width: 640px) {
  .modal.modal {
    top: 50% !important;
    bottom: auto !important;
    left: 50% !important;
    width: calc(100vw - 24px) !important;
    max-width: 26rem !important;
    max-height: calc(100dvh - 24px) !important;
    overflow-y: auto !important;
    transform: translate(-50%, -50%) !important;
  }
  .modal-card.modal-card {
    max-width: none !important;
    border-radius: var(--dynamic-border-radius, 16px) !important;
  }
  .modal-card--sharp-mobile-bottom-radius.modal-card--sharp-mobile-bottom-radius:last-child {
    border-radius: var(--dynamic-border-radius, 16px) !important;
  }
}
`;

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
          cssOverrides: DYNAMIC_MODAL_CSS,
          // Base only (8453) — no other EVM chain is offered anywhere.
          overrides: { evmNetworks: baseOnlyNetworks },
          walletConnectPreferredChains: [`eip155:${BASE_CHAIN_ID}`],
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

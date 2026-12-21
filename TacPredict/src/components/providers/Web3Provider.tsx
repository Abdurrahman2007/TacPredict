import { DynamicContextProvider } from "@dynamic-labs/sdk-react-core";
import { SocialSignInProviderEnum } from "@dynamic-labs/sdk-api-core";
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
import type { WalletOption } from "@dynamic-labs/sdk-react-core";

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

const baseOnlyNetworks: EvmNetworksOverride = (dashboardNetworks) => {
  const base = dashboardNetworks.find((n) => Number(n.chainId) === BASE_CHAIN_ID);
  return [base ?? BASE_MAINNET];
};

/** One working wallet. Coinbase and every other branded wallet stay hidden. */
function walletsFilter(options: WalletOption[]): WalletOption[] {
  const hidden = /coinbase/i;
  const usable = options.filter((wallet) => !hidden.test(`${wallet.key} ${wallet.name}`));
  const preferred =
    usable.find((wallet) => /walletconnect|injected|metamask|browser/i.test(wallet.key)) ??
    usable[0];
  if (!preferred) return [];
  return [{ ...preferred, name: "Wallet" }];
}

function socialProvidersFilter(providers: SocialSignInProviderEnum[]) {
  const allowed = new Set<SocialSignInProviderEnum>([
    SocialSignInProviderEnum.Google,
    SocialSignInProviderEnum.Farcaster,
  ]);
  return providers.filter((provider) => allowed.has(provider));
}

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
 * Official Dynamic auth UI. Login methods: Wallet, Google, Farcaster, Email.
 * Coinbase is filtered out even if the Dynamic dashboard still lists it.
 */
export function Web3Provider({ children, queryClient }: Web3ProviderProps) {
  return (
    <QueryClientProvider client={queryClient}>
      <DynamicContextProvider
        settings={{
          environmentId: DYNAMIC_ENVIRONMENT_ID,
          walletConnectors: [EthereumWalletConnectors],
          initialAuthenticationMode: "connect-and-sign",
          shadowDOMEnabled: true,
          cssOverrides: DYNAMIC_MODAL_CSS,
          overrides: { evmNetworks: baseOnlyNetworks },
          walletsFilter,
          socialProvidersFilter,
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

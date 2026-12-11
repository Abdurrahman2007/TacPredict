import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  useEffect,
  useState,
  type ComponentType,
  type ReactNode,
} from "react";
import { BaseWalletProvider } from "@/lib/onchain/wallet";
import { Web3ReadyContext } from "./web3-ready";

/**
 * The wallet stack (Dynamic + wagmi) only runs in the browser. On the server this is `undefined`, so the bundler
 * drops the import and the Worker never loads or evaluates the wallet SDK (a 500 on every page otherwise).
 */
const loadWeb3Provider = import.meta.env.SSR ? undefined : () => import("./Web3Provider");

type ProviderProps = {
  children: ReactNode;
  queryClient: QueryClient;
};

/**
 * SSR-safe gate: QueryClient + BaseWallet on server/first paint,
 * then hydrate Dynamic + Wagmi on the client.
 */
export function Web3ProviderGate({ children, queryClient }: ProviderProps) {
  const [ClientProvider, setClientProvider] = useState<ComponentType<ProviderProps> | null>(
    null,
  );

  useEffect(() => {
    if (!loadWeb3Provider) return;
    let cancelled = false;
    void loadWeb3Provider().then((mod) => {
      if (!cancelled) setClientProvider(() => mod.Web3Provider);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!ClientProvider) {
    return (
      <Web3ReadyContext.Provider value={false}>
        <QueryClientProvider client={queryClient}>
          <BaseWalletProvider>{children}</BaseWalletProvider>
        </QueryClientProvider>
      </Web3ReadyContext.Provider>
    );
  }

  return (
    <Web3ReadyContext.Provider value={true}>
      <ClientProvider queryClient={queryClient}>{children}</ClientProvider>
    </Web3ReadyContext.Provider>
  );
}

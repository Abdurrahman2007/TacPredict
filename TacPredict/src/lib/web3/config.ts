import { createConfig, createStorage, http } from "wagmi";
import { PRIMARY_CHAIN } from "./constants";
import { BASE_BUILDER_DATA_SUFFIX } from "./builder-code";

const memoryStorage = (() => {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
  };
})();

/**
 * Wagmi config for Dynamic Labs.
 * Connectors come from DynamicWagmiConnector — do not register RainbowKit wallets here.
 * multiInjectedProviderDiscovery must be false (Dynamic owns discovery).
 */
export const wagmiConfig = createConfig({
  chains: [PRIMARY_CHAIN],
  multiInjectedProviderDiscovery: false,
  transports: {
    [PRIMARY_CHAIN.id]: http(),
  },
  dataSuffix: BASE_BUILDER_DATA_SUFFIX,
  storage: createStorage({
    key: "tac.wagmi.dynamic",
    storage: typeof window !== "undefined" ? window.localStorage : memoryStorage,
  }),
  ssr: true,
});

declare module "wagmi" {
  interface Register {
    config: typeof wagmiConfig;
  }
}

import { useOnEvent } from "@dynamic-labs-sdk/react-hooks";
import {
  createWaasWalletAccounts,
  getChainsMissingWaasWalletAccounts,
} from "@dynamic-labs-sdk/client/waas";

/**
 * After email/Google auth, ensure a WaaS wallet exists when Dynamic Console has embedded wallets on.
 * On-chain trading still requires the user to connect their own external wallet (see useWalletAccess).
 */
export function DynamicWaasBootstrap() {
  useOnEvent({
    event: "userChanged",
    listener: async ({ user }) => {
      if (!user) return;
      try {
        const missing = getChainsMissingWaasWalletAccounts();
        if (missing.length === 0) return;
        await createWaasWalletAccounts({ chains: missing });
      } catch (err) {
        console.warn("[dynamic] WaaS bootstrap skipped", err);
      }
    },
  });
  return null;
}

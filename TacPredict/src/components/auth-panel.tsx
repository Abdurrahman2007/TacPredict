import { useEffect } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  DynamicEmbeddedAuthFlow,
  useDynamicContext,
} from "@dynamic-labs/sdk-react-core";
import { safeAuthNext, type AuthNext } from "@/lib/auth-config";
import { useBaseWallet } from "@/lib/onchain/use-base-wallet";

/**
 * Official Dynamic embedded auth UI (Console branding + login methods).
 * Not a custom / fake form.
 */
export function AuthPanel({
  next = "/",
  onSuccess,
}: {
  next?: AuthNext;
  onSuccess?: () => void;
  forceWallet?: boolean;
}) {
  const navigate = useNavigate();
  const wallet = useBaseWallet();
  const { user, primaryWallet } = useDynamicContext();
  const connected = Boolean(wallet.address || primaryWallet?.address);

  useEffect(() => {
    if (!user && !connected) return;
    if (onSuccess) onSuccess();
    else void navigate({ to: safeAuthNext(next) });
  }, [user, connected, navigate, next, onSuccess]);

  return (
    <div className="min-w-0 overflow-hidden rounded-[28px] bg-transparent">
      <DynamicEmbeddedAuthFlow />
    </div>
  );
}

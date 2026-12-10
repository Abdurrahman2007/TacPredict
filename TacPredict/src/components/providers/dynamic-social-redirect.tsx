import { useEffect } from "react";
import { completeSocialRedirect, detectSocialRedirectUrl } from "@dynamic-labs-sdk/client";

/** Completes Google / Farcaster OAuth return on app load. */
export function DynamicSocialRedirect() {
  useEffect(() => {
    void (async () => {
      try {
        const url = new URL(window.location.href);
        const returning = await detectSocialRedirectUrl({ url });
        if (returning) await completeSocialRedirect({ url });
      } catch (err) {
        console.warn("[dynamic] social redirect", err);
      }
    })();
  }, []);
  return null;
}

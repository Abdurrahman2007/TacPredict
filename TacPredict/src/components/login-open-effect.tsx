import { useEffect, type MutableRefObject } from "react";
import { useLoginDialog } from "@/components/login-dialog";
import { safeAuthNext, type AuthNext } from "@/lib/auth-config";

type Next = AuthNext;

/** Client-only: opens Dynamic auth dialog for useLoginDialog(). */
export function LoginOpenEffect({
  pendingNext,
  clearPending,
  openRef,
}: {
  pendingNext: Next | null;
  clearPending: () => void;
  openRef: MutableRefObject<(next?: Next) => void>;
}) {
  const openAuth = useLoginDialog();

  openRef.current = (target: Next = "/") => {
    sessionStorage.setItem("tac-auth-next", safeAuthNext(target));
    openAuth(safeAuthNext(target));
  };

  useEffect(() => {
    if (!pendingNext) return;
    sessionStorage.setItem("tac-auth-next", safeAuthNext(pendingNext));
    openAuth(safeAuthNext(pendingNext));
    clearPending();
  }, [pendingNext, openAuth, clearPending]);

  return null;
}

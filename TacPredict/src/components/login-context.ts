import { createContext } from "react";
import type { AuthNext } from "@/lib/auth-config";

export type LoginOpenOpts = { forceWallet?: boolean };
export type LoginOpenFn = (next?: AuthNext, opts?: LoginOpenOpts) => void;

export const LoginContext = createContext<LoginOpenFn>(() => {});

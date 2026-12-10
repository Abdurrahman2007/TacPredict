export function hasSiweAttempt(address: string | null | undefined): boolean;
export function markSiweAttempt(address: string | null | undefined): void;
export function clearSiweAttempt(address: string | null | undefined): void;
export function subscribeSiweAttempts(cb: () => void): () => void;
export function readLastConnectedWallet(): string | null;
export function writeLastConnectedWallet(address: string): void;
export function clearLastConnectedWallet(): void;

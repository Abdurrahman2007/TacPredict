/**
 * Persistent SIWE attempt + last-connected wallet across reloads.
 * Refresh must never wipe a known wallet or re-prompt Connect.
 */
const KEY = "tac-siwe-attempted-v2";
const LAST_WALLET_KEY = "tac-last-connected-wallet-v1";
const EVENT = "tac-siwe-attempt";

function readStorage(key) {
  try {
    return localStorage.getItem(key) ?? sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* ignore */
  }
  try {
    sessionStorage.setItem(key, value);
  } catch {
    /* ignore */
  }
}

function removeStorage(key) {
  try {
    localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
  try {
    sessionStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}

function read() {
  try {
    const raw = readStorage(KEY);
    if (!raw) return new Set();
    const list = JSON.parse(raw);
    return new Set(Array.isArray(list) ? list.filter((x) => typeof x === "string") : []);
  } catch {
    return new Set();
  }
}

function write(set) {
  writeStorage(KEY, JSON.stringify([...set]));
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(EVENT));
  }
}

export function hasSiweAttempt(address) {
  if (!address) return false;
  return read().has(address.toLowerCase());
}

export function markSiweAttempt(address) {
  if (!address) return;
  const set = read();
  set.add(address.toLowerCase());
  write(set);
}

/** Only for an explicit Log Out — never on wagmi reconnect flaps or page refresh. */
export function clearSiweAttempt(address) {
  if (!address) return;
  const set = read();
  set.delete(address.toLowerCase());
  write(set);
}

export function subscribeSiweAttempts(cb) {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

export function readLastConnectedWallet() {
  const value = readStorage(LAST_WALLET_KEY);
  return value && /^0x[a-fA-F0-9]{40}$/.test(value) ? value : null;
}

export function writeLastConnectedWallet(address) {
  if (!address || !/^0x[a-fA-F0-9]{40}$/.test(address)) return;
  writeStorage(LAST_WALLET_KEY, address);
}

export function clearLastConnectedWallet() {
  removeStorage(LAST_WALLET_KEY);
}

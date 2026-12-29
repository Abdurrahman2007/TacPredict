/** Dynamic environment ID (official JS SDK). Sandbox: email, Google, Farcaster and wallets are enabled here. The Live id 3d834bdf-5a57-4b06-8510-25e69c6442fc currently serves wallets only (its Console login methods/theme are not set up), so switch back to it only once the Live Console shows email, Google and Farcaster. */
export const DYNAMIC_ENVIRONMENT_ID = "970729f6-5c67-48cd-9b5c-ee4a5647412d";

export function hasDynamicEnv(): boolean {
  return DYNAMIC_ENVIRONMENT_ID.length > 8;
}

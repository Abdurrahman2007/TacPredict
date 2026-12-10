/** Dynamic Sandbox environment ID (official JS SDK). */
export const DYNAMIC_ENVIRONMENT_ID = "970729f6-5c67-48cd-9b5c-ee4a5647412d";

export function hasDynamicEnv(): boolean {
  return DYNAMIC_ENVIRONMENT_ID.length > 8;
}

/** Dynamic Live environment ID (official JS SDK). The old Sandbox id was 970729f6-5c67-48cd-9b5c-ee4a5647412d. */
export const DYNAMIC_ENVIRONMENT_ID = "3d834bdf-5a57-4b06-8510-25e69c6442fc";

export function hasDynamicEnv(): boolean {
  return DYNAMIC_ENVIRONMENT_ID.length > 8;
}

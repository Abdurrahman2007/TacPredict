/** Official Dynamic environment — Console branding + login methods apply here. */
export const DYNAMIC_ENVIRONMENT_ID =
  (typeof import.meta !== "undefined" &&
    typeof import.meta.env?.["VITE_DYNAMIC_ENVIRONMENT_ID"] === "string" &&
    import.meta.env["VITE_DYNAMIC_ENVIRONMENT_ID"]) ||
  "970729f6-5c67-48cd-9b5c-ee4a5647412d";

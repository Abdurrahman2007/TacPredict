/** Official Dynamic environment — Console branding + login methods apply here. */
export const DYNAMIC_ENVIRONMENT_ID =
  (typeof import.meta !== "undefined" &&
    typeof import.meta.env?.["VITE_DYNAMIC_ENVIRONMENT_ID"] === "string" &&
    import.meta.env["VITE_DYNAMIC_ENVIRONMENT_ID"]) ||
  "3d834bdf-5a57-4b06-8510-25e69c6442fc";

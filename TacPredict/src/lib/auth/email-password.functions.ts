import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/**
 * Email/password signup without sending a confirmation code/email.
 * Uses the service-role admin API with email_confirm: true so the user can
 * sign in immediately (Dynamic-style).
 */
export const signUpEmailPassword = createServerFn({ method: "POST" })
  .inputValidator((v: unknown) =>
    z
      .object({
        email: z.string().email().max(254),
        password: z.string().min(6).max(128),
      })
      .strict()
      .parse(v),
  )
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const email = data.email.trim().toLowerCase();
    const created = await supabaseAdmin.auth.admin.createUser({
      email,
      password: data.password,
      email_confirm: true,
      user_metadata: { auth_method: "email_password" },
    });
    if (created.error) {
      const msg = created.error.message || "Could not create account";
      // Already registered → client should sign in instead.
      if (/already|registered|exists/i.test(msg)) {
        return { ok: false as const, reason: "exists" as const, message: msg };
      }
      return { ok: false as const, reason: "error" as const, message: msg };
    }
    return { ok: true as const, userId: created.data.user?.id ?? null };
  });

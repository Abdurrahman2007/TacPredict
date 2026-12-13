import { createServerFn } from "@tanstack/react-start";
import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const editSchema = z
  .object({
    userId: z.string().uuid(),
    email: z.string().email().max(254).optional(),
    password: z.string().min(6).max(128).optional(),
    displayName: z.string().max(80).optional(),
    ban: z.boolean().optional(),
    admin: z.boolean().optional(),
  })
  .strict();

/** Admin can view + change account fields (email, password, name, ban, role). */
export const updateAdminUser = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => editSchema.parse(v))
  .handler(async ({ data, context }) => {
    const server = await import("./admin-users.server");
    await server.requireAdmin(
      context.supabase as unknown as SupabaseClient,
      context.userId,
      context.claims.aal,
    );
    return server.updateUserAccount(context.userId, data);
  });

export const adminUserEditQueryKey = (userId: string) => ["admin-user-edit", userId] as const;

export const adminUserEditOptions = (userId: string) =>
  queryOptions({
    queryKey: adminUserEditQueryKey(userId),
    queryFn: async () => ({ userId }),
    staleTime: Infinity,
  });

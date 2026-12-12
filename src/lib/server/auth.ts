import type { SupabaseClient } from "@supabase/supabase-js";
import { AppError } from "./http";
import { serverClient } from "../supabase/server";
export type Identity = { userId: string; db: SupabaseClient };
export const authentication = {
  async requireUser(): Promise<Identity> {
    if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) {
      throw new AppError(503, "Authentication is not configured. Set the public Supabase environment variables.");
    }
    const db = await serverClient();
    const { data, error } = await db.auth.getUser();
    if (error || !data.user || data.user.is_anonymous) throw new AppError(401, "Please sign in to continue.");
    return { userId: data.user.id, db };
  },
};

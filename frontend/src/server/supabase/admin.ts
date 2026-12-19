import "server-only";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
export function createAdminSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!url || !secret)
    throw new Error("The server's Supabase settings are missing.");
  // Separate from the cookie client: user sessions must never replace this credential.
  return createClient<Database>(url, secret, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

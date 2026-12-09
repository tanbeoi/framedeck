import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { connection } from "next/server";
import type { NextRequest, NextResponse } from "next/server";
import type { Database } from "@/types/database";

export function settings() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key)
    throw new Error("Supabase environment settings are missing.");
  return { url, key };
}

export async function createServerSupabase() {
  // Supabase reads the clock while initialising auth. Wait for the actual
  // request before creating it, even when Next.js probes this render in dev.
  await connection();
  const store = await cookies();
  const { url, key } = settings();
  return createServerClient<Database>(url, key, {
    cookies: {
      getAll: () => store.getAll(),
      setAll(values) {
        // Server Components cannot write cookies; Proxy refreshes them first.
        try {
          values.forEach(({ name, value, options }) =>
            store.set(name, value, options),
          );
        } catch {
          /* Read-only render context. */
        }
      },
    },
  });
}

export function createRouteSupabase(
  request: NextRequest,
  response: NextResponse,
) {
  const { url, key } = settings();
  response.headers.set("Cache-Control", "private, no-store");
  return createServerClient<Database>(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(values, headers) {
        values.forEach(({ name, value, options }) => {
          request.cookies.set(name, value);
          response.cookies.set(name, value, options);
        });
        Object.entries(headers ?? {}).forEach(([name, value]) =>
          response.headers.set(name, value),
        );
      },
    },
  });
}

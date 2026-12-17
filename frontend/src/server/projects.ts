import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";

const columns = "id, name, description, created_at, updated_at";
export type ProjectSummary = Pick<
  Database["public"]["Tables"]["projects"]["Row"],
  "id" | "name" | "description" | "created_at" | "updated_at"
>;

export function listProjects(
  supabase: SupabaseClient<Database>,
  userId: string,
) {
  // Explicit owner filter plus the database's owner RLS policy.
  return supabase
    .from("projects")
    .select(columns)
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(100);
}

export function createProject(
  supabase: SupabaseClient<Database>,
  userId: string,
  name: string,
  description: string,
) {
  return supabase
    .from("projects")
    .insert({ user_id: userId, name, description })
    .select(columns)
    .single();
}

export function getProject(
  supabase: SupabaseClient<Database>,
  userId: string,
  projectId: string,
) {
  return supabase
    .from("projects")
    .select(columns)
    .eq("id", projectId)
    .eq("user_id", userId)
    .maybeSingle();
}

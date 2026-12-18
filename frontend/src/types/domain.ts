// Database rows use snake_case, matching the migrations and Supabase responses.
import type { Database } from "./database";
export type UUID = string;
export type Profile = Database["public"]["Tables"]["profiles"]["Row"];
export type Project = Database["public"]["Tables"]["projects"]["Row"];
export type Folder = Database["public"]["Tables"]["folders"]["Row"];
export type Photo = Database["public"]["Tables"]["photos"]["Row"];
export type MediaAsset = Database["public"]["Tables"]["media_assets"]["Row"];
export type ShareLink = Database["public"]["Tables"]["share_links"]["Row"];
// Session hashes are server-only; browser reviewer models exclude them.
export type Reviewer = Omit<Database["public"]["Tables"]["reviewers"]["Row"], "session_token_hash">;
export type Selection = Database["public"]["Tables"]["selections"]["Row"];
export type ShareScope = Database["public"]["Enums"]["share_scope"];
export type AssetType = Database["public"]["Enums"]["asset_type"];
export type SelectionStatus = Database["public"]["Enums"]["selection_status"];
export type InputFormat = Database["public"]["Enums"]["input_format"];
export type UploadQuality = Database["public"]["Enums"]["upload_quality"];

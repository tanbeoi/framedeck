import type { InputFormat, UploadQuality } from "./process-photo";
export type UploadAssetType = "MASTER" | "ORIGINAL" | "PREVIEW" | "THUMBNAIL";
export type UploadAsset = {
  assetType: UploadAssetType;
  width: number;
  height: number;
  byteSize: number;
  sha256: string;
};
export type UploadManifest = {
  projectId: string;
  folderId: string | null;
  filename: string;
  inputFormat: InputFormat;
  uploadQuality: UploadQuality;
  originalWidth: number | null;
  originalHeight: number | null;
  assets: UploadAsset[];
};
export type UploadReservation = {
  id: string;
  owner_id: string;
  project_id: string;
  manifest: UploadManifest;
  status: "pending" | "ready" | "cancelled";
  expires_at: string;
};

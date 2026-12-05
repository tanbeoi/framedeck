// Initial frontend models derived from the architecture diagrams.
// Reconcile with the reviewed Supabase schema when persistence is implemented.
export type UUID = string;
// Google Drive is deferred beyond the MVP.
export type SourceProvider = "LOCAL_UPLOAD";
export type SelectionStatus = "REJECT" | "KEEP" | "MUST_HAVE";
export type ShareScope = "PROJECT" | "GALLERY";

export interface Project {
  id: UUID;
  userId: UUID;
  name: string;
  description: string;
  createdAt: string;
  updatedAt: string;
}

export interface Gallery {
  id: UUID;
  projectId: UUID;
  title: string;
  status: string;
  createdAt: string;
  updatedAt: string;
}

export interface Selection {
  id: UUID;
  reviewerId: UUID;
  photoId: UUID;
  status: SelectionStatus;
  comment: string;
  createdAt: string;
  updatedAt: string;
}

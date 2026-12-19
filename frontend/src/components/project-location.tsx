import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { SiteHeader } from "@/components/site-header";
import {
  CreateCollectionButton,
  DeleteCollectionButton,
} from "@/components/collection-controls";
import { PhotoCard } from "@/components/photo-card";
import type { PhotoViews, PhotoViewType } from "@/lib/photo-view";
import { signedViewUrl, viewExpiry } from "@/server/uploads/storage";
import { UploadPhotoButton } from "@/components/upload-photo-button";
import { EditFolderButton } from "@/components/edit-folder-button";
import { createServerSupabase } from "@/server/supabase/server";
import { getProject } from "@/server/projects";
import {
  folderAncestors,
  getFolder,
  listFolders,
  listLocationPhotos,
} from "@/server/folders";
import { isUuid } from "@/server/collection-request";

export async function ProjectLocation({
  params,
}: {
  params: Promise<{ projectId: string; folderId?: string }>;
}) {
  const { projectId, folderId } = await params;
  const supabase = await createServerSupabase();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) redirect("/sign-in");
  if (!isUuid(projectId) || (folderId && !isUuid(folderId))) notFound();
  const projectResult = await getProject(supabase, user.id, projectId);
  if (!projectResult.data && !projectResult.error) notFound();
  if (projectResult.error || !projectResult.data)
    return <LocationError href="/dashboard" />;
  const project = projectResult.data;
  const folderResult = folderId
    ? await getFolder(supabase, projectId, folderId)
    : null;
  if (folderResult && !folderResult.data && !folderResult.error) notFound();
  if (folderResult?.error)
    return <LocationError href={`/dashboard/projects/${projectId}`} />;
  const folder = folderResult?.data ?? null;
  let ancestors: Awaited<ReturnType<typeof folderAncestors>> = [];
  try {
    if (folder) ancestors = await folderAncestors(supabase, projectId, folder);
  } catch {
    return <LocationError href={`/dashboard/projects/${projectId}`} />;
  }
  const [folders, photos] = await Promise.all([
    listFolders(supabase, projectId, folder?.id ?? null),
    listLocationPhotos(supabase, projectId, folder?.id ?? null),
  ]);
  // Permission-checked metadata is already loaded. Signing does not fetch image bytes.
  // Supply all three URLs now so opening a photo needs no extra auth/DB round trip.
  const views = new Map<string, PhotoViews>();
  await Promise.all(
    (photos.data ?? []).map(async (photo) => {
      const signed: PhotoViews = {};
      await Promise.all(
        (photo.media_assets ?? []).map(async (asset) => {
          const type: PhotoViewType =
            asset.asset_type === "THUMBNAIL"
              ? "THUMBNAIL"
              : asset.asset_type === "PREVIEW"
                ? "PREVIEW"
                : "FULL";
          const downloadType =
            photo.upload_quality === "ORIGINAL" ? "ORIGINAL" : "MASTER";
          if (type === "FULL" && asset.asset_type !== downloadType) return;
          try {
            signed[type] = {
              url: await signedViewUrl(asset.storage_path),
              width: asset.width,
              height: asset.height,
              expiresAt: viewExpiry(),
            };
          } catch {
            /* The viewer can retry signing through its owner-checked endpoint. */
          }
        }),
      );
      views.set(photo.id, signed);
    }),
  );
  const currentUrl = folder
    ? `/dashboard/projects/${projectId}/folders/${folder.id}`
    : `/dashboard/projects/${projectId}`;
  const parentUrl = folder?.parent_folder_id
    ? `/dashboard/projects/${projectId}/folders/${folder.parent_folder_id}`
    : `/dashboard/projects/${projectId}`;
  return (
    <>
      <SiteHeader signedIn />
      <main id="main" className="page workspace">
        <nav className="breadcrumbs" aria-label="Breadcrumb">
          <Link href="/dashboard">Projects</Link>
          <Link
            href={`/dashboard/projects/${projectId}`}
            aria-current={!folder ? "page" : undefined}
          >
            {project.name}
          </Link>
          {ancestors.map((a) => (
            <Link
              key={a.id}
              href={`/dashboard/projects/${projectId}/folders/${a.id}`}
              aria-current={a.id === folder?.id ? "page" : undefined}
            >
              {a.name}
            </Link>
          ))}
        </nav>
        <p className="eyebrow">{folder ? "FOLDER" : "PROJECT ROOT"}</p>
        <h1>{folder?.name ?? project.name}</h1>
        {!folder && project.description && (
          <p className="intro project-description">{project.description}</p>
        )}
        <div className="collection-toolbar">
          <div className="location-create-actions">
            <UploadPhotoButton
              projectId={projectId}
              folderId={folder?.id ?? null}
              destinationName={folder?.name ?? project.name}
            />
            <CreateCollectionButton
              kind="folder"
              projectId={projectId}
              parentFolderId={folder?.id ?? null}
            />
          </div>
          <div className="card-actions">
            {folder && (
              <>
                <EditFolderButton
                  mode="rename"
                  folder={folder}
                  projectId={projectId}
                />
                <EditFolderButton
                  mode="move"
                  folder={folder}
                  projectId={projectId}
                />
              </>
            )}
            <DeleteCollectionButton
              kind={folder ? "folder" : "project"}
              name={folder?.name ?? project.name}
              endpoint={
                folder
                  ? `/api/projects/${projectId}/folders/${folder.id}`
                  : `/api/projects/${projectId}`
              }
              redirectTo={folder ? parentUrl : "/dashboard"}
            />
          </div>
        </div>
        <section className="project-list" aria-labelledby="folders-title">
          <div className="project-list-heading">
            <h2 id="folders-title">Folders</h2>
          </div>
          {folders.error ? (
            <ListError href={currentUrl} label="Folders" />
          ) : folders.data?.length ? (
            <ul className="project-grid">
              {folders.data.map((child) => (
                <li className="project-card" key={child.id}>
                  <h3>
                    <Link
                      href={`/dashboard/projects/${projectId}/folders/${child.id}`}
                    >
                      {child.name}
                    </Link>
                  </h3>
                  <div className="card-actions">
                    <Link
                      href={`/dashboard/projects/${projectId}/folders/${child.id}`}
                    >
                      Open folder
                    </Link>
                    <EditFolderButton
                      mode="rename"
                      folder={child}
                      projectId={projectId}
                    />
                    <EditFolderButton
                      mode="move"
                      folder={child}
                      projectId={projectId}
                    />
                    <DeleteCollectionButton
                      kind="folder"
                      name={child.name}
                      endpoint={`/api/projects/${projectId}/folders/${child.id}`}
                    />
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <div className="empty-state">
              <h3>No folders here yet</h3>
              <p>
                Create a folder to organise this location, or keep photos
                directly here.
              </p>
            </div>
          )}
        </section>
        <section
          className="project-list location-photos"
          aria-labelledby="photos-title"
        >
          <div className="project-list-heading">
            <h2 id="photos-title">
              Photos in {folder ? "this folder" : "project root"}
            </h2>
          </div>
          {photos.error ? (
            <ListError href={currentUrl} label="Photos" />
          ) : photos.data?.length ? (
            <ul className="photo-grid">
              {photos.data.map((photo, index) => (
                <PhotoCard
                  key={photo.id}
                  projectId={projectId}
                  photoId={photo.id}
                  filename={photo.original_filename}
                  views={views.get(photo.id) ?? {}}
                  nearbyPreviews={[
                    photos.data[index - 1],
                    photos.data[index + 1],
                  ].flatMap((neighbor) => {
                    const preview = neighbor && views.get(neighbor.id)?.PREVIEW;
                    return preview ? [preview] : [];
                  })}
                />
              ))}
            </ul>
          ) : (
            <div className="empty-state">
              <h3>No photos here yet</h3>
              <p>
                Use Upload photo to add an image here, or create a folder to
                organise this location.
              </p>
            </div>
          )}
        </section>
      </main>
    </>
  );
}
function ListError({ href, label }: { href: string; label: string }) {
  return (
    <div className="lab-error" role="alert">
      <p>
        {label} could not be loaded. Your saved records have not been removed.
      </p>
      <Link href={href} prefetch={false}>
        Try loading again
      </Link>
    </div>
  );
}
function LocationError({ href }: { href: string }) {
  return (
    <>
      <SiteHeader signedIn />
      <main id="main" className="page workspace">
        <p className="lab-error" role="alert">
          This location could not be loaded. Please try again.
        </p>
        <Link href={href}>Back to projects</Link>
      </main>
    </>
  );
}

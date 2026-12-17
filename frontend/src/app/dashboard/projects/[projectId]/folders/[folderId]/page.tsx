import { Suspense } from "react";
import { ProjectLocation } from "@/components/project-location";
export const metadata = { title: "Folder" };
export default function Page(props: {
  params: Promise<{ projectId: string; folderId: string }>;
}) {
  return (
    <Suspense
      fallback={
        <main id="main" className="page workspace">
          <p>Opening folder…</p>
        </main>
      }
    >
      <ProjectLocation {...props} />
    </Suspense>
  );
}

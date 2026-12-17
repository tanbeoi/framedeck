import { Suspense } from "react";
import { ProjectLocation } from "@/components/project-location";
export const metadata = { title: "Project" };
export default function Page(props: {
  params: Promise<{ projectId: string }>;
}) {
  return (
    <Suspense
      fallback={
        <main id="main" className="page workspace">
          <p>Opening project…</p>
        </main>
      }
    >
      <ProjectLocation {...props} />
    </Suspense>
  );
}

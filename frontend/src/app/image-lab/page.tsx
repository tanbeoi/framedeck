import type { Metadata } from "next";
import { SiteHeader } from "@/components/site-header";
import { ImageLab } from "./image-lab";

export const metadata: Metadata = { title: "Image lab" };

export default function ImageLabPage() {
  return (
    <>
      <SiteHeader />
      <main id="main" className="page workspace image-lab">
        <p className="eyebrow">LOCAL PHOTO TEST</p>
        <h1>Choose the quality. Compare the files.</h1>
        <p className="intro">
          Test a photo batch and its retained download file, preview and
          thumbnail on your device. Nothing is uploaded or saved to your
          account.
        </p>
        <ImageLab />
      </main>
    </>
  );
}

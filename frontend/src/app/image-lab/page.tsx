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
        <h1>One photo. Two lighter copies.</h1>
        <p className="intro">
          Choose a photo to generate a preview and thumbnail on your device.
          Nothing is uploaded or saved to your account.
        </p>
        <ImageLab />
      </main>
    </>
  );
}

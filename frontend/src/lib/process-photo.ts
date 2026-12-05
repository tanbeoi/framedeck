// Formats with embedded-preview parsers; support varies by camera and file variant.
export const RAW_EXTENSIONS = [
  "arw",
  "raf",
  "cr2",
  "cr3",
  "nef",
  "dng",
  "orf",
  "rw2",
  "pef",
  "tif",
  "tiff",
  "psd",
  "psb",
];
export const PHOTO_ACCEPT =
  "image/jpeg,image/png,image/webp,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.heic,.heif,.hif," +
  RAW_EXTENSIONS.map((ext) => `.${ext}`).join(",");

export const PHOTO_SETTINGS = {
  maxBytes: 40 * 1024 * 1024,
  maxRawBytes: 150 * 1024 * 1024,
  maxPixels: 50_000_000,
  preview: { maxEdge: 1920, quality: 0.85 },
  thumbnail: { maxEdge: 320, quality: 0.75 },
} as const;

export interface ProcessedAsset {
  blob: Blob;
  width: number;
  height: number;
}

export interface ProcessedPhoto {
  source: Blob;
  sourceLabel: string;
  note: string;
  width: number;
  height: number;
  preview: ProcessedAsset;
  thumbnail: ProcessedAsset;
  elapsedMs: number;
}

/** Browser only. No image uploads or persistence; decoders load on demand. */
export async function processPhoto(
  file: File,
  onStage: (stage: string) => void,
): Promise<ProcessedPhoto> {
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  const raw = RAW_EXTENSIONS.includes(extension);
  const heic =
    ["heic", "heif", "hif"].includes(extension) ||
    /^image\/hei[cf]/i.test(file.type);
  const regular =
    ["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
    ["jpg", "jpeg", "png", "webp"].includes(extension);
  if (!raw && !heic && !regular) {
    throw new Error(
      "Choose JPEG, PNG, WebP, HEIC/HEIF or a listed experimental RAW format.",
    );
  }
  if (!file.size) throw new Error("This file is empty. Choose another photo.");
  const limit = raw ? PHOTO_SETTINGS.maxRawBytes : PHOTO_SETTINGS.maxBytes;
  if (file.size > limit) {
    throw new Error(
      `Choose a ${raw ? "RAW file up to 150" : "photo up to 40"} MiB for this prototype.`,
    );
  }
  if (typeof createImageBitmap !== "function") {
    throw new Error(
      "This browser cannot process photos here. Try a current Safari, Chrome or Firefox.",
    );
  }

  const started = performance.now();
  let source: Blob = file;
  let sourceLabel = "Original · local only";
  let note = "";
  let containerOrientation = 1;
  if (raw) {
    onStage("Extracting embedded RAW preview…");
    const { extractThumbnail } = await import("extract-raw-preview");
    let extracted;
    try {
      extracted = await extractThumbnail(
        new Uint8Array(await file.arrayBuffer()),
        {
          prefer: "largest",
          maxBytes: 40 * 1024 * 1024,
        },
      );
    } catch {
      throw new Error(
        "Could not extract a preview from this RAW file. This camera variant may be unsupported or the file may be damaged. Export a JPEG and try that instead.",
      );
    }
    if (!extracted.found) {
      throw new Error(
        `No usable embedded RAW preview (${extracted.reason}). Export a JPEG and try that instead.`,
      );
    }
    if (extracted.width * extracted.height > PHOTO_SETTINGS.maxPixels) {
      throw new Error(
        "The embedded preview exceeds 50 megapixels. Export a smaller JPEG and try again.",
      );
    }
    source = new Blob([Uint8Array.from(extracted.data)], {
      type: extracted.mimeType,
    });
    sourceLabel = "Embedded RAW preview";
    note =
      "Extracted camera preview, not a full RAW conversion or your edited photo. Dimensions below describe the embedded preview, not the RAW sensor image.";
    if (extracted.orientationSource === "container")
      containerOrientation = extracted.orientation ?? 1;
  }

  onStage(heic ? "Decoding HEIC/HEIF locally…" : "Reading photo…");
  let bitmap: ImageBitmap;
  try {
    // Native decoding first (including HEIC on supporting browsers).
    bitmap = await createImageBitmap(source, {
      imageOrientation: "from-image",
    });
  } catch {
    if (!heic) {
      throw new Error(
        "This image could not be read. It may be damaged or unsupported. Try exporting a JPEG.",
      );
    }
    try {
      // Loaded only for HEIC. The package decodes in its own local worker.
      const { heicTo } = await import("heic-to/csp");
      source = await heicTo({ blob: file, type: "image/jpeg", quality: 0.95 });
      bitmap = await createImageBitmap(source, {
        imageOrientation: "from-image",
      });
    } catch {
      throw new Error(
        "This HEIC/HEIF photo could not be decoded. The codec may be unsupported, the file damaged, or the device short of memory. Export a JPEG and try again.",
      );
    }
  }
  if (heic) {
    sourceLabel = "Decoded HEIC image";
    note =
      "HEIC/HEIF is decoded locally; for multi-image files only one still image is used. Colour and HDR appearance may differ from your camera or Photos app.";
  }
  try {
    const { width, height } = bitmap;
    if (!width || !height || width * height > PHOTO_SETTINGS.maxPixels) {
      throw new Error("Choose a photo up to 50 megapixels for this prototype.");
    }
    if (containerOrientation !== 1) {
      const upright = await orientBitmap(bitmap, containerOrientation);
      bitmap.close();
      bitmap = upright;
      // Normalise the comparison source too, so all three cards agree.
      source = (
        await resize(bitmap, {
          maxEdge: Math.max(bitmap.width, bitmap.height),
          quality: 0.95,
        })
      ).blob;
    }
    onStage("Generating preview…");
    const preview = await resize(bitmap, PHOTO_SETTINGS.preview);
    onStage("Generating thumbnail…");
    const thumbnail = await resize(bitmap, PHOTO_SETTINGS.thumbnail);
    if (heic && source === file) {
      // Browsers that decode HEIC bitmaps may not display HEIC in <img>.
      source = (
        await resize(bitmap, {
          maxEdge: Math.max(bitmap.width, bitmap.height),
          quality: 0.95,
        })
      ).blob;
    }
    return {
      source,
      sourceLabel,
      note,
      width: bitmap.width,
      height: bitmap.height,
      preview,
      thumbnail,
      elapsedMs: performance.now() - started,
    };
  } finally {
    bitmap.close();
  }
}

async function resize(
  bitmap: ImageBitmap,
  settings: { maxEdge: number; quality: number },
): Promise<ProcessedAsset> {
  const scale = Math.min(
    1,
    settings.maxEdge / Math.max(bitmap.width, bitmap.height),
  );
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  try {
    const context = canvas.getContext("2d");
    if (!context)
      throw new Error("Image processing is unavailable in this browser.");
    // JPEG has no alpha channel. Give transparent source pixels a white background.
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, width, height);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, 0, 0, width, height);
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (output) =>
          output
            ? resolve(output)
            : reject(
                new Error(
                  "Could not generate this image. Try a smaller photo.",
                ),
              ),
        "image/jpeg",
        settings.quality,
      );
    });
    if (blob.type !== "image/jpeg")
      throw new Error("This browser could not export a JPEG image.");
    return { blob, width, height };
  } finally {
    // Release the canvas backing store, especially important on mobile devices.
    canvas.width = 0;
    canvas.height = 0;
  }
}

/** Apply orientation inherited from a RAW container, absent from preview EXIF. */
async function orientBitmap(
  bitmap: ImageBitmap,
  orientation: number,
): Promise<ImageBitmap> {
  const swapped = orientation >= 5 && orientation <= 8;
  const canvas = document.createElement("canvas");
  const w = bitmap.width,
    h = bitmap.height;
  canvas.width = swapped ? h : w;
  canvas.height = swapped ? w : h;
  try {
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Could not orient this preview.");
    const transforms: Record<
      number,
      [number, number, number, number, number, number]
    > = {
      2: [-1, 0, 0, 1, w, 0],
      3: [-1, 0, 0, -1, w, h],
      4: [1, 0, 0, -1, 0, h],
      5: [0, 1, 1, 0, 0, 0],
      6: [0, 1, -1, 0, h, 0],
      7: [0, -1, -1, 0, h, w],
      8: [0, -1, 1, 0, 0, w],
    };
    if (transforms[orientation])
      context.setTransform(...transforms[orientation]);
    context.drawImage(bitmap, 0, 0);
    return await createImageBitmap(canvas);
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

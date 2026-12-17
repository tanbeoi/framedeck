# Local image lab

Run `npm run dev` from `frontend/`, then open http://localhost:3000/image-lab.
Choose one photo to compare its local source, preview and thumbnail. For RAW,
the source card shows the extracted camera preview. For HEIC, it shows the
locally decoded image. The selected file size is listed separately. Results
show dimensions, file sizes and processing time (decode and encoding only).
Download links save the generated JPEGs locally.

No image is uploaded or stored in a database or browser storage. Blob URLs are
released on replacement, clearing and unmount. Processing bitmaps and canvas
backing stores are released after use. The original is temporarily displayed
from the local file and never persisted by the app.

## Experimental settings

- Standard inputs: JPEG, PNG, WebP and HEIC/HEIF (`.heic`, `.heif`, `.hif`), at most 40 MiB.
- Experimental embedded previews: Sony ARW, Fujifilm RAF, Canon CR2/CR3,
  Nikon NEF, Adobe DNG, Olympus ORF, Panasonic RW2 and Pentax PEF. Also tries
  TIFF and Photoshop PSD/PSB containers. Input cap: 150 MiB.
- Decoded sources and embedded previews: at most 50 megapixels.
- Select the largest decodable embedded preview up to 40 MiB. Reject files
  without one and ask for a JPEG export; never fall back to uploading originals.
- Preview: longest edge at most 1,920 pixels, JPEG quality 0.85.
- Thumbnail: longest edge at most 320 pixels, JPEG quality 0.75.
- Preserve aspect ratio; never enlarge small sources.
- Apply EXIF orientation during decoding; dimensions describe the oriented image.
- Transparency becomes white; animated inputs produce a still frame.
- RAW extraction copies an existing camera preview, not a full sensor conversion.
  Its resolution and appearance may differ from the RAW or edited image. Small
  previews show a quality notice. Camera support varies within each extension.
- HEIC attempts native browser decoding first, then lazy-loads `heic-to/csp`,
  which performs local decoding in a worker. It uses one still image, not a
  sequence or Live Photo. HDR/colour and metadata preservation are not guaranteed.
- RAW extraction lazy-loads `extract-raw-preview`. Container orientation is
  applied if the embedded preview lacks its own EXIF orientation. Rotated
  comparison sources are re-encoded as JPEG, so their byte sizes can change.
- HEIC's comparison source is a decoded JPEG; its size differs from the input.
  Original RAW sensor dimensions are not inferred from preview dimensions.

The 17 December brief adopts these preview/thumbnail settings; input caps and
experimental camera support still need real-device validation. Decoding precedes the pixel-limit
check, so large files may still stress mobile memory. Resizing and RAW extraction run on the
main thread and can briefly affect responsiveness; HEIC fallback decoding uses
a worker. Colour and encoding depend
on the browser. A generated image may exceed a small source's file size.

## Real-device checklist

Test real photos on desktop and physical phones, especially iPhone Safari and
Android Chrome. Record device/browser, source size and dimensions, processing
time, output sizes and failures. On a phone, localhost refers to the phone;
use the dev server's Network URL on the same trusted Wi-Fi network.

- [ ] Large landscape and portrait photos: sharpness, colour and aspect ratio.
- [ ] EXIF-rotated camera photo: correct orientation for both copies.
- [ ] JPEG, transparent PNG and WebP: usable outputs.
- [ ] Your Sony ARW and Fujifilm RAF files: preview present, correct orientation,
  colour and sufficient resolution. Test more than one camera generation.
- [ ] RAW without a usable preview: JPEG-export message and successful retry.
- [ ] HEIC/HEIF from your phone/camera: orientation, colour and processing time.
- [ ] Small photo: no enlargement.
- [ ] Unsupported, corrupt, empty and oversized files: clear errors and successful retry.
- [ ] Reselect the same file, replace it, clear it and leave the page.
- [ ] Download the copies and judge full-size quality.
- [ ] DevTools Network: no image uploads or remote processing requests.

## Development verification

Lint, typecheck and production build passed. Headless Chrome checked actual
canvas processing using generated landscape, portrait and small fixtures:
4,000 × 3,000 produced 1,920 × 1,440 and 320 × 240 JPEGs. It also checked clear,
corrupt/unsupported/oversized errors, recovery, and a 390-pixel layout without
horizontal overflow. Network monitoring found no uploads or remote requests;
no browser exceptions occurred. A mobile-width screenshot was reviewed.
Additional browser tests used public Sony ILCE-7S ARW, Fujifilm FinePix S5000
RAF and libheif HEIC fixtures: all produced visible JPEG outputs. Synthetic TIFF
fixtures checked all eight container orientation transforms by dimensions and
pixel positions, plus missing-preview and corrupt RAW/HEIC recovery. These are
sample-level checks, not certification of all camera variants. Your own camera
files, Safari and physical-phone performance still require the checklist above.

Fixtures stayed in temporary storage and are not included in the repository:
[RAW fixture catalog](https://github.com/radenkovic/extract-raw-preview/blob/main/scripts/fixtures.yaml),
[HEIC sample](https://github.com/strukturag/libheif/blob/master/examples/example.heic).

Dependencies: [extract-raw-preview](https://github.com/radenkovic/extract-raw-preview)
(MIT), [heic-to](https://github.com/hoppergee/heic-to) (LGPL-3.0, libheif-based).
These are bundled locally; no external conversion service is called. Loading
application code chunks is expected and does not send selected image bytes.

API references: [createImageBitmap](https://developer.mozilla.org/en-US/docs/Web/API/Window/createImageBitmap)
and [canvas.toBlob](https://developer.mozilla.org/en-US/docs/Web/API/HTMLCanvasElement/toBlob).

## Relationship to the current product brief

Image Lab remains local and never uploads a file. The future upload flow retains
the untouched input JPEG separately from these generated images. Do not use a
rotated/re-encoded comparison source as the retained original. RAW inputs upload
only PREVIEW/THUMBNAIL; original RAW bytes are never retained. See [the current
brief](product-brief.md).

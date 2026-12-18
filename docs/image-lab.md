# Local Image Lab — master brief

Run `npm run dev` from `frontend/`, then open http://localhost:3000/image-lab.
Choose one batch quality, then up to five photos for this local experiment.
Processing runs sequentially and shows per-file progress and errors. Successful
files remain available when another file fails. This five-file test limit is
not a final production upload limit.

Nothing is uploaded, saved in PostgreSQL or persisted in browser storage.
The source comparison is local only. Clear, replacement, cancellation and
unmount release blob URLs; cancellation discards an in-flight result and stops
remaining files. Decoders/encoders may finish their current operation first.
Bitmaps and canvas backing stores are released after use.

## Photographer upload choice

| Input / batch choice | Retained download file |
| --- | --- |
| JPEG / Optimised (default) | MASTER JPEG, long edge <=4000px, encoder quality 90% |
| JPEG / Original | ORIGINAL JPEG, exact input bytes and filename |
| RAW / either choice | JPEG MASTER; embedded JPEG kept without recompression within 4000px, otherwise resized at 90% |
| PNG/WebP/HEIC / either choice | MASTER JPEG, <=4000px at 90%; original retention is JPEG-only |

Every successful photo also has PREVIEW (<=1920px, 85%) and THUMBNAIL (<=320px,
75%). Never enlarge smaller sources. Preserve aspect ratio and orientation.
JPEG quality is an encoder setting, not a promise about byte size. A small JPEG
can grow after re-encoding. RAW embedded resolution may be below any target.

The choice is snapshotted for the batch. Each result reports requested mode,
effective retained asset, dimensions, actual sizes and processing time. Local
links download each retained file. A future client downloads that stored file;
clients cannot switch modes or recover an unstored source.

Original JPEG mode retains the actual File, never a canvas export or comparison
copy. Input format is checked using JPEG/PNG/WebP signatures before retaining a
JPEG original. Existing HEIC native/fallback decoding and RAW extraction remain.

## RAW orientation and fidelity

Use the largest usable embedded preview, never full sensor development. A JPEG
within 4000px retains its bytes if it has usable orientation metadata or needs
no rotation. If orientation exists only in the RAW container, copy it into a
minimal JPEG EXIF segment without recompressing pixels. This metadata-only
exception preserves the compressed image while making local viewing/downloads
upright. Embedded EXIF takes precedence over conflicting container orientation.
An extracted PNG preview is encoded into a JPEG master.

No RAW input bytes are part of the returned upload assets. Original sensor
dimensions are not inferred from embedded-preview dimensions. If extraction
fails, request an exported JPEG rather than uploading the RAW file.

## Limits and formats

- JPEG/PNG/WebP/HEIC/HEIF (`.heic`, `.heif`, `.hif`): 40 MiB each.
- Experimental RAW/container formats: ARW, RAF, CR2/CR3, NEF, DNG, ORF, RW2, PEF,
  TIFF and PSD/PSB, up to 150 MiB. Camera variants differ; not all files work.
- Embedded preview cap: 40 MiB; decoded source/preview cap: 50 megapixels.
- Transparency becomes white; animation/multi-image HEIC yields one still image.
- Native HEIC first, then lazy `heic-to/csp` worker fallback. HDR, colour and
  metadata fidelity vary by browser and codec.

Decoding precedes the pixel-limit check, so large files can stress mobile memory.
Resizing/RAW extraction may briefly block the main thread. Test physical devices
before setting real upload batch limits or concurrency.

## Automated verification

From `frontend/`, run `npm run test:image-lab`. It starts an isolated local app
and headless Chrome; no account, R2 or image uploads are used. On non-macOS,
install Chrome and set CHROME_BIN to its executable path. No test dependency is added.

Browser-generated JPEG and embedded-JPEG TIFF fixtures exercise real browser
canvas processing, SHA-256 byte comparisons, mixed batches and image rendering.
Checks cover 4000/1920/320 limits, no enlargement, exact Original JPEG bytes,
unchanged small RAW previews, all eight RAW orientations with quadrant pixels,
metadata-only orientation updates, per-file failure/recovery, clearing and a
390px layout without overflow. These are not certification of all camera models.

Existing Sony/Fujifilm and HEIC sample decoding was validated before this update;
retest your actual files and phone/browser combinations under the new modes.

## Manual acceptance

- [ ] JPEG in both modes: original bytes unchanged only in Original mode; Optimised master <=4000px.
- [ ] Mixed JPEG + Sony/Fujifilm RAW batch in both modes: RAW always produces a JPEG master.
- [ ] RAW preview below/above 4000px: no unnecessary recompression, correct sizing and orientation.
- [ ] EXIF-rotated JPEG and RAW with inherited orientation: all results/downloads upright.
- [ ] PNG/WebP/HEIC: useful JPEG masters and browsing copies; no non-JPEG ORIGINAL.
- [ ] Compare real sharpness/colour and actual byte sizes; small previews get a quality notice.
- [ ] Corrupt/empty/oversized files and missing RAW preview: error per file, remaining files proceed.
- [ ] Replace batch, cancel, clear, reselect same file and navigate away: no stale results.
- [ ] Safari and physical phones, slow devices, landscape/portrait, small files and large camera files.
- [ ] Network panel: no image uploads, external conversion calls or persisted source files.

Dependencies remain extract-raw-preview and heic-to; no external conversion
service is used. The future upload layer must submit only downloadable, preview
and thumbnail—not the source comparison. See [master brief](product-brief.md).

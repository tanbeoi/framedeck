# Private photo uploads

Open a project root or folder, choose **Upload photos**, select a quality setting and one or more files, then press **Upload**. Each verified photo is saved in the current location. Click its thumbnail to open the viewer.

## Setup

Use `frontend/.env.example` for the required variable names. Supabase's secret
key and all R2 credentials stay server-only in `frontend/.env.local` (gitignored).
Keep the R2 bucket private. Its CORS policy needs the exact app origin
(`http://localhost:3000` locally), PUT/GET/HEAD and allowed headers `*`.
Add the deployed origin when deploying. Restart Next.js after changing settings.

Apply migration `20261218000200_verified_photo_uploads.sql` after the six existing
migrations. It adds private reservation bookkeeping and service-only functions;
it does not rewrite existing photos. This migration was applied to the linked FrameDeck project on 18 December 2026. See [database instructions](../supabase/README.md).

## Request flow

1. Browser processes the file and hashes its three JPEG assets. Original quality
   retains exact JPEG input bytes; other formats produce a JPEG MASTER. Original
   RAW sensor files never leave the device.
2. `POST /api/uploads` verifies the signed-in photographer, project and folder,
   then reserves an upload ID and returns five-minute signed PUT URLs for
   server-chosen temporary R2 keys. Only small JSON passes through this endpoint.
3. Browser PUTs the three files directly to private R2 with progress feedback.
4. `POST /api/uploads/:id/complete` checks actual byte lengths, JPEG content type,
   SHA-256, JPEG markers and oriented dimensions. It reads each object through a
   bounded stream; this is metadata/structure verification, not a full JPEG decode.
   Conditional copies preserve exactly the verified object versions at permanent
   keys. Browser PUT links never target saved assets.
5. A server-only database function rechecks live ownership and destination, then
   atomically creates the photo and all three asset rows. A repeated upload ID
   returns the saved photo instead of inserting a duplicate. Failed verification
   never creates a visible photo.

The grid offers THUMBNAIL and the larger signed PREVIEW for lazy image selection based on tile width and screen density and uses justified rows preserving each image’s proportions. A sparse final row keeps its target density. Filenames remain available in the viewer and through accessible button labels. The viewer fits the complete image and its controls within the current screen, including short windows and landscape phones. An opened viewer immediately reuses the displayed grid image, then swaps to decoded PREVIEW and finally the retained MASTER or ORIGINAL, keeping the previous image visible until each upgrade is ready. Command-scroll adjusts desktop density. Zoom past the largest size to open the central visible photo. Escape or Close returns to the grid.

Signed URLs for all three views accompany the permission-checked page, avoiding an API/auth/database round trip on first click. Hover/focus/touch warms the target and adjacent previews in this location with at most two concurrent image loads and a bounded queue; larger retained files are loaded only after opening a photo. Signed GET URLs last three minutes; R2 responses permit private browser caching for two minutes. Expired grants renew through the owner-checked asset endpoint (`type=FULL` resolves the stored quality choice). Client sharing/download features remain later work.

## Retry, cancellation and maintenance

Retry reuses the reservation and prepared blobs. A lost save response is checked
against the reservation before reporting failure. Cancel stops browser requests
and requests removal of unfinished objects; a photo already saved is preserved.
Reservations expire after one hour. Cleanup bookkeeping survives project deletion.

Run from `frontend/` with server credentials configured:

```sh
npm run uploads:cleanup
```

Each run handles up to 50 expired reservations. Repeat while a full batch is
returned. Completed photo objects are preserved; their temporary keys are removed.
Cancelled/expired unfinished uploads have both temporary and uncommitted permanent
keys removed. Run this periodically during development. A scheduled production
cleanup job is not configured yet; configure one before sustained production use.

## Validation

`npm run test:auth:dev` covers upload endpoints with isolated Auth/PostgREST/R2
fixtures, including missing/corrupt objects, conditional-copy races, retry after
database failure, lost save responses, cancellation and another photographer's
access. `supabase/tests/photo_uploads.sql` checks transactional saving and RPC
privileges on disposable PostgreSQL, alongside existing RLS and concurrency tests.
These are distinct from hosted integration and real phone/camera testing.

Together, test a normal camera JPEG at root and in a folder, refresh, open its
preview, try Original JPEG, and check a Sony/Fujifilm RAW. Test interrupted uploads
and verify that another photographer cannot see the photos.

`npm run test:photo-viewer` adds real Chrome checks with stalled previews/full images, failures, expiry, keyboard controls and close races. It uses local mocks; set `CHROME_BIN` if Chrome is not in the standard location.

## Multiple selection

Choose one quality setting for the batch. The browser processes and uploads each file in selection order. A failed item keeps its error and can be retried individually or with the other failures. A retry reuses its reservation when the save outcome is uncertain. Closing the dialog stops the queue and keeps completed photos.

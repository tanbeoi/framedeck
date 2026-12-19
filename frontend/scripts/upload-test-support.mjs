// Local Auth/PostgREST/S3 fixtures. No hosted users, objects or rows are touched.
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
export const JPEG = Buffer.from(
  "/9j/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAAIABADASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAABAX/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCyAjAv/9k=",
  "base64",
);
const hash = (data) => createHash("sha256").update(data).digest("hex");
const etag = (data) => '"' + createHash("md5").update(data).digest("hex") + '"';
export function uploadMock({ projects, photos, folders }) {
  const state = {
    objects: new Map(),
    reservations: new Map(),
    saveUnavailable: false,
    ambiguousSave: false,
    tamperBeforeCopy: false,
  };
  const fail = (res, code, status = 403) => {
    res.statusCode = status;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ code, message: "Mock upload rejection" }));
    return true;
  };
  function storage(req, res, payload) {
    const url = new URL(req.url, "http://mock");
    if (!url.pathname.startsWith("/framedeck-test/")) return false;
    const key = decodeURIComponent(
      url.pathname.slice("/framedeck-test/".length),
    );
    const error = (code, status) => {
      res.statusCode = status;
      res.setHeader("Content-Type", "application/xml");
      res.end(`<Error><Code>${code}</Code></Error>`);
      return true;
    };
    res.setHeader("Content-Type", "image/jpeg");
    res.setHeader("Access-Control-Allow-Origin", "http://localhost:3112");
    res.setHeader("Access-Control-Allow-Headers", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET,PUT,HEAD");
    if (req.method === "OPTIONS") {
      res.end();
      return true;
    }
    if (req.method === "PUT") {
      const copy = req.headers["x-amz-copy-source"];
      if (copy) {
        const sourceKey = decodeURIComponent(copy).replace(
          /^\/?framedeck-test\//,
          "",
        );
        let source = state.objects.get(sourceKey);
        if (state.tamperBeforeCopy) {
          state.tamperBeforeCopy = false;
          source = {
            bytes: Buffer.from("changed after verification"),
            type: "image/jpeg",
          };
          state.objects.set(sourceKey, source);
        }
        if (!source) return error("NoSuchKey", 404);
        if (req.headers["x-amz-copy-source-if-match"] !== etag(source.bytes))
          return error("PreconditionFailed", 412);
        state.objects.set(key, { ...source, bytes: Buffer.from(source.bytes) });
        res.setHeader("Content-Type", "application/xml");
        res.end(
          `<CopyObjectResult><ETag>${etag(source.bytes).replaceAll('"', "&quot;")}</ETag><LastModified>2026-12-18T00:00:00Z</LastModified></CopyObjectResult>`,
        );
        return true;
      }
      assert.match(
        url.searchParams.get("X-Amz-SignedHeaders") ?? "",
        /content-type/,
      );
      assert.match(
        url.searchParams.get("X-Amz-SignedHeaders") ?? "",
        /content-length/,
      );
      assert.ok(Number(url.searchParams.get("X-Amz-Expires")) <= 300);
      state.objects.set(key, {
        bytes: payload,
        type: req.headers["content-type"],
      });
      res.setHeader("ETag", etag(payload));
      res.end();
      return true;
    }
    if (req.method === "DELETE") {
      state.objects.delete(key);
      res.statusCode = 204;
      res.end();
      return true;
    }
    const object = state.objects.get(key);
    if (!object) return error("NoSuchKey", 404);
    if (
      req.headers["if-match"] &&
      req.headers["if-match"] !== etag(object.bytes)
    )
      return error("PreconditionFailed", 412);
    res.setHeader("ETag", etag(object.bytes));
    res.setHeader("Content-Length", object.bytes.length);
    res.setHeader("Content-Type", object.type);
    res.end(req.method === "HEAD" ? undefined : object.bytes);
    return true;
  }
  function rpc(req, res, data) {
    const name = new URL(req.url, "http://mock").pathname.split("/").at(-1);
    if (
      ![
        "start_photo_upload",
        "get_photo_upload",
        "finish_photo_upload",
        "cancel_photo_upload",
      ].includes(name)
    )
      return false;
    if (req.headers.apikey !== "sb_secret_local_test_only")
      return fail(res, "42501");
    let item = state.reservations.get(data.p_upload_id);
    const ownsProject = (id) =>
      projects.some((p) => p.id === id && p.user_id === data.p_owner_id);
    if (name === "start_photo_upload") {
      const m = data.p_manifest;
      if (!ownsProject(m.projectId)) return fail(res, "42501");
      if (
        m.folderId &&
        !folders.some(
          (f) => f.id === m.folderId && f.project_id === m.projectId,
        )
      )
        return fail(res, "23503", 409);
      if (
        item &&
        (item.owner_id !== data.p_owner_id ||
          JSON.stringify(item.manifest) !== JSON.stringify(m))
      )
        return fail(res, "42501");
      if (!item) {
        item = {
          id: data.p_upload_id,
          owner_id: data.p_owner_id,
          project_id: m.projectId,
          manifest: m,
          status: "pending",
          expires_at: new Date(Date.now() + 3600000).toISOString(),
        };
        state.reservations.set(item.id, item);
      }
      if (
        item.status === "cancelled" ||
        (item.status === "pending" && Date.parse(item.expires_at) < Date.now())
      )
        return fail(res, "22023", 400);
    } else if (name === "get_photo_upload") {
      if (
        !item ||
        item.owner_id !== data.p_owner_id ||
        !ownsProject(item.project_id)
      )
        item = null;
    } else if (name === "cancel_photo_upload") {
      if (!item || item.owner_id !== data.p_owner_id)
        return fail(res, "P0002", 404);
      if (item.status === "ready") {
        res.end("false");
        return true;
      }
      item.status = "cancelled";
      res.end("true");
      return true;
    } else {
      if (
        !item ||
        item.owner_id !== data.p_owner_id ||
        !ownsProject(item.project_id)
      )
        return fail(res, "42501");
      if (state.saveUnavailable) return fail(res, "MOCK_UNAVAILABLE", 503);
      if (item.status === "ready") {
        res.end(JSON.stringify(item.id));
        return true;
      }
      if (item.status !== "pending" || Date.parse(item.expires_at) < Date.now())
        return fail(res, "22023", 400);
      const m = item.manifest;
      if (
        m.folderId &&
        !folders.some(
          (f) => f.id === m.folderId && f.project_id === m.projectId,
        )
      )
        return fail(res, "23503", 409);
      photos.push({
        id: item.id,
        project_id: m.projectId,
        folder_id: m.folderId,
        original_filename: m.filename,
        upload_quality: m.uploadQuality,
        media_assets: m.assets.map((a) => ({
          photo_id: item.id,
          asset_type: a.assetType,
          storage_path: `photos/${item.owner_id}/${m.projectId}/${item.id}/${a.assetType.toLowerCase()}.jpg`,
          width: a.width,
          height: a.height,
          file_size: a.byteSize,
          mime_type: "image/jpeg",
        })),
      });
      item.status = "ready";
      if (state.ambiguousSave) {
        state.ambiguousSave = false;
        return fail(res, "MOCK_LOST_RESPONSE", 503);
      }
      res.end(JSON.stringify(item.id));
      return true;
    }
    res.end(JSON.stringify(item));
    return true;
  }
  function assets(req, res, identity) {
    const url = new URL(req.url, "http://mock");
    if (!url.pathname.endsWith("/media_assets")) return false;
    const rows = photos
      .filter((ph) =>
        projects.some(
          (p) => p.id === ph.project_id && p.user_id === identity?.id,
        ),
      )
      .flatMap((ph) => ph.media_assets ?? [])
      .filter((a) =>
        [...url.searchParams].every(
          ([k, v]) =>
            !["photo_id", "asset_type"].includes(k) || v === "eq." + a[k],
        ),
      );
    res.end(
      JSON.stringify(
        req.headers.accept?.includes("vnd.pgrst.object")
          ? (rows[0] ?? null)
          : rows,
      ),
    );
    return true;
  }
  return { ...state, state, storage, rpc, assets };
}
export async function uploadChecks({
  request,
  base,
  post,
  jar,
  user,
  otherUser,
  create,
  projects,
  photos,
  folders,
  fixture,
  onReady,
}) {
  const savedJar = new Map(jar);
  const project = (await (await create({ name: "Photo upload test" })).json())
    .project;
  const call = (path, body, origin = base) =>
    request(path, {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  const manifest = (quality = "OPTIMISED", format = "JPEG") => ({
    projectId: project.id,
    folderId: null,
    filename: format === "RAW" ? "camera.ARW" : "camera.jpg",
    inputFormat: format,
    uploadQuality: quality,
    originalWidth: format === "RAW" ? null : 16,
    originalHeight: format === "RAW" ? null : 8,
    assets: [
      quality === "ORIGINAL" ? "ORIGINAL" : "MASTER",
      "PREVIEW",
      "THUMBNAIL",
    ].map((assetType) => ({
      assetType,
      width: 16,
      height: 8,
      byteSize: JPEG.length,
      sha256: hash(JPEG),
    })),
  });
  const start = (m = manifest(), id = randomUUID()) =>
    call("/api/uploads", { id, manifest: m });
  const send = async (response) => {
    assert.equal(
      response.status,
      201,
      response.ok ? undefined : await response.clone().text(),
    );
    const value = await response.json();
    for (const file of value.uploads)
      assert.equal(
        (
          await fetch(file.url, {
            method: "PUT",
            headers: file.headers,
            body: JPEG,
          })
        ).status,
        200,
      );
    return value;
  };
  const complete = (id) => call(`/api/uploads/${id}/complete`, {});
  assert.equal(
    (
      await call(
        "/api/uploads",
        { id: randomUUID(), manifest: manifest() },
        "https://other.example",
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await start({
        ...manifest(),
        inputFormat: "RAW",
        uploadQuality: "ORIGINAL",
      })
    ).status,
    400,
  );
  assert.equal(
    (await start({ ...manifest(), assets: manifest().assets.slice(1) })).status,
    400,
  );
  assert.equal(
    (
      await start({
        ...manifest(),
        projectId: projects.find((p) => p.user_id === otherUser.id).id,
      })
    ).status,
    404,
  );
  const incomplete = await start();
  assert.equal(incomplete.status, 201);
  const reserved = await incomplete.json();
  assert.equal((await complete(reserved.id)).status, 409);
  assert.ok(!photos.some((p) => p.id === reserved.id));
  const first = await send(await start(manifest(), reserved.id));
  const assetsPath = (id) => `/api/projects/${project.id}/photos/${id}/assets`;
  {
    const response = await complete(first.id);
    assert.equal(response.status, 200, await response.text());
  }
  assert.equal((await complete(first.id)).status, 200);
  assert.equal(photos.filter((p) => p.id === first.id).length, 1);
  assert.match(
    await (await request(`/dashboard/projects/${project.id}`)).text(),
    /camera.jpg/,
  );
  const signed = await (await request(assetsPath(first.id))).json();
  assert.ok(signed.url.includes("X-Amz-Signature"));
  assert.ok(!signed.storage_path);
  assert.equal((await fetch(signed.url)).status, 200);
  assert.equal(
    (await request(assetsPath(first.id) + "?type=ORIGINAL")).status,
    400,
  );
  const full = await (
    await request(assetsPath(first.id) + "?type=FULL")
  ).json();
  assert.ok(new URL(full.url).pathname.endsWith("/master.jpg"));
  assert.equal((await fetch(full.url)).status, 200);
  const original = await send(await start(manifest("ORIGINAL")));
  assert.equal((await complete(original.id)).status, 200);
  const fullOriginal = await (
    await request(assetsPath(original.id) + "?type=FULL")
  ).json();
  assert.ok(new URL(fullOriginal.url).pathname.endsWith("/original.jpg"));
  assert.equal((await fetch(fullOriginal.url)).status, 200);
  if (onReady)
    await onReady({
      projectId: project.id,
      photoId: first.id,
      originalId: original.id,
    });
  const published = fixture.state.objects.get(
    `photos/${user.id}/${project.id}/${original.id}/original.jpg`,
  ).bytes;
  assert.equal(hash(published), hash(JPEG));
  // A still-valid PUT URL can change staging only, never the stored photo.
  await fetch(original.uploads[0].url, {
    method: "PUT",
    headers: original.uploads[0].headers,
    body: Buffer.alloc(JPEG.length, 7),
  });
  assert.equal(
    hash(
      fixture.state.objects.get(
        `photos/${user.id}/${project.id}/${original.id}/original.jpg`,
      ).bytes,
    ),
    hash(JPEG),
  );
  console.log(
    "PASS upload validation, missing-file rejection, idempotent saves, exact Original bytes and immutable published keys",
  );
  const raw = await send(await start(manifest("OPTIMISED", "RAW")));
  fixture.state.saveUnavailable = true;
  assert.equal((await complete(raw.id)).status, 503);
  assert.ok(!photos.some((p) => p.id === raw.id));
  fixture.state.saveUnavailable = false;
  assert.equal((await complete(raw.id)).status, 200);
  const lost = await send(await start());
  fixture.state.ambiguousSave = true;
  assert.equal((await complete(lost.id)).status, 200);
  assert.equal(
    (
      await request(`/api/uploads/${lost.id}`, {
        method: "DELETE",
        headers: { Origin: base },
      })
    ).status,
    200,
  );
  assert.ok(
    fixture.state.objects.has(
      `photos/${user.id}/${project.id}/${lost.id}/master.jpg`,
    ),
  );
  const race = await send(await start());
  fixture.state.tamperBeforeCopy = true;
  assert.equal((await complete(race.id)).status, 503);
  assert.ok(!photos.some((p) => p.id === race.id));
  await send(await start(manifest(), race.id));
  assert.equal((await complete(race.id)).status, 200);
  const corrupt = await send(await start());
  const badKey = `uploads/${user.id}/${project.id}/${corrupt.id}/preview.jpg`;
  fixture.state.objects.get(badKey).bytes = Buffer.alloc(JPEG.length, 0);
  assert.equal((await complete(corrupt.id)).status, 400);
  assert.ok(!photos.some((p) => p.id === corrupt.id));
  assert.ok(
    ![...fixture.state.objects.keys()].some((k) => k.includes(corrupt.id)),
  );
  const cancel = await send(await start());
  assert.equal(
    (
      await request(`/api/uploads/${cancel.id}`, {
        method: "DELETE",
        headers: { Origin: base },
      })
    ).status,
    200,
  );
  assert.equal((await complete(cancel.id)).status, 410);
  console.log(
    "PASS retry after DB outage/lost save response, conditional-copy race protection, checksum rejection and cancellation cleanup",
  );
  const folder = (
    await (
      await call(`/api/projects/${project.id}/folders`, { name: "Uploads" })
    ).json()
  ).folder;
  const nested = await send(
    await start({ ...manifest(), folderId: folder.id }),
  );
  assert.equal((await complete(nested.id)).status, 200);
  assert.equal(photos.find((p) => p.id === nested.id).folder_id, folder.id);
  const removed = await send(
    await start({ ...manifest(), folderId: folder.id }),
  );
  folders.splice(folders.indexOf(folder), 1);
  assert.equal((await complete(removed.id)).status, 409);
  jar.clear();
  await post("sign-in", {
    email: otherUser.email,
    password: "test-password-123",
  });
  assert.equal((await complete(first.id)).status, 404);
  assert.equal((await request(assetsPath(first.id))).status, 404);
  assert.equal(
    (await request(assetsPath(first.id) + "?type=FULL")).status,
    404,
  );
  assert.equal(
    (
      await request(`/api/uploads/${first.id}`, {
        method: "DELETE",
        headers: { Origin: base },
      })
    ).status,
    404,
  );
  await post("sign-out");
  assert.equal((await start()).status, 401);
  assert.equal((await complete(first.id)).status, 401);
  assert.equal((await request(assetsPath(first.id))).status, 401);
  jar.clear();
  for (const [key, value] of savedJar) jar.set(key, value);
  console.log(
    "PASS folder destination rechecks, anonymous denial and two-photographer upload/view/cancel isolation",
  );
  for (let i = photos.length - 1; i >= 0; i--)
    if (photos[i].project_id === project.id) photos.splice(i, 1);
  assert.equal(
    (
      await request("/api/projects/" + project.id, {
        method: "DELETE",
        headers: { Origin: base },
      })
    ).status,
    200,
  );
}

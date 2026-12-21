// Isolated HTTP integration test. No real Supabase account, email or database writes.
import assert from "node:assert/strict";
import { testPhotoViewer } from "./test-photo-viewer.mjs";
import { uploadMock, uploadChecks } from "./upload-test-support.mjs";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFile, writeFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";

let mockUrl;
let token;
let refreshes = 0;
const tokens = new Map();
const projects = [];
const folders = [];
const photos = [];
const blockedProjects = new Set();
const blockedFolders = new Set();
let databaseUnavailable = false;
const user = {
  id: "00000000-0000-0000-0000-000000000001",
  email: "test@example.test",
  aud: "authenticated",
  role: "authenticated",
  app_metadata: { provider: "email", providers: ["email"] },
  user_metadata: { name: "Test" },
  created_at: new Date().toISOString(),
};
const otherUser = {
  ...user,
  id: "00000000-0000-0000-0000-000000000002",
  email: "other@example.test",
};
function jwt(exp = Math.floor(Date.now() / 1000) + 3600, identity = user) {
  return [
    Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString(
      "base64url",
    ),
    Buffer.from(
      JSON.stringify({
        iss: mockUrl + "/auth/v1",
        sub: identity.id,
        email: identity.email,
        role: "authenticated",
        aud: "authenticated",
        iat: Math.floor(Date.now() / 1000) - 100,
        exp,
      }),
    ).toString("base64url"),
    "test-signature",
  ].join(".");
}
function session(identity = user) {
  token = jwt(undefined, identity);
  tokens.set(token, identity);
  return {
    access_token: token,
    refresh_token: "mock-refresh",
    token_type: "bearer",
    expires_in: 3600,
    user: identity,
  };
}
const uploadFixture = uploadMock({ projects, photos, folders });
const mock = createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const payload = Buffer.concat(chunks);
  if (uploadFixture.storage(req, res, payload)) return;
  const body = payload.toString("utf8");
  const data = body ? JSON.parse(body) : {};
  res.setHeader("Content-Type", "application/json");
  const reject = () => {
    res.statusCode = 400;
    res.end(
      JSON.stringify({
        error_code: "invalid_credentials",
        msg: "Invalid login credentials",
      }),
    );
  };
  if (uploadFixture.rpc(req, res, data)) return;
  if (
    uploadFixture.assets(
      req,
      res,
      tokens.get(req.headers.authorization?.replace("Bearer ", "")),
    )
  )
    return;
  if (req.url.startsWith("/auth/v1/signup")) {
    assert.ok(data.code_challenge);
    res.end(JSON.stringify({ user, session: null }));
  } else if (req.url.includes("grant_type=password")) {
    if (data.password !== "test-password-123") return reject();
    res.end(
      JSON.stringify(
        session(data.email === otherUser.email ? otherUser : user),
      ),
    );
  } else if (req.url.includes("grant_type=pkce")) {
    if (data.auth_code !== "valid-code") return reject();
    res.end(JSON.stringify(session()));
  } else if (req.url.includes("grant_type=refresh_token")) {
    refreshes++;
    res.end(JSON.stringify(session()));
  } else if (req.url.startsWith("/auth/v1/user")) {
    const identity = tokens.get(
      req.headers.authorization?.replace("Bearer ", ""),
    );
    if (!identity) return reject();
    res.end(JSON.stringify(identity));
  } else if (req.url.startsWith("/rest/v1/rpc/delete_empty_project")) {
    const identity = tokens.get(
      req.headers.authorization?.replace("Bearer ", ""),
    );
    const project = projects.find(
      (p) => p.id === data.p_project_id && p.user_id === identity?.id,
    );
    if (!project) {
      res.statusCode = 404;
      return res.end(JSON.stringify({ code: "P0002", message: "Not found" }));
    }
    if (
      blockedProjects.has(project.id) ||
      photos.some((ph) => ph.project_id === project.id)
    ) {
      res.statusCode = 409;
      return res.end(
        JSON.stringify({ code: "23503", message: "Contains photos" }),
      );
    }
    projects.splice(projects.indexOf(project), 1);
    for (let i = folders.length - 1; i >= 0; i--)
      if (folders[i].project_id === project.id) folders.splice(i, 1);
    res.end(JSON.stringify(project.id));
  } else if (
    req.url.startsWith("/rest/v1/projects") ||
    req.url.startsWith("/rest/v1/folders") ||
    req.url.startsWith("/rest/v1/photos")
  ) {
    const identity = tokens.get(
      req.headers.authorization?.replace("Bearer ", ""),
    );
    if (!identity) return reject();
    if (databaseUnavailable) {
      res.statusCode = 503;
      return res.end(JSON.stringify({ message: "Mock database unavailable" }));
    }
    const url = new URL(req.url, mockUrl);
    const isProject = url.pathname.endsWith("/projects");
    const table = isProject
      ? projects
      : url.pathname.endsWith("/photos")
        ? photos
        : folders;
    const owns = (row) =>
      isProject
        ? row.user_id === identity.id
        : projects.some(
            (p) => p.id === row.project_id && p.user_id === identity.id,
          );
    const matches = (row) =>
      [...url.searchParams].every(
        ([key, value]) =>
          ![
            "id",
            "user_id",
            "project_id",
            "parent_folder_id",
            "folder_id",
          ].includes(key) ||
          value === "eq." + row[key] ||
          (value === "is.null" && row[key] === null),
      );
    const result = () =>
      table.filter((row) => owns(row) && matches(row)).toReversed();
    const send = (rows) =>
      res.end(
        JSON.stringify(
          req.headers.accept?.includes("vnd.pgrst.object")
            ? (rows[0] ?? null)
            : rows,
        ),
      );
    if (req.method === "POST") {
      if (isProject)
        assert.equal(
          data.user_id,
          identity.id,
          "Inserted owner must be verified user",
        );
      else {
        assert.ok(
          projects.some(
            (p) => p.id === data.project_id && p.user_id === identity.id,
          ),
        );
        assert.ok(
          data.parent_folder_id === null ||
            folders.some(
              (f) =>
                f.id === data.parent_folder_id &&
                f.project_id === data.project_id,
            ),
        );
      }
      let nextId = table.length + 1;
      while (table.some((row) => Number(row.id.slice(-12)) === nextId))
        nextId++;
      const row = {
        ...data,
        id: `${isProject ? "10000000" : "20000000"}-0000-0000-0000-${String(nextId).padStart(12, "0")}`,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      table.push(row);
      res.statusCode = 201;
      return send([row]);
    }
    if (req.method === "PATCH") {
      const rows = result();
      for (const row of rows) {
        let parent = data.parent_folder_id;
        const seen = new Set([row.id]);
        while (parent) {
          if (seen.has(parent)) {
            res.statusCode = 409;
            return res.end(JSON.stringify({ code: "23514", message: "Cycle" }));
          }
          seen.add(parent);
          parent = folders.find((f) => f.id === parent)?.parent_folder_id;
        }
        Object.assign(row, data);
      }
      return send(rows);
    }
    if (req.method === "DELETE") {
      const rows = result();
      if (isProject) throw Error("Projects must use guarded RPC");
      if (
        rows.some(
          (row) =>
            blockedFolders.has(row.id) ||
            folders.some((f) => f.parent_folder_id === row.id) ||
            photos.some((p) => p.folder_id === row.id),
        )
      ) {
        res.statusCode = 409;
        return res.end(
          JSON.stringify({ code: "23503", message: "Referenced folder" }),
        );
      }
      rows.forEach((row) => table.splice(table.indexOf(row), 1));
      return send(rows);
    }
    if (isProject)
      assert.equal(
        url.searchParams.get("user_id"),
        `eq.${identity.id}`,
        "Every project read must filter verified owner",
      );
    send(result());
  } else if (req.url.startsWith("/auth/v1/logout")) {
    res.statusCode = 204;
    res.end();
  } else {
    res.statusCode = 404;
    res.end("{}");
  }
});
mock.listen(0, "127.0.0.1");
await once(mock, "listening");
mockUrl = `http://127.0.0.1:${mock.address().port}`;
const port = 3112;
const base = `http://localhost:${port}`;
const env = {
  ...process.env,
  FRAMEDECK_TEST_DIST_DIR: ".next-auth-test",
  NEXT_PUBLIC_SUPABASE_URL: mockUrl,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_local_test_only",
  SUPABASE_SECRET_KEY: "sb_secret_local_test_only",
  R2_ENDPOINT: mockUrl,
  R2_BUCKET_NAME: "framedeck-test",
  R2_ACCESS_KEY_ID: "test-access-key",
  R2_SECRET_ACCESS_KEY: "test-secret",
};
const dev = process.argv.includes("--dev");
const originalTsconfig = await readFile("tsconfig.json", "utf8");
if (!dev) {
  const build = spawn(
    process.execPath,
    ["node_modules/next/dist/bin/next", "build"],
    { env, stdio: ["ignore", "pipe", "pipe"] },
  );
  let buildOutput = "";
  build.stdout.on("data", (b) => (buildOutput += b));
  build.stderr.on("data", (b) => (buildOutput += b));
  await once(build, "exit");
  await writeFile("tsconfig.json", originalTsconfig);
  if (build.exitCode !== 0) {
    mock.close();
    throw Error(buildOutput);
  }
}
const app = spawn(
  process.execPath,
  [
    "node_modules/next/dist/bin/next",
    dev ? "dev" : "start",
    "--port",
    String(port),
  ],
  { env, stdio: ["ignore", "pipe", "pipe"] },
);
let output = "";
app.stdout.on("data", (b) => (output += b));
app.stderr.on("data", (b) => (output += b));
const jar = new Map();
async function request(path, options = {}) {
  const response = await fetch(base + path, {
    redirect: "manual",
    ...options,
    headers: {
      Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; "),
      ...options.headers,
    },
  });
  for (const cookie of response.headers.getSetCookie()) {
    const [pair] = cookie.split(";");
    const index = pair.indexOf("=");
    const k = pair.slice(0, index),
      v = pair.slice(index + 1);
    if (v) jar.set(k, v);
    else jar.delete(k);
  }
  return response;
}
const post = (action, fields = {}, origin = base) =>
  request("/api/auth/" + action, {
    method: "POST",
    headers: {
      Origin: origin,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams(fields),
  });
const location = (r) => new URL(r.headers.get("Location"), base);
async function dashboardDenied() {
  const r = await request("/dashboard");
  const body = await r.text();
  assert.ok(
    (r.status === 307 && location(r).pathname === "/sign-in") ||
      body.includes("NEXT_REDIRECT"),
  );
  assert.ok(!body.includes("Signed in as test@example.test"));
}
try {
  let ready = false;
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(base + "/")).ok) {
        ready = true;
        break;
      }
    } catch {}
    await delay(200);
  }
  assert.ok(ready, output);
  await dashboardDenied();
  console.log("PASS anonymous dashboard blocked");
  assert.equal((await request("/api/projects")).status, 401);
  assert.equal(
    (
      await request("/api/projects", {
        method: "POST",
        headers: { Origin: base, "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Anonymous" }),
      })
    ).status,
    401,
  );
  console.log("PASS anonymous project reads and writes rejected");
  assert.match(await (await request("/sign-in")).text(), /Welcome back/);
  assert.match(await (await request("/sign-up")).text(), /Create account/);
  assert.equal(
    (await post("sign-in", {}, "https://other.example")).status,
    403,
  );
  console.log("PASS cross-origin writes blocked");
  assert.equal((await request("/api/auth/sign-out")).status, 405);
  console.log("PASS GET cannot sign out");
  assert.equal(
    location(
      await post("sign-in", { email: "bad", password: "x" }),
    ).searchParams.get("error"),
    "invalid",
  );
  assert.equal(
    location(
      await post("sign-in", { email: user.email, password: "wrong" }),
    ).searchParams.get("error"),
    "credentials",
  );
  console.log("PASS invalid input and wrong credentials handled");
  assert.equal(
    location(
      await post("sign-up", {
        name: "Test",
        email: user.email,
        password: "test-password-123",
      }),
    ).searchParams.get("message"),
    "check-email",
  );
  assert.ok([...jar.keys()].some((k) => k.endsWith("code-verifier")));
  console.log(
    "PASS signup saves PKCE verifier and asks for email confirmation",
  );
  let r = await request(
    "/auth/callback?code=valid-code&next=https://other.example",
  );
  assert.equal(location(r).pathname, "/dashboard");
  assert.equal(location(r).origin, base);
  console.log("PASS confirmation creates session; external redirect ignored");
  r = await request("/dashboard");
  assert.match(await r.text(), /Signed in as/);
  console.log("PASS verified user sees workspace");
  for (const path of ["/dashboard", "/", "/image-lab"]) {
    const html = await (await request(path)).text();
    assert.match(html, /class="account-signout"[^>]*>Sign out/);
    assert.doesNotMatch(html, /<a\b[^>]*href="\/sign-in"/);
  }
  console.log(
    "PASS signed-in header shows signout across workspace and public pages",
  );
  r = await post("sign-out");
  assert.equal(location(r).searchParams.get("message"), "signed-out");
  await dashboardDenied();
  console.log("PASS signout clears session and blocks workspace");
  for (const path of ["/", "/image-lab"]) {
    const html = await (await request(path)).text();
    assert.match(html, /<a\b[^>]*href="\/sign-in"/);
    assert.doesNotMatch(html, /class="account-signout"/);
  }
  console.log("PASS signed-out header shows signin on public pages");
  r = await post("sign-in", {
    email: user.email,
    password: "test-password-123",
  });
  assert.equal(location(r).pathname, "/dashboard");
  assert.match(await (await request("/dashboard")).text(), /Signed in as/);
  console.log("PASS password login persists across refresh");
  const create = (body, origin = base) =>
    request("/api/projects", {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  assert.equal(
    (await create({ name: "Cross-site" }, "https://other.example")).status,
    403,
  );
  assert.equal((await create({ name: "   " })).status, 400);
  assert.equal((await create({ name: "x".repeat(201) })).status, 400);
  assert.equal(
    (await create({ name: "Valid", description: "x".repeat(10001) })).status,
    400,
  );
  assert.equal(
    (
      await request("/api/projects", {
        method: "POST",
        headers: { Origin: base, "Content-Type": "application/json" },
        body: "not json",
      })
    ).status,
    400,
  );
  console.log("PASS project validation and cross-origin protection");
  const created = await create({
    name: "  Wedding shoot  ",
    description: "  A real description  ",
    user_id: otherUser.id,
  });
  assert.equal(created.status, 201);
  const saved = (await created.json()).project;
  assert.equal(saved.name, "Wedding shoot");
  assert.equal(saved.description, "A real description");
  assert.equal(projects[0].user_id, user.id);
  for (let i = 0; i < 2; i++) {
    const listed = await request("/api/projects?user_id=" + otherUser.id);
    assert.match(listed.headers.get("cache-control"), /no-store/);
    assert.equal((await listed.json()).projects[0].id, saved.id);
  }
  const dashboard = await (await request("/dashboard")).text();
  assert.match(dashboard, /Wedding shoot/);
  assert.doesNotMatch(dashboard, /No projects yet/);
  console.log(
    "PASS verified ownership ignores spoofed ID and persists across reloads",
  );
  databaseUnavailable = true;
  assert.equal((await create({ name: "Failure" })).status, 503);
  assert.equal(projects.length, 1);
  const failedList = await (await request("/dashboard")).text();
  assert.match(failedList, /could not be loaded/);
  assert.doesNotMatch(failedList, /No projects yet/);
  databaseUnavailable = false;
  assert.equal((await create({ name: "Retry success" })).status, 201);
  console.log("PASS database failure is not an empty list; retry succeeds");
  const firstJar = new Map(jar);
  jar.clear();
  await post("sign-in", {
    email: otherUser.email,
    password: "test-password-123",
  });
  assert.equal(
    (await (await request("/api/projects?user_id=" + user.id)).json()).projects
      .length,
    0,
  );
  const otherDashboard = await (await request("/dashboard")).text();
  assert.doesNotMatch(otherDashboard, /Wedding shoot/);
  assert.match(otherDashboard, /No projects yet/);
  await create({ name: "Second photographer" });
  assert.equal(projects[2].user_id, otherUser.id);
  jar.clear();
  for (const [k, v] of firstJar) jar.set(k, v);
  const ownProjects = (await (await request("/api/projects")).json()).projects;
  assert.equal(ownProjects.length, 2);
  assert.ok(ownProjects.every((p) => p.user_id === user.id));
  console.log("PASS two photographers see only their own saved projects");
  const folderBase = `/api/projects/${saved.id}/folders`;
  const folderCreate = (body, origin = base) =>
    request(folderBase, {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  assert.equal((await request(`/api/projects/${projects[2].id}`)).status, 404);
  assert.equal(
    (await request(`/api/projects/${projects[2].id}/folders`)).status,
    404,
  );
  assert.equal(
    (
      await request(`/api/projects/${projects[2].id}/folders`, {
        method: "POST",
        headers: { Origin: base, "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Stolen" }),
      })
    ).status,
    404,
  );
  assert.equal(
    (
      await request(`/api/projects/${projects[2].id}`, {
        method: "DELETE",
        headers: { Origin: base },
      })
    ).status,
    404,
  );
  assert.equal((await folderCreate({ name: "  " })).status, 400);
  assert.equal((await folderCreate({ name: "x".repeat(201) })).status, 400);
  assert.equal(
    (await folderCreate({ name: "Cross-site" }, "https://other.example"))
      .status,
    403,
  );
  const folderResponse = await folderCreate({
    name: "  First Edit  ",
    project_id: projects[2].id,
    parent_folder_id: null,
    type: "RAW",
  });
  assert.equal(folderResponse.status, 201);
  const folder = (await folderResponse.json()).folder;
  assert.equal(folder.name, "First Edit");
  assert.equal(folder.project_id, saved.id);
  assert.equal(folder.parent_folder_id, null);
  assert.equal(folders[0].type, undefined, "No folder types");
  for (let i = 0; i < 2; i++)
    assert.equal(
      (await (await request(folderBase)).json()).folders[0].id,
      folder.id,
    );
  assert.match(
    await (await request(`/dashboard/projects/${saved.id}`)).text(),
    /First Edit/,
  );
  assert.match(
    await (
      await request(`/dashboard/projects/${saved.id}/folders/${folder.id}`)
    ).text(),
    /Photos in/,
  );
  assert.equal(
    (await request(`/api/projects/${projects[1].id}/folders/${folder.id}`))
      .status,
    404,
  );
  assert.equal(
    (
      await request(`/api/projects/${projects[1].id}/folders/${folder.id}`, {
        method: "DELETE",
        headers: { Origin: base },
      })
    ).status,
    404,
  );
  assert.equal((await request(`/api/projects/not-a-uuid/folders`)).status, 404);
  console.log(
    "PASS root folders persist, open, ignore spoofed fields and enforce parent/owner scope",
  );
  const folderEndpoint = folderBase + "/" + folder.id;
  const updateFolder = (id, body, origin = base) =>
    request(folderBase + "/" + id, {
      method: "PATCH",
      headers: { Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  assert.equal(
    (await folderCreate({ name: "Bad parent", parent_folder_id: "spoofed" }))
      .status,
    400,
  );
  const nestedResponse = await folderCreate({
    name: "Nested ceremony",
    parent_folder_id: folder.id,
  });
  assert.equal(nestedResponse.status, 201);
  const nested = (await nestedResponse.json()).folder;
  assert.equal((await (await request(folderBase)).json()).folders.length, 1);
  assert.equal(
    (
      await (
        await request(folderBase + "?parent_folder_id=" + folder.id)
      ).json()
    ).folders[0].id,
    nested.id,
  );
  assert.equal(
    (await updateFolder(folder.id, { parent_folder_id: nested.id })).status,
    409,
  );
  assert.equal(
    (await updateFolder(folder.id, { parent_folder_id: folder.id })).status,
    409,
  );
  assert.equal((await updateFolder(folder.id, { name: " " })).status, 400);
  assert.equal(
    (
      await updateFolder(
        folder.id,
        { name: "Wrong origin" },
        "https://other.example",
      )
    ).status,
    403,
  );
  assert.equal(
    (await updateFolder(nested.id, { name: "Ceremony renamed" })).status,
    200,
  );
  photos.push(
    {
      id: "30000000-0000-0000-0000-000000000001",
      project_id: saved.id,
      folder_id: null,
      original_filename: "Root-only.jpg",
    },
    {
      id: "30000000-0000-0000-0000-000000000002",
      project_id: saved.id,
      folder_id: nested.id,
      original_filename: "Nested-only.ARW",
    },
  );
  const rootHtml = await (
    await request(`/dashboard/projects/${saved.id}`)
  ).text();
  assert.match(rootHtml, /Root-only.jpg/);
  assert.doesNotMatch(rootHtml, /Nested-only.ARW/);
  const childHtml = await (
    await request(`/dashboard/projects/${saved.id}/folders/${nested.id}`)
  ).text();
  assert.match(childHtml, /Nested-only.ARW/);
  assert.doesNotMatch(childHtml, /Root-only.jpg/);
  assert.match(childHtml, /First Edit/);
  assert.match(childHtml, /Ceremony renamed/);
  const destination = (
    await (await folderCreate({ name: "Destination" })).json()
  ).folder;
  assert.equal(
    (await updateFolder(nested.id, { parent_folder_id: destination.id }))
      .status,
    200,
  );
  const movedHtml = await (
    await request(`/dashboard/projects/${saved.id}/folders/${nested.id}`)
  ).text();
  assert.match(movedHtml, /Destination/);
  assert.doesNotMatch(
    movedHtml.match(/<nav class="breadcrumbs"[^>]*>[\s\S]*?<\/nav>/)?.[0] ?? "",
    /First Edit/,
  );
  assert.equal(
    (await updateFolder(nested.id, { parent_folder_id: null })).status,
    200,
  );
  assert.equal(
    (
      await folderCreate({
        name: "Foreign parent",
        parent_folder_id: destination.id,
        project_id: projects[2].id,
      })
    ).status,
    201,
  );
  const foreignId = "20000000-0000-0000-0000-999999999999";
  folders.push({
    id: foreignId,
    project_id: projects[2].id,
    name: "Private other",
    parent_folder_id: null,
  });
  assert.equal(
    (await folderCreate({ name: "Cross-project", parent_folder_id: foreignId }))
      .status,
    404,
  );
  assert.equal(
    (await updateFolder(nested.id, { parent_folder_id: foreignId })).status,
    404,
  );
  assert.equal(
    (await request(folderBase + "?parent_folder_id=" + foreignId)).status,
    404,
  );
  const remove = (id) =>
    request(folderBase + "/" + id, {
      method: "DELETE",
      headers: { Origin: base },
    });
  assert.equal((await remove(nested.id)).status, 409);
  assert.equal((await remove(destination.id)).status, 409);
  photos.splice(0);
  for (const f of [...folders].reverse())
    if (f.project_id === saved.id && f.id !== folder.id)
      assert.equal((await remove(f.id)).status, 200);
  console.log(
    "PASS nested create/rename/move, breadcrumbs, immediate photos, cycle and cross-project guards",
  );
  blockedFolders.add(folder.id);
  assert.equal(
    (
      await request(folderEndpoint, {
        method: "DELETE",
        headers: { Origin: base },
      })
    ).status,
    409,
  );
  blockedFolders.delete(folder.id);
  assert.equal(
    (
      await request(folderEndpoint, {
        method: "DELETE",
        headers: { Origin: "https://other.example" },
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await request(folderEndpoint, {
        method: "DELETE",
        headers: { Origin: base },
      })
    ).status,
    200,
  );
  assert.equal((await request(folderEndpoint)).status, 404);
  blockedProjects.add(saved.id);
  assert.equal(
    (
      await request("/api/projects/" + saved.id, {
        method: "DELETE",
        headers: { Origin: base },
      })
    ).status,
    409,
  );
  blockedProjects.delete(saved.id);
  assert.equal(
    (
      await request("/api/projects/" + saved.id, {
        method: "DELETE",
        headers: { Origin: "https://other.example" },
      })
    ).status,
    403,
  );
  await folderCreate({ name: "Empty folder" });
  assert.equal(
    (
      await request("/api/projects/" + saved.id, {
        method: "DELETE",
        headers: { Origin: base },
      })
    ).status,
    200,
  );
  assert.equal((await request("/api/projects/" + saved.id)).status, 404);
  assert.ok(!folders.some((g) => g.project_id === saved.id));
  console.log(
    "PASS confirmed deletion endpoints reject cross-origin/nonempty collections; empty project cascades folders",
  );
  await uploadChecks({
    mockEnv: env,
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
    fixture: uploadFixture,
    onReady: process.argv.includes("--viewer")
      ? (ids) => testPhotoViewer({ base, cookies: [...jar], ...ids })
      : undefined,
  });
  // Expired credentials should refresh before the protected page is rendered.
  const expired = jwt(Math.floor(Date.now() / 1000) - 30);
  const authCookie = [...jar.keys()].find((k) => k.endsWith("-auth-token"));
  assert.ok(authCookie);
  jar.set(
    authCookie,
    "base64-" +
      Buffer.from(
        JSON.stringify({
          access_token: expired,
          refresh_token: "mock-refresh",
          token_type: "bearer",
          expires_at: Math.floor(Date.now() / 1000) - 30,
          expires_in: 3600,
          user,
        }),
      ).toString("base64url"),
  );
  const refreshedProjects = await request("/api/projects");
  assert.equal(refreshedProjects.status, 200);
  assert.ok(
    refreshedProjects.headers.getSetCookie().length > 0,
    "API must preserve refreshed session cookies",
  );
  assert.match(await (await request("/dashboard")).text(), /Signed in as/);
  assert.ok(refreshes > 0);
  console.log("PASS expired session refreshes and remains signed in");
  await post("sign-out");
  r = await request("/auth/callback?code=expired");
  assert.equal(location(r).searchParams.get("error"), "confirmation");
  console.log("PASS invalid confirmation link has recovery message");
  // Tampered access token must not be accepted as proof of authentication.
  const forged = jwt().replace("test-signature", "forged");
  jar.set(
    "sb-127-auth-token",
    "base64-" +
      Buffer.from(
        JSON.stringify({
          access_token: forged,
          refresh_token: "invalid",
          expires_at: Math.floor(Date.now() / 1000) + 3600,
          user,
        }),
      ).toString("base64url"),
  );
  await dashboardDenied();
  console.log("PASS forged session cannot open workspace");
  assert.ok(
    !output.includes("unstable value"),
    "Auth initialisation must not run during prerendering",
  );
  console.log(
    "Auth HTTP integration checks passed. Mock refresh calls:",
    refreshes,
  );
} catch (error) {
  console.error(output.slice(-6000));
  throw error;
} finally {
  mock.close();
  if (app.exitCode === null) {
    app.kill("SIGTERM");
    await once(app, "exit");
  }
  if (dev) await writeFile("tsconfig.json", originalTsconfig);
}

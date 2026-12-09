// Isolated HTTP integration test. No real Supabase account, email or database writes.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFile, writeFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";

let mockUrl;
let token;
let refreshes = 0;
const user = {
  id: "00000000-0000-0000-0000-000000000001",
  email: "test@example.test",
  aud: "authenticated",
  role: "authenticated",
  app_metadata: { provider: "email", providers: ["email"] },
  user_metadata: { name: "Test" },
  created_at: new Date().toISOString(),
};
function jwt(exp = Math.floor(Date.now() / 1000) + 3600) {
  return [
    Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString(
      "base64url",
    ),
    Buffer.from(
      JSON.stringify({
        iss: mockUrl + "/auth/v1",
        sub: user.id,
        email: user.email,
        role: "authenticated",
        aud: "authenticated",
        iat: Math.floor(Date.now() / 1000) - 100,
        exp,
      }),
    ).toString("base64url"),
    "test-signature",
  ].join(".");
}
function session() {
  token = jwt();
  return {
    access_token: token,
    refresh_token: "mock-refresh",
    token_type: "bearer",
    expires_in: 3600,
    user,
  };
}
const mock = createServer(async (req, res) => {
  let body = "";
  for await (const chunk of req) body += chunk;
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
  if (req.url.startsWith("/auth/v1/signup")) {
    assert.ok(data.code_challenge);
    res.end(JSON.stringify({ user, session: null }));
  } else if (req.url.includes("grant_type=password")) {
    if (data.password !== "test-password-123") return reject();
    res.end(JSON.stringify(session()));
  } else if (req.url.includes("grant_type=pkce")) {
    if (data.auth_code !== "valid-code") return reject();
    res.end(JSON.stringify(session()));
  } else if (req.url.includes("grant_type=refresh_token")) {
    refreshes++;
    res.end(JSON.stringify(session()));
  } else if (req.url.startsWith("/auth/v1/user")) {
    if (req.headers.authorization !== "Bearer " + token) return reject();
    res.end(JSON.stringify(user));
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

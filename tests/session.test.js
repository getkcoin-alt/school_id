import test from "node:test";
import assert from "node:assert/strict";

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "content-type": "application/json" },
});
let clientNumber = 0;
const freshClient = () => import(`../src/api/client.js?session-test=${++clientNumber}`);

test("workspace requests carry the access token returned by sign-in", async (t) => {
  const client = await freshClient();
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (url.endsWith("/auth/login")) return json({ accessToken: "access-one", user: { role: "SCHOOL_ADMIN" } });
    assert.equal(options.headers.authorization, "Bearer access-one");
    return json({ ok: true });
  });
  await client.auth.login("qa@example.test", "ExamplePassword1");
  assert.equal(client.auth.isSignedIn(), true);
  assert.deepEqual(await client.api.get("/workspace"), { ok: true });
});

test("concurrent expired requests share one rotating refresh operation", async (t) => {
  const client = await freshClient();
  let refreshCount = 0;
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (url.endsWith("/auth/login")) return json({ accessToken: "old" });
    if (url.endsWith("/auth/refresh")) {
      refreshCount++;
      await gate;
      return json({ accessToken: "new" });
    }
    return options.headers.authorization === "Bearer new" ? json({ ok: true }) : json({ error: { message: "Expired" } }, 401);
  });
  await client.auth.login("qa@example.test", "ExamplePassword1");
  const first = client.api.get("/workspace");
  const second = client.api.get("/students");
  await new Promise((resolve) => setImmediate(resolve));
  release();
  assert.deepEqual(await Promise.all([first, second]), [{ ok: true }, { ok: true }]);
  assert.equal(refreshCount, 1);
});

test("a refresh finishing after logout cannot restore the signed-out account", async (t) => {
  const client = await freshClient();
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  t.mock.method(globalThis, "fetch", async (url) => {
    if (url.endsWith("/auth/login")) return json({ accessToken: "old" });
    if (url.endsWith("/auth/logout")) return json({ ok: true });
    if (url.endsWith("/auth/refresh")) {
      await gate;
      return json({ accessToken: "must-be-discarded" });
    }
    return json({ error: { message: "Expired" } }, 401);
  });
  await client.auth.login("qa@example.test", "ExamplePassword1");
  const pending = assert.rejects(client.api.get("/workspace"), (error) => error.status === 401);
  await new Promise((resolve) => setImmediate(resolve));
  await client.auth.logout();
  release();
  await pending;
  assert.equal(client.auth.isSignedIn(), false);
});

test("permission failures preserve the server's explanation without retrying the write", async (t) => {
  const client = await freshClient();
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    calls++;
    return json({ error: { code: "FORBIDDEN", message: "Only agents and Super Admins can create sessions." } }, 403);
  });
  await assert.rejects(client.api.post("/schools/qa/sessions", {}), {
    status: 403, code: "FORBIDDEN", message: "Only agents and Super Admins can create sessions.",
  });
  assert.equal(calls, 1);
});

test("student portal tokens are isolated from workspace refresh sessions", async (t) => {
  const client = await freshClient();
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls++;
    assert.equal(url, "/api/v1/portal/me");
    assert.equal(options.headers.authorization, "Bearer student-token");
    return json({ error: { message: "Open your invitation again." } }, 401);
  });
  await assert.rejects(client.request("/portal/me", { token: "student-token" }), { status: 401 });
  assert.equal(calls, 1);
});

test("multipart uploads preserve files, metadata, and browser-generated boundaries", async (t) => {
  const client = await freshClient();
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, "/api/v1/media/pdfs");
    assert.equal(options.headers["content-type"], undefined);
    assert.equal(options.body.get("schoolId"), "qa-school");
    assert.equal(options.body.get("file").name, "school-photos.pdf");
    assert.equal(await options.body.get("file").text(), "%PDF-1.4");
    return json({ items: [{ id: "qa-pdf" }] });
  });
  const file = new File(["%PDF-1.4"], "school-photos.pdf", { type: "application/pdf" });
  assert.deepEqual(await client.api.upload("/media/pdfs", { schoolId: "qa-school", file }), { items: [{ id: "qa-pdf" }] });
});

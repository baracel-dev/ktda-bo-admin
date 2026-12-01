import { createServer as httpServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test } from "@playwright/test";
import { createServer, type ViteDevServer } from "vite";

/* The dev server's /admin/farm gateway, the twin of nginx's /admin/farm/
 * location: a live engine session first, only the farm staff calls, every
 * browser header dropped but a few, and channel-api's service token added by
 * the server from FARM_STAFF_TOKEN, with the session passed on as X-Staff-Cookie
 * for channel-api to decide who acts. A real Vite dev server runs here against
 * a fake engine and a fake channel-api on local ports: nothing leaves this
 * machine. */

const GOOD = "JSESSIONID=good";
const TOKEN = "svc-4f1c2b7a9e3d4c5b8a6f7e8d9c0b1a2f";
const PAYOUT = "70a00001-1111-4222-8333-444455556666";

type Seen = { method: string; url: string; headers: IncomingHttpHeaders; body: string };
const channelSeen: Seen[] = [];
let engineDown = false;

const listen = (s: Server) => new Promise<string>((ok) => s.listen(0, "127.0.0.1", () => ok(`http://127.0.0.1:${(s.address() as AddressInfo).port}`)));

const engine = httpServer((req, res) => {
  if (req.url !== "/api/auth/me") { res.statusCode = 404; return res.end(); }
  if (engineDown) { res.statusCode = 502; return res.end(); }
  const ok = req.headers.cookie === GOOD;
  res.statusCode = ok ? 200 : 401;
  res.setHeader("content-type", "application/json");
  res.end(ok ? JSON.stringify({ email: "wanjiru.kamau@baracel.ae" }) : "{}");
});
const channel = httpServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    channelSeen.push({ method: req.method ?? "", url: req.url ?? "", headers: req.headers, body });
    if (req.url?.includes("/photos/")) {
      res.setHeader("content-type", "image/png");
      res.setHeader("cache-control", "no-store");
      return res.end(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    }
    if (req.url?.endsWith("/approve")) {
      res.statusCode = 422;
      res.setHeader("content-type", "application/json");
      return res.end(JSON.stringify({ status: 422, error: "Unprocessable Entity", message: "The checker cannot be the person who made this payout", code: "makerChecker" }));
    }
    res.setHeader("content-type", "application/json");
    res.end("[]");
  });
});

test.describe.configure({ mode: "serial" });

let vite: ViteDevServer;
let base = "";
const saved = { ...process.env };
const KEYS = ["TOK_TARGET", "FARM_API_TARGET", "FARM_STAFF_TOKEN", "KTDA_SERVICE_TOKEN", "FARM_DEV_INSECURE_TLS", "OMNI_TARGET"];
const SHARED = "svc-shared-0f1e2d3c4b5a69788796a5b4c3d2e1f0";

async function start(env: Record<string, string>) {
  await vite?.close();
  for (const k of KEYS) delete process.env[k];
  Object.assign(process.env, env);
  vite = await createServer({ logLevel: "silent", cacheDir: "node_modules/.vite-farm-proxy-test", server: { port: 0, strictPort: false, hmr: false } });
  await vite.listen();
  base = `http://localhost:${(vite.httpServer!.address() as AddressInfo).port}`;
}

let tok = "";
let ch = "";
test.beforeAll(async () => {
  [tok, ch] = await Promise.all([listen(engine), listen(channel)]);
  await start({ TOK_TARGET: tok, FARM_API_TARGET: ch, FARM_STAFF_TOKEN: TOKEN, KTDA_SERVICE_TOKEN: SHARED });
});

test.afterAll(async () => {
  await vite?.close();
  engine.close();
  channel.close();
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k];
  }
});

test.beforeEach(() => { channelSeen.length = 0; engineDown = false; });

const call = (path: string, init: RequestInit = {}) => fetch(base + path, init);

test("no session: 401 signedOut, and channel-api is never called", async () => {
  for (const cookie of [undefined, "JSESSIONID=stale"]) {
    const res = await call("/admin/farm/payouts", { headers: cookie ? { cookie } : {} });
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ code: "signedOut" });
  }
  expect(channelSeen).toEqual([]);
});

test("the engine down: 503 staffCheckUnavailable, never a pass", async () => {
  engineDown = true;
  const res = await call("/admin/farm/payouts", { headers: { cookie: GOOD } });
  expect(res.status).toBe(503);
  expect(await res.json()).toMatchObject({ code: "staffCheckUnavailable" });
  expect(channelSeen).toEqual([]);
});

test("signed in: the farm staff token (never the shared one) replaces the browser's, the session goes as X-Staff-Cookie, nothing else reaches channel-api", async () => {
  const res = await call("/admin/farm/payouts?status=pending", {
    headers: { cookie: GOOD, authorization: "Bearer stolen", "x-user-id": "staff:someone.else@baracel.ae", "x-staff-cookie": "JSESSIONID=forged", "x-dev-subject": "admin", accept: "application/json" },
  });
  expect(res.status).toBe(200);
  expect(res.headers.get("cache-control")).toBe("no-store");
  expect(channelSeen).toHaveLength(1);
  const seen = channelSeen[0];
  expect(seen.url).toBe("/api/backoffice/farm/payouts?status=pending");
  expect(seen.headers.authorization).toBe(`Bearer ${TOKEN}`);
  expect(seen.headers["x-staff-cookie"]).toBe(GOOD);
  expect(seen.headers["x-user-id"]).toBeUndefined();
  expect(seen.headers.cookie).toBeUndefined();
  expect(seen.headers["x-dev-subject"]).toBeUndefined();
});

test("a write passes its body, Idempotency-Key and channel-api's 422 makerChecker through", async () => {
  const res = await call(`/admin/farm/payouts/${PAYOUT}/approve`, {
    method: "POST",
    headers: { cookie: GOOD, "content-type": "application/json", "idempotency-key": "k-20261202-1", "x-user-id": "not-a-subject" },
    body: JSON.stringify({ checker: "wanjiru.kamau@baracel.ae" }),
  });
  expect(res.status).toBe(422);
  expect(await res.json()).toMatchObject({ code: "makerChecker" });
  const seen = channelSeen[0];
  expect(seen).toMatchObject({ method: "POST", url: `/api/backoffice/farm/payouts/${PAYOUT}/approve`, body: JSON.stringify({ checker: "wanjiru.kamau@baracel.ae" }) });
  expect(seen.headers["idempotency-key"]).toBe("k-20261202-1");
  expect(seen.headers["x-staff-cookie"]).toBe(GOOD);
  expect(seen.headers["x-user-id"]).toBeUndefined();
});

test("names in the body go to channel-api untouched: it alone decides who acts", async () => {
  const res = await call(`/admin/farm/payouts/${PAYOUT}/approve`, { method: "POST", headers: { cookie: GOOD, "content-type": "application/json" }, body: JSON.stringify({ checker: "grace.wambui@baracel.ae" }) });
  expect(res.status).toBe(422);
  expect(channelSeen[0].body).toBe(JSON.stringify({ checker: "grace.wambui@baracel.ae" }));
});

test("a write whose body is not a JSON object: 400, and channel-api is never called", async () => {
  for (const body of ["null", "[]", "42", "not json", ""]) {
    const res = await call(`/admin/farm/payouts/${PAYOUT}/approve`, { method: "POST", headers: { cookie: GOOD, "content-type": "application/json" }, body });
    expect(res.status, body).toBe(400);
    expect(await res.json()).toMatchObject({ code: "validation" });
  }
  expect(channelSeen).toEqual([]);
});

test("photos come back as images, never cached", async () => {
  const res = await call(`/admin/farm/cases/${PAYOUT}/photos/0`, { headers: { cookie: GOOD } });
  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toBe("image/png");
  expect(res.headers.get("cache-control")).toBe("no-store");
  expect(res.headers.get("x-content-type-options")).toBe("nosniff");
});

test("anything but the farm staff calls: a JSON 404 that never reaches channel-api", async () => {
  for (const [method, path] of [["GET", "/admin/farm/nope"], ["DELETE", "/admin/farm/payouts"], ["POST", "/admin/farm/payouts/abc/approve"], ["GET", "/admin/farm/payouts?status=pending&x=1"]]) {
    const res = await call(path, { method, headers: { cookie: GOOD } });
    expect(res.status, `${method} ${path}`).toBe(404);
    expect(await res.json()).toMatchObject({ code: "notFarmCall" });
  }
  expect(channelSeen).toEqual([]);
});

test("a body over 64 KB is refused before channel-api", async () => {
  const res = await call(`/admin/farm/payouts/${PAYOUT}/approve`, { method: "POST", headers: { cookie: GOOD, "content-type": "application/json" }, body: JSON.stringify({ checker: "x".repeat(70_000) }) });
  expect(res.status).toBe(413);
  expect(channelSeen).toEqual([]);
});

test("no farm token at all: 503 farmNotConfigured, and channel-api is never called", async () => {
  await start({ TOK_TARGET: tok, FARM_API_TARGET: ch });
  const res = await call("/admin/farm/payouts", { headers: { cookie: GOOD } });
  expect(res.status).toBe(503);
  expect(await res.json()).toMatchObject({ code: "farmNotConfigured" });
  expect(channelSeen).toEqual([]);
});

test("only the shared service token: used as a fallback (the dev server warns)", async () => {
  await start({ TOK_TARGET: tok, FARM_API_TARGET: ch, KTDA_SERVICE_TOKEN: SHARED });
  const res = await call("/admin/farm/payouts", { headers: { cookie: GOOD } });
  expect(res.status).toBe(200);
  expect(channelSeen[0].headers.authorization).toBe(`Bearer ${SHARED}`);
  await start({ TOK_TARGET: tok, FARM_API_TARGET: ch, FARM_STAFF_TOKEN: TOKEN, KTDA_SERVICE_TOKEN: SHARED });
});

test("channel-api down: a JSON 503 farmUnavailable", async () => {
  await start({ TOK_TARGET: tok, FARM_API_TARGET: "http://127.0.0.1:9", FARM_STAFF_TOKEN: TOKEN });
  const res = await call("/admin/farm/payouts", { headers: { cookie: GOOD } });
  expect(res.status).toBe(503);
  expect(await res.json()).toMatchObject({ code: "farmUnavailable" });
  await start({ TOK_TARGET: tok, FARM_API_TARGET: ch, FARM_STAFF_TOKEN: TOKEN, KTDA_SERVICE_TOKEN: SHARED });
});

test("only the engine's JSESSIONID goes on as X-Staff-Cookie, never the host's other cookies", async () => {
  const before = channelSeen.length;
  const res = await call("/admin/farm/outbreaks?status=open", { headers: { cookie: `investor_session=inv-ab12; ${GOOD}; theme=dark`, accept: "application/json" } });
  expect(res.status).toBe(200);
  expect(channelSeen).toHaveLength(before + 1);
  expect(channelSeen[before].headers["x-staff-cookie"]).toBe(GOOD);
});

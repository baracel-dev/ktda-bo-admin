import { expect, test, type Page, type Route } from "@playwright/test";
import { ALL_PERMISSIONS, STAFF, json, signIn, staffView, stubStaffMe } from "./stubs";
import { ADVANCE, CASE, CLAIM, COLLECTION, OUTBREAK, PAYOUT, POLICY, QUARANTINE } from "./farm-fixtures";

/* The Farm pages (Crop health, Cover, Advances) on the farm staff API at
 * /admin/farm/* (CONTRACT.md §10), stubbed here: every state (loading, empty,
 * error with retry, not connected, unreachable, switched off, signed out), the
 * decisions with the signed-in member as maker / checker / officer, and the
 * two-person rule on payouts, before the call and as channel-api's 422. */

type Obj = Record<string, unknown>;
type Answer = { status: number; body: unknown } | "abort" | "html";
type Sent = { method: string; path: string; query: string; body: Obj | null; headers: Record<string, string> };
const ME = STAFF.email;
const OTHER_MAKER = "grace.wambui@baracel.ae";
const PNG = Buffer.from("89504e470d0a1a0a0000000d4948445200000001000000010806000000" + "1f15c4890000000d49444154789c6360f8cf000000030101005d6f4f3c0000000049454e44ae426082", "hex");

/** The farm API: `lists` answers GETs by path, `post` answers writes. Returns what the pages sent. */
async function stubFarm(page: Page, opts: { lists?: Record<string, unknown[] | Answer>; post?: (path: string, body: Obj) => Answer | undefined; delayMs?: number } = {}) {
  const sent: Sent[] = [];
  const lists: Record<string, unknown[] | Answer> = {
    "/outbreaks?status=open": [QUARANTINE, OUTBREAK], "/outbreaks?status=confirmed": [], "/outbreaks?status=closed": [],
    "/cases": [CASE], "/cover/policies": [POLICY], "/cover/claims": [CLAIM], "/payouts?status=pending": [PAYOUT], "/payouts?status=paid": [], "/payouts?status=failed": [],
    "/advances": [ADVANCE], "/collections?status=arrears": [COLLECTION], ...opts.lists,
  };
  const answer = (route: Route, a: unknown[] | Answer) => {
    if (a === "abort") return route.abort("connectionrefused");
    if (a === "html") return route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>Nawiri</title>" });
    if (Array.isArray(a)) return json(route, a);
    return json(route, a.body, a.status);
  };
  await page.route(/\/admin\/farm\//, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.replace(/^\/admin\/farm/, "");
    const body = req.method() === "POST" ? (req.postDataJSON() as Obj) : null;
    sent.push({ method: req.method(), path, query: url.search, body, headers: req.headers() });
    if (opts.delayMs) await new Promise((r) => setTimeout(r, opts.delayMs));
    if (/\/photos\/\d+$/.test(path)) return route.fulfill({ status: 200, contentType: "image/png", headers: { "cache-control": "no-store" }, body: PNG });
    if (req.method() === "POST") {
      const a = opts.post?.(path, body ?? {}) ?? { status: 200, body: {} };
      return answer(route, a);
    }
    const a = lists[`${path}${url.search}`];
    return a === undefined ? json(route, { code: "notAllowed", message: "Not stubbed" }, 404) : answer(route, a);
  });
  return sent;
}

const envelope = (status: number, code: string, message: string) => ({ status, body: { timestamp: "2026-12-02T08:00:00Z", status, error: "x", message, code } });

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

test("the Farm group in the menu: Crop health, Cover, Advances", async ({ page }) => {
  await stubFarm(page);
  await page.goto("/");
  const menu = page.locator("aside").first();
  await menu.getByRole("button", { name: "Farm", exact: true }).click();
  await expect(menu.getByRole("link", { name: "Crop health", exact: true })).toHaveAttribute("href", "/crop-health");
  await expect(menu.getByRole("link", { name: "Cover", exact: true })).toHaveAttribute("href", "/cover");
  await expect(menu.getByRole("link", { name: "Advances", exact: true })).toHaveAttribute("href", "/advances");
});

/* ---------- Crop health ---------- */

test("crop health: a skeleton while loading, then the outbreak queue, the quarantine first", async ({ page }) => {
  await stubFarm(page, { delayMs: 600 });
  await page.goto("/crop-health");
  await expect(page.getByTestId("farm-loading")).toBeVisible();
  const list = page.getByTestId("outbreaks");
  await expect(list.locator("li")).toHaveCount(2);
  await expect(list.locator("li").first()).toContainText("Quarantine · act today");
  await expect(list.locator("li").nth(1)).toContainText("Gitugi · Kiambogo · 4 farmers");
  await expect(page.getByRole("tab", { name: /Unconfirmed/ })).toContainText("2");
});

test("crop health: confirming needs a note and goes out as the signed-in member; the browser sends no token", async ({ page }) => {
  const sent = await stubFarm(page, { post: () => ({ status: 200, body: { ...OUTBREAK, status: "confirmed" } }) });
  await page.goto("/crop-health");
  await page.locator(`[data-outbreak="${OUTBREAK.id}"]`).click();
  const dialog = page.getByTestId("outbreak-dialog");
  await expect(dialog).toContainText("4 different farmers reported it");
  await page.getByRole("button", { name: "Confirm outbreak" }).click();
  await expect(dialog).toContainText("Add a note for the audit trail");
  expect(sent.filter((s) => s.method === "POST")).toEqual([]);
  await dialog.getByRole("textbox").fill("Visited 3 farms at Kiambogo: brown spots on young shoots.");
  await page.getByRole("button", { name: "Confirm outbreak" }).click();
  await expect(page.getByText("Tea mosquito bug at Kiambogo confirmed")).toBeVisible();
  const post = sent.find((s) => s.method === "POST")!;
  expect(post.path).toBe(`/outbreaks/${OUTBREAK.id}/confirm`);
  expect(post.body).toEqual({ note: "Visited 3 farms at Kiambogo: brown spots on young shoots." });
  // Who acts is channel-api's to read from the session: the page states nobody.
  expect(post.headers["x-user-id"]).toBeUndefined();
  expect(post.headers["idempotency-key"]).toBeTruthy();
  for (const s of sent) expect(s.headers.authorization).toBeUndefined();
});

test("crop health: close as a false alarm", async ({ page }) => {
  const sent = await stubFarm(page, { post: () => ({ status: 200, body: { ...OUTBREAK, status: "closed" } }) });
  await page.goto("/crop-health");
  await page.locator(`[data-outbreak="${OUTBREAK.id}"]`).click();
  await page.getByTestId("outbreak-dialog").getByRole("textbox").fill("Scars from plucking knives, not the bug. Checked 12 bushes.");
  await page.getByRole("button", { name: "Close as false alarm" }).click();
  await expect(page.getByText("Closed as a false alarm.")).toBeVisible();
  expect(sent.find((s) => s.method === "POST")).toMatchObject({ path: `/outbreaks/${OUTBREAK.id}/close`, body: { falseAlarm: true, note: "Scars from plucking knives, not the bug. Checked 12 bushes." } });
});

test("crop health: a refusal from channel-api is shown in the dialog; one already acted on reloads the list", async ({ page }) => {
  let answer = envelope(400, "validation", "status must be open, confirmed or closed");
  await stubFarm(page, { post: () => answer });
  await page.goto("/crop-health");
  await page.locator(`[data-outbreak="${OUTBREAK.id}"]`).click();
  await page.getByTestId("outbreak-dialog").getByRole("textbox").fill("Visited the buying centre on Monday.");
  await page.getByRole("button", { name: "Confirm outbreak" }).click();
  await expect(page.getByTestId("outbreak-dialog")).toContainText("status must be open, confirmed or closed");
  answer = envelope(409, "conflict", "Only an open outbreak can be confirmed");
  await page.getByRole("button", { name: "Confirm outbreak" }).click();
  await expect(page.getByText("Only an open outbreak can be confirmed")).toBeVisible();
  await expect(page.getByTestId("outbreak-dialog")).toHaveCount(0);
});

test("officer case: photos, then an overturn signed with the signed-in member's name", async ({ page }) => {
  const sent = await stubFarm(page, { post: (_p, b) => ({ status: 200, body: { ...CASE, status: "answered", agree: b.agree, conditionId: b.conditionId, note: b.note, officerName: b.officerName, answeredAt: "2026-12-02T08:00:00Z" } }) });
  await page.goto("/crop-health");
  await page.getByRole("tab", { name: /Officer cases/ }).click();
  await page.locator(`[data-case="${CASE.id}"]`).click();
  const dialog = page.getByTestId("case-dialog");
  const photos = dialog.getByTestId("farm-photos");
  await expect(photos.getByRole("button", { name: /^Open Whole bush, photo 1 of 3/ })).toBeEnabled();
  await photos.getByRole("button", { name: /^Open Close-up/ }).click();
  await expect(page.getByTestId("farm-photo-viewer")).toContainText("Close-up · 2 of 3");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("farm-photo-viewer")).toHaveCount(0);
  await expect(dialog).toBeVisible();
  expect(sent.filter((s) => s.path.includes("/photos/")).map((s) => s.path).sort()).toEqual([0, 1, 2].map((i) => `/cases/${CASE.id}/photos/${i}`));

  await expect(dialog.getByTestId("officer-name")).toHaveText(STAFF.fullName);
  await dialog.getByRole("radio", { name: "Overturn" }).click();
  await page.getByRole("button", { name: "Send reply" }).click();
  await expect(dialog).toContainText("Choose what it really is.");
  await dialog.getByLabel("What it really is").selectOption("hail_damage");
  await dialog.getByRole("textbox").fill("This is hail from Tuesday's storm. Pluck as normal.");
  await page.getByRole("button", { name: "Send reply" }).click();
  await expect(page.getByText("Reply sent. Wanjiru Kamau sees it in the farm inbox.")).toBeVisible();
  expect(sent.find((s) => s.method === "POST")).toMatchObject({
    path: `/cases/${CASE.id}/reply`,
    body: { agree: false, conditionId: "hail_damage", note: "This is hail from Tuesday's storm. Pluck as normal.", officerName: STAFF.fullName },
  });
});

/* ---------- Cover ---------- */

test("cover: the partner is named as not yet signed, never as simulated", async ({ page }) => {
  await stubFarm(page);
  await page.goto("/cover");
  await expect(page.getByTestId("farm-partner")).toContainText("Partner insurer");
  await expect(page.getByTestId("farm-partner")).toContainText("Not yet signed");
  await expect(page.getByTestId("payouts")).toBeVisible();
  await expect(page.locator("main")).not.toContainText(/simulat/i);
});

test("cover: a payout the signed-in member made can't be approved by them, and nothing is sent", async ({ page }) => {
  const sent = await stubFarm(page, { lists: { "/payouts?status=pending": [{ ...PAYOUT, maker: ME.toUpperCase() }] } });
  await page.goto("/cover");
  const row = page.locator(`[data-payout="${PAYOUT.id}"]`);
  await expect(row.getByTestId("payout-maker")).toHaveText("You");
  await expect(row.getByTestId("payout-blocked")).toContainText("You made this payout, so a second person has to approve it.");
  await expect(row.getByRole("button", { name: "Approve payout" })).toBeDisabled();
  expect(sent.filter((s) => s.method === "POST")).toEqual([]);
});

test("cover: a checker who isn't the maker approves; channel-api's makerChecker refusal is shown as it is", async ({ page }) => {
  let refuse = true;
  const sent = await stubFarm(page, {
    post: () => (refuse ? envelope(422, "makerChecker", "The checker cannot be the person who made this payout") : { status: 200, body: { ...PAYOUT, status: "paid", checker: ME, paidAt: "2026-12-02T08:00:00Z" } }),
  });
  await page.goto("/cover");
  const row = page.locator(`[data-payout="${PAYOUT.id}"]`);
  await expect(row.getByTestId("payout-maker")).toHaveText(OTHER_MAKER);
  await row.getByRole("button", { name: "Approve payout" }).click();
  await expect(row.getByTestId("payout-error")).toHaveText("You made this payout, so a second person has to approve it. Nothing was paid.");
  const first = sent.find((s) => s.method === "POST")!;
  expect(first).toMatchObject({ path: `/payouts/${PAYOUT.id}/approve`, body: { checker: ME } });

  refuse = false;
  await row.getByRole("button", { name: "Approve payout" }).click();
  await expect(page.getByText("KES 24,000.00 paid to KP-007265's wallet.")).toBeVisible();
});

test("cover: no partner insurer live is said without the word simulated", async ({ page }) => {
  await stubFarm(page, { post: () => envelope(409, "coverClosed", "The simulated insurer cannot pay on this stack") });
  await page.goto("/cover");
  await page.locator(`[data-payout="${PAYOUT.id}"]`).getByRole("button", { name: "Approve payout" }).click();
  await expect(page.getByTestId("payout-error")).toHaveText("The partner insurer is not live on this server yet, so nothing was paid.");
});

test("cover: the maker approves a hail claim at a loss band, after looking at its photos", async ({ page }) => {
  const sent = await stubFarm(page, { post: (_p, b) => ({ status: 200, body: { ...CLAIM, status: "approved", lossBand: b.lossBand, maker: b.maker } }) });
  await page.goto("/cover");
  await page.getByRole("tab", { name: /Hail claims/ }).click();
  await page.locator(`[data-claim="${CLAIM.id}"]`).click();
  const dialog = page.getByTestId("claim-dialog");
  await expect(dialog.getByTestId("farm-photos").getByRole("button", { name: /^Open Hail damage, photo 3 of 3/ })).toBeEnabled();
  await expect(dialog.getByTestId("claim-payout")).toHaveText("KES 24,000.00");
  await dialog.getByRole("radio", { name: "75%" }).click();
  await expect(dialog.getByTestId("claim-payout")).toHaveText("KES 36,000.00");
  await page.getByRole("button", { name: "Approve at 75%" }).click();
  await expect(page.getByText("Claim approved. The payout now waits for a second person")).toBeVisible();
  expect(sent.find((s) => s.method === "POST")).toMatchObject({ path: `/cover/claims/${CLAIM.id}/decide`, body: { approve: true, lossBand: 75, maker: ME } });
});

test("cover: rejecting a claim asks first, then sends no loss band", async ({ page }) => {
  const sent = await stubFarm(page, { post: () => ({ status: 200, body: { ...CLAIM, status: "rejected", maker: ME } }) });
  await page.goto("/cover");
  await page.getByRole("tab", { name: /Hail claims/ }).click();
  await page.locator(`[data-claim="${CLAIM.id}"]`).click();
  await page.getByRole("button", { name: "Reject", exact: true }).click();
  await expect(page.getByTestId("reject-confirm")).toBeVisible();
  expect(sent.filter((s) => s.method === "POST")).toEqual([]);
  await page.getByRole("button", { name: "Reject claim" }).click();
  await expect(page.getByText("Claim rejected.")).toBeVisible();
  expect(sent.find((s) => s.method === "POST")?.body).toEqual({ approve: false, lossBand: null, maker: ME });
});

test("cover: a claim someone else already decided says so and reloads the list", async ({ page }) => {
  let decided = false;
  await stubFarm(page, { post: () => ((decided = true), envelope(409, "conflict", "This claim has already been decided")) });
  await page.route(/\/admin\/farm\/cover\/claims$/, (route) => json(route, [decided ? { ...CLAIM, status: "approved", lossBand: 50, maker: "grace.wambui@baracel.ae" } : CLAIM]));
  await page.goto("/cover");
  await page.getByRole("tab", { name: /Hail claims/ }).click();
  await page.locator(`[data-claim="${CLAIM.id}"]`).click();
  await page.getByRole("button", { name: "Approve at 50%" }).click();
  await expect(page.getByText("This claim has already been decided")).toBeVisible();
  await expect(page.getByTestId("claim-dialog")).toHaveCount(0);
  await expect(page.locator(`[data-claim="${CLAIM.id}"]`)).toContainText("Approved");
});

test("cover: policies table", async ({ page }) => {
  await stubFarm(page);
  await page.goto("/cover");
  await page.getByRole("tab", { name: /Policies/ }).click();
  const table = page.getByTestId("policies");
  await expect(table).toContainText("KP-007265");
  await expect(table).toContainText("KES 48,000.00");
  await expect(table).toContainText("KES 360.00");
});

/* ---------- who may decide (the staff directory's keys, as channel-api checks them) ---------- */

const READ_ONLY = ALL_PERMISSIONS.filter((p) => p.startsWith("page:"));

test("a member without act:approvals.decide sees every record but cannot decide claims, outbreaks or cases", async ({ page }) => {
  await stubStaffMe(page, staffView({ roles: ["READ_ONLY"], permissions: READ_ONLY }));
  const sent = await stubFarm(page);
  await page.goto("/cover");
  // Approving payouts needs act:payouts.release, which READ_ONLY lacks too.
  await expect(page.locator(`[data-payout="${PAYOUT.id}"]`).getByTestId("payout-blocked")).toContainText("Your roles do not allow releasing payouts");
  await page.getByRole("tab", { name: /Hail claims/ }).click();
  await page.locator(`[data-claim="${CLAIM.id}"]`).click();
  await expect(page.getByTestId("farm-no-role")).toContainText("Your roles do not allow deciding hail claims");
  await expect(page.getByRole("button", { name: "Approve at 50%" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Reject", exact: true })).toBeDisabled();
  await page.keyboard.press("Escape");

  await page.goto("/crop-health");
  await page.locator(`[data-outbreak="${OUTBREAK.id}"]`).click();
  await expect(page.getByTestId("farm-no-role")).toContainText("confirming or closing outbreaks");
  await expect(page.getByRole("button", { name: "Confirm outbreak" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Close as false alarm" })).toBeDisabled();
  await expect(page.getByTestId("outbreak-dialog").getByRole("textbox")).toHaveCount(0);
  await page.keyboard.press("Escape");

  await page.getByRole("tab", { name: /Officer cases/ }).click();
  await page.locator(`[data-case="${CASE.id}"]`).click();
  await expect(page.getByTestId("farm-no-role")).toContainText("answering officer cases");
  await expect(page.getByRole("button", { name: "Send reply" })).toBeDisabled();
  expect(sent.filter((s) => s.method === "POST")).toEqual([]);
});

test("a member with the keys decides; channel-api's own refusals show in plain words", async ({ page }) => {
  await stubStaffMe(page, staffView());
  let answer = envelope(403, "notAllowed", "Missing act:approvals.decide");
  await stubFarm(page, { post: () => answer });
  await page.goto("/cover");
  await page.getByRole("tab", { name: /Hail claims/ }).click();
  await page.locator(`[data-claim="${CLAIM.id}"]`).click();
  await page.getByRole("button", { name: "Approve at 50%" }).click();
  const dialog = page.getByTestId("claim-dialog");
  await expect(dialog).toContainText("Your roles do not allow this. Nothing was done.");
  answer = envelope(403, "actorMismatch", "maker is not the signed-in member");
  await page.getByRole("button", { name: "Approve at 50%" }).click();
  await expect(dialog).toContainText("This can only be done in your own name");
  await expect(dialog).not.toContainText(/notAllowed|actorMismatch|act:approvals/);
});

test("a member with no full name: the reply goes without an officer name (channel-api signs it)", async ({ page }) => {
  await page.route(/\/tok\/auth\/me$/, (route) => json(route, { email: STAFF.email, roles: ["ADMIN"], admin: true }));
  const sent = await stubFarm(page, { post: () => ({ status: 200, body: { ...CASE, status: "answered", agree: true, conditionId: "helopeltis", note: "Visit Thursday.", officerName: "Amina Ops", answeredAt: "2026-12-02T08:00:00Z" } }) });
  await page.goto("/crop-health");
  await page.getByRole("tab", { name: /Officer cases/ }).click();
  await page.locator(`[data-case="${CASE.id}"]`).click();
  const dialog = page.getByTestId("case-dialog");
  await expect(dialog.getByTestId("officer-name")).toHaveText("your name on this back office");
  await dialog.getByRole("textbox").fill("Visit Thursday.");
  await page.getByRole("button", { name: "Send reply" }).click();
  await expect(page.getByText(/Reply sent/)).toBeVisible();
  const body = sent.find((s) => s.method === "POST")!.body!;
  expect(body).toEqual({ agree: true, conditionId: "helopeltis", note: "Visit Thursday." });
});

/* ---------- Advances ---------- */

test("advances: the tiles, the book and the arrears", async ({ page }) => {
  await stubFarm(page);
  await page.goto("/advances");
  await expect(page.getByTestId("farm-partner")).toContainText("Partner lender");
  await expect(page.getByTestId("farm-partner")).toContainText("Not yet signed");
  await expect(page.getByText("Outstanding", { exact: true })).toBeVisible();
  await expect(page.getByTestId("advance-book")).toContainText("Bonus advance");
  await expect(page.getByTestId("advance-book")).toContainText("In arrears");
  await page.getByRole("tab", { name: /Arrears and collections/ }).click();
  await expect(page.getByTestId("arrears")).toContainText("KES 10,300.00");
  await expect(page.getByTestId("arrears")).toContainText("Advance repayment");
});

/* ---------- every state ---------- */

test("empty: each list says what would be there", async ({ page }) => {
  await stubFarm(page, { lists: { "/outbreaks?status=open": [], "/cases": [], "/payouts?status=pending": [], "/cover/claims": [], "/cover/policies": [], "/advances": [], "/collections?status=arrears": [] } });
  await page.goto("/crop-health");
  await expect(page.getByTestId("farm-empty")).toContainText("No unconfirmed outbreaks");
  await page.getByRole("tab", { name: /Officer cases/ }).click();
  await expect(page.getByTestId("farm-empty")).toContainText("No officer cases");
  await page.goto("/cover");
  await expect(page.getByTestId("farm-empty")).toContainText("No payouts waiting");
  await page.getByRole("tab", { name: /Hail claims/ }).click();
  await expect(page.getByTestId("farm-empty")).toContainText("No hail claims");
  await page.goto("/advances");
  await expect(page.getByTestId("farm-empty")).toContainText("No advances yet");
  await page.getByRole("tab", { name: /Arrears/ }).click();
  await expect(page.getByTestId("farm-empty")).toContainText("No arrears");
});

test("error with retry: a failed list loads on Try again", async ({ page }) => {
  let fail = true;
  await stubFarm(page);
  await page.route(/\/admin\/farm\/advances$/, (route) => (fail ? json(route, envelope(400, "validation", "status must be pending, active, repaid or arrears").body, 400) : json(route, [ADVANCE])));
  await page.goto("/advances");
  await expect(page.getByTestId("farm-problem-request")).toContainText("Could not load the advance book");
  await expect(page.getByTestId("farm-problem-request")).toContainText("status must be pending, active, repaid or arrears");
  fail = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByTestId("advance-book")).toContainText("LT-020931");
});

const html = (status: number, body: string) => (r: Route) => r.fulfill({ status, contentType: "text/html", body });
const SECTION_STATES: [string, (r: Route) => Promise<void>, string, string][] = [
  ["not connected (the SPA answered: no gateway)", html(200, "<!doctype html><title>Nawiri</title>"), "notConfigured", "The farm service is not connected yet"],
  ["not connected (the gateway has no token)", (r) => json(r, { code: "farmNotConfigured", message: "The farm service is not connected to this back office yet: channel-api has no service token on this server." }, 503), "notConfigured", "The farm service is not connected yet"],
  ["unreachable (no answer)", (r) => r.abort("connectionrefused"), "unreachable", "The farm service cannot be reached"],
  ["unreachable (channel-api down behind nginx)", html(502, "<html><body>502 Bad Gateway</body></html>"), "unreachable", "The farm service cannot be reached"],
  ["switched off", (r) => json(r, envelope(404, "featureOff", "Farm features are not available").body, 404), "featureOff", "Farm features are switched off"],
  ["signed out at the gateway", (r) => json(r, { code: "signedOut", message: "Sign in to the back office first." }, 401), "signedOut", "Your session has ended"],
  ["the service key refused (channel-api's own 401)", html(401, ""), "refused", "The farm service refused this back office"],
  ["not an active staff member (channel-api's 403 notStaff)", (r) => json(r, envelope(403, "notStaff", "No active staff record").body, 403), "notStaff", "Your back office access is not active"],
  ["the staff check down (503 staffCheckUnavailable)", (r) => json(r, envelope(503, "staffCheckUnavailable", "Engine down").body, 503), "unreachable", "The farm service cannot be reached"],
];

for (const [name, answer, kind, title] of SECTION_STATES) {
  test(`section state: ${name}`, async ({ page }) => {
    await page.route(/\/admin\/farm\//, answer);
    for (const path of ["/crop-health", "/cover", "/advances"]) {
      await page.goto(path);
      await expect(page.getByTestId(`farm-problem-${kind}`).first()).toContainText(title);
      await expect(page.locator("main")).not.toContainText(/simulat/i);
    }
  });
}

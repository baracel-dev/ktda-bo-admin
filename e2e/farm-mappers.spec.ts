import { expect, test } from "@playwright/test";
import { advanceFrom, caseFrom, claimFrom, collectionFrom, farmErrorFrom, listOf, outbreakFrom, payoutFrom, policyFrom } from "../src/lib/farmMappers";
import { FarmError, awaitingChecker, beingPaid, checkerBlock, floorCents, sectionDown, staffName } from "../src/lib/farmContract";
import { CASE, CLAIM, COLLECTION, OUTBREAK, PAYOUT, POLICY, ADVANCE } from "./farm-fixtures";

/* The farm staff API's answers (CONTRACT.md §10, channel-api's FarmViews
 * records) -> the Farm pages' shapes, and its refusals -> FarmError. The
 * bodies use exactly the contract's field names. No browser: pure functions. */

test.describe("farm mappers", () => {
  test("OutbreakView: farmers is a count, status and dates as sent", () => {
    expect(outbreakFrom(OUTBREAK)).toEqual({
      id: OUTBREAK.id, conditionId: "helopeltis", name: "Tea mosquito bug", factory: "Gitugi", buyingCentre: "Kiambogo", farmers: 4,
      firstAt: "2026-11-21T06:10:00Z", lastAt: "2026-12-01T17:40:00Z", status: "open", rule: OUTBREAK.rule,
    });
    expect(outbreakFrom({ ...OUTBREAK, status: "bogus", lastAt: null, farmers: "x" })).toMatchObject({ status: "open", lastAt: OUTBREAK.firstAt, farmers: 0 });
  });

  test("CaseView: the officer's answer is flat on the case; farmerNote is the farmer's", () => {
    const open = caseFrom(CASE);
    expect(open).toMatchObject({
      id: CASE.id, diagnosisId: CASE.diagnosisId, kind: "handoff", status: "open", grower: "KG-011842", farmerName: "Wanjiru Kamau", factory: "Ragati",
      buyingCentre: "Kianjokoma", outcome: "confident", conditionIds: ["helopeltis"], confidence: "high", observedSigns: ["Brown-red spots on young shoots"],
      photos: 3, shots: ["bush", "closeup", "underside"], createdAt: CASE.createdAt, farmerNote: "Started after the long mist.", reply: null,
    });
    const answered = caseFrom({ ...CASE, status: "answered", agree: false, conditionId: "hail_damage", note: "Hail, not a pest.", answeredAt: "2026-12-01T09:00:00Z", officerName: "Mary Njeri" });
    expect(answered.reply).toEqual({ agree: false, conditionId: "hail_damage", note: "Hail, not a pest.", officerName: "Mary Njeri", answeredAt: "2026-12-01T09:00:00Z" });
    // A blank officer name reads as the server's own default.
    expect(caseFrom({ ...CASE, status: "answered", agree: true, officerName: null }).reply?.officerName).toBe("Extension officer");
    // Only catalogue ids and known shots survive.
    expect(caseFrom({ ...CASE, conditionIds: ["helopeltis", "made_up"], shots: ["bush", "selfie"] })).toMatchObject({ conditionIds: ["helopeltis"], shots: ["bush"] });
    expect(caseFrom({ ...CASE, kind: "quarantine", outcome: "quarantine" })).toMatchObject({ kind: "quarantine", outcome: "quarantine" });
  });

  test("StaffPolicy, StaffClaim", () => {
    expect(policyFrom(POLICY)).toEqual({
      id: POLICY.id, grower: "KP-007265", productId: "frost-hail-2026", status: "active", start: "2026-10-23", end: "2027-10-23", sumInsuredCents: 4800000,
      premiumMonthlyCents: 36000, createdAt: POLICY.createdAt, simulated: true,
    });
    expect(claimFrom(CLAIM)).toEqual({
      id: CLAIM.id, policyId: POLICY.id, grower: "KP-007265", event: "hail", on: "2026-11-26", status: "submitted", lossBand: null, maker: null, photos: 3, createdAt: CLAIM.createdAt,
    });
    expect(claimFrom({ ...CLAIM, status: "rejected", maker: "grace.wambui@baracel.ae" })).toMatchObject({ status: "rejected", maker: "grace.wambui@baracel.ae" });
    expect(claimFrom({ ...CLAIM, status: "approved", lossBand: 50 }).lossBand).toBe(50);
    expect(claimFrom({ ...CLAIM, lossBand: 40 }).lossBand).toBeNull();
    // A status this page does not know is shown, never decided.
    expect(claimFrom({ ...CLAIM, status: "withdrawn" }).status).toBe("other");
  });

  test("StaffPayout: pending, paid and failed; who may approve", () => {
    const p = payoutFrom(PAYOUT);
    expect(p).toEqual({
      id: PAYOUT.id, policyId: POLICY.id, claimId: CLAIM.id, grower: "KP-007265", event: "hail", amountCents: 2400000, status: "pending", maker: "grace.wambui@baracel.ae",
      checker: null, createdAt: PAYOUT.createdAt, paidAt: null, simulated: true,
    });
    expect(awaitingChecker(p)).toBe(true);
    // Approved but the ledger call has not come back: being paid, not for a checker.
    const paying = payoutFrom({ ...PAYOUT, checker: "peter.otieno@baracel.ae" });
    expect([awaitingChecker(paying), beingPaid(paying)]).toEqual([false, true]);
    expect(awaitingChecker(payoutFrom({ ...PAYOUT, status: "failed", checker: "peter.otieno@baracel.ae" }))).toBe(true);
    expect(awaitingChecker(payoutFrom({ ...PAYOUT, status: "paid", checker: "peter.otieno@baracel.ae", paidAt: "2026-12-01T10:00:00Z" }))).toBe(false);
    // A status this page does not know is never offered for approval.
    const odd = payoutFrom({ ...PAYOUT, status: "reversed" });
    expect([odd.status, awaitingChecker(odd)]).toEqual(["other", false]);
    // The checker is never the maker, compared as channel-api compares (ignoring case).
    expect(checkerBlock(p, "Grace.Wambui@baracel.ae")).toMatch(/second person/);
    expect(checkerBlock(p, "peter.otieno@baracel.ae")).toBeNull();
    expect(checkerBlock(payoutFrom({ ...PAYOUT, maker: "frost-index" }), "peter.otieno@baracel.ae")).toBeNull();
    expect(checkerBlock(p, null)).toMatch(/Sign in/);
    // No maker in the answer is a maker nobody matches, never "anyone may approve".
    expect(payoutFrom({ ...PAYOUT, maker: null }).maker).toBe("unknown");
    expect(staffName("frost-index")).toBe("Frost index (automatic)");
    expect(staffName("grace.wambui@baracel.ae", "GRACE.wambui@baracel.ae")).toBe("You");
  });

  test("StaffAdvance, StaffCollection, and the one-third floor", () => {
    expect(advanceFrom(ADVANCE)).toEqual({
      id: ADVANCE.id, grower: "LT-020931", kind: "bonus", amountCents: 3000000, feeCents: 90000, repayCents: 3090000, repaidCents: 2060000, status: "arrears",
      payDay: "2026-11-20", createdAt: ADVANCE.createdAt, simulated: true,
    });
    expect(collectionFrom(COLLECTION)).toEqual({
      id: COLLECTION.id, grower: "LT-020931", obligation: "advanceRepay", creditRef: "TEA-20261120-0931", creditNetCents: 3090000, wantedCents: 3090000, amountCents: 2060000,
      shortfallCents: 1030000, status: "short", at: COLLECTION.at, obligationRefId: ADVANCE.id,
    });
    expect(collectionFrom({ ...COLLECTION, obligation: "premium" }).obligation).toBe("premium");
    expect(floorCents(3090000)).toBe(1030000);
    expect(floorCents(100001)).toBe(33334);
  });

  test("lists: an array, or {items}; anything else is empty", () => {
    expect(listOf([OUTBREAK], outbreakFrom)).toHaveLength(1);
    expect(listOf({ items: [OUTBREAK, OUTBREAK] }, outbreakFrom)).toHaveLength(2);
    expect(listOf("<html>", outbreakFrom)).toEqual([]);
    expect(listOf(null, outbreakFrom)).toEqual([]);
  });
});

test.describe("farm refusals", () => {
  const PLAIN = /^[^{}]*$/;
  test("channel-api's staff checks, in plain words, never the code", () => {
    const cases: [number, string, string, RegExp][] = [
      [401, "signedOut", "signedOut", /session has ended/],
      [403, "notStaff", "notStaff", /back office access is not active/],
      [403, "notAllowed", "request", /roles do not allow this\. Nothing was done/],
      [403, "actorMismatch", "request", /only be done in your own name.*Nothing was done/],
      [503, "staffCheckUnavailable", "unreachable", /cannot check who you are.*Nothing was done/],
      [503, "farmUnavailable", "unreachable", /could not be reached/],
      [413, "tooLarge", "request", /too long to send/],
    ];
    for (const [status, code, kind, words] of cases) {
      const e = farmErrorFrom(status, env(status, code, `raw ${code}`), false);
      expect([e.kind, e.code], code).toEqual([kind, code]);
      expect(e.message, code).toMatch(words);
      expect(e.message, code).not.toContain(code);
      expect(e.message).toMatch(PLAIN);
    }
    expect(sectionDown(farmErrorFrom(403, env(403, "notStaff", "x")))).toBe(true);
    expect(sectionDown(farmErrorFrom(403, env(403, "notAllowed", "x")))).toBe(false);
    // A write the farm service did not answer may have happened.
    expect(farmErrorFrom(503, env(503, "farmUnavailable", "x"), true).message).toMatch(/did not confirm/);
  });

  const env = (status: number, code: string, message: string) => ({ timestamp: "2026-12-02T08:00:00Z", status, error: "x", message, code });

  test("makerChecker 422 says a second person must approve, and that nothing was paid", () => {
    const e = farmErrorFrom(422, env(422, "makerChecker", "The checker cannot be the person who made this payout"), true);
    expect(e).toBeInstanceOf(FarmError);
    expect([e.kind, e.status, e.code]).toEqual(["request", 422, "makerChecker"]);
    expect(e.message).toMatch(/second person.*Nothing was paid/);
  });

  test("the section-wide states", () => {
    // The SPA's index.html (no gateway): a 200 that is not JSON.
    expect(farmErrorFrom(200, undefined).kind).toBe("notConfigured");
    expect(farmErrorFrom(503, { code: "farmNotConfigured", message: "Set KTDA_SERVICE_TOKEN." }).kind).toBe("notConfigured");
    expect(farmErrorFrom(404, undefined).kind).toBe("notConfigured");
    expect(farmErrorFrom(404, env(404, "featureOff", "Farm features are off")).kind).toBe("featureOff");
    expect(farmErrorFrom(404, { timestamp: "t", status: 404, error: "Not Found", path: "/api/backoffice/farm/cases" }).kind).toBe("featureOff");
    expect(farmErrorFrom(401, { code: "signedOut", message: "Sign in" }).kind).toBe("signedOut");
    // channel-api's own 401 has no body: it refused the service token.
    expect(farmErrorFrom(401, undefined).kind).toBe("refused");
    expect(farmErrorFrom(502, undefined).kind).toBe("unreachable");
    expect(farmErrorFrom(0, undefined).kind).toBe("unreachable");
    for (const k of ["notConfigured", "unreachable", "featureOff", "signedOut", "refused"] as const) expect(sectionDown(new FarmError(k, "x"))).toBe(true);
    expect(sectionDown(farmErrorFrom(409, env(409, "conflict", "Already decided")))).toBe(false);
  });

  test("a write with no farm answer may have happened; a coded 5xx did not", () => {
    expect(farmErrorFrom(504, undefined, true).message).toMatch(/did not confirm/);
    const definite = farmErrorFrom(503, env(503, "lenderUnavailable", "Nothing was taken"), true);
    expect([definite.kind, definite.message]).toEqual(["request", "Nothing was taken"]);
  });

  test("record refusals keep channel-api's words", () => {
    expect(farmErrorFrom(409, env(409, "conflict", "This claim has already been decided"))).toMatchObject({ kind: "request", code: "conflict", message: "This claim has already been decided" });
    // channel-api's own words name the simulated insurer; staff never read "simulated".
    const closed = farmErrorFrom(409, env(409, "coverClosed", "The simulated insurer cannot pay on this stack"), true);
    expect([closed.code, closed.message]).toEqual(["coverClosed", "The partner insurer is not live on this server yet, so nothing was paid."]);
    expect(farmErrorFrom(409, env(409, "conflict", "Simulated lender refused")).message).not.toMatch(/simulat/i);
    expect(farmErrorFrom(404, env(404, "notFound", "Payout not found"))).toMatchObject({ kind: "notFound", message: "Payout not found" });
    expect(farmErrorFrom(400, env(400, "validation", "lossBand must be 25, 50 or 75")).message).toBe("lossBand must be 25, 50 or 75");
    expect(farmErrorFrom(404, { code: "notFarmCall", message: "Not a farm staff request." }).kind).toBe("request");
  });
});

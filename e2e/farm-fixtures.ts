/* Farm staff API answers with exactly CONTRACT.md §10's field names (channel-api's
 * FarmViews records), for the mapper and page tests. Names and numbers are invented. */

export const OUTBREAK = {
  id: "0b6f2a1c-3d4e-4f50-8a61-7b8c9d0e1f20", conditionId: "helopeltis", name: "Tea mosquito bug", factory: "Gitugi", buyingCentre: "Kiambogo", farmers: 4,
  firstAt: "2026-11-21T06:10:00Z", lastAt: "2026-12-01T17:40:00Z", status: "open", rule: "4 different farmers reported it at the same buying centre within 14 days (the rule needs 3).",
};
export const QUARANTINE = {
  ...OUTBREAK, id: "0b6f2a1c-3d4e-4f50-8a61-7b8c9d0e1f21", conditionId: "suspected_blister_blight", name: "Suspected blister blight (exotic)", factory: "Ragati",
  buyingCentre: "Kianjokoma", farmers: 1, rule: "Quarantine pest: one report at medium confidence or above.",
};

export const CASE = {
  id: "ca5e0001-1111-4222-8333-444455556666", diagnosisId: "d1a90001-1111-4222-8333-444455556666", kind: "handoff", status: "open", grower: "KG-011842",
  farmerName: "Wanjiru Kamau", factory: "Ragati", buyingCentre: "Kianjokoma", outcome: "confident", conditionIds: ["helopeltis"], confidence: "high",
  observedSigns: ["Brown-red spots on young shoots"], photos: 3, createdAt: "2026-12-01T05:00:00Z", agree: null, conditionId: null, note: null, answeredAt: null,
  officerName: null, farmerNote: "Started after the long mist.", shots: ["bush", "closeup", "underside"],
};

export const POLICY = {
  id: "90c10001-1111-4222-8333-444455556666", grower: "KP-007265", productId: "frost-hail-2026", status: "active", start: "2026-10-23", end: "2027-10-23",
  sumInsuredCents: 4800000, premiumMonthlyCents: 36000, createdAt: "2026-10-21T08:00:00Z", simulated: true,
};

export const CLAIM = {
  id: "c1a10001-1111-4222-8333-444455556666", policyId: POLICY.id, grower: "KP-007265", event: "hail", on: "2026-11-26", status: "submitted", lossBand: null,
  maker: null, photos: 3, createdAt: "2026-11-27T07:30:00Z",
};

export const PAYOUT = {
  id: "70a00001-1111-4222-8333-444455556666", policyId: POLICY.id, claimId: CLAIM.id, grower: "KP-007265", event: "hail", amountCents: 2400000, status: "pending",
  maker: "grace.wambui@baracel.ae", checker: null, createdAt: "2026-11-28T09:15:00Z", paidAt: null, simulated: true,
};

export const ADVANCE = {
  id: "ad000001-1111-4222-8333-444455556666", grower: "LT-020931", kind: "bonus", amountCents: 3000000, feeCents: 90000, repayCents: 3090000, repaidCents: 2060000,
  status: "arrears", payDay: "2026-11-20", createdAt: "2026-10-22T10:00:00Z", simulated: true,
};

export const COLLECTION = {
  id: "c0110001-1111-4222-8333-444455556666", grower: "LT-020931", obligation: "advanceRepay", creditRef: "TEA-20261120-0931", creditNetCents: 3090000,
  wantedCents: 3090000, amountCents: 2060000, shortfallCents: 1030000, status: "short", at: "2026-11-20T12:00:00Z", obligationRefId: ADVANCE.id,
};

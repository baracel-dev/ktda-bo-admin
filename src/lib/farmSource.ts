/* Where the Farm section's data comes from, read once from the build.
 * VITE_FARM_BASE unset: the gateway at /admin/farm (nginx on the UAT box, the
 * Vite proxy in dev). "mock": the in-browser demo (src/mock/farm.ts). Any
 * other value: that base. Kept apart from api.farm.ts so the shell (the
 * footer's "Demo data" line) can ask without loading the client. */

const RAW = String(import.meta.env.VITE_FARM_BASE ?? "/admin/farm").trim();

export const FARM_MOCK = RAW === "mock";
export const FARM_BASE = RAW.replace(/\/+$/, "");

/** The Farm pages' routes (not under /farm: on the box /admin/farm/ is the API). */
export const FARM_PAGES = ["/crop-health", "/cover", "/advances"];

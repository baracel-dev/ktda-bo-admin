/* The Farm pages' data hook and small helpers (components are in shared.tsx). */

import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../../lib/auth";
import { money } from "../../lib/tokenConsole/format";

type State<T> = { data: T | null; error: unknown; loading: boolean };

/** Fetch on mount and whenever `deps` change; the error stays an object, so a
 *  page can tell "farm service not connected" from "this record is gone". A
 *  slower, older answer never overwrites a newer one. */
export function useFarm<T>(fetcher: () => Promise<T>, deps: unknown[] = []) {
  const [s, setS] = useState<State<T>>({ data: null, error: null, loading: true });
  const turn = useRef(0);
  const latest = useRef(fetcher);
  useEffect(() => {
    latest.current = fetcher;
  });
  const reload = useCallback(async () => {
    const mine = ++turn.current;
    setS((p) => ({ ...p, error: null, loading: true }));
    try {
      const data = await latest.current();
      if (mine === turn.current) setS({ data, error: null, loading: false });
    } catch (error) {
      if (mine === turn.current) setS({ data: null, error, loading: false });
    }
  }, []);
  // Refetch when what the fetcher depends on changes (compared by value).
  const key = JSON.stringify(deps);
  useEffect(() => {
    latest.current = fetcher;
    void reload();
    return () => {
      turn.current += 1;
    };
    // `fetcher` is a new function every render; `key` is what it reads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, reload]);
  return { ...s, reload };
}

/** The signed-in staff member: `id` is who the maker / checker is (their
 *  sign-in email, compared case-insensitively by channel-api), `name` is what
 *  a farmer reads under an officer's reply. */
export function useFarmActor() {
  const { user } = useAuth();
  // The name a farmer reads: the member's full name only, never their email (toUser falls back to it).
  const full = user?.name?.trim() ?? "";
  const name = full && !full.includes("@") && full !== "Signed in" ? full : "Extension officer";
  return { id: user?.email || null, name };
}

/** Integer cents as "KES 12,000.00". */
export const kes = (cents: number | null | undefined) => (cents === null || cents === undefined ? "—" : money(cents / 100, "KES"));
export const message = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong. Try again.");

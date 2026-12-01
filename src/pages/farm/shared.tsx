/* Components the three Farm pages share: the section-wide problem panels
 * (not connected, unreachable, switched off, signed out, key refused), the
 * empty and loading states, and small display pieces. */

import type { ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { CloudOff, KeyRound, Lock, LogIn, PlugZap, PowerOff, RotateCw, ShieldOff } from "lucide-react";
import { Button, NotePanel, Skeleton } from "../../ui";
import { FarmError, sectionDown } from "../../lib/farmContract";
import { useAuth } from "../../lib/auth";
import { message } from "./farmHooks";

/** Rows of grey while a list loads. */
export function ListSkeleton({ rows = 3, tall = false }: { rows?: number; tall?: boolean }) {
  return (
    <div className="grid gap-2.5" data-testid="farm-loading" role="status" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className={tall ? "h-28" : "h-[76px]"} />
      ))}
    </div>
  );
}

const PROBLEM: Record<string, { tone: "info" | "warning" | "danger"; title: string; icon: ReactNode }> = {
  notConfigured: { tone: "info", title: "The farm service is not connected yet", icon: <PlugZap size={16} className="text-info" /> },
  unreachable: { tone: "warning", title: "The farm service cannot be reached", icon: <CloudOff size={16} className="text-warning" /> },
  featureOff: { tone: "info", title: "Farm features are switched off", icon: <PowerOff size={16} className="text-info" /> },
  signedOut: { tone: "warning", title: "Your session has ended", icon: <LogIn size={16} className="text-warning" /> },
  notStaff: { tone: "warning", title: "Your back office access is not active", icon: <ShieldOff size={16} className="text-warning" /> },
  refused: { tone: "danger", title: "The farm service refused this back office", icon: <KeyRound size={16} className="text-danger" /> },
};

/** What to show instead of a list that did not load. The section-wide kinds
 *  get their own panel; anything else is "could not load <what>" with Retry. */
export function FarmProblem({ error, what, onRetry }: { error: unknown; what: string; onRetry: () => void }) {
  const { logout } = useAuth();
  const navigate = useNavigate();
  const kind = error instanceof FarmError ? error.kind : "request";
  const p = sectionDown(error) ? PROBLEM[kind] : null;
  return (
    <div data-testid={`farm-problem-${kind}`} role="alert">
      <NotePanel tone={p?.tone ?? "danger"} icon={p?.icon} title={p?.title ?? `Could not load ${what}`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="min-w-0 max-w-prose">{message(error)}</span>
          {kind === "signedOut" ? (
            <Button size="sm" variant="outline" className="min-h-11 sm:min-h-0" onClick={() => void logout().then(() => navigate("/login"))}>
              <LogIn size={14} /> Sign in again
            </Button>
          ) : (
            <Button size="sm" variant="outline" className="min-h-11 sm:min-h-0" onClick={onRetry}>
              <RotateCw size={14} /> Try again
            </Button>
          )}
        </div>
      </NotePanel>
    </div>
  );
}

/** A quiet empty list with the reason it is empty. */
export function FarmEmpty({ icon, title, body, testId }: { icon: ReactNode; title: string; body?: string; testId?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2.5 rounded-[var(--radius-lg)] border border-dashed border-border px-6 py-12 text-center" data-testid={testId ?? "farm-empty"}>
      <span className="grid h-11 w-11 place-items-center rounded-full bg-surface-sunken text-text-faint">{icon}</span>
      <h3 className="text-sm font-semibold text-text">{title}</h3>
      {body && <p className="max-w-sm text-[13px] text-text-soft">{body}</p>}
    </div>
  );
}

/** A grower number, linked to that farmer's record. */
export function GrowerLink({ grower, name }: { grower: string | null; name?: string | null }) {
  if (!grower) return <span className="text-text-faint">{name ?? "Unknown grower"}</span>;
  return (
    <Link to={`/farmers/${encodeURIComponent(grower)}`} className="inline-flex min-w-0 flex-col font-medium text-text hover:text-primary-600" onClick={(e) => e.stopPropagation()}>
      {name && <span className="truncate">{name}</span>}
      <span className={name ? "font-mono text-[12px] font-normal text-text-soft" : "font-mono text-[13px]"}>{grower}</span>
    </Link>
  );
}

/** The partner line (insurer or lender): its name and licence, never "simulated". */
export function PartnerStrip({ icon, items }: { icon: ReactNode; items: [string, ReactNode][] }) {
  return (
    <div className="mb-5 flex flex-wrap items-center gap-x-6 gap-y-2 rounded-[var(--radius-lg)] border border-border bg-surface px-4 py-3 text-[13px] shadow-sm" data-testid="farm-partner">
      <span className="hidden text-primary-600 sm:inline" aria-hidden="true">{icon}</span>
      {items.map(([k, v]) => (
        <span key={k} className="inline-flex items-baseline gap-1.5">
          <span className="text-text-faint">{k}</span>
          <b className="font-semibold text-text">{v}</b>
        </span>
      ))}
    </div>
  );
}

/** One label-and-value pair in a detail list. */
export function Fact({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] font-semibold uppercase tracking-[0.06em] text-text-faint">{term}</dt>
      <dd className="mt-1 text-[13.5px] text-text break-words">{children}</dd>
    </div>
  );
}

/** A small segmented choice (radio group) for a decision inside a form. */
export function Choice<T extends string>({ label, value, options, onChange, disabled }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; disabled?: boolean }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex w-fit max-w-full flex-wrap gap-1 justify-self-start rounded-lg border border-border bg-surface-sunken p-1">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={disabled}
            onClick={() => onChange(o.value)}
            className={
              "min-h-11 rounded-md px-3.5 text-[13px] font-medium outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-primary-500/50 disabled:opacity-50 sm:min-h-9 " +
              (on ? "bg-surface text-text shadow-sm" : "text-text-soft hover:text-text")
            }
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** Why a decision is not on offer: the member's roles lack the permission channel-api checks. */
export function NoRole({ id, what }: { id: string; what: string }) {
  // Above the buttons in both footer layouts (a reversed column on phones, a wrapping row wider up).
  return (
    <p id={id} className="order-last flex basis-full items-start gap-1.5 text-[12.5px] text-text-soft sm:order-first" data-testid="farm-no-role">
      <Lock size={13} className="mt-0.5 shrink-0" aria-hidden="true" /> Your roles do not allow {what}. Someone who decides approvals can; an administrator can change roles on Users &amp; roles.
    </p>
  );
}

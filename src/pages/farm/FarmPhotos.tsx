/* The photos a farmer sent with a crop check (an officer case) or a hail
 * claim, as thumbnails that open larger. channel-api records every photo
 * view (FARM_PHOTO_VIEWED) and answers it uncached, so each image is fetched
 * once into an object URL and freed when the strip goes away. */

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Camera, ChevronLeft, ChevronRight, ImageOff, X } from "lucide-react";
import { Button } from "../../ui";
import { farmApi, type PhotoOwner } from "../../lib/api.farm";
import { SHOT_LABEL } from "../../lib/farmContract";
import { useFarmActor } from "./farmHooks";

type Loaded = { state: "loading" } | { state: "ok"; src: string } | { state: "missing" };

/**
 * One fetch per photo while the strip is open: the thumbnail and the large
 * view share it, so channel-api records one view, not one per render. The
 * object URLs are freed when the strip goes away (a tick later, so React's
 * development re-mount does not throw away what it is about to use again).
 */
function usePhotoCache(actor: string | null) {
  const cache = useRef(new Map<string, Promise<string>>());
  const alive = useRef(false);
  useEffect(() => {
    alive.current = true;
    const map = cache.current;
    return () => {
      alive.current = false;
      setTimeout(() => {
        if (alive.current) return;
        for (const p of map.values()) p.then((src) => src.startsWith("blob:") && URL.revokeObjectURL(src), () => undefined);
        map.clear();
      }, 0);
    };
  }, []);
  return (owner: PhotoOwner, id: string, index: number) => {
    const key = `${owner}/${id}/${index}`;
    let p = cache.current.get(key);
    if (!p) {
      p = farmApi.photo(owner, id, index, actor);
      // A failure is not kept: opening it again asks again.
      p.catch(() => cache.current.delete(key));
      cache.current.set(key, p);
    }
    return p;
  };
}
type GetPhoto = ReturnType<typeof usePhotoCache>;

function usePhoto(get: GetPhoto, owner: PhotoOwner, id: string, index: number): Loaded {
  const key = `${owner}/${id}/${index}`;
  const [p, setP] = useState<{ key: string; v: Loaded }>({ key: "", v: { state: "loading" } });
  useEffect(() => {
    let live = true;
    get(owner, id, index).then(
      (src) => live && setP({ key, v: { state: "ok", src } }),
      () => live && setP({ key, v: { state: "missing" } }),
    );
    return () => {
      live = false;
    };
    // `get` reads a ref; the photo is named by the key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return p.key === key ? p.v : { state: "loading" };
}

/** `labels` names each photo in upload order; `count` is how many there are. */
export function FarmPhotos({ owner, id, count, labels, who }: { owner: PhotoOwner; id: string; count: number; labels: string[]; who: string }) {
  const [open, setOpen] = useState<number | null>(null);
  const get = usePhotoCache(useFarmActor().id);
  const label = (i: number) => labels[i] ?? SHOT_LABEL.photo;
  useEffect(() => {
    if (open === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        // Close the photo only, not the record's dialog underneath (it listens on document too).
        e.stopPropagation();
        setOpen(null);
      }
      if (e.key === "ArrowLeft") setOpen((o) => (o === null ? o : Math.max(0, o - 1)));
      if (e.key === "ArrowRight") setOpen((o) => (o === null ? o : Math.min(count - 1, o + 1)));
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [open, count]);

  if (count <= 0) return <p className="text-[13px] text-text-soft" data-testid="farm-photos-none">No photos with this {owner === "case" ? "check" : "claim"}.</p>;
  return (
    <div>
      <p className="mb-2 text-[12px] text-text-faint">Opening this record loads its photos, and each is recorded as viewed.</p>
      <ul className="m-0 grid list-none grid-cols-3 gap-2.5 p-0" aria-label={`Photos ${who} sent`} data-testid="farm-photos">
        {Array.from({ length: count }, (_, i) => (
          <li key={i} className="grid gap-1.5">
            <Thumb get={get} owner={owner} id={id} index={i} label={`${label(i)}, photo ${i + 1} of ${count}`} onOpen={() => setOpen(i)} />
            <span className="text-center text-[12px] text-text-soft">{label(i)}</span>
          </li>
        ))}
      </ul>
      {/* On document.body: the record's dialog is transformed, which would pin a fixed overlay to it. */}
      {open !== null && createPortal(
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-3 sm:p-8" role="dialog" aria-modal="true" aria-label={`${label(open)}, ${open + 1} of ${count}`} data-testid="farm-photo-viewer" onClick={() => setOpen(null)}>
          <div className="flex w-full max-w-3xl flex-col gap-3" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between gap-3 text-white">
              <span className="text-sm font-medium">
                {label(open)} · {open + 1} of {count}
              </span>
              <button type="button" onClick={() => setOpen(null)} aria-label="Close photo" className="grid h-11 w-11 place-items-center rounded-full bg-white/10 outline-none hover:bg-white/20 focus-visible:ring-2 focus-visible:ring-white">
                <X size={18} />
              </button>
            </div>
            <Large get={get} owner={owner} id={id} index={open} alt={`${label(open)} photo from ${who}`} />
            {count > 1 && (
              <div className="flex justify-between gap-3">
                <Button variant="outline-inverted" className="min-h-11" disabled={open === 0} onClick={() => setOpen(open - 1)}>
                  <ChevronLeft size={16} /> Previous
                </Button>
                <Button variant="outline-inverted" className="min-h-11" disabled={open === count - 1} onClick={() => setOpen(open + 1)}>
                  Next <ChevronRight size={16} />
                </Button>
              </div>
            )}
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}

function Thumb({ get, owner, id, index, label, onOpen }: { get: GetPhoto; owner: PhotoOwner; id: string; index: number; label: string; onOpen: () => void }) {
  const p = usePhoto(get, owner, id, index);
  return (
    <button
      type="button"
      onClick={onOpen}
      disabled={p.state !== "ok"}
      aria-label={p.state === "missing" ? `${label}, not available` : `Open ${label}`}
      className="grid aspect-square min-h-11 place-items-center overflow-hidden rounded-lg border border-border bg-surface-sunken text-text-faint outline-none transition-shadow hover:ring-2 hover:ring-primary-500/60 focus-visible:ring-2 focus-visible:ring-primary-500 disabled:cursor-default disabled:hover:ring-0"
    >
      {p.state === "ok" ? (
        <img src={p.src} alt="" className="h-full w-full object-cover" />
      ) : p.state === "missing" ? (
        <ImageOff size={22} aria-hidden="true" />
      ) : (
        <Camera size={22} className="animate-pulse motion-reduce:animate-none" aria-hidden="true" />
      )}
    </button>
  );
}

function Large({ get, owner, id, index, alt }: { get: GetPhoto; owner: PhotoOwner; id: string; index: number; alt: string }) {
  const p = usePhoto(get, owner, id, index);
  if (p.state === "ok") return <img src={p.src} alt={alt} className="max-h-[70vh] w-full rounded-lg bg-black object-contain" />;
  return (
    <div className="grid aspect-square max-h-[70vh] w-full place-items-center rounded-lg bg-white/5 text-white/70" role="img" aria-label={p.state === "missing" ? "This photo is no longer available" : "Loading the photo"}>
      {p.state === "missing" ? <ImageOff size={32} aria-hidden="true" /> : <Camera size={32} className="animate-pulse motion-reduce:animate-none" aria-hidden="true" />}
    </div>
  );
}

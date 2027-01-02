import { useEffect, useMemo, useState } from "react";
import type { Recipe } from "../lib/recipes";
import { commonIngredients, matchRecipes } from "../lib/have";
import { nameOf, useStore } from "../lib/store";
import { supabase } from "../lib/supabase";
import { blobToBase64, photoToJpeg } from "../lib/images";
import { AI_DECLINED, aiConsent } from "../lib/aiConsent";
import { go } from "../App";

const KEY = "pts-on-hand";
const MAX_PHOTOS = 4; // matches the scan-kitchen function
const load = (): string[] => { try { const v = JSON.parse(localStorage.getItem(KEY) || "[]"); return Array.isArray(v) ? v.filter((x) => typeof x === "string") : []; } catch { return []; } };

type Photo = { blob: Blob; url: string };
type Found = { items: string[]; unsure: string[]; on: Set<string> };

async function errorText(e: unknown): Promise<string> {
  const ctx = (e as { context?: Response })?.context;
  if (ctx && typeof ctx.json === "function") { try { const j = await ctx.json(); if (j?.error) return j.error; } catch { /* not json */ } }
  return "Something went wrong reading the photos. Check your connection and try again.";
}

/** "Use what I have": type what's in the kitchen (or snap photos of it), see which recipes you can make, fewest missing first. */
export default function UseWhatIHave({ pool, className }: { pool: Recipe[]; className?: string }) {
  const s = useStore();
  const myId = s.session!.user.id;
  const [open, setOpen] = useState(false);
  const [onHand, setOnHand] = useState<string[]>(load);
  const [text, setText] = useState("");
  // Photo scan: "photos" takes pictures, "review" checks what the AI saw. Photos stay on the phone until sent, and are never saved.
  const [mode, setMode] = useState<"list" | "photos" | "review">("list");
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [found, setFound] = useState<Found | null>(null);
  const [extra, setExtra] = useState("");

  useEffect(() => { localStorage.setItem(KEY, JSON.stringify(onHand)); }, [onHand]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { if (mode === "list") setOpen(false); else if (!busy) setMode(mode === "review" ? "photos" : "list"); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, mode, busy]);

  const suggestions = useMemo(() => (open ? commonIngredients(pool) : []), [open, pool]);
  const matches = useMemo(() => matchRecipes(pool, onHand).slice(0, 40), [pool, onHand]);

  function add(raw: string) {
    const items = raw.split(/[,\n]/).map((x) => x.trim().toLowerCase()).filter(Boolean);
    if (items.length) setOnHand((h) => [...h, ...items.filter((x) => !h.includes(x))]);
    setText("");
  }
  const remove = (x: string) => setOnHand((h) => h.filter((y) => y !== x));

  function clearPhotos() {
    setPhotos((ps) => { ps.forEach((p) => URL.revokeObjectURL(p.url)); return []; });
    setFound(null); setErr(""); setExtra("");
  }
  function close() {
    if (busy) return;
    setOpen(false); setMode("list"); clearPhotos();
  }
  async function addPhotos(files: FileList) {
    setErr("");
    const room = MAX_PHOTOS - photos.length;
    const picked = [...files].filter((f) => f.type.startsWith("image/") || /\.(jpe?g|png|heic|webp)$/i.test(f.name)).slice(0, room);
    if (files.length > room) setErr(`Up to ${MAX_PHOTOS} photos at a time.`);
    const out: Photo[] = [];
    for (const f of picked) {
      try { const blob = await photoToJpeg(f); out.push({ blob, url: URL.createObjectURL(blob) }); }
      catch { setErr("One photo couldn't be opened. Try taking it again."); }
    }
    if (out.length) setPhotos((ps) => [...ps, ...out].slice(0, MAX_PHOTOS));
  }
  function dropPhoto(i: number) {
    setPhotos((ps) => { URL.revokeObjectURL(ps[i].url); return ps.filter((_, j) => j !== i); });
  }
  async function scan() {
    if (!photos.length || busy) return;
    if (!aiConsent()) { setErr(AI_DECLINED); return; }
    setBusy(true); setErr("");
    try {
      const images = await Promise.all(photos.map(async (p) => ({ media_type: "image/jpeg", data: await blobToBase64(p.blob) })));
      const { data, error } = await supabase.functions.invoke("scan-kitchen", { body: { images } });
      if (error) { setErr(await errorText(error)); return; }
      const items: string[] = data?.items ?? [], unsure: string[] = data?.unsure ?? [];
      if (!items.length && !unsure.length) { setErr("No food showed up in those photos. Try opening the doors wider, or getting closer to the shelves."); return; }
      setFound({ items, unsure, on: new Set(items) });
      setMode("review");
    } catch {
      setErr("Something went wrong reading the photos. Check your connection and try again.");
    } finally { setBusy(false); }
  }
  function toggle(x: string) {
    setFound((f) => { if (!f) return f; const on = new Set(f.on); if (on.has(x)) on.delete(x); else on.add(x); return { ...f, on }; });
  }
  function addExtra() {
    const xs = extra.split(/[,\n]/).map((x) => x.trim().toLowerCase()).filter(Boolean);
    if (xs.length) setFound((f) => f && { ...f, items: [...f.items, ...xs.filter((x) => !f.items.includes(x) && !f.unsure.includes(x))], on: new Set([...f.on, ...xs]) });
    setExtra("");
  }
  function keepFound() {
    if (!found) return;
    const picked = [...found.items, ...found.unsure].filter((x) => found.on.has(x));
    setOnHand((h) => [...h, ...picked.filter((x) => !h.includes(x))]);
    clearPhotos(); setMode("list");
  }

  const onCount = found ? [...found.items, ...found.unsure].filter((x) => found.on.has(x)).length : 0;
  const openSuggestions = suggestions.filter((x) => !onHand.includes(x));

  return (
    <>
      <button className={className} onClick={() => setOpen(true)}>
        <span aria-hidden="true" className="have-icon">🧺</span><span>Use what I have</span>
      </button>
      {open && (
        <div className="sheet-back" onClick={close}>
          <div className="sheet have-sheet" role="dialog" aria-modal="true" aria-labelledby="have-title" onClick={(e) => e.stopPropagation()}>
            {mode === "list" && <>
              <div className="sheet-head">
                <h2 id="have-title">Use what I have</h2>
                {onHand.length > 0 && <button className="btn ghost small" onClick={() => setOnHand([])}>Clear</button>}
              </div>
              <button className={"snap-btn" + (onHand.length ? " compact" : "")} onClick={() => { setErr(""); setMode("photos"); }}>
                <span aria-hidden="true" className="snap-ico">📷</span>
                <span>
                  <strong>{onHand.length ? "Snap more photos" : "Snap my fridge & cupboards"}</strong>
                  {!onHand.length && <small>Take a few photos. AI lists what it sees, and you check the list.</small>}
                </span>
              </button>
              {!onHand.length && <div className="or-line">or type it</div>}
              <form className="have-add" onSubmit={(e) => { e.preventDefault(); add(text); }}>
                <label className="sr" htmlFor="have-in">What do you have?</label>
                <input id="have-in" type="text" enterKeyHint="done" autoComplete="off" placeholder="Add an ingredient" value={text} onChange={(e) => setText(e.target.value)} />
                <button className="btn primary" type="submit" disabled={!text.trim()}>Add</button>
              </form>
              {onHand.length > 0 && (
                <div className="chips" aria-label="On hand">
                  {onHand.map((x) => <button key={x} className="chip" aria-pressed="true" onClick={() => remove(x)} aria-label={`Remove ${x}`}>{x} ✕</button>)}
                </div>
              )}
              {openSuggestions.length > 0 && <>
                <span className="label">Tap to add</span>
                <div className="chips">
                  {openSuggestions.map((x) => <button key={x} className="chip" onClick={() => add(x)}>+ {x}</button>)}
                </div>
              </>}
              {onHand.length === 0 ? <p className="muted small" style={{ margin: 0 }}>Salt, oil, flour, sugar and other basics are counted as already in your kitchen.</p>
                : matches.length === 0 ? <p className="muted" style={{ margin: 0 }}>No recipes use those yet. Try adding another ingredient.</p> : <>
                  <span className="label">You can make</span>
                  <ul className="have-list">
                    {matches.map((m) => (
                      <li key={m.recipe.id}>
                        <button onClick={() => { close(); go("r/" + m.recipe.id); }}>
                          <strong>{m.recipe.title}</strong>
                          <span className={m.missing.length ? "muted small" : "have-all small"}>
                            {m.missing.length === 0 ? "✓ You have everything" : `Need ${m.missing.length}: ${m.missing.slice(0, 4).join(", ")}${m.missing.length > 4 ? "…" : ""}`}
                            {m.recipe.owner_id !== myId && ` · from ${nameOf(s.people.get(m.recipe.owner_id))}`}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </>}
              <button className="btn sheet-done" onClick={close}>Done</button>
            </>}

            {mode === "photos" && <>
              <button className="sheet-back-link" onClick={() => setMode("list")} disabled={busy}>‹ Back</button>
              <div className="sheet-head"><h2 id="have-title">Snap your kitchen</h2></div>
              <div className="shots">
                {photos.map((p, i) => (
                  <div key={p.url} className="shot">
                    <img src={p.url} alt={`Photo ${i + 1}`} />
                    {!busy && <button className="shot-x" onClick={() => dropPhoto(i)} aria-label={`Remove photo ${i + 1}`}>✕</button>}
                    <span className="shot-cap" aria-hidden="true">Photo {i + 1}</span>
                  </div>
                ))}
                {photos.length < MAX_PHOTOS && !busy && <>
                  <label className="shot shot-add" htmlFor="have-cam"><span aria-hidden="true" className="snap-ico">📷</span>{photos.length ? "Add another photo" : "Take a photo"}</label>
                  <label className="shot shot-add" htmlFor="have-files"><span aria-hidden="true" className="snap-ico">🖼️</span>From my photos</label>
                </>}
              </div>
              <input id="have-cam" className="sr" type="file" accept="image/*" capture="environment" onChange={(e) => { if (e.target.files) addPhotos(e.target.files); e.target.value = ""; }} />
              <input id="have-files" className="sr" type="file" accept="image/*" multiple onChange={(e) => { if (e.target.files) addPhotos(e.target.files); e.target.value = ""; }} />
              <div className="tip">💡 Open the doors wide and stand back so every shelf shows. Up to {MAX_PHOTOS} photos.</div>
              {err && <p className="notice warn small" role="alert" style={{ margin: 0 }}>{err}</p>}
              {busy ? <div className="status"><span className="spin" />Looking at your photos…</div>
                : <button className="btn primary big-btn" disabled={!photos.length} onClick={scan}>Find my ingredients</button>}
              <p className="privacy-line"><span aria-hidden="true">🔒</span><span>Photos are read by AI, then thrown away. They are never saved.</span></p>
            </>}

            {mode === "review" && found && <>
              <button className="sheet-back-link" onClick={() => setMode("photos")}>‹ Retake photos</button>
              <h2 id="have-title" className="found-title">I spotted {found.items.length} {found.items.length === 1 ? "thing" : "things"}</h2>
              <p className="muted small" style={{ margin: 0 }}>Tap anything that's wrong to take it off.</p>
              {found.items.length > 0 && <div className="chips">
                {found.items.map((x) => <button key={x} className="chip found" aria-pressed={found.on.has(x)} onClick={() => toggle(x)}>{x}</button>)}
              </div>}
              {found.unsure.length > 0 && <>
                <span className="label">Not sure, tap if you have it</span>
                <div className="chips">
                  {found.unsure.map((x) => <button key={x} className="chip found maybe" aria-pressed={found.on.has(x)} onClick={() => toggle(x)}>{found.on.has(x) ? x : `+ ${x}?`}</button>)}
                </div>
              </>}
              <form className="have-add" onSubmit={(e) => { e.preventDefault(); addExtra(); }}>
                <label className="sr" htmlFor="have-extra">Something it missed?</label>
                <input id="have-extra" type="text" enterKeyHint="done" autoComplete="off" placeholder="Something it missed?" value={extra} onChange={(e) => setExtra(e.target.value)} />
                <button className="btn primary" type="submit" disabled={!extra.trim()}>Add</button>
              </form>
              <div className="sheet-stick">
                <button className="btn primary big-btn" disabled={!onCount} onClick={keepFound}>Add {onCount} to my list</button>
              </div>
            </>}
          </div>
        </div>
      )}
    </>
  );
}

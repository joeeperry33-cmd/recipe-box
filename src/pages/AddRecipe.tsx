import { AI_DECLINED, aiConsent } from "../lib/aiConsent";
import { useEffect, useRef, useState, type DragEvent } from "react";
import { supabase } from "../lib/supabase";
import { useStore } from "../lib/store";
import { blobToBase64, photoToJpeg } from "../lib/images";
import { FILE_ACCEPT, readRecipeFile } from "../lib/files";
import { DAILY_AI_LIMIT, aiAllowance, isAllUsed, limitNote, withLimitNote, type AiAllowance } from "../lib/links";
import { cleanAiRecipe, uid, type Recipe } from "../lib/recipes";
import RecipeForm, { type Draft } from "./RecipeForm";
import { go } from "../App";

const MAX_PHOTOS = 12; // pages per recipe; the photo reader accepts the same number

type Photo = { file: File; url: string };
const EMPTY: Draft = { title: "", category: "Main dish", tags: [], servings: null, prep_time: "", cook_time: "", ingredients: [], steps: [], notes: "", source: "", photo_paths: [], copied_from: null };

async function errorText(e: unknown): Promise<string> {
  const ctx = (e as { context?: Response })?.context;
  if (ctx && typeof ctx.json === "function") { try { const j = await ctx.json(); if (j?.error) return j.error; } catch { /* not json */ } }
  return "Something went wrong reading that. Check your connection and try again.";
}

type AiRecipe = Parameters<typeof cleanAiRecipe>[0];
type ReaderOut = { recipe?: AiRecipe; recipes?: AiRecipe[]; more?: boolean; limit_reached?: boolean; error?: string };
type Batch = { items: { d: Draft; on: boolean; from?: string }[]; more: boolean; req: Record<string, unknown> | null; next: number; failed?: string[]; notRead?: string[]; stopped?: string; restored?: boolean };
const MAX_BULK = 60; // files per bulk import
// Folder picking works in desktop browsers and Android Chrome, not on iPhone.
const canPickFolder = typeof document !== "undefined" && "webkitdirectory" in document.createElement("input") && !/iphone|ipad|ipod/i.test(navigator.userAgent);

/** Saved drafts hold { recipes, more } (older ones hold a single recipe). */
function asOut(saved: unknown): ReaderOut {
  const o = saved as { recipes?: AiRecipe[]; more?: boolean; limit_reached?: boolean } | null;
  if (o?.recipes?.length) return { recipe: o.recipes[0], recipes: o.recipes, more: !!o.more, limit_reached: !!o.limit_reached };
  return saved ? { recipe: saved as AiRecipe } : { error: "Nothing came back. Try again." };
}

/** The reader keeps working even if the phone drops the connection (screen lock, switching apps),
 *  and saves its result as a draft. So on a dropped connection, wait for that saved result. */
async function runReader(body: Record<string, unknown>, photoPaths: string[] = []): Promise<ReaderOut> {
  if (!aiConsent()) return { error: AI_DECLINED };
  const draftId = crypto.randomUUID();
  const { data, error } = await supabase.functions.invoke("read-recipe", { body: { ...body, draft_id: draftId, photo_paths: photoPaths } });
  if (!error) { supabase.from("recipe_drafts").delete().eq("id", draftId).then(() => {}); return data as ReaderOut; }
  const isHttp = (error as { context?: Response })?.context && typeof (error as { context?: Response }).context?.json === "function"
    && (error as { name?: string }).name === "FunctionsHttpError";
  if (isHttp) { supabase.from("recipe_drafts").delete().eq("id", draftId).then(() => {}); return { error: await errorText(error) }; }
  const until = Date.now() + 170_000;
  while (Date.now() < until) {
    await new Promise((r) => setTimeout(r, 4000));
    const { data: d } = await supabase.from("recipe_drafts").select("status, recipe, error").eq("id", draftId).maybeSingle();
    if (d?.status === "done") { await supabase.from("recipe_drafts").delete().eq("id", draftId); return asOut(d.recipe); }
    if (d?.status === "error") { await supabase.from("recipe_drafts").delete().eq("id", draftId); return { error: d.error ?? "Something went wrong reading that. Try again." }; }
  }
  return { error: "The connection dropped while reading. If you come back to Add recipe in a minute, it may be waiting for you." };
}

/** Keeps the screen on while a read runs, so the phone doesn't sleep and cut the connection. */
function useScreenOn(on: boolean) {
  useEffect(() => {
    if (!on || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null; let done = false;
    const get = () => navigator.wakeLock.request("screen").then((l) => { if (done) l.release(); else lock = l; }).catch(() => {});
    const onVis = () => { if (document.visibilityState === "visible" && !done) get(); };
    get(); document.addEventListener("visibilitychange", onVis);
    return () => { done = true; lock?.release().catch(() => {}); document.removeEventListener("visibilitychange", onVis); };
  }, [on]);
}

/** Recipes that were read but not saved yet live on the phone, so closing the app or switching tabs
 *  doesn't lose them. They stay until they're saved or the person cancels. */
const keptKey = (me: string) => `unsavedImport:${me}`;
function loadKept(me: string): Batch | null {
  try {
    const b = JSON.parse(localStorage.getItem(keptKey(me)) ?? "null") as Batch | null;
    return b?.items?.length ? { ...b, req: null, more: false, restored: true } : null;
  } catch { return null; }
}
function keep(me: string, b: Batch | null) {
  try {
    // The request (which can hold a whole PDF) isn't kept; only what was read.
    if (b?.items.length) localStorage.setItem(keptKey(me), JSON.stringify({ ...b, req: null, restored: undefined }));
    else localStorage.removeItem(keptKey(me));
  } catch { /* storage full or blocked: the list still shows for now */ }
}

type Waiting = { id: string; recipe: AiRecipe & { recipes?: AiRecipe[] }; photo_paths: string[] };

export default function AddRecipe() {
  const s = useStore();
  const myId = s.session!.user.id;
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [url, setUrl] = useState(() => { try { const u = sessionStorage.getItem("sharedRecipeUrl") ?? ""; sessionStorage.removeItem("sharedRecipeUrl"); return u; } catch { return ""; } });
  const [text, setText] = useState("");
  const [busy, setBusy] = useState("");
  const [err, setErrRaw] = useState("");
  const setErr = (m: string) => setErrRaw(withLimitNote(m));
  const [draft, setDraft] = useState<Draft | null>(null);
  const [over, setOver] = useState(false);
  const [waiting, setWaiting] = useState<Waiting[]>([]);
  const [where, setWhere] = useState<"photo" | "url" | "file" | "text">("photo");
  const [batch, setBatchRaw] = useState<Batch | null>(() => loadKept(myId));
  const setBatch = (b: Batch | null) => { keep(myId, b); setBatchRaw(b); };
  const [reviewing, setReviewing] = useState<number | null>(null); // which batch item is open in the form
  const [saving, setSaving] = useState(false);
  const [allowance, setAllowance] = useState<AiAllowance | null>(null);
  const refreshAllowance = () => { aiAllowance().then(setAllowance); };
  useEffect(refreshAllowance, []);
  const left = allowance && allowance.limit !== null ? Math.max(allowance.limit - allowance.used, 0) : null;

  /** One recipe opens for review; several open a list to choose from. */
  function show(out: ReaderOut, req: Record<string, unknown> | null, paths: string[] = []) {
    refreshAllowance();
    if (out.limit_reached) s.toast("That used your last free AI recipe reads, so only the first ones were read.");
    const list = out.recipes?.length ? out.recipes : out.recipe ? [out.recipe] : [];
    if (list.length === 1 && !out.more) { setDraft({ ...cleanAiRecipe(list[0]), photo_paths: paths }); return; }
    setBatch({ items: list.map((r, i) => ({ d: { ...cleanAiRecipe(r), photo_paths: i === 0 ? paths : [] }, on: true })), more: !!out.more, req, next: list.length });
  }
  useScreenOn(!!busy);

  // Reads that finished after the app was closed or the connection dropped.
  useEffect(() => {
    supabase.from("recipe_drafts").select("id, status, recipe, photo_paths, created_at").order("created_at", { ascending: false }).then(({ data }) => {
      const old = Date.now() - 10 * 60_000;
      const rows = (data ?? []) as (Waiting & { status: string; created_at: string })[];
      // Clear failed and stuck reads; keep finished ones for the person to open.
      const stale = rows.filter((r) => r.status === "error" || (r.status === "working" && Date.parse(r.created_at) < old));
      if (stale.length) supabase.from("recipe_drafts").delete().in("id", stale.map((r) => r.id)).then(() => {});
      setWaiting(rows.filter((r) => r.status === "done" && r.recipe));
    });
  }, []);

  function openWaiting(w: Waiting) {
    supabase.from("recipe_drafts").delete().eq("id", w.id).then(() => {});
    setWaiting((x) => x.filter((y) => y.id !== w.id));
    show(asOut(w.recipe), null, w.photo_paths ?? []);
  }

  const photosRef = useRef(photos);
  photosRef.current = photos;
  useEffect(() => () => photosRef.current.forEach((p) => URL.revokeObjectURL(p.url)), []);

  function addFiles(files: FileList | File[]) {
    setWhere("photo");
    const next = [...photos];
    for (const f of Array.from(files)) { if (f.type.startsWith("image/") && next.length < MAX_PHOTOS) next.push({ file: f, url: URL.createObjectURL(f) }); }
    if (Array.from(files).length + photos.length > MAX_PHOTOS) setErr(`A recipe can have up to ${MAX_PHOTOS} photos.`); else setErr("");
    setPhotos(next);
  }

  async function readUrl() {
    const link = url.trim().match(/https?:\/\/\S+/)?.[0] ?? (/^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(url.trim()) ? "https://" + url.trim() : "");
    if (!link) { setErr("Paste the full web address of the recipe page, starting with https://"); return; }
    setWhere("url"); setErr(""); setBusy("Getting the recipe from that page… this takes about 20 seconds.");
    try {
      const req = { url: link };
      const out = await runReader(req);
      if (!out.recipe) { setErr(out.error ?? "Something went wrong reading that page. Try again."); return; }
      show(out, req); setUrl("");
    } catch { setErr("Something went wrong reading that page. Try again."); }
    finally { setBusy(""); }
  }

  const stopRef = useRef(false);

  /** Reads many files (or a whole folder), one recipe source at a time, then shows everything found in one list. */
  async function importMany(all: File[]) {
    // Folders often hold other things; keep only files that could be recipes.
    const files = all.filter((f) => !f.name.startsWith(".") && /\.(pdf|docx|txt|md|rtf|html?|jpe?g|png|heic|heif|webp|gif)$/i.test(f.name)).slice(0, MAX_BULK);
    if (!files.length) { setWhere("file"); setErr("No recipe files were found there. Use PDFs, Word (.docx), text files or photos."); return; }
    setWhere("file"); setErr(""); stopRef.current = false;
    const items: Batch["items"] = []; const failed: string[] = [];
    let stopped = ""; let stoppedAt = files.length;
    // Keep what's been read so far, so nothing is lost if the app closes partway through.
    const keepSoFar = () => keep(myId, items.length ? { items, more: false, req: null, next: 0, failed } : null);
    try {
      for (let i = 0; i < files.length && !stopRef.current; i++) {
        const f = files[i];
        stoppedAt = i + 1;
        setBusy(`Reading ${i + 1} of ${files.length}: ${f.name}… ${items.length} recipe${items.length === 1 ? "" : "s"} found so far. Keep the app open.`);
        let req: Record<string, unknown>; let paths: string[] = [];
        const got = await readRecipeFile(f);
        if (got.kind === "error") { failed.push(`${f.name}: ${got.error}`); continue; }
        if (got.kind === "image") {
          // Each photo in a bulk import is read as its own recipe card, and kept with it.
          try {
            const jpg = await photoToJpeg(f);
            const up = await supabase.storage.from("recipe-photos").upload(`${myId}/${uid()}-0.jpg`, jpg, { contentType: "image/jpeg" });
            if (!up.error) paths = [up.data.path];
            req = { images: [{ media_type: "image/jpeg", data: await blobToBase64(jpg) }] };
          } catch { failed.push(`${f.name}: that photo couldn't be opened.`); continue; }
        } else if (got.kind === "text" && got.text.length < 30) { failed.push(`${f.name}: no recipe text in it.`); continue; }
        else req = got.kind === "pdf" ? { pdf: got.data } : { text: got.text };
        // A file can hold many recipes; keep reading until it's done (up to 50 from one file).
        let skip = 0;
        for (let round = 0; round < 5 && !stopRef.current; round++) {
          const out = await runReader(skip ? { ...req, skip } : req, round === 0 ? paths : []);
          if (!out.recipe) {
            const limited = !!out.error && (/today/.test(out.error) || isAllUsed(out.error));
            if (!skip && paths.length) supabase.storage.from("recipe-photos").remove(paths);
            if (limited) { // hit the daily limit or ran out of free reads: this file and the rest weren't read
              stopRef.current = true; stopped = /today/.test(out.error!) ? `You reached today's limit for AI recipe reads. ${limitNote}` : out.error!;
              if (!skip) stoppedAt = i;
            } else if (!skip) failed.push(`${f.name}: ${out.error ?? "couldn't be read."}`);
            break;
          }
          const list = out.recipes ?? [out.recipe];
          list.forEach((r, j) => items.push({ d: { ...cleanAiRecipe(r), photo_paths: round === 0 && j === 0 ? paths : [] }, on: true, from: f.name }));
          skip += list.length;
          keepSoFar();
          if (out.limit_reached) { stopRef.current = true; stopped = "That used your last free AI recipe reads."; }
          if (!out.more) break;
        }
      }
    } finally { setBusy(""); }
    const notRead = stopRef.current ? files.slice(stoppedAt).map((f) => f.name) : [];
    if (stopRef.current && !stopped && notRead.length) stopped = "You stopped the import.";
    refreshAllowance();
    if (!items.length) {
      keep(myId, null);
      setErr(stopped ? `${stopped} Nothing was read yet, so pick the files again when you can.`
        : failed.length ? "Nothing could be read. " + failed.slice(0, 3).join(" ") : "No recipes were found.");
      return;
    }
    setBatch({ items, more: false, req: null, next: 0, failed, notRead, stopped });
  }

  async function importFiles(list: FileList) {
    const files = Array.from(list);
    if (files.length > 1) { importMany(files); return; } // several files: each is read on its own
    setWhere("file"); setErr("");
    const pics = files.filter((f) => f.type.startsWith("image/"));
    const others = files.filter((f) => !f.type.startsWith("image/"));
    if (pics.length && !others.length) { setWhere("photo"); addFiles(pics); return; }
    const f = others[0];
    setBusy(`Reading ${f.name}… this can take up to a minute.`);
    try {
      const got = await readRecipeFile(f);
      if (got.kind === "error") { setErr(got.error); return; }
      if (got.kind === "image") { setWhere("photo"); addFiles([f]); return; }
      if (got.kind === "text" && got.text.length < 30) { setErr("No recipe text was found in that file."); return; }
      const req = got.kind === "pdf" ? { pdf: got.data } : { text: got.text };
      const out = await runReader(req);
      if (!out.recipe) { setErr(out.error ?? "Something went wrong reading that file. Try again."); return; }
      show(out, req);
    } finally { setBusy(""); }
  }

  async function read(fromText: boolean) {
    setWhere(fromText ? "text" : "photo");
    setErr(""); setBusy(fromText ? "Reading the recipe…" : photos.length > 4 ? `Reading ${photos.length} pages… this can take a minute or two.` : "Reading your recipe… this takes about 20 seconds.");
    try {
      let images: { media_type: string; data: string }[] = [];
      let paths: string[] = [];
      if (!fromText) {
        // One photo at a time, so phones don't run out of memory with many pages.
        const jpgs: Blob[] = [];
        for (const p of photos) jpgs.push(await photoToJpeg(p.file));
        images = await Promise.all(jpgs.map(async (b) => ({ media_type: "image/jpeg", data: await blobToBase64(b) })));
        // Keep the original card photos with the recipe.
        const batch = uid();
        const ups = await Promise.all(jpgs.map((b, i) => supabase.storage.from("recipe-photos").upload(`${myId}/${batch}-${i}.jpg`, b, { contentType: "image/jpeg" })));
        paths = ups.filter((u) => !u.error).map((u) => u.data!.path);
      }
      setBusy(fromText ? "Reading the recipe…" : `Reading ${photos.length > 1 ? photos.length + " pages" : "your recipe"}… this can take up to a minute. The screen stays on until it's done.`);
      const req = fromText ? { text } : { images };
      const out = await runReader(req, paths);
      if (!out.recipe) { setErr(out.error ?? "Something went wrong reading that. Try again."); if (paths.length) supabase.storage.from("recipe-photos").remove(paths); return; }
      show(out, req, paths);
    } catch {
      setErr("That photo couldn't be opened. Try a different photo.");
    } finally { setBusy(""); }
  }

  async function save(d: Draft) {
    const { id: _i, ...fields } = d;
    const { data, error } = await supabase.from("recipes").insert(fields).select().single();
    if (error || !data) { s.toast("Couldn't save. Try again."); return; }
    s.upsertRecipeLocal(data as Recipe); s.toast("Saved to your recipe box");
    if (reviewing !== null && batch) {
      // Back to the list, without the one just saved.
      const items = batch.items.filter((_, i) => i !== reviewing);
      setReviewing(null); setDraft(null);
      if (items.length || batch.more) setBatch({ ...batch, items }); else { setBatch(null); go(""); }
      return;
    }
    go("r/" + data.id);
  }

  async function saveChosen() {
    if (!batch) return;
    const chosen = batch.items.filter((x) => x.on);
    if (!chosen.length) return;
    setSaving(true);
    const { data, error } = await supabase.from("recipes").insert(chosen.map(({ d }) => { const { id: _i, ...f } = d; return f; })).select();
    setSaving(false);
    if (error || !data) { s.toast("Couldn't save. Try again."); return; }
    (data as Recipe[]).forEach((r) => s.upsertRecipeLocal(r));
    // Photos kept for recipes that weren't saved aren't needed.
    const dropped = batch.items.filter((x) => !x.on).flatMap((x) => x.d.photo_paths);
    if (dropped.length) supabase.storage.from("recipe-photos").remove(dropped);
    s.toast(`Saved ${data.length} recipe${data.length === 1 ? "" : "s"} to your recipe box`);
    if (batch.more && batch.req) setBatch({ ...batch, items: batch.items.filter((x) => !x.on) });
    else { setBatch(null); go(""); }
  }

  async function readMore() {
    if (!batch?.req) return;
    setErr(""); setBusy("Reading the next recipes… this can take up to a minute.");
    try {
      const out = await runReader({ ...batch.req, skip: batch.next });
      if (!out.recipe) { setErr(out.error ?? "Something went wrong. Try again."); setBatch({ ...batch, more: false }); return; }
      const list = out.recipes ?? [out.recipe];
      setBatch({ ...batch, items: [...batch.items, ...list.map((r) => ({ d: { ...cleanAiRecipe(r), photo_paths: [] }, on: true }))], more: !!out.more, next: batch.next + list.length });
    } finally { setBusy(""); }
  }

  if (draft) return (
    <div className="section">
      {draft.title && <div className="notice">Check what was read and fix anything that looks off, then save.</div>}
      <RecipeForm draft={draft} heading={draft.title ? "Review recipe" : "New recipe"} saveLabel="Save to recipe box" onSave={save}
        onCancel={() => { if (reviewing !== null) { setReviewing(null); setDraft(null); return; } if (draft.photo_paths.length) supabase.storage.from("recipe-photos").remove(draft.photo_paths); setDraft(null); }} />
    </div>
  );

  if (batch) {
    const n = batch.items.filter((x) => x.on).length;
    const all = n === batch.items.length;
    return (
      <div className="section">
        <h2>{batch.items.length} recipe{batch.items.length === 1 ? "" : "s"} found</h2>
        {batch.restored && <div className="notice">These were read earlier but haven't been saved yet. They stay here until you save them or tap Cancel.</div>}
        {batch.stopped && (
          <div className="notice warn">{batch.stopped} The {batch.items.length} recipe{batch.items.length === 1 ? "" : "s"} below {batch.items.length === 1 ? "was" : "were"} read and {batch.items.length === 1 ? "is" : "are"} ready to save.
            {!!batch.notRead?.length && <> {batch.notRead.length} file{batch.notRead.length === 1 ? " wasn't" : "s weren't"} read yet; add {batch.notRead.length === 1 ? "it" : "them"} again later.</>}</div>
        )}
        <div className="notice">Pick the ones to keep and save them all at once, or open one to check it first.</div>
        <div className="btns"><button className="btn small" onClick={() => setBatch({ ...batch, items: batch.items.map((x) => ({ ...x, on: !all })) })}>{all ? "Select none" : "Select all"}</button></div>
        <div className="card">
          {batch.items.map((x, i) => (
            <div className="pentry" key={i}>
              <label className="checkrow t"><input type="checkbox" checked={x.on} onChange={(e) => setBatch({ ...batch, items: batch.items.map((y, j) => (j === i ? { ...y, on: e.target.checked } : y)) })} />
                <span><strong>{x.d.title || "Untitled"}</strong> <span className="muted small">{x.d.category} · {x.d.ingredients.length} ingredients{x.from ? " · " + x.from : ""}</span></span></label>
              <button className="btn small" onClick={() => { setReviewing(i); setDraft(x.d); }}>Check</button>
            </div>
          ))}
          {!batch.items.length && <p className="muted">All saved so far.</p>}
        </div>
        {!!batch.notRead?.length && (
          <details className="notice"><summary>{batch.notRead.length} not read yet</summary>
            <ul className="small" style={{ margin: "6px 0 0", paddingLeft: 18 }}>{batch.notRead.map((x, i) => <li key={i}>{x}</li>)}</ul></details>
        )}
        {!!batch.failed?.length && (
          <details className="notice warn"><summary>{batch.failed.length} couldn't be read</summary>
            <ul className="small" style={{ margin: "6px 0 0", paddingLeft: 18 }}>{batch.failed.map((x, i) => <li key={i}>{x}</li>)}</ul></details>
        )}
        {batch.more && (batch.req
          ? <div className="btns"><button className="btn" disabled={!!busy} onClick={readMore}>Read the next recipes</button></div>
          : <p className="muted small">There are more recipes in that file. Import it again to read the rest.</p>)}
        {busy && <div className="status"><span className="spin" />{busy}</div>}
        {err && <div className="notice warn">{err}</div>}
        <div className="btns">
          <button className="btn primary" disabled={!n || saving || !!busy} onClick={saveChosen}>{saving ? "Saving…" : `Save ${n} recipe${n === 1 ? "" : "s"}`}</button>
          <button className="btn" onClick={() => { batch.items.forEach((x) => x.d.photo_paths.length && supabase.storage.from("recipe-photos").remove(x.d.photo_paths)); setBatch(null); }}>Cancel</button>
        </div>
      </div>
    );
  }

  const onDrop = (e: DragEvent) => { e.preventDefault(); setOver(false); addFiles(e.dataTransfer.files); };
  return (
    <div className="section">
      <h2>Add a recipe</h2>
      {left === null
        ? <p className="muted small" style={{ margin: 0 }}>Each account can have up to {DAILY_AI_LIMIT} recipes read by AI a day (photos, files, links and pasted text). {limitNote}</p>
        : left > 0
          ? <p className="muted small" style={{ margin: 0 }}>You have {left} of {allowance!.limit} free AI recipe reads left (photos, files, links and pasted text). Typing a recipe in is always free.</p>
          : <div className="notice">You've used all {allowance!.limit} free AI recipe reads on this account. You can still add recipes by typing them in.{" "}
              <button className="btn small primary" onClick={() => setDraft({ ...EMPTY })}>Type one in</button></div>}
      {waiting.map((w) => (
        <div key={w.id} className="notice">
          <strong>{String(w.recipe?.title || "A recipe")}</strong> finished reading while you were away.{" "}
          <button className="btn small primary" onClick={() => openWaiting(w)}>Review and save</button>
        </div>
      ))}
      <div className={"drop" + (over ? " over" : "")} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={onDrop}>
        <strong>Snap or upload your recipe</strong>
        <span className="muted" style={{ fontSize: ".92rem" }}>Handwritten cards and cookbook pages both work. Add up to {MAX_PHOTOS} photos if it continues on the back or more pages, in page order.</span>
        <div className="btns center">
          <label className="btn primary" htmlFor="camIn">Take a photo</label>
          <label className="btn" htmlFor="fileIn">Choose photos</label>
        </div>
        <input id="camIn" className="sr" type="file" accept="image/*" capture="environment" onChange={(e) => { if (e.target.files) addFiles(e.target.files); e.target.value = ""; }} />
        <input id="fileIn" className="sr" type="file" accept="image/*" multiple onChange={(e) => { if (e.target.files) addFiles(e.target.files); e.target.value = ""; }} />
        {photos.length > 0 && (
          <div className="thumbs">
            {photos.map((p, i) => (
              <figure key={p.url}><img src={p.url} alt={`Photo ${i + 1}`} />
                <button type="button" aria-label={`Remove photo ${i + 1}`} onClick={() => { URL.revokeObjectURL(p.url); setPhotos(photos.filter((_, j) => j !== i)); }}>×</button></figure>
            ))}
          </div>
        )}
        {photos.length > 0 && !busy && <button className="btn primary" onClick={() => read(false)}>Read {photos.length > 1 ? "these photos" : "this photo"}</button>}
        {busy && where === "photo" && <div className="status"><span className="spin" />{busy}</div>}
        {err && where === "photo" && <div className="notice warn">{err}</div>}
      </div>
      <form className="card share-cta" onSubmit={(e) => { e.preventDefault(); readUrl(); }}>
        <strong>Import from a website</strong>
        <span className="muted small">Paste the link to a recipe page. Ads and life stories are left out.</span>
        <div className="addrow" style={{ width: "100%" }}>
          <label className="sr" htmlFor="recipeUrl">Recipe web address</label>
          <input id="recipeUrl" type="text" inputMode="url" autoCapitalize="off" autoCorrect="off" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://www.example.com/best-lasagna" />
          <button className="btn primary" disabled={!!busy || !url.trim()}>Import</button>
        </div>
        {busy && where === "url" && <div className="status"><span className="spin" />{busy}</div>}
        {err && where === "url" && <div className="notice warn">{err}</div>}
        <span className="muted small">Google Docs and Google Drive links work too, if the file is shared as "Anyone with the link".</span>
      </form>
      <div className="card share-cta">
        <strong>Import files</strong>
        <span className="muted small">PDFs, Word documents (.docx), text files or pictures from your phone or computer. On a phone, Google Drive shows up in the file picker too.</span>
        <div className="btns">
          <label className={"btn primary" + (busy ? " disabled" : "")} htmlFor="docIn">Choose files</label>
          {canPickFolder && <label className={"btn" + (busy ? " disabled" : "")} htmlFor="dirIn">Choose a folder</label>}
        </div>
        <input id="docIn" className="sr" type="file" multiple accept={FILE_ACCEPT} disabled={!!busy} onChange={(e) => { if (e.target.files?.length) importFiles(e.target.files); e.target.value = ""; }} />
        {canPickFolder && <input id="dirIn" className="sr" type="file" disabled={!!busy} {...{ webkitdirectory: "", directory: "" }} onChange={(e) => { if (e.target.files?.length) importMany(Array.from(e.target.files)); e.target.value = ""; }} />}
        <span className="muted small">Pick several files at once, or a whole folder, and every recipe in them is read. Up to {MAX_BULK} files at a time.</span>
        {busy && where === "file" && <div className="btns"><button className="btn small" onClick={() => { stopRef.current = true; }}>Stop after this file</button></div>}
        {busy && where === "file" && <div className="status"><span className="spin" />{busy}</div>}
        {err && where === "file" && <div className="notice warn">{err}</div>}
      </div>
      <details className="paste">
        <summary>Paste a recipe someone texted or emailed you</summary>
        <div className="field" style={{ marginTop: 10 }}><label htmlFor="pasteText">Recipe text</label>
          <textarea id="pasteText" rows={8} value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste the whole recipe here" /></div>
        <div className="btns" style={{ marginTop: 8 }}><button className="btn primary" disabled={!!busy || !text.trim()} onClick={() => read(true)}>Read this recipe</button></div>
        {busy && where === "text" && <div className="status"><span className="spin" />{busy}</div>}
        {err && where === "text" && <div className="notice warn">{err}</div>}
      </details>
      <div><button className="btn" onClick={() => setDraft({ ...EMPTY })}>Type it in by hand instead</button></div>
    </div>
  );
}

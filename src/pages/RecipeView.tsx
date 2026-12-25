import { isNative, shareText } from "../lib/native";
import { alertFriend } from "../lib/push";
import DishPhoto from "../components/DishPhoto";
import MadeIt from "../components/MadeIt";
import { useEffect, useRef, useState } from "react";
import { fmtQty, normUnit, recipeText, uid, unitFor, type Recipe } from "../lib/recipes";
import { cardPathsFor } from "../lib/cards";
import { supabase } from "../lib/supabase";
import { nameOf, useStore } from "../lib/store";
import { go } from "../App";
import { Heart, Stars } from "../components/Marks";
import { myCopyOf, saveCopy } from "../lib/copy";
import { APP_NAME, openEmail, recipeLink, shareEmailBody } from "../lib/links";

function useWakeLock(on: boolean, onFail: (msg: string) => void) {
  const lock = useRef<WakeLockSentinel | null>(null);
  useEffect(() => {
    if (!on) return;
    let cancelled = false;
    const get = async () => {
      if (!("wakeLock" in navigator)) { onFail("This browser can't keep the screen on."); return; }
      try { const l = await navigator.wakeLock.request("screen"); if (cancelled) l.release(); else lock.current = l; }
      catch { onFail("Your phone didn't allow keeping the screen on. Turn off Low Power Mode and try again."); }
    };
    get();
    // The browser drops the lock when the app goes to the background; take it back on return.
    const vis = () => { if (document.visibilityState === "visible" && (!lock.current || lock.current.released)) get(); };
    document.addEventListener("visibilitychange", vis);
    return () => { cancelled = true; document.removeEventListener("visibilitychange", vis); lock.current?.release().catch(() => {}); lock.current = null; };
  }, [on, onFail]);
}

// Thin line icons for the recipe action row, matching the tab bar.
const ICON = {
  plan: "M4 6.5h16v13H4zM4 10.5h16M8.5 4v4M15.5 4v4M12 13v4M10 15h4",
  check: "M4 6.5h16v13H4zM4 10.5h16M8.5 4v4M15.5 4v4M9 15l2 2 4-4",
  pan: "M3 12.5a6.5 6.5 0 0 0 13 0zM16 12.5h5M7 8c0-1 1-1.5 1-2.5M11 8c0-1 1-1.5 1-2.5",
  share: "M12 3.5v11M8 7.5l4-4 4 4M6 11H5v9.5h14V11h-1",
  more: "M4.2 12a1.3 1.3 0 1 0 2.6 0a1.3 1.3 0 1 0-2.6 0M10.7 12a1.3 1.3 0 1 0 2.6 0a1.3 1.3 0 1 0-2.6 0M17.2 12a1.3 1.3 0 1 0 2.6 0a1.3 1.3 0 1 0-2.6 0",
};
const icon = (d: string) => (
  <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);

export default function RecipeView({ id }: { id: string }) {
  const s = useStore();
  const myId = s.session!.user.id;
  const r = s.recipeMap.get(id);
  const [awake, setAwake] = useState(false);
  const [big, setBig] = useState(false);
  const [serv, setServ] = useState<number | null>(null);
  const [ticked, setTicked] = useState<Set<number>>(new Set());
  const [confirmDel, setConfirmDel] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [photos, setPhotos] = useState<string[]>([]);
  const [made, setMade] = useState(false);
  const [saving, setSaving] = useState(false);
  const [menu, setMenu] = useState<"share" | "more" | null>(null);
  const failRef = useRef((m: string) => { s.toast(m); setAwake(false); });
  useWakeLock(awake, failRef.current);

  // The original card photos: your own, a friend's recipe you can see, or (for a saved copy) the friend's original while you can still see it.
  const cardPaths = cardPathsFor(r, s.recipeMap);
  const cardKey = cardPaths.join("|");
  useEffect(() => {
    if (!cardPaths.length) { setPhotos([]); return; }
    let live = true;
    supabase.storage.from("recipe-photos").createSignedUrls(cardPaths, 3600).then(({ data }) => {
      if (live) setPhotos((data ?? []).map((d) => d.signedUrl).filter(Boolean) as string[]);
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cardKey]);

  // Escape closes the Share / More sheet.
  useEffect(() => {
    if (!menu) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setMenu(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menu]);

  if (!r) return <div className="section"><p className="muted">{s.loading ? "Loading recipe…" : "This recipe isn't in your box any more."}</p><a className="btn" href="#/">Back to recipes</a></div>;

  const mine = r.owner_id === myId;
  const myCopy = mine ? undefined : myCopyOf(s.recipes, r.id, myId);
  const savedFrom = mine && r.copied_from ? s.recipeMap.get(r.copied_from) : undefined;
  const base = Number(r.servings) || 0;
  const servings = serv ?? base;
  const mult = base ? servings / base : 1;
  const planned = s.plan.some((e) => e.recipe_id === r.id);
  const friends = s.friendships.filter((f) => f.status === "accepted").map((f) => (f.requester === myId ? f.addressee : f.requester));
  const sharedWith = new Set(s.shares.filter((x) => x.recipe_id === r.id).map((x) => x.shared_with));

  function togglePlan() {
    if (planned) { s.setPlan(s.plan.filter((e) => e.recipe_id !== r!.id)); s.toast("Removed from meal plan"); }
    else { s.setPlan([...s.plan, { id: uid(), recipe_id: r!.id, day: "Anytime", servings: base || null }]); s.toast("Added to meal plan"); }
  }
  async function del() {
    const { error } = await supabase.from("recipes").delete().eq("id", r!.id);
    if (error) { s.toast("Couldn't delete. Try again."); return; }
    if (r!.photo_paths?.length) await supabase.storage.from("recipe-photos").remove(r!.photo_paths);
    s.setPlan(s.plan.filter((e) => e.recipe_id !== r!.id));
    s.removeRecipeLocal(r!.id); s.toast("Recipe deleted"); go("");
  }
  async function copyToMine() {
    setSaving(true);
    const copy = await saveCopy(r!, r!.id, nameOf(s.people.get(r!.owner_id)), myId);
    setSaving(false);
    if (!copy) { s.toast("Couldn't save a copy. Try again."); return; }
    s.upsertRecipeLocal(copy); s.toast("Saved to your recipe box. You can change your copy any way you like."); go("r/" + copy.id);
  }
  async function toggleShare(friendId: string) {
    if (sharedWith.has(friendId)) {
      const { error } = await supabase.from("recipe_shares").delete().match({ recipe_id: r!.id, shared_with: friendId });
      if (!error) { s.toast("Stopped sharing"); s.reload(); }
    } else {
      const { error } = await supabase.from("recipe_shares").insert({ recipe_id: r!.id, shared_with: friendId });
      if (error) s.toast("Couldn't share. Try again."); else { s.toast("Shared with " + nameOf(s.people.get(friendId))); alertFriend("recipe_sent", friendId, r!.id); s.reload(); }
    }
  }
  async function emailLink() {
    const url = await recipeLink(r!.id);
    if (!url) { s.toast("Couldn't make a link. Try again."); return; }
    openEmail(`${r!.title}: a recipe for you`, shareEmailBody(r!.title, url, nameOf(s.me)));
  }
  async function copyLink() {
    const pending = recipeLink(r!.id);
    try {
      // Safari only allows copying during the tap, so hand it the link while it's still being made.
      if ("ClipboardItem" in window) {
        await navigator.clipboard.write([new ClipboardItem({ "text/plain": pending.then((u) => { if (!u) throw new Error("no link"); return new Blob([u], { type: "text/plain" }); }) })]);
      } else {
        const u = await pending; if (!u) throw new Error("no link");
        await navigator.clipboard.writeText(u);
      }
      s.toast("Link copied. Anyone with the link can read this recipe.");
    } catch { s.toast("Couldn't copy the link. Try Email a link instead."); }
  }
  async function copyText() {
    const text = recipeText(r!);
    try { await navigator.clipboard.writeText(text); s.toast("Recipe copied. Paste it into a text or email."); }
    catch { s.toast("Couldn't copy on this device."); }
  }
  async function shareSheet() {
    const text = recipeText(r!);
    if (isNative) await shareText(r!.title, text);
    else if (navigator.share) { try { await navigator.share({ title: r!.title, text }); } catch { /* closed */ } }
    else copyText();
  }

  return (
    <div className="section">
      <div className="no-print"><a className="btn ghost small" href="#/">← All recipes</a></div>
      <article className={"detail" + (big ? " cook" : "")}>
        <DishPhoto recipeId={r.id} path={r.dish_photo} canEdit={mine} userId={myId} title={r.title}
          onChange={(p) => s.upsertRecipeLocal({ ...r, dish_photo: p })} />
        <div className="head">
          <div className="label accent" style={{ margin: 0 }}>{r.category}</div>
          <h2>{r.title}</h2>
          <div className="meta">
            {r.prep_time && <span>Prep {r.prep_time}</span>}
            {r.cook_time && <span>Cook {r.cook_time}</span>}
            {base > 0 && <span>Serves {base}</span>}
            {r.source && <span>From {r.source}</span>}
            {!mine && <span>Shared by {nameOf(s.people.get(r.owner_id))}</span>}
            {savedFrom && savedFrom.owner_id !== myId && <span>Saved from <a href={"#/r/" + savedFrom.id}>{nameOf(s.people.get(savedFrom.owner_id))}'s recipe</a></span>}
            {photos.length > 0 && <span className="no-print"><button type="button" className="linkish" onClick={() => document.getElementById("original-card")?.scrollIntoView({ behavior: "smooth" })}>See original card</button></span>}
          </div>
          <div className="markrow no-print"><Stars recipeId={r.id} title={r.title} /><Heart recipeId={r.id} title={r.title} /></div>
          {r.tags?.length > 0 && <div className="chips">{r.tags.map((t) => <span className="tag" key={t}>{t}</span>)}</div>}
        </div>
        <div className="actions no-print">
          {!mine && (myCopy ? <a className="btn inplan wide" href={"#/r/" + myCopy.id}>✓ In my box: open my copy</a>
            : <button className="btn primary wide" disabled={saving} onClick={copyToMine}>{saving ? "Saving…" : "Save to my recipe box"}</button>)}
          <div className="cook-row">
            <label className="switch"><input type="checkbox" checked={awake} onChange={(e) => { setAwake(e.target.checked); if (e.target.checked) s.toast("Screen will stay on while this recipe is open."); }} /> Keep screen on</label>
            <label className="switch"><input type="checkbox" checked={big} onChange={(e) => setBig(e.target.checked)} /> Big text</label>
          </div>
          <div className="act-row">
            <button className={"act" + (planned ? " on" : "")} onClick={togglePlan} aria-pressed={planned}>
              {icon(planned ? ICON.check : ICON.plan)}<span>{planned ? "In meal plan" : "Meal plan"}</span>
            </button>
            <button className={"act" + (made ? " on" : "")} onClick={() => setMade((v) => !v)} aria-expanded={made}>
              {icon(ICON.pan)}<span>I made this</span>
            </button>
            {mine ? (
              <button className="act" onClick={() => setMenu("share")} aria-haspopup="dialog">{icon(ICON.share)}<span>Share</span></button>
            ) : (
              <button className="act" onClick={shareSheet}>{icon(ICON.share)}<span>Send as text</span></button>
            )}
            <button className="act" onClick={() => setMenu("more")} aria-haspopup="dialog">{icon(ICON.more)}<span>More</span></button>
          </div>
        </div>
        {menu && (
          <div className="sheet-back no-print" onClick={() => setMenu(null)}>
            <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="menu-title" onClick={(e) => e.stopPropagation()}>
              <div className="sheet-head">
                <h2 id="menu-title">{menu === "share" ? "Share this recipe" : "More"}</h2>
                <button className="btn ghost small" onClick={() => setMenu(null)} aria-label="Close">✕</button>
              </div>
              {menu === "share" ? (
                <div className="menu-list">
                  <button onClick={() => { setMenu(null); setSharing(true); }}>Share with friends<small>Pick friends to see it in their box</small></button>
                  <button onClick={() => { setMenu(null); emailLink(); }} title={`Opens your email with a link to this recipe and to ${APP_NAME}`}>Email a link<small>Opens your email with a link anyone can read</small></button>
                  <button onClick={() => { setMenu(null); copyLink(); }}>Copy link<small>Paste it anywhere</small></button>
                  <button onClick={() => { setMenu(null); shareSheet(); }}>Send as text<small>The whole recipe, written out</small></button>
                </div>
              ) : (
                <div className="menu-list">
                  <button onClick={() => { setMenu(null); setTimeout(() => window.print(), 50); }}>Print</button>
                  {mine && <a href={"#/edit/" + r.id} onClick={() => setMenu(null)}>Edit recipe</a>}
                  {mine && <button className="danger" onClick={() => { setMenu(null); setConfirmDel(true); }}>Delete recipe</button>}
                </div>
              )}
            </div>
          </div>
        )}
        {confirmDel && (
          <div className="pad no-print"><div className="confirm">
            <span>Delete “{r.title}”? Friends you shared it with lose it too.</span>
            <button className="btn small danger" onClick={del}>Yes, delete</button>
            <button className="btn small" onClick={() => setConfirmDel(false)}>Keep it</button>
          </div></div>
        )}
        {made && <div className="no-print"><MadeIt recipe={r} onCancel={() => setMade(false)} onDone={() => setMade(false)} /></div>}
        {sharing && mine && (
          <div className="pad no-print"><div className="sharebox">
            {friends.length === 0 ? (
              <p style={{ margin: 0 }}>Add a friend first, then you can share recipes with them. <a href="#/friends">Add friends</a></p>
            ) : (
              <>
                <span className="label" style={{ margin: 0 }}>Share this recipe with</span>
                {friends.map((f) => (
                  <label key={f} className="checkrow"><input type="checkbox" checked={sharedWith.has(f) || !!s.me?.share_box} disabled={!!s.me?.share_box} onChange={() => toggleShare(f)} /> {nameOf(s.people.get(f))}</label>
                ))}
                {s.me?.share_box && <p className="muted" style={{ margin: 0, fontSize: ".9rem" }}>Your friends already see your whole recipe box. You can change that on the Friends page.</p>}
              </>
            )}
          </div></div>
        )}
        <div className="body2">
          <section className="ings">
            <span className="label">Ingredients</span>
            {base > 0 && (
              <div className="no-print" style={{ marginBottom: 10 }}>
                <div className="servings">
                  <button onClick={() => setServ(Math.max(1, servings - 1))} aria-label="Fewer servings">−</button>
                  <output>{fmtQty(servings)} serving{servings === 1 ? "" : "s"}</output>
                  <button onClick={() => setServ(servings + 1)} aria-label="More servings">+</button>
                </div>
              </div>
            )}
            <ul>
              {(r.ingredients || []).map((g, i) => {
                const q = g.qty != null ? g.qty * mult : null;
                const done = ticked.has(i);
                return (
                  <li key={i} className={done ? "done" : ""}>
                    <label>
                      <input type="checkbox" checked={done} onChange={() => setTicked((t) => { const n = new Set(t); if (n.has(i)) n.delete(i); else n.add(i); return n; })} />
                      <span><span className="qty">{[fmtQty(q), unitFor(normUnit(g.unit), q)].filter(Boolean).join(" ")}</span> {g.item}{g.note && <span className="muted">, {g.note}</span>}</span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </section>
          <section className="steps">
            <span className="label">Directions</span>
            <ol>{(r.steps || []).map((st, i) => <li key={i}><span>{st}</span></li>)}</ol>
          </section>
        </div>
        {r.notes && <div className="notes"><span className="label">Notes</span><p style={{ margin: 0 }}>{r.notes}</p></div>}
        {photos.length > 0 && (
          <div className="notes no-print" id="original-card"><span className="label">Original card</span>
            <div className="thumbs left">{photos.map((u, i) => <a key={i} href={u} target="_blank" rel="noreferrer"><img src={u} alt={`Original photo ${i + 1}`} /></a>)}</div>
          </div>
        )}
      </article>
    </div>
  );
}

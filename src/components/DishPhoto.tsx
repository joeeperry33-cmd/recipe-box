import { useEffect, useState, type ChangeEvent } from "react";
import { supabase } from "../lib/supabase";
import { photoToJpeg } from "../lib/images";
import { uid } from "../lib/recipes";

export const dishUrl = (path?: string | null) => (path ? supabase.storage.from("dish-photos").getPublicUrl(path).data.publicUrl : "");

/** The finished-dish picture at the top of a recipe. The owner can add, change or remove it. */
export default function DishPhoto({ recipeId, path, canEdit, userId, title, onChange }: {
  recipeId: string; path?: string | null; canEdit: boolean; userId?: string; title: string; onChange?: (path: string | null) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [asking, setAsking] = useState(false);
  const inputId = "dish-" + recipeId;

  // Escape closes the "Take or choose" sheet.
  useEffect(() => {
    if (!asking) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setAsking(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [asking]);
  const open = (id: string) => { document.getElementById(id)?.click(); setAsking(false); };

  async function pick(f: File) {
    setBusy(true); setErr("");
    try {
      const jpg = await photoToJpeg(f, 1400, 0.82);
      const name = `${userId}/${recipeId}-${uid()}.jpg`;
      const up = await supabase.storage.from("dish-photos").upload(name, jpg, { contentType: "image/jpeg" });
      if (up.error) throw up.error;
      const { error } = await supabase.from("recipes").update({ dish_photo: name }).eq("id", recipeId);
      if (error) throw error;
      // The old picture is no longer shown here (a friend's saved copy may still use it).
      if (path?.startsWith(userId + "/")) supabase.storage.from("dish-photos").remove([path]).then(() => {});
      onChange?.(name);
    } catch { setErr("Couldn't add that photo. Try another one."); }
    finally { setBusy(false); }
  }
  async function remove() {
    setBusy(true);
    const { error } = await supabase.from("recipes").update({ dish_photo: null }).eq("id", recipeId);
    setBusy(false);
    if (error) { setErr("Couldn't remove it. Try again."); return; }
    if (path?.startsWith(userId + "/")) supabase.storage.from("dish-photos").remove([path]).then(() => {});
    onChange?.(null);
  }

  const onFile = (e: ChangeEvent<HTMLInputElement>) => { const f = e.target.files?.[0]; if (f) pick(f); e.target.value = ""; };
  // Two inputs: one opens the camera straight away, the other picks an existing picture.
  const input = canEdit && <>
    <input id={inputId + "-cam"} className="sr" type="file" accept="image/*" capture="environment" disabled={busy} onChange={onFile} />
    <input id={inputId} className="sr" type="file" accept="image/*" disabled={busy} onChange={onFile} />
  </>;

  if (!path) return canEdit ? (
    <div className="dish-none no-print">
      {/* One slim line; tapping it asks whether to take a new photo or choose one. */}
      <button type="button" className="dish-add" disabled={busy} onClick={() => setAsking(true)} aria-haspopup="dialog">
        <span aria-hidden="true" className="dish-icon">📷</span>
        <span className="dish-add-text">{busy ? "Adding photo…" : "Add a photo of the dish"}</span>
        <span aria-hidden="true" className="dish-plus">+</span>
      </button>
      {asking && (
        <div className="sheet-back" onClick={() => setAsking(false)}>
          <div className="sheet" role="dialog" aria-modal="true" aria-labelledby={inputId + "-title"} onClick={(e) => e.stopPropagation()}>
            <div className="sheet-head">
              <h2 id={inputId + "-title"}>Add a photo of the dish</h2>
              <button className="btn ghost small" onClick={() => setAsking(false)} aria-label="Close">✕</button>
            </div>
            <div className="menu-list">
              <button onClick={() => open(inputId + "-cam")}>Take a photo<small>Use your camera now</small></button>
              <button onClick={() => open(inputId)}>Choose a photo<small>Pick one you already took</small></button>
            </div>
          </div>
        </div>
      )}
      {input}
      {err && <div className="notice warn">{err}</div>}
    </div>
  ) : null;

  return (
    <figure className="dish">
      <img src={dishUrl(path)} alt={`${title}, finished dish`} loading="lazy" />
      {canEdit && (
        <figcaption className="no-print">
          <label htmlFor={inputId + "-cam"} className={"btn small" + (busy ? " disabled" : "")}>{busy ? "Saving…" : "Take new photo"}</label>
          <label htmlFor={inputId} className={"btn small" + (busy ? " disabled" : "")}>Choose photo</label>
          <button className="btn small" disabled={busy} onClick={remove}>Remove</button>
          {input}
        </figcaption>
      )}
      {err && <div className="notice warn">{err}</div>}
    </figure>
  );
}

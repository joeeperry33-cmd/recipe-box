import { useEffect, useMemo, useState } from "react";
import type { Recipe } from "../lib/recipes";
import { commonIngredients, matchRecipes } from "../lib/have";
import { nameOf, useStore } from "../lib/store";
import { go } from "../App";

const KEY = "pts-on-hand";
const load = (): string[] => { try { const v = JSON.parse(localStorage.getItem(KEY) || "[]"); return Array.isArray(v) ? v.filter((x) => typeof x === "string") : []; } catch { return []; } };

/** "Use what I have": type what's in the kitchen, see which recipes you can make, fewest missing first. */
export default function UseWhatIHave({ pool, className }: { pool: Recipe[]; className?: string }) {
  const s = useStore();
  const myId = s.session!.user.id;
  const [open, setOpen] = useState(false);
  const [onHand, setOnHand] = useState<string[]>(load);
  const [text, setText] = useState("");

  useEffect(() => { localStorage.setItem(KEY, JSON.stringify(onHand)); }, [onHand]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const suggestions = useMemo(() => (open ? commonIngredients(pool) : []), [open, pool]);
  const matches = useMemo(() => matchRecipes(pool, onHand).slice(0, 40), [pool, onHand]);

  function add(raw: string) {
    const items = raw.split(/[,\n]/).map((x) => x.trim().toLowerCase()).filter(Boolean);
    if (items.length) setOnHand((h) => [...h, ...items.filter((x) => !h.includes(x))]);
    setText("");
  }
  const remove = (x: string) => setOnHand((h) => h.filter((y) => y !== x));

  return (
    <>
      <button className={className} onClick={() => setOpen(true)}>
        <span aria-hidden="true">🧺</span><span className="long">Use what I have</span><span className="short">What I have</span>
      </button>
      {open && (
        <div className="sheet-back" onClick={() => setOpen(false)}>
          <div className="sheet have-sheet" role="dialog" aria-modal="true" aria-labelledby="have-title" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-head">
              <h2 id="have-title">Use what I have</h2>
              {onHand.length > 0 && <button className="btn ghost small" onClick={() => setOnHand([])}>Clear</button>}
            </div>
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
            {suggestions.filter((x) => !onHand.includes(x)).length > 0 && <>
              <span className="label">Tap to add</span>
              <div className="chips">
                {suggestions.filter((x) => !onHand.includes(x)).map((x) => <button key={x} className="chip" onClick={() => add(x)}>+ {x}</button>)}
              </div>
            </>}
            {onHand.length === 0 ? <p className="muted small" style={{ margin: 0 }}>Salt, oil, flour, sugar and other basics are counted as already in your kitchen.</p>
              : matches.length === 0 ? <p className="muted" style={{ margin: 0 }}>No recipes use those yet. Try adding another ingredient.</p> : <>
                <span className="label">You can make</span>
                <ul className="have-list">
                  {matches.map((m) => (
                    <li key={m.recipe.id}>
                      <button onClick={() => { setOpen(false); go("r/" + m.recipe.id); }}>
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
            <button className="btn sheet-done" onClick={() => setOpen(false)}>Done</button>
          </div>
        </div>
      )}
    </>
  );
}

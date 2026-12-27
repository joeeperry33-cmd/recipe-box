import { dishUrl } from "../components/DishPhoto";
import { useEffect, useMemo, useState } from "react";
import { CATEGORIES, ingText, uid } from "../lib/recipes";
import { nameOf, useStore } from "../lib/store";
import { Heart, StarsShown } from "../components/Marks";
import Roulette from "../components/Roulette";
import UseWhatIHave from "../components/UseWhatIHave";

export default function Library() {
  const s = useStore();
  const myId = s.session!.user.id;
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("All");
  const [whose, setWhose] = useState<"mine" | "friends">("mine");
  const [favOnly, setFavOnly] = useState(false);
  const [sort, setSort] = useState<"name" | "rating">("name");
  const [filtering, setFiltering] = useState(false);

  const mine = s.recipes.filter((r) => r.owner_id === myId);
  const theirs = s.recipes.filter((r) => r.owner_id !== myId);
  const pool = whose === "mine" ? mine : theirs;
  const cats = ["All", ...CATEGORIES.filter((c) => pool.some((r) => r.category === c))];
  const planned = new Set(s.plan.map((e) => e.recipe_id));
  const saved = new Set(mine.map((r) => r.copied_from).filter(Boolean));

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return pool
      .filter((r) => cat === "All" || r.category === cat)
      .filter((r) => !favOnly || s.marks.get(r.id)?.favorite)
      .filter((r) => !needle || [r.title, r.category, r.source, ...(r.tags || []), ...(r.ingredients || []).map((i) => i.item)].join(" ").toLowerCase().includes(needle))
      .sort((a, b) => (sort === "rating" ? (s.marks.get(b.id)?.rating ?? 0) - (s.marks.get(a.id)?.rating ?? 0) : 0) || a.title.localeCompare(b.title));
  }, [pool, q, cat, favOnly, sort, s.marks]);

  // How many filters are on, shown on the Filter button.
  const active = (cat !== "All" ? 1 : 0) + (favOnly ? 1 : 0) + (sort !== "name" ? 1 : 0);

  // Escape closes the filter sheet.
  useEffect(() => {
    if (!filtering) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setFiltering(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [filtering]);

  function togglePlan(id: string) {
    const ix = s.plan.findIndex((e) => e.recipe_id === id);
    if (ix >= 0) { s.setPlan(s.plan.filter((_, i) => i !== ix)); s.toast("Removed from meal plan"); }
    else { s.setPlan([...s.plan, { id: uid(), recipe_id: id, day: "Anytime", servings: Number(s.recipeMap.get(id)?.servings) || null }]); s.toast("Added to meal plan"); }
  }

  return (
    <div className="section">
      <div className="search">
        <label className="sr" htmlFor="q">Search recipes</label>
        <input id="q" type="search" placeholder={pool.length > 1 ? `Search ${pool.length} recipes` : "Search recipes"} value={q} onChange={(e) => setQ(e.target.value)} />
        {pool.length > 0 && (
          <button className="filter-btn" aria-haspopup="dialog" onClick={() => setFiltering(true)}>
            ⚙ Filter{active > 0 && <span className="dot" aria-label={`${active} on`}>{active}</span>}
          </button>
        )}
      </div>
      {theirs.length > 0 && (
        <div className="seg full" role="group" aria-label="Whose recipes">
          <button aria-pressed={whose === "mine"} onClick={() => { setWhose("mine"); setCat("All"); }}>Mine <span className="count">{mine.length}</span></button>
          <button aria-pressed={whose === "friends"} onClick={() => { setWhose("friends"); setCat("All"); }}><span className="long">From friends</span><span className="short">Friends</span> <span className="count">{theirs.length}</span></button>
        </div>
      )}
      {active > 0 && (
        <div className="chips" aria-label="Filters on">
          {cat !== "All" && <button className="chip on-filter" onClick={() => setCat("All")} aria-label={`Remove filter: ${cat}`}>{cat} ✕</button>}
          {favOnly && <button className="chip on-filter" onClick={() => setFavOnly(false)} aria-label="Remove filter: Favorites">♥ Favorites ✕</button>}
          {sort === "rating" && <button className="chip on-filter" onClick={() => setSort("name")} aria-label="Sort A to Z instead">Highest rated ✕</button>}
        </div>
      )}
      {pool.length > 1 && (
        <div className="dinner-row">
          <Roulette pool={cat === "All" && !favOnly && !q.trim() ? pool : shown} className="roulette-banner spin-btn"
            label={<><span aria-hidden="true">🎲</span><span className="long">Spin for dinner</span><span className="short">Spin</span></>} />
          <UseWhatIHave pool={pool} className="roulette-banner" />
        </div>
      )}
      {filtering && (
        <div className="sheet-back" onClick={() => setFiltering(false)}>
          <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="filter-title" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-head">
              <h2 id="filter-title">Filter recipes</h2>
              {active > 0 && <button className="btn ghost small" onClick={() => { setCat("All"); setFavOnly(false); setSort("name"); }}>Clear</button>}
            </div>
            <span className="label">Show</span>
            <div className="chips">
              <button className="chip" aria-pressed={!favOnly} onClick={() => setFavOnly(false)}>All</button>
              <button className="chip" aria-pressed={favOnly} onClick={() => setFavOnly(true)}>♥ Favorites only</button>
            </div>
            <span className="label">Sort</span>
            <div className="chips">
              <button className="chip" aria-pressed={sort === "name"} onClick={() => setSort("name")}>A to Z</button>
              <button className="chip" aria-pressed={sort === "rating"} onClick={() => setSort("rating")}>Highest rated</button>
            </div>
            {cats.length > 2 && <>
              <span className="label">Category</span>
              <div className="chips">
                {cats.map((c) => <button key={c} className="chip" aria-pressed={cat === c} onClick={() => setCat(c)}>{c}</button>)}
              </div>
            </>}
            <button className="btn primary sheet-done" onClick={() => setFiltering(false)}>
              {shown.length === 0 ? "No matches" : `Show ${shown.length} ${shown.length === 1 ? "recipe" : "recipes"}`}
            </button>
          </div>
        </div>
      )}
      {s.loading && s.recipes.length === 0 ? <p className="muted">Loading your recipes…</p>
        : pool.length === 0 ? (
          <div className="empty">
            <h2>Your recipe box is empty</h2>
            <p className="muted" style={{ margin: 0, maxWidth: "40ch" }}>Take a photo of a recipe card or cookbook page. It gets read, sorted into a category and saved here.</p>
            <a className="btn primary" href="#/add">Add your first recipe</a>
          </div>
        ) : shown.length === 0 ? <p className="muted">{favOnly ? "No favorites here yet. Tap the heart on a recipe to add it." : "No recipes match that search."}</p> : (
          <div className="grid">
            {shown.map((r) => (
              <article className="rcard" key={r.id}>
                <a href={"#/r/" + r.id} className="rcard-link">
                  {r.dish_photo && <img className="rcard-photo" src={dishUrl(r.dish_photo)} alt="" loading="lazy" />}
                  <div className="head">
                    <div className="cat">{r.category}</div>
                    <h3>{r.title}</h3>
                    <StarsShown rating={s.marks.get(r.id)?.rating} />
                    {r.owner_id !== myId && <div className="by">from {nameOf(s.people.get(r.owner_id))}{saved.has(r.id) ? " · ✓ saved to my box" : ""}</div>}
                  </div>
                  <div className="lines">
                    {(r.ingredients || []).slice(0, 3).map((g, i) => <span key={i}>{ingText(g)}</span>)}
                    {(r.ingredients || []).length > 3 && <span>+ {r.ingredients.length - 3} more</span>}
                  </div>
                </a>
                <Heart recipeId={r.id} title={r.title} />
                <button className={"btn small plan-toggle" + (planned.has(r.id) ? " inplan" : "")} onClick={() => togglePlan(r.id)}
                  aria-label={(planned.has(r.id) ? "Remove from meal plan: " : "Add to meal plan: ") + r.title}>
                  {planned.has(r.id) ? "✓ Planned" : "+ Plan"}
                </button>
              </article>
            ))}
          </div>
        )}
    </div>
  );
}

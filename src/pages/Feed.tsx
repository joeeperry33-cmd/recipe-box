import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { nameOf, useStore } from "../lib/store";
import MadeIt, { type Meal } from "../components/MadeIt";
import { dishUrl } from "../components/DishPhoto";
import { alertFriend } from "../lib/push";
import { myCopyOf, saveCopy } from "../lib/copy";
import { go } from "../App";
import { SUPPORT_EMAIL, openEmail } from "../lib/links";
import { sharePost } from "../lib/sharePost";
import FriendsSwitch from "../components/FriendsSwitch";

const daysAgo = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); return d.toISOString().slice(0, 10); };
function when(day: string) {
  const diff = Math.round((Date.parse(daysAgo(0)) - Date.parse(day)) / 86_400_000);
  if (diff <= 0) return "today";
  if (diff === 1) return "yesterday";
  if (diff < 7) return new Date(day + "T12:00").toLocaleDateString(undefined, { weekday: "long" });
  return new Date(day + "T12:00").toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** What friends (and you) made lately. */
export default function Feed() {
  const s = useStore();
  const myId = s.session!.user.id;
  const [meals, setMeals] = useState<Meal[] | null>(null);
  const [span, setSpan] = useState(7);
  const [posting, setPosting] = useState(false);
  const [asked, setAsked] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState<string | null>(null);
  const [sharing, setSharing] = useState<string | null>(null);
  const hasFriends = s.friendships.some((f) => f.status === "accepted");

  useEffect(() => {
    let live = true;
    supabase.from("meals_made").select("*").gte("made_on", daysAgo(span)).or(`shared.eq.true,user_id.eq.${myId}`)
      .order("made_on", { ascending: false }).order("created_at", { ascending: false }).limit(200)
      .then(({ data }) => { if (live) setMeals((data ?? []) as Meal[]); });
    return () => { live = false; };
  }, [span, myId]);

  async function remove(m: Meal) {
    const { error } = await supabase.from("meals_made").delete().eq("id", m.id);
    if (error) { s.toast("Couldn't delete. Try again."); return; }
    setMeals((x) => (x ?? []).filter((y) => y.id !== m.id));
  }
  async function ask(m: Meal) {
    const { error } = await supabase.from("recipe_requests").insert({ to_user: m.user_id, note: `Could you share your recipe for ${m.title}?`.slice(0, 300) });
    if (error) { s.toast("Couldn't send that. Try again."); return; }
    alertFriend("recipe_request", m.user_id);
    setAsked((x) => new Set(x).add(m.id)); s.toast("Asked " + nameOf(s.people.get(m.user_id)) + " for the recipe");
  }

  async function save(m: Meal) {
    const r = m.recipe_id ? s.recipeMap.get(m.recipe_id) : undefined;
    if (!r) return;
    setSaving(m.id);
    const copy = await saveCopy(r, r.id, nameOf(s.people.get(r.owner_id)), myId);
    setSaving(null);
    if (!copy) { s.toast("Couldn't save. Try again."); return; }
    s.upsertRecipeLocal(copy); s.toast("Saved to your recipe box");
  }

  async function share(m: Meal) {
    setSharing(m.id);
    const { result: res, copied } = await sharePost(m.title, m.comment, dishUrl(m.photo));
    setSharing(null);
    if (res === "shared") { if (copied) s.toast("Caption copied. Paste it into your Facebook or Instagram post."); }
    else if (res === "tap-again") s.toast("Photo's ready. Tap Share again.");
    else if (res === "copied") s.toast("Caption copied. Save the photo and paste the caption into Facebook or Instagram.");
    else s.toast("Couldn't share on this device.");
  }

  return (
    <div className="section">
      <FriendsSwitch on="feed" />
      <div className="titlebar">
        <div><h2>What everyone's cooking</h2><p className="muted" style={{ margin: "4px 0 0" }}>Meals you and your friends made {span === 7 ? "this past week" : "this past month"}.</p></div>
        {!posting && <div className="btns"><button className="btn primary" onClick={() => setPosting(true)}>+ Post a meal I made</button></div>}
      </div>
      {posting && <MadeIt onCancel={() => setPosting(false)} onDone={(m) => { setPosting(false); setMeals((x) => [m, ...(x ?? [])]); }} />}
      {!hasFriends && <div className="notice">Add friends on the Friends tab to see what they're cooking here.</div>}
      {meals === null ? <p className="muted">Loading…</p> : meals.length === 0 ? (
        <div className="empty"><p style={{ margin: 0 }}>Nothing posted {span === 7 ? "this week" : "this month"} yet. Made something good? Open the recipe and tap "I made this".</p></div>
      ) : (
        <div className="feed">
          {meals.map((m) => {
            const mine = m.user_id === myId;
            const r = m.recipe_id ? s.recipeMap.get(m.recipe_id) : undefined;
            const theirs = !!r && r.owner_id !== myId;
            const myCopy = theirs ? myCopyOf(s.recipes, r!.id, myId) : undefined;
            return (
              <article className="card post" key={m.id}>
                <div className="post-head">
                  <span className="avatar" aria-hidden="true">{nameOf(mine ? s.me : s.people.get(m.user_id)).slice(0, 1).toUpperCase()}</span>
                  <span><strong>{mine ? "You" : nameOf(s.people.get(m.user_id))}</strong> made <strong>{r ? <a href={"#/r/" + r.id}>{m.title}</a> : m.title}</strong>
                    <br /><span className="muted small">{when(m.made_on)}{mine && !m.shared ? " · only you can see this" : ""}</span></span>
                </div>
                {m.photo && <img className="post-photo" src={dishUrl(m.photo)} alt={m.title} loading="lazy" />}
                {m.comment && <p className="post-comment">{m.comment}</p>}
                <div className="btns">
                  {theirs && (myCopy ? <button className="btn small inplan" onClick={() => go("r/" + myCopy.id)}>✓ In my box</button>
                    : <button className="btn small primary" disabled={saving === m.id} onClick={() => save(m)}>{saving === m.id ? "Saving…" : "Save to my box"}</button>)}
                  {!mine && !r && (asked.has(m.id) ? <span className="muted small">Asked for the recipe</span> : <button className="btn small" onClick={() => ask(m)}>Ask for this recipe</button>)}
                  {mine && <button className="btn small" disabled={sharing === m.id} onClick={() => share(m)}>{sharing === m.id ? "Getting photo…" : "Share to Facebook, Instagram…"}</button>}
                  {mine && <button className="btn small ghost" onClick={() => remove(m)}>Delete</button>}
                  {!mine && <button className="btn small ghost" onClick={() => openEmail("Report a post in Pass the Spoon",
                    `I'm reporting this post because:\n\n\n(Post ${m.id} by ${nameOf(s.people.get(m.user_id))}. To stop seeing their posts, remove them on the Friends tab.)`, SUPPORT_EMAIL)}>Report</button>}
                </div>
              </article>
            );
          })}
        </div>
      )}
      {span === 7 && meals !== null && <div className="btns"><button className="btn" onClick={() => setSpan(30)}>Show the past month</button></div>}
    </div>
  );
}

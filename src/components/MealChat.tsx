import { useEffect, useRef, useState } from "react";
import { DAYS, uid } from "../lib/recipes";
import { useStore } from "../lib/store";
import { supabase } from "../lib/supabase";
import { withLimitNote } from "../lib/links";

type Pick = { day: string; recipe_id: string; reason: string };
export type ChatTurn = { role: "user" | "assistant"; text: string; plan?: Pick[]; used?: boolean };

const KEY = "mealChat";
const STARTERS = [
  "Plan dinners for this week",
  "5 quick weeknight dinners",
  "A meatless week",
  "Use up what's in my fridge: ",
];

const load = (): ChatTurn[] => { try { return JSON.parse(sessionStorage.getItem(KEY) || "[]"); } catch { return []; } };
const keep = (t: ChatTurn[]) => { try { sessionStorage.setItem(KEY, JSON.stringify(t)); } catch { /* private mode */ } };

/** Puts the picks into the week. "replace" clears the days the plan covers first. */
export function mergePlan<E extends { day: string }>(week: E[], picks: { day: string }[], replace: boolean): E[] {
  if (!replace) return week;
  const days = new Set(picks.map((p) => p.day));
  return week.filter((e) => !days.has(e.day || "Anytime"));
}

/** A chat box where the person tells the AI what they want and it plans meals from their recipes. */
export default function MealChat() {
  const s = useStore();
  const myId = s.session!.user.id;
  const [turns, setTurnsState] = useState<ChatTurn[]>(load);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [friends, setFriends] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const hasFriendRecipes = s.recipes.some((r) => r.owner_id !== myId);
  const setTurns = (t: ChatTurn[]) => { setTurnsState(t); keep(t); };

  useEffect(() => { if (turns.length) endRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, [turns.length, busy]);

  async function send(msg: string) {
    msg = msg.trim();
    if (!msg || busy) return;
    const next: ChatTurn[] = [...turns, { role: "user", text: msg }];
    setTurns(next); setText(""); setErr(""); setBusy(true);
    const recipe_ids = s.recipes.filter((r) => friends || r.owner_id === myId).map((r) => r.id);
    const week = s.plan.filter((e) => s.recipeMap.has(e.recipe_id)).map((e) => ({ day: e.day || "Anytime", recipe_id: e.recipe_id }));
    const messages = next.map(({ role, text, plan }) => ({ role, text, plan: plan?.map(({ day, recipe_id }) => ({ day, recipe_id })) }));
    const { data, error } = await supabase.functions.invoke("meal-chat", { body: { recipe_ids, messages, week } });
    setBusy(false);
    if (error) {
      let t = "Something went wrong. Try again.";
      try { const j = await (error as { context?: Response }).context?.json(); if (j?.error) t = j.error; } catch { /* not json */ }
      setErr(withLimitNote(t));
      setTurns(turns); setText(msg); // put the message back so they can resend it
      return;
    }
    const got = data as { reply: string; plan: Pick[] };
    setTurns([...next, { role: "assistant", text: got.reply, plan: got.plan?.length ? got.plan : undefined }]);
  }

  function use(i: number, replace: boolean) {
    const t = turns[i];
    if (!t.plan) return;
    const add = t.plan.filter((p) => s.recipeMap.has(p.recipe_id))
      .map((p) => ({ id: uid(), recipe_id: p.recipe_id, day: p.day, servings: Number(s.recipeMap.get(p.recipe_id)?.servings) || null }));
    s.setPlan([...mergePlan(s.plan, t.plan, replace), ...add]);
    setTurns(turns.map((x, j) => (j === i ? { ...x, used: true } : x)));
    s.toast(replace ? "Meal plan updated" : "Added to your week");
  }

  const order = (p: Pick[]) => [...p].sort((a, b) => DAYS.indexOf(a.day) - DAYS.indexOf(b.day));
  const lastPlan = turns.reduce((n, t, i) => (t.plan ? i : n), -1);

  return (
    <div className="day ai-plan meal-chat">
      <div className="chat-head">
        <span className="label" style={{ margin: 0 }}>✨ Make me a meal plan</span>
        {turns.length > 0 && <button className="iconbtn" disabled={busy} onClick={() => { setTurns([]); setErr(""); }}>New chat</button>}
      </div>
      {!turns.length && <>
        <p className="muted small" style={{ margin: 0 }}>Tell the AI what you're in the mood for, how many meals you need, or anything to avoid. It plans from your recipes, and you can keep chatting to change it.</p>
        <div className="chips">{STARTERS.map((t) => (
          <button key={t} className="chip" disabled={busy} onClick={() => (t.endsWith(": ") ? (setText(t), inputRef.current?.focus()) : send(t))}>{t.replace(/: $/, "…")}</button>
        ))}</div>
      </>}
      {turns.length > 0 && <div className="chat-log" aria-live="polite">
        {turns.map((t, i) => (
          <div key={i} className={"bubble " + t.role}>
            <p>{t.text}</p>
            {t.plan && <div className="chat-plan">
              {order(t.plan).map((p, k) => {
                const r = s.recipeMap.get(p.recipe_id);
                return (
                  <div className="chat-pick" key={k}>
                    <strong>{p.day}</strong>
                    <span>{r ? <a href={"#/r/" + r.id}>{r.title}</a> : "?"}<span className="muted small"> · {p.reason}</span></span>
                  </div>
                );
              })}
              {t.used ? <p className="muted small" style={{ margin: 0 }}>✓ Added to your week below</p> : i === lastPlan && (
                <div className="btns">
                  <button className="btn primary small" disabled={busy} onClick={() => use(i, true)}>Use this plan</button>
                  {s.plan.length > 0 && <button className="btn small" disabled={busy} onClick={() => use(i, false)}>Add to what I have</button>}
                </div>
              )}
            </div>}
          </div>
        ))}
        {busy && <div className="bubble assistant"><div className="status small"><span className="spin" />Thinking about your recipes…</div></div>}
        <div ref={endRef} />
      </div>}
      {err && <div className="notice warn">{err}</div>}
      <form className="chat-input" onSubmit={(e) => { e.preventDefault(); send(text); }}>
        <label htmlFor="mealChatIn" className="sr">Message</label>
        <textarea id="mealChatIn" ref={inputRef} rows={2} value={text} maxLength={1000} disabled={busy}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(text); } }}
          placeholder={turns.length ? "e.g. swap Tuesday for something lighter" : "e.g. Plan 4 dinners, no fish, something with chicken"} />
        <button className="btn primary" disabled={busy || !text.trim()}>{busy ? "…" : "Send"}</button>
      </form>
      {hasFriendRecipes && <label className="checkrow small"><input type="checkbox" checked={friends} onChange={(e) => setFriends(e.target.checked)} /> Include recipes friends shared with me</label>}
    </div>
  );
}

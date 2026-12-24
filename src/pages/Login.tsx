import { isNative, SITE } from "../lib/native";
import { useState, type FormEvent } from "react";
import { supabase } from "../lib/supabase";
import InstallHelp from "../components/InstallHelp";

export default function Login() {
  const [mode, setMode] = useState<"in" | "up" | "reset">("in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [showPw, setShowPw] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "warn"; text: string } | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    // In the phone app, email links open the website, where the person finishes and then signs in to the app.
    const redirect = isNative ? SITE + "/" : location.origin + location.pathname;
    if (mode === "in") {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) setMsg({ kind: "warn", text: error.message.includes("confirm") ? "Confirm your email first. Check your inbox for the link." : "That email and password don't match." });
    } else if (mode === "up") {
      const { data, error } = await supabase.auth.signUp({ email, password, options: { data: { display_name: name.trim() }, emailRedirectTo: redirect } });
      if (error) setMsg({ kind: "warn", text: /rate limit/i.test(error.message) ? "Too many sign-ups right now. Please try again in an hour." : /already/i.test(error.message) ? "That email already has an account. If a friend invited you, open the invite email, or tap Forgot password to pick a password." : error.message });
      else if (!data.session) setMsg({ kind: "ok", text: "Check your email and tap the link to finish signing up." });
    } else {
      const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: redirect });
      setMsg(error ? { kind: "warn", text: /rate limit/i.test(error.message) ? "Too many emails sent right now. Please try again in an hour." : error.message } : { kind: "ok", text: "If that email has an account, a reset link is on its way." });
    }
    setBusy(false);
  }

  function start(m: "in" | "up") {
    setMode(m); setMsg(null);
    document.getElementById("start")?.scrollIntoView({ behavior: "smooth", block: "start" });
    setTimeout(() => document.getElementById(m === "up" ? "name" : "email")?.focus({ preventScroll: true }), 350);
  }

  return (
    <div className="landing">
      <header className="land-top">
        <div className="wrap row">
          <span className="brand"><span className="tab-mark" aria-hidden="true" />Pass the <em>Spoon</em></span>
          <div className="spacer" />
          <button className="btn ghost small" onClick={() => start("in")}>Sign in</button>
        </div>
      </header>

      <section className="hero">
        <div className="wrap hero-grid">
          <div className="hero-copy">
            <p className="eyebrow">Your family recipe box</p>
            <h1>Keep the recipes you love. <em>Pass them on.</em></h1>
            <p className="lede">Snap a photo of any recipe card and it's typed up for you. Plan the week, shop from one list, and share favorites with the people you cook for.</p>
            <div className="btns">
              <button className="btn primary big" onClick={() => start("up")}>Start your recipe box</button>
              <button className="btn big" onClick={() => start("in")}>I have an account</button>
            </div>
          </div>
          <div className="hero-art" aria-hidden="true">
            <div className="demo-card back"><div className="head"><span className="cat">Dinner</span><h3>Sunday Pot Roast</h3></div><div className="lines"><span>3 lb chuck roast</span><span>4 carrots, cut in chunks</span><span>1 onion, quartered</span></div></div>
            <div className="demo-card front"><div className="head"><span className="cat">Dessert</span><h3>Grandma's Apple Pie</h3></div><div className="lines"><span>6 tart apples, sliced thin</span><span>3/4 cup sugar</span><span>1 tsp cinnamon</span><span>Bake at 425° for 45 min</span></div></div>
            <div className="demo-post"><span className="avatar">M</span><div><b>Maria made this</b><span>"Doubled the cinnamon. Perfect!"</span></div></div>
          </div>
        </div>
      </section>

      <section className="wrap features" aria-labelledby="what">
        <h2 id="what">Everything for the home cook, nothing extra</h2>
        <div className="feature-grid">
          {FEATURES.map((f) => (
            <div className="feature" key={f.title}>
              <span className="ficon" aria-hidden="true">{f.icon}</span>
              <h3>{f.title}</h3>
              <p className="muted">{f.text}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="wrap start" id="start">
        <form className="form" onSubmit={submit}>
          <h2>{mode === "in" ? "Welcome back" : mode === "up" ? "Create your recipe box" : "Reset your password"}</h2>
          {mode === "up" && (
            <div className="field"><label htmlFor="name">Your name</label><input id="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="What friends will see" autoComplete="name" /></div>
          )}
          <div className="field"><label htmlFor="email">Email</label><input id="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></div>
          {mode !== "reset" && (
            <div className="field"><label htmlFor="pw">Password</label><input id="pw" type={showPw ? "text" : "password"} required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={mode === "up" ? "new-password" : "current-password"} />
              <label className="checkrow small"><input type="checkbox" checked={showPw} onChange={(e) => setShowPw(e.target.checked)} /> Show password</label></div>
          )}
          {msg && <div className={"notice" + (msg.kind === "warn" ? " warn" : "")}>{msg.text}</div>}
          <button className="btn primary" disabled={busy}>{busy ? "One moment…" : mode === "in" ? "Sign in" : mode === "up" ? "Create account" : "Send reset link"}</button>
          <div className="btns">
            {mode !== "in" && <button type="button" className="btn ghost small" onClick={() => setMode("in")}>I have an account</button>}
            {mode !== "up" && <button type="button" className="btn ghost small" onClick={() => setMode("up")}>Create an account</button>}
            {mode === "in" && <button type="button" className="btn ghost small" onClick={() => setMode("reset")}>Forgot password?</button>}
          </div>
        </form>
      </section>

      <footer className="wrap land-foot">
        <InstallHelp compact />
        <a className="btn ghost small" href={(isNative ? SITE : "") + "/privacy.html"}>Privacy</a>
      </footer>
    </div>
  );
}

const svg = (d: string) => <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>;

const FEATURES = [
  { title: "Snap a recipe card", text: "Take a photo of a handwritten card or cookbook page. The ingredients and steps are typed up for you.",
    icon: svg("M4 8h3l2-3h6l2 3h3v11H4z M12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7") },
  { title: "Plan the week by chatting", text: "Say \"easy dinners, one fish night\" and get a week of meals from your own recipes.",
    icon: svg("M4 5h16v11H9l-5 4z M8 9h8 M8 12h5") },
  { title: "One shopping list", text: "Your plan turns into a single list. Check things off in the store or print it as a PDF.",
    icon: svg("M9 6h11 M9 12h11 M9 18h11 M4 6l1 1 2-2 M4 12l1 1 2-2 M4 18l1 1 2-2") },
  { title: "See what friends cook", text: "Post an \"I made this\" photo and see what's on everyone's table in the feed.",
    icon: svg("M20 12a8 8 0 1 1-3-6.2 M8 12l3 3 6-7") },
  { title: "Save a friend's recipe", text: "When someone shares a recipe, one tap puts a copy in your own box.",
    icon: svg("M12 4v11 M7 10l5 5 5-5 M5 20h14") },
];

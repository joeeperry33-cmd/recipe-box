import { useEffect, useState, type FormEvent } from "react";
import { supabase } from "../lib/supabase";
import { useStore } from "../lib/store";
import { pushState, turnOffPush, turnOnPush, type PushState } from "../lib/push";
import { aiAllowance, type AiAllowance } from "../lib/links";
import { downloadRecipesCsv } from "../lib/recipeCsv";
import { isInstalled } from "../lib/install";

/** Your name, password, notifications, sign out and delete account, all in one place. */
export default function Account() {
  const s = useStore();
  const myId = s.session!.user.id;
  const [name, setName] = useState(s.me?.display_name ?? "");
  const [pw, setPw] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [push, setPush] = useState<PushState | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [ai, setAi] = useState<AiAllowance | null>(null);
  const [exporting, setExporting] = useState(false);
  const mine = s.recipes.filter((r) => r.owner_id === myId);
  useEffect(() => { pushState().then(setPush); aiAllowance().then(setAi); }, []);

  async function saveName(e: FormEvent) {
    e.preventDefault();
    const { data, error } = await supabase.from("profiles").update({ display_name: name.trim() }).eq("id", myId).select().single();
    if (!error && data) { s.setMe(data); s.toast("Name saved"); } else s.toast("Couldn't save. Try again.");
  }
  async function savePw(e: FormEvent) {
    e.preventDefault();
    const { error } = await supabase.auth.updateUser({ password: pw });
    s.toast(error ? "Couldn't change the password: " + error.message : "Password changed"); if (!error) setPw("");
  }
  async function togglePush() {
    if (push === "on") { await turnOffPush(); setPush("off"); s.toast("Notifications off on this phone"); return; }
    const problem = await turnOnPush();
    s.toast(problem ?? "Notifications are on"); setPush(await pushState());
  }
  async function exportRecipes() {
    setExporting(true);
    try { await downloadRecipesCsv(mine); } catch { s.toast("Couldn't make the file. Try again."); }
    setExporting(false);
  }
  async function deleteAccount() {
    if (!window.confirm("Delete your account and everything in it? This can't be undone.")) return;
    setDeleting(true);
    const { error } = await supabase.functions.invoke("friends", { body: { action: "delete_account", confirm: "DELETE" } });
    setDeleting(false);
    if (error) { s.toast("Couldn't delete your account. Try again."); return; }
    await supabase.auth.signOut();
  }

  return (
    <div className="section">
      <h2>My account</h2>
      <p className="muted" style={{ margin: 0 }}>Signed in as {s.session!.user.email}</p>
      <div className="btns"><a className="btn" href="#/stats">📊 My cooking stats</a>{!isInstalled() && <a className="btn" href="#/install">📲 Install app</a>}<button className="btn" onClick={() => supabase.auth.signOut()}>Sign out</button></div>

      <form className="form" onSubmit={saveName}>
        <div className="field"><label htmlFor="dn">Your name (what friends see)</label><div className="addrow"><input id="dn" value={name} onChange={(e) => setName(e.target.value)} /><button className="btn">Save</button></div></div>
      </form>
      <form className="form" onSubmit={savePw}>
        <div className="field"><label htmlFor="npw">New password</label><div className="addrow"><input id="npw" type={showPw ? "text" : "password"} minLength={6} required value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" /><button className="btn">Change password</button></div>
          <label className="checkrow small"><input type="checkbox" checked={showPw} onChange={(e) => setShowPw(e.target.checked)} /> Show password</label></div>
      </form>

      {ai && (
        <div className="day"><span className="label" style={{ margin: 0 }}>AI recipe reads</span>
          <p className="muted small" style={{ margin: 0 }}>{ai.limit === null
            ? `You've read ${ai.used} recipe${ai.used === 1 ? "" : "s"} with AI. Your account has no total limit.`
            : `You've used ${Math.min(ai.used, ai.limit)} of your ${ai.limit} free AI recipe reads (photos, files, links and pasted text). Typing recipes in is always free.`}</p>
        </div>
      )}

      {push && push !== "unsupported" && (
        <div className="day"><span className="label" style={{ margin: 0 }}>Notifications</span>
          {push === "needs-install" ? <p className="muted small" style={{ margin: 0 }}>On iPhone, notifications work once the app is on your home screen. <a href="#/install">See how</a>.</p>
            : push === "blocked" ? <p className="muted small" style={{ margin: 0 }}>Notifications are blocked for this app. Allow them in your phone's settings, then come back here.</p>
            : <><p className="muted small" style={{ margin: 0 }}>Get a notice on this phone when a friend sends a request, asks for a recipe, or shares one with you.</p>
              <div className="btns"><button className={"btn" + (push === "on" ? "" : " primary")} onClick={togglePush}>{push === "on" ? "Turn off notifications" : "Turn on notifications"}</button></div></>}
        </div>
      )}

      <div className="day"><span className="label" style={{ margin: 0 }}>Download my recipes</span>
        <p className="muted small" style={{ margin: 0 }}>Get all {mine.length} of your recipes in one spreadsheet file (CSV) that opens in Excel, Google Sheets or Numbers.</p>
        <div className="btns"><button className="btn" disabled={exporting || !mine.length} onClick={exportRecipes}>{exporting ? "Making file…" : "⬇️ Download my recipes"}</button></div></div>

      <div className="day"><span className="label" style={{ margin: 0 }}>Delete account</span>
        <p className="muted small" style={{ margin: 0 }}>Deletes your account, recipes, photos, plans, lists and posts for good. Copies friends saved to their own boxes stay theirs. Want a copy first? Use Download my recipes above.</p>
        <div className="btns"><button className="btn ghost" disabled={deleting} onClick={deleteAccount}>{deleting ? "Deleting…" : "Delete my account"}</button></div></div>
    </div>
  );
}

import { useEffect, useState } from "react";
import { useStore } from "./lib/store";
import Login from "./pages/Login";
import Welcome from "./pages/Welcome";
import Feed from "./pages/Feed";
import Stats from "./pages/Stats";
import Library from "./pages/Library";
import RecipeView from "./pages/RecipeView";
import RecipeEdit from "./pages/RecipeEdit";
import AddRecipe from "./pages/AddRecipe";
import Plan from "./pages/Plan";
import ShoppingList from "./pages/ShoppingList";
import Friends from "./pages/Friends";
import SharedRecipe from "./pages/SharedRecipe";
import Install from "./pages/Install";
import Account from "./pages/Account";
import { takePending } from "./lib/links";
import { isInstalled } from "./lib/install";

export function useRoute() {
  const read = () => (location.hash.replace(/^#\/?/, "") || "").split("/");
  const [parts, setParts] = useState(read);
  useEffect(() => {
    const on = () => { setParts(read()); window.scrollTo(0, 0); };
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return parts;
}
export const go = (path: string) => { location.hash = "#/" + path; };

export default function App() {
  const s = useStore();
  const [page, id] = useRoute();
  const [wantLogin, setWantLogin] = useState(false);

  // After signing in from a shared link, go back to that recipe so it can be saved.
  useEffect(() => {
    if (!s.session) return;
    const t = takePending();
    if (t) go("s/" + t);
  }, [s.session]);

  if (!s.ready) return <div className="wrap section"><p className="muted">Loading…</p></div>;
  if (!s.session) {
    if (page === "s" && id && !wantLogin) return (
      <>
        <header className="top no-print"><div className="wrap"><div className="row"><span className="brand"><span className="tab-mark" aria-hidden="true" />Pass the Spoon</span></div></div></header>
        <main className="wrap"><SharedRecipe token={id} onSignIn={() => setWantLogin(true)} /></main>
      </>
    );
    if (page === "install") return <main className="wrap"><Install signedIn={false} /></main>;
    return <Login />;
  }

  if (s.session.user.user_metadata?.needs_password) return <Welcome />;
  const myId = s.session.user.id;
  const pendingIn = s.friendships.filter((f) => f.status === "pending" && f.addressee === myId).length
    + s.requests.filter((r) => r.status === "open" && r.to_user === myId).length;
  const toBuy = s.list.filter((i) => !i.have && !i.got).length;
  const tab = ["plan", "list", "friends", "install", "feed", "account"].includes(page) ? page : page === "stats" ? "account" : "recipes";

  let body;
  switch (page) {
    case "r": body = <RecipeView id={id} />; break;
    case "edit": body = <RecipeEdit id={id} />; break;
    case "add": body = <AddRecipe />; break;
    case "plan": body = <Plan />; break;
    case "list": body = <ShoppingList />; break;
    case "friends": body = <Friends />; break;
    case "feed": body = <Feed />; break;
    case "stats": body = <Stats />; break;
    case "account": body = <Account />; break;
    case "s": body = <SharedRecipe token={id} />; break;
    case "install": body = <Install signedIn />; break;
    default: body = <Library />;
  }

  const sections = [
    { key: "recipes", href: "#/", label: "Recipes", count: <span className="count">{s.recipes.length}</span> },
    { key: "plan", href: "#/plan", label: "Meal plan", count: <span className="count">{s.plan.length}</span> },
    { key: "list", href: "#/list", label: "Shopping list", count: <span className="count">{toBuy}</span> },
    { key: "feed", href: "#/feed", label: "Feed", count: null },
    { key: "friends", href: "#/friends", label: "Friends", count: pendingIn > 0 ? <span className="count alert">{pendingIn}</span> : null },
    { key: "account", href: "#/account", label: "My account", count: null },
    // Hidden once the app runs from the home screen, where it's already installed.
    ...(isInstalled() ? [] : [{ key: "install", href: "#/install", label: "Install app", count: null }]),
  ];

  // Phones get a bottom tab bar instead. Feed lives under Friends there, and Install sits in My account.
  const bottom = [
    { key: "recipes", href: "#/", label: "Recipes", icon: "📖", on: tab === "recipes", badge: 0 },
    { key: "plan", href: "#/plan", label: "Plan", icon: "📅", on: tab === "plan", badge: 0 },
    { key: "list", href: "#/list", label: "List", icon: "🛒", on: tab === "list", badge: 0 },
    { key: "friends", href: pendingIn > 0 ? "#/friends" : "#/feed", label: "Friends", icon: "👥", on: tab === "feed" || tab === "friends", badge: pendingIn },
    { key: "account", href: "#/account", label: "Me", icon: "👤", on: tab === "account" || tab === "install", badge: 0 },
  ];

  return (
    <>
      <header className="top no-print">
        <div className="wrap">
          <div className="row">
            <a className="brand" href="#/"><span className="tab-mark" aria-hidden="true" />Pass the Spoon</a>
            <div className="spacer" />
            <a className="btn primary small add-wide" href="#/add">+ Add recipe</a>
            <a className="add-round" href="#/add" aria-label="Add recipe">+</a>
          </div>
          <nav className="tabs" aria-label="Sections">
            {sections.map((x) => <a key={x.key} href={x.href} aria-current={tab === x.key ? "page" : undefined}>{x.label} {x.count}</a>)}
          </nav>
        </div>
      </header>
      <nav className="bottombar no-print" aria-label="Sections">
        {bottom.map((x) => (
          <a key={x.key} href={x.href} aria-current={x.on ? "page" : undefined}>
            <span className="bb-icon" aria-hidden="true">{x.icon}{x.badge > 0 && <span className="bb-badge">{x.badge}</span>}</span>
            {x.label}
          </a>
        ))}
      </nav>
      <main className="wrap">
        {s.error && <div className="notice warn" style={{ marginTop: 16 }}>{s.error} <button className="btn small" onClick={() => s.reload()}>Try again</button></div>}
        {body}
      </main>
      {s.toastMsg && <div className="toast" role="status">{s.toastMsg}</div>}
    </>
  );
}

import { useStore } from "../lib/store";

/** On phones, Feed and Friends share one bottom tab; this switches between them. */
export default function FriendsSwitch({ on }: { on: "feed" | "friends" }) {
  const s = useStore();
  const myId = s.session!.user.id;
  const pendingIn = s.friendships.filter((f) => f.status === "pending" && f.addressee === myId).length
    + s.requests.filter((r) => r.status === "open" && r.to_user === myId).length;
  return (
    <nav className="seg full phone-only" aria-label="Friends">
      <a href="#/feed" aria-current={on === "feed" ? "page" : undefined}>Feed</a>
      <a href="#/friends" aria-current={on === "friends" ? "page" : undefined}>Friends {pendingIn > 0 && <span className="count alert">{pendingIn}</span>}</a>
    </nav>
  );
}

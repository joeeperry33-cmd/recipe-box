// Friend invites and phone notifications.
//   GET                          -> { publicKey } for turning on notifications
//   POST { action: "invite", email }            -> friend request (app users) or an email invite (everyone else)
//   POST { action: "alert", kind, to, recipe_id? } -> phone notification about something the caller just did
//   POST { action: "delete_account", confirm: "DELETE" } -> deletes the caller's photos and account (App Store / Play rule)
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const SITE = "https://www.passthespoon.app";
const INVITES_PER_DAY = 10;
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

/** Keys for phone notifications, made once and kept in the database. */
async function keys(): Promise<{ public_key: string; private_key: string }> {
  const { data } = await admin.rpc("get_push_keys");
  if (data?.[0]) return data[0];
  const k = webpush.generateVAPIDKeys();
  await admin.rpc("save_push_keys", { pub: k.publicKey, priv: k.privateKey });
  const { data: again } = await admin.rpc("get_push_keys");
  return again[0];
}

// The store apps register a Firebase (FCM) token, saved in push_subscriptions as endpoint "fcm:<token>" with
// p256dh/auth "native". Firebase delivers to Android directly and to iPhones through Apple.
// Needs the function secret FCM_SERVICE_ACCOUNT = the Firebase service account JSON. Without it, app devices are skipped.
const b64u = (buf: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const utf8 = (x: string) => new TextEncoder().encode(x);
let fcmCache: { token: string; project: string; exp: number } | null = null;
async function fcmAuth() {
  if (fcmCache && fcmCache.exp > Date.now() + 60e3) return fcmCache;
  const raw = Deno.env.get("FCM_SERVICE_ACCOUNT");
  if (!raw) throw new Error("FCM_SERVICE_ACCOUNT not set");
  const sa = JSON.parse(raw);
  const now = Math.floor(Date.now() / 1000);
  const head = b64u(utf8(JSON.stringify({ alg: "RS256", typ: "JWT" })));
  const claim = b64u(utf8(JSON.stringify({ iss: sa.client_email, scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 })));
  const der = Uint8Array.from(atob(String(sa.private_key).replace(/-----[^-]+-----|\s/g, "")), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, utf8(`${head}.${claim}`));
  const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: `grant_type=${encodeURIComponent("urn:ietf:params:oauth:grant-type:jwt-bearer")}&assertion=${head}.${claim}.${b64u(sig)}` });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.access_token) throw new Error(`FCM auth failed (${r.status})`);
  fcmCache = { token: d.access_token, project: sa.project_id, exp: Date.now() + (d.expires_in || 3600) * 1000 };
  return fcmCache;
}
/** Sends one notification to a store app. Returns 201 when sent, 410 when the token is gone (remove it). */
async function sendFcm(token: string, msg: { title: string; body: string; url: string }) {
  const a = await fcmAuth();
  const message = { token, notification: { title: msg.title, body: msg.body }, data: { url: msg.url },
    android: { priority: "high", notification: { default_sound: true } },
    apns: { headers: { "apns-priority": "10" }, payload: { aps: { sound: "default" } } } };
  const r = await fetch(`https://fcm.googleapis.com/v1/projects/${a.project}/messages:send`, { method: "POST",
    headers: { authorization: `Bearer ${a.token}`, "content-type": "application/json" }, body: JSON.stringify({ message }) });
  if (r.ok) return 201;
  const err = await r.json().catch(() => ({}));
  const code = (err.error?.details || []).map((x: { errorCode?: string }) => x.errorCode).find(Boolean) || err.error?.status;
  if (code === "UNREGISTERED" || (r.status === 400 && /registration token/.test(JSON.stringify(err)))) return 410;
  console.error("fcm failed", r.status, code);
  return r.status;
}

async function notify(userId: string, msg: { title: string; body: string; url: string }) {
  const { data: subs } = await admin.from("push_subscriptions").select("endpoint, p256dh, auth").eq("user_id", userId);
  if (!subs?.length) return 0;
  const web = subs.filter((s) => !s.endpoint.startsWith("fcm:"));
  const k = web.length ? await keys() : null;
  let sent = 0;
  await Promise.all(subs.map(async (s) => {
    try {
      if (s.endpoint.startsWith("fcm:")) {
        const st = await sendFcm(s.endpoint.slice(4), msg);
        if (st === 410) await admin.from("push_subscriptions").delete().eq("endpoint", s.endpoint);
        else if (st < 300) sent++;
        return;
      }
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(msg),
        { vapidDetails: { subject: SITE, publicKey: k!.public_key, privateKey: k!.private_key }, TTL: 60 * 60 * 24 });
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await admin.from("push_subscriptions").delete().eq("endpoint", s.endpoint); // phone turned them off
      else console.error("push failed", code, (e as Error).message);
    }
  }));
  return sent;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method === "GET") return json({ publicKey: (await keys()).public_key });
  if (req.method !== "POST") return json({ error: "Use POST" }, 405);

  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: who } = await admin.auth.getUser(token);
  if (!who?.user) return json({ error: "Sign in first." }, 401);
  const me = who.user.id;
  const { data: myProfile } = await admin.from("profiles").select("display_name, email").eq("id", me).single();
  const myName = myProfile?.display_name || myProfile?.email || "A friend";

  let body: { action?: string; confirm?: string; email?: string; kind?: string; to?: string; recipe_id?: string };
  try { body = await req.json(); } catch { return json({ error: "Bad request" }, 400); }

  if (body.action === "invite") {
    const email = (body.email ?? "").trim().toLowerCase();
    if (!EMAIL.test(email)) return json({ error: "That doesn't look like an email address." }, 400);
    // Run the friend request as the caller, so the usual rules apply.
    const asMe = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: `Bearer ${token}` } } });
    const { data: result, error } = await asMe.rpc("send_friend_request", { friend_email: email });
    if (error) { console.error(error); return json({ error: "Couldn't send that. Try again." }, 500); }
    if (result === "sent") {
      const { data: them } = await admin.from("profiles").select("id").ilike("email", email).single();
      if (them) await notify(them.id, { title: "New friend request", body: `${myName} wants to share recipes with you.`, url: "/#/friends" });
      return json({ result });
    }
    if (result !== "not_found") return json({ result });

    // Not in the app yet: email them an invite. Capped per person per day.
    const since = new Date(Date.now() - 86_400_000).toISOString();
    const { count } = await admin.from("invite_log").select("id", { count: "exact", head: true }).eq("from_user", me).gte("created_at", since);
    if ((count ?? 0) >= INVITES_PER_DAY) return json({ error: `You've sent ${INVITES_PER_DAY} email invites today. Try again tomorrow.` }, 429);
    const { data: inv, error: invErr } = await admin.auth.admin.inviteUserByEmail(email, {
      redirectTo: SITE + "/",
      data: { display_name: email.split("@")[0], invited_by: myName, needs_password: true },
    });
    if (invErr || !inv?.user) {
      console.error("invite", invErr?.status, invErr?.message);
      const limited = invErr?.status === 429 || /rate limit/i.test(invErr?.message ?? "");
      return json({ error: limited ? "Too many emails went out this hour. Try again in an hour, or use \"Email them a heads-up\" to send it from your own email." : "Couldn't email an invite to that address." }, limited ? 429 : 502);
    }
    await admin.from("invite_log").insert({ from_user: me, email });
    // Their account now exists (the sign-up trigger made a profile), so the friend request can wait for them.
    await admin.from("friendships").insert({ requester: me, addressee: inv.user.id });
    return json({ result: "invited" });
  }

  if (body.action === "alert") {
    const to = body.to ?? "";
    const recent = new Date(Date.now() - 10 * 60_000).toISOString();
    if (body.kind === "recipe_request") {
      const { data } = await admin.from("recipe_requests").select("note").eq("from_user", me).eq("to_user", to).eq("status", "open").gte("created_at", recent).limit(1).maybeSingle();
      if (!data) return json({ sent: 0 });
      return json({ sent: await notify(to, { title: `${myName} asked for a recipe`, body: data.note, url: "/#/friends" }) });
    }
    if (body.kind === "recipe_sent") {
      const { data } = await admin.from("recipe_shares").select("recipes(title)").eq("shared_by", me).eq("shared_with", to).eq("recipe_id", body.recipe_id ?? "").gte("created_at", recent).maybeSingle();
      if (!data) return json({ sent: 0 });
      const title = (data as { recipes?: { title?: string } }).recipes?.title || "a recipe";
      return json({ sent: await notify(to, { title: `${myName} shared a recipe`, body: title, url: "/#/r/" + body.recipe_id }) });
    }
    if (body.kind === "friend_accepted") {
      const { data } = await admin.from("friendships").select("id").eq("requester", to).eq("addressee", me).eq("status", "accepted").limit(1).maybeSingle();
      if (!data) return json({ sent: 0 });
      return json({ sent: await notify(to, { title: "Friend request accepted", body: `${myName} and you can now share recipes.`, url: "/#/friends" }) });
    }
    return json({ error: "Unknown alert" }, 400);
  }
  if (body.action === "delete_account") {
    if (body.confirm !== "DELETE") return json({ error: "Bad request" }, 400);
    // Photos first (each person's files live in a folder named after them), then the account.
    // Everything else in the database is removed with the account (on delete cascade).
    for (const bucket of ["recipe-photos", "dish-photos"]) {
      for (let round = 0; round < 50; round++) {
        const { data: files, error } = await admin.storage.from(bucket).list(me, { limit: 1000 });
        if (error) { console.error("list", bucket, error.message); return json({ error: "Couldn't delete your photos. Try again." }, 500); }
        if (!files?.length) break;
        const { error: rmErr } = await admin.storage.from(bucket).remove(files.map((f) => `${me}/${f.name}`));
        if (rmErr) { console.error("remove", bucket, rmErr.message); return json({ error: "Couldn't delete your photos. Try again." }, 500); }
      }
    }
    const { error } = await admin.auth.admin.deleteUser(me);
    if (error) { console.error("delete user", error.message); return json({ error: "Couldn't delete your account. Try again." }, 500); }
    return json({ result: "deleted" });
  }
  if (body.action === "test") return json({ sent: await notify(me, { title: "Notifications are on", body: "You'll hear about friend requests and shared recipes here.", url: "/#/friends" }) });
  return json({ error: "Unknown action" }, 400);
});

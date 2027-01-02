// "Use what I have" photo scan: lists the food ingredients visible in photos of a fridge, cupboard or pantry.
// POST { images: [{ media_type, data }] }  (1 to MAX_IMAGES JPEGs, base64)
//   -> { items: string[], unsure: string[] }
// Photos are only passed to the AI and are never stored. Each scan counts once toward the shared daily AI limit,
// but NOT toward the lifetime free recipe reads (those are only for reading recipes).
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import Anthropic from "npm:@anthropic-ai/sdk";
import { createClient } from "npm:@supabase/supabase-js@2";

const DAILY_LIMIT = 40; // shared with read-recipe, meal-chat and plan-week
const MAX_IMAGES = 4; // matches the app
const MAX_BYTES = 6_000_000; // base64 per photo; the app sends ~1600px JPEGs, well under this

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["items", "unsure"],
  properties: {
    items: { type: "array", items: { type: "string" }, description: "ingredients you can clearly identify" },
    unsure: { type: "array", items: { type: "string" }, description: "things that are probably food but you can't tell for sure what they are; your best guess" },
  },
};

const PROMPT = `These photos show the inside of someone's fridge, freezer, cupboards or pantry. List the cooking ingredients they have, so they can find recipes to make.

Rules:
- One short, plain, lowercase name per ingredient, the way a recipe would write it: "eggs", "cheddar cheese", "chicken breast", "canned tomatoes", "red bell pepper". No brands, amounts or containers.
- List each ingredient once, even if it shows in several photos.
- Put things you can clearly identify in items. Put things that look like food but you can't be sure of (an unlabeled jar, a covered bowl, a blurry package) in unsure, with your best guess, such as "salsa" or "yogurt". Leave out anything you can't guess at all.
- Leave out drinks (except milk, cream and cooking wine or broth), takeout leftovers and non-food things.
- Salt, pepper, oil, flour and sugar may be listed if you see them.
- If the photos show no food at all, return empty lists.`;

type ImageIn = { media_type: string; data: string };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Use POST" }, 405);
  const apiKey = (Deno.env.get("ANTHROPIC_API_KEY") ?? "").trim().replace(/^["']|["']$/g, "");
  if (!apiKey) return json({ error: "The photo scanner isn't set up yet." }, 503);

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: who } = await admin.auth.getUser(token);
  if (!who?.user) return json({ error: "Sign in first." }, 401);

  let body: { images?: ImageIn[] };
  try { body = await req.json(); } catch { return json({ error: "Bad request" }, 400); }
  const images = (Array.isArray(body.images) ? body.images : [])
    .filter((im) => im && /^image\/(jpeg|png|webp)$/.test(im.media_type) && typeof im.data === "string" && im.data.length > 100 && im.data.length <= MAX_BYTES)
    .slice(0, MAX_IMAGES);
  if (!images.length) return json({ error: "Take a photo first." }, 400);

  const { data: allowed, error: limitErr } = await admin.rpc("bump_ai_usage", { uid: who.user.id, max_per_day: DAILY_LIMIT });
  if (limitErr) { console.error(limitErr); return json({ error: "Something went wrong. Try again." }, 500); }
  if (!allowed) return json({ error: `You've used the AI ${DAILY_LIMIT} times today. Try again tomorrow, or type what you have.` }, 429);

  const content: Anthropic.ContentBlockParam[] = [
    ...images.map((im): Anthropic.ContentBlockParam => ({
      type: "image",
      source: { type: "base64", media_type: im.media_type as "image/jpeg", data: im.data },
    })),
    { type: "text", text: PROMPT },
  ];

  const client = new Anthropic({ apiKey: null, authToken: apiKey });
  try {
    const response = await client.beta.messages.create({
      model: "claude-sonnet-5-6",
      max_tokens: 4000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
      messages: [{ role: "user", content }],
    } as Anthropic.Beta.MessageCreateParamsNonStreaming);

    if (response.stop_reason === "refusal") return json({ error: "Those photos couldn't be read. Try different photos." }, 422);
    if (response.stop_reason !== "end_turn") { console.error("stop", response.stop_reason); return json({ error: "Something went wrong reading the photos. Try again." }, 502); }
    const out = response.content.find((b) => b.type === "text");
    if (!out || out.type !== "text") return json({ error: "Nothing came back. Try again." }, 502);
    const got = JSON.parse(out.text) as { items?: unknown[]; unsure?: unknown[] };
    const clean = (xs: unknown[] | undefined) => [...new Set((xs ?? []).filter((x): x is string => typeof x === "string")
      .map((x) => x.trim().toLowerCase().slice(0, 40)).filter(Boolean))].slice(0, 80);
    const items = clean(got.items);
    const unsure = clean(got.unsure).filter((x) => !items.includes(x));
    return json({ items, unsure });
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return json({ error: "Too many requests right now. Wait a minute and try again." }, 429);
    if (e instanceof Anthropic.APIError) console.error("Claude API error", e.status, e.message);
    if (e instanceof Anthropic.AuthenticationError) return json({ error: "The photo scanner's API key isn't valid." }, 503);
    if (e instanceof Anthropic.BadRequestError) return json({ error: "Those photos couldn't be read. Try JPEG or PNG photos." }, 400);
    console.error(e);
    return json({ error: "Something went wrong reading the photos. Try again." }, 502);
  }
});

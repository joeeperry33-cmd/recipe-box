// App Store rule 5.1.2(i): ask before sending someone's data to an outside AI service, and name it.
const KEY = "aiConsent.v1";

export const AI_CONSENT_TEXT =
  "Recipe reading, kitchen photo scans and meal planning use Claude, an AI service from Anthropic.\n\n" +
  "When you use them, the photos, text or links you give it, and the recipe titles and ingredients it needs, are sent to Anthropic to get an answer. " +
  "They are not used to train the AI.\n\nAllow this?";

export const AI_DECLINED = "AI features stay off until you allow them. You can still type recipes in by hand.";

/** True if the person has allowed the AI features, asking once on first use. */
export function aiConsent(): boolean {
  try { if (localStorage.getItem(KEY) === "yes") return true; } catch { /* private mode */ }
  const ok = window.confirm(AI_CONSENT_TEXT);
  if (ok) { try { localStorage.setItem(KEY, "yes"); } catch { /* private mode */ } }
  return ok;
}

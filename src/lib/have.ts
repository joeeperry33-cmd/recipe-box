import { isStaple, type Recipe } from "./recipes";

// "Use what I have": match the ingredients someone has on hand against their recipes. No AI, all on the phone.

// Words that describe an ingredient rather than name it ("2 large ripe tomatoes, diced" -> "tomato").
const FILLER = new Set(("fresh frozen dried canned large small medium ripe chopped diced minced sliced shredded grated " +
  "boneless skinless lean extra virgin cooked uncooked raw whole halved cubed crushed ground peeled finely roughly " +
  "thinly packed softened melted room temperature cold warm hot optional of or and the a to taste for about plus " +
  "can cans jar box bag package pkg lb lbs oz pound pounds ounce ounces cup cups tbsp tsp clove cloves bunch " +
  "stalk stalks sprig sprigs piece pieces slice slices pinch dash").split(" "));

/** Singular-ish form of a word, so "tomatoes" matches "tomato" and "berries" matches "berry". */
export function stem(w: string): string {
  if (w.length > 4 && w.endsWith("ies")) return w.slice(0, -3) + "y";
  if (w.length > 4 && /(oes|ches|shes|sses|xes)$/.test(w)) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) return w.slice(0, -1);
  return w;
}

/** The naming words of an ingredient or of what someone typed. */
export function words(name: string): string[] {
  return name.toLowerCase().replace(/\(.*?\)/g, " ").replace(/,.*$/, "").replace(/[^a-z\s-]/g, " ")
    .split(/[\s-]+/).filter((w) => w.length > 1 && !FILLER.has(w)).map(stem);
}

/** True when something on hand covers this ingredient: every word typed appears in the ingredient's name. */
export function covers(have: string[][], item: string): boolean {
  const iw = new Set(words(item));
  return have.some((h) => h.length > 0 && h.every((w) => iw.has(w)));
}

export type HaveMatch = { recipe: Recipe; have: number; need: number; missing: string[] };

/** Recipes that use at least one thing on hand, fewest missing first. Staples (salt, oil, flour…) count as on hand. */
export function matchRecipes(pool: Recipe[], onHand: string[]): HaveMatch[] {
  const have = onHand.map(words).filter((h) => h.length);
  if (!have.length) return [];
  const out: HaveMatch[] = [];
  for (const recipe of pool) {
    const items = (recipe.ingredients || []).map((i) => i.item).filter((x) => x && x.trim() && !isStaple(x));
    if (!items.length) continue;
    const missing = items.filter((x) => !covers(have, x));
    const got = items.length - missing.length;
    if (got > 0) out.push({ recipe, have: got, need: items.length, missing: missing.map((x) => x.replace(/,.*$/, "").trim()) });
  }
  return out.sort((a, b) => a.missing.length - b.missing.length || b.have - a.have || a.recipe.title.localeCompare(b.recipe.title));
}

/** The ingredients that show up most in these recipes, as one-tap suggestions ("chicken", "rice"…). */
export function commonIngredients(pool: Recipe[], max = 12): string[] {
  const n = new Map<string, number>();
  for (const r of pool) {
    const seen = new Set<string>();
    for (const i of r.ingredients || []) {
      if (!i.item || isStaple(i.item)) continue;
      const name = suggestName(words(i.item));
      if (name && name.length > 2 && !seen.has(name)) { seen.add(name); n.set(name, (n.get(name) || 0) + 1); }
    }
  }
  return [...n.entries()].filter(([, c]) => c > 1).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, max).map(([k]) => k);
}
// Two-word names that mean something different from their last word alone.
const PAIRS = new Set(["sour cream", "cream cheese", "green onion", "bell pepper", "heavy cream", "brown rice", "black bean", "beef broth", "chicken broth", "chicken stock", "tomato sauce", "tomato paste", "parmesan cheese", "cheddar cheese", "lemon juice", "lime juice", "maple syrup", "sweet potato", "green bean", "pie crust"]);
// Main ingredients that name the whole thing ("chicken breast" and "chicken thigh" are both "chicken").
const MAIN = ["chicken", "beef", "pork", "turkey", "salmon", "shrimp", "sausage", "bacon", "tofu", "egg", "rice", "pasta"];
function suggestName(w: string[]): string {
  if (w.length >= 2 && PAIRS.has(w.slice(-2).join(" "))) return w.slice(-2).join(" ");
  return MAIN.find((m) => w.includes(m)) ?? w[w.length - 1] ?? "";
}

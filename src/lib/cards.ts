import type { Recipe } from "./recipes";

/**
 * Paths of the original card photos to show on a recipe page.
 * A recipe's own photos come first. A saved copy has none of its own, so it borrows the
 * friend's original while that recipe is still visible to you (storage rules decide the rest).
 */
export function cardPathsFor(r: Recipe | undefined, recipeMap: Map<string, Recipe>): string[] {
  if (!r) return [];
  if (r.photo_paths?.length) return r.photo_paths;
  const orig = r.copied_from ? recipeMap.get(r.copied_from) : undefined;
  return orig?.photo_paths?.length ? orig.photo_paths : [];
}

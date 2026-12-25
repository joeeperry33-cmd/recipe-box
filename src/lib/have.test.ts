import { describe, expect, it } from "vitest";
import { commonIngredients, matchRecipes, words } from "./have";
import type { Recipe } from "./recipes";

const ing = (item: string) => ({ qty: null, unit: "", item, note: "", aisle: "" });
const r = (id: string, items: string[]) => ({ id, title: id, owner_id: "me", category: "Main dish", ingredients: items.map(ing) }) as unknown as Recipe;

describe("use what I have", () => {
  it("reduces ingredient names to their naming words", () => {
    expect(words("2 large ripe Tomatoes, diced")).toEqual(["tomato"]);
    expect(words("boneless skinless chicken breasts (about 1 lb)")).toEqual(["chicken", "breast"]);
  });
  it("ranks recipes by how little is missing and counts staples as on hand", () => {
    const pool = [r("Tacos", ["ground beef", "tortillas", "cheddar cheese", "salt"]), r("Stir fry", ["chicken breasts", "rice", "olive oil"]), r("Cake", ["eggs", "flour"])];
    const m = matchRecipes(pool, ["chicken", "Rice"]);
    expect(m.map((x) => x.recipe.id)).toEqual(["Stir fry"]);
    expect(m[0].missing).toEqual([]);
    const t = matchRecipes(pool, ["beef", "tortilla"]);
    expect(t[0].missing).toEqual(["cheddar cheese"]);
  });
  it("suggests the ingredients used most", () => {
    const pool = [r("a", ["chicken thighs", "rice"]), r("b", ["chicken breast", "rice", "sour cream"]), r("c", ["sour cream", "potatoes"])];
    expect(commonIngredients(pool)).toEqual(["chicken", "rice", "sour cream"]);
  });
});

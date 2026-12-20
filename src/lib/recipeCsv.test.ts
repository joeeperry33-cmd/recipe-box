import { describe, expect, it } from "vitest";
import { csvCell, recipesCsv } from "./recipeCsv";
import type { Recipe } from "./recipes";

const r: Recipe = {
  id: "1", owner_id: "me", title: 'Mom\'s "Best" Chili', category: "Main dish", tags: ["beef", "spicy"], servings: 6,
  prep_time: "15 min", cook_time: "1 hr",
  ingredients: [{ qty: 1.5, unit: "lb", item: "ground beef", note: "", aisle: "Meat & seafood" }, { qty: 2, unit: "can", item: "beans", note: "drained", aisle: "Canned & jarred" }],
  steps: ["Brown the beef.", "Add everything, simmer."], notes: "", source: "Grandma", photo_paths: [], dish_photo: "me/x.jpg",
  copied_from: null, created_at: "2026-11-09T10:00:00Z",
};

describe("recipesCsv", () => {
  it("writes a header and one quoted row per recipe", () => {
    const lines = recipesCsv([r], (p) => (p ? "https://x/" + p : "")).split("\r\n");
    expect(lines[0]).toBe("Title,Category,Tags,Servings,Prep time,Cook time,Ingredients,Steps,Notes,Source,Dish photo,Added");
    expect(lines.slice(1).join("\r\n")).toBe(
      '"Mom\'s ""Best"" Chili",Main dish,"beef, spicy",6,15 min,1 hr,"1 ½ lb ground beef\n2 cans beans, drained","1. Brown the beef.\n2. Add everything, simmer.",,Grandma,https://x/me/x.jpg,2026-11-09\r\n',
    );
  });
  it("stops spreadsheets from running cells as formulas", () => {
    expect(csvCell("=SUM(A1)")).toBe("'=SUM(A1)");
    expect(csvCell(null)).toBe("");
  });
});

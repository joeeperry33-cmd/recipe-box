import { dishUrl } from "../components/DishPhoto";
import { isNative, shareFile } from "./native";
import { ingText, type Recipe } from "./recipes";

const HEADER = ["Title", "Category", "Tags", "Servings", "Prep time", "Cook time", "Ingredients", "Steps", "Notes", "Source", "Dish photo", "Added"];

/** Quotes a cell the way Excel and Google Sheets expect. Cells starting with = + - @ get a ' so a spreadsheet won't run them as formulas. */
export function csvCell(v: string | number | null | undefined): string {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

/** One row per recipe. Ingredients and steps are one per line inside their cell. */
export function recipesCsv(recipes: Recipe[], photoUrl: (path?: string | null) => string = () => ""): string {
  const rows = recipes.map((r) => [
    r.title, r.category, (r.tags ?? []).join(", "), r.servings, r.prep_time, r.cook_time,
    (r.ingredients ?? []).map((g) => ingText(g)).join("\n"),
    (r.steps ?? []).map((st, i) => `${i + 1}. ${st}`).join("\n"),
    r.notes, r.source, photoUrl(r.dish_photo), r.created_at ? r.created_at.slice(0, 10) : "",
  ]);
  return [HEADER, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

/** Downloads every recipe the person owns as a CSV file (the share sheet in the phone app). */
export async function downloadRecipesCsv(recipes: Recipe[]) {
  const name = `pass-the-spoon-recipes-${new Date().toISOString().slice(0, 10)}.csv`;
  const text = "\uFEFF" + recipesCsv(recipes, dishUrl); // the BOM tells Excel it's UTF-8, so ½ and é show up right
  if (isNative) {
    const bytes = new TextEncoder().encode(text);
    let bin = ""; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    await shareFile(name, btoa(bin), "My recipes");
    return;
  }
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a"); a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

import { isNative, shareFile } from "./native";
import { AISLES, DAYS, amountText, type ListItem, type PlanEntry, type Recipe } from "./recipes";

// The built-in PDF fonts only cover basic Latin, so swap the fraction glyphs and other symbols for plain text.
const ASCII: Record<string, string> = { "⅛": "1/8", "¼": "1/4", "⅓": "1/3", "⅜": "3/8", "½": "1/2", "⅝": "5/8", "⅔": "2/3", "¾": "3/4", "⅞": "7/8", "–": "-", "—": "-", "’": "'", "‘": "'", "“": '"', "”": '"', "…": "...", "★": "*" };
export const pdfSafe = (s: string) => s.replace(/(\d)([¼½¾⅓⅔⅛⅜⅝⅞])/g, "$1 $2").replace(/[⅛¼⅓⅜½⅝⅔¾⅞–—’‘“”…★]/g, (c) => ASCII[c]).normalize("NFKD").replace(/[^\x20-\x7E]/g, "");

/** Builds a printable PDF of the week's meals and what's left to buy, and downloads it. */
export async function downloadPlanPdf(plan: PlanEntry[], recipes: Map<string, Recipe>, list: ListItem[]) {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "pt", format: "letter" });
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 48;
  let y = M;
  const room = (h: number) => { if (y + h > H - M) { doc.addPage(); y = M; } };
  const text = (s: string, x: number, size: number, bold = false, maxW = W - M - x) => {
    doc.setFont("helvetica", bold ? "bold" : "normal"); doc.setFontSize(size);
    const lines = doc.splitTextToSize(pdfSafe(s), maxW) as string[];
    room(lines.length * size * 1.3);
    doc.text(lines, x, y + size); y += lines.length * size * 1.3;
  };

  text("This week's meals", M, 20, true); y += 6;
  const entries = plan.filter((e) => recipes.has(e.recipe_id));
  if (!entries.length) text("Nothing planned yet.", M, 11);
  for (const d of DAYS) {
    const es = entries.filter((e) => (e.day || "Anytime") === d);
    if (!es.length) continue;
    const top = y;
    text(d, M, 12, true);
    y = top;
    for (const e of es) {
      const r = recipes.get(e.recipe_id)!;
      const serves = e.servings || r.servings;
      text(r.title + (serves ? `  (serves ${serves})` : ""), M + 100, 12);
    }
    y += 4;
  }

  const need = list.filter((i) => !i.have && !i.got);
  if (need.length) {
    y += 16; text("Shopping list", M, 20, true); y += 4;
    for (const a of AISLES) {
      const xs = need.filter((i) => (i.aisle || "Other") === a);
      if (!xs.length) continue;
      y += 6; text(a.toUpperCase(), M, 10, true);
      for (const i of xs) {
        room(16);
        doc.setDrawColor(120); doc.rect(M + 2, y + 2, 9, 9);
        text([amountText(i), i.name].filter(Boolean).join(" "), M + 18, 11);
      }
    }
  }
  if (isNative) await shareFile("meal-plan.pdf", doc.output("datauristring").split(",")[1], "Meal plan");
  else doc.save("meal-plan.pdf");
}

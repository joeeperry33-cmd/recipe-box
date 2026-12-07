import { describe, it, expect } from "vitest";
import { isStaple } from "./recipes";

describe("isStaple", () => {
  it("spots everyday pantry items", () => {
    for (const n of ["salt", "Kosher salt", "black pepper", "olive oil", "butter", "all-purpose flour", "sugar", "baking soda", "garlic powder", "water", "salt and pepper", "vegetable oil, divided"]) expect(isStaple(n), n).toBe(true);
  });
  it("leaves real groceries alone", () => {
    for (const n of ["chicken thighs", "bell pepper", "peanut butter", "sesame oil", "jalapeño pepper", "sugar snap peas", "buttermilk"]) expect(isStaple(n), n).toBe(false);
  });
});

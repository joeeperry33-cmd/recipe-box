import { describe, expect, it } from "vitest";
import { cardPathsFor } from "./cards";
import type { Recipe } from "./recipes";

const rec = (o: Partial<Recipe>) => ({ id: "x", owner_id: "me", photo_paths: [], copied_from: null, ...o }) as unknown as Recipe;

describe("cardPathsFor", () => {
  it("uses the recipe's own photos", () => {
    const r = rec({ photo_paths: ["a/1.jpg"] });
    expect(cardPathsFor(r, new Map())).toEqual(["a/1.jpg"]);
  });
  it("borrows the original's photos for a saved copy", () => {
    const orig = rec({ id: "o", owner_id: "friend", photo_paths: ["f/1.jpg", "f/2.jpg"] });
    const copy = rec({ id: "c", copied_from: "o" });
    expect(cardPathsFor(copy, new Map([["o", orig]]))).toEqual(["f/1.jpg", "f/2.jpg"]);
  });
  it("shows nothing when the original is gone or out of sight", () => {
    expect(cardPathsFor(rec({ copied_from: "o" }), new Map())).toEqual([]);
    expect(cardPathsFor(undefined, new Map())).toEqual([]);
  });
});

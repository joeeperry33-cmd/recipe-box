import { describe, expect, it } from "vitest";
import { postCaption } from "./sharePost";

describe("postCaption", () => {
  it("includes the dish, the comment and the website", () => {
    expect(postCaption("Lasagna", " So good ")).toBe("I made Lasagna!\n\nSo good\n\nShared from Pass the Spoon https://www.passthespoon.app");
  });
  it("skips an empty comment", () => {
    expect(postCaption("Soup", "")).toBe("I made Soup!\n\nShared from Pass the Spoon https://www.passthespoon.app");
  });
});

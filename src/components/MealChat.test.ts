import { describe, it, expect } from "vitest";
import { mergePlan } from "./MealChat";

describe("mergePlan", () => {
  const week = [{ day: "Monday", id: "a" }, { day: "Tuesday", id: "b" }, { day: "", id: "c" }];
  it("keeps everything when adding", () => {
    expect(mergePlan(week, [{ day: "Monday" }], false)).toEqual(week);
  });
  it("clears only the days the new plan covers", () => {
    expect(mergePlan(week, [{ day: "Monday" }, { day: "Anytime" }], true).map((e) => e.id)).toEqual(["b"]);
  });
});

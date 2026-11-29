import { describe, expect, it } from "vitest";

import { niceTicks } from "@/components/chartScale";

describe("niceTicks", () => {
  it("covers the range with round steps", () => {
    expect(niceTicks(0, 66)).toEqual([0, 20, 40, 60, 80]);
    expect(niceTicks(0, 60)).toEqual([0, 20, 40, 60]);
    expect(niceTicks(-12, 310)).toEqual([-100, 0, 100, 200, 300, 400]);
  });

  it("never yields negative zero", () => {
    expect(Object.is(niceTicks(-0.0001, 300)[1], -0)).toBe(false);
    expect(niceTicks(-0.0001, 300).some((tick) => Object.is(tick, -0))).toBe(false);
  });
});

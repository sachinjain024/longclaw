import { describe, expect, it } from "vitest";
import { TERMINALS } from "./features";

describe("build flags", () => {
  // The suite runs in the release shape. A test of the flagged surface mocks
  // `./features`; if this goes red, the environment the suite ran in turned
  // terminals on and every other test stopped describing the release build.
  it("builds without terminals unless the environment asks for them", () => {
    expect(TERMINALS).toBe(false);
  });
});

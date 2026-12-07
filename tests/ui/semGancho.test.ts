import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("boot", () => {
  it("não expõe estado interno em window (o gancho de depuração __iea saiu)", () => {
    expect(readFileSync("src/main.ts", "utf8")).not.toContain("__iea");
  });
});

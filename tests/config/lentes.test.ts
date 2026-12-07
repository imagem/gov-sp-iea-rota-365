import { describe, expect, it } from "vitest";
import { LENTES } from "../../src/config/lentes";

describe("explicação das lentes", () => {
  it("toda lente tem uma frase de explicação não vazia", () => {
    for (const l of LENTES) {
      expect(typeof l.explicacao, l.id).toBe("string");
      expect(l.explicacao.trim().length, l.id).toBeGreaterThan(10);
    }
  });
});

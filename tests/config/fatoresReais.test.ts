import { describe, expect, it } from "vitest";
import { reais } from "../../src/config/fatores";

describe("reais", () => {
  it("escolhe o degrau depois de arredondar: 999.950 não vira 'R$ 1.000 mil'", () => {
    expect(reais(999_950)).toBe("R$ 1,0 mi");
    expect(reais(999_400)).toBe("R$ 999 mil");
    expect(reais(12_400_000)).toBe("R$ 12,4 mi");
    expect(reais(350_000)).toBe("R$ 350 mil");
    expect(reais(0)).toBe("R$ 0");
  });
});

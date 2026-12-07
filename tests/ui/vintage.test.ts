import { beforeAll, describe, expect, it } from "vitest";
import { TAG_VINTAGE_CHIP, definirVintageChip, textoDoChip } from "../../src/ui/common/VintageChip";

describe("chip de vintage (C-2)", () => {
  it("o chip exibe base e defasagem calculada contra hoje (C-2)", () => {
    expect(textoDoChip(new Date("2026-09-28"))).toBe("LUPA 2016/17 · 9 anos de defasagem");
  });

  it("a defasagem acompanha a data corrente, não um número fixo", () => {
    expect(textoDoChip(new Date("2030-06-01"))).toBe("LUPA 2016/17 · 13 anos de defasagem");
  });

  describe("componente <iea-vintage-chip>", () => {
    beforeAll(() => definirVintageChip());

    it("renderiza o texto ao ser inserido e nomeia a base de produção para leitor de tela", () => {
      const chip = document.createElement(TAG_VINTAGE_CHIP);
      document.body.append(chip);
      expect(chip.textContent).toMatch(/^LUPA 2016\/17 · \d+ anos? de defasagem$/);
      expect(chip.getAttribute("aria-label")).toBe(`Base de produção: ${chip.textContent}`);
      chip.remove();
    });

    it("é idempotente: registrar duas vezes não lança", () => {
      expect(() => definirVintageChip()).not.toThrow();
    });
  });
});

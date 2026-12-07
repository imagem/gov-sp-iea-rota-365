// @vitest-environment node
// A simbologia dos limites das propriedades (D-062): quatro classes fundiárias, rampa ordinal de uma matiz, faixa de módulos no
// rótulo (C-9). O publicador do portal não pode importar de src/ (N-001), então carrega uma CÓPIA declarada das cores; este
// teste trava as duas uma contra a outra, como `padraoAmostragem.test.ts` faz com as cores das rotas.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { CLASSES_FUNDIARIAS_VISUAIS } from "../../src/config/theme";
import { CLASSES_FUNDIARIAS, classeFundiaria } from "../../src/domain/fundiario";

const PUBLICADOR = readFileSync(fileURLToPath(new URL("../../scripts/publicar-portal.ts", import.meta.url)), "utf8");

describe("classes fundiárias na legenda dos limites", () => {
  it("há uma entrada visual para cada classe da regra, na mesma ordem (da menor para a maior)", () => {
    expect(CLASSES_FUNDIARIAS_VISUAIS.map((c) => c.classe)).toEqual(CLASSES_FUNDIARIAS.map((c) => c.classe));
  });

  it("cada rótulo traz a faixa de módulos: a cor nunca vai sozinha (C-9)", () => {
    for (const c of CLASSES_FUNDIARIAS_VISUAIS) expect(c.rotulo, c.classe).toMatch(/m[oó]dulo/i);
  });

  it("os rótulos não contradizem as fronteiras da regra (1, 4 e 15 módulos)", () => {
    expect(classeFundiaria(1)).toBe("Pequena propriedade");
    const faixas = CLASSES_FUNDIARIAS_VISUAIS.map((c) => c.rotulo).join(" | ");
    for (const n of ["1", "4", "15"]) expect(faixas).toContain(n);
  });

  it("a rampa é ordinal: cada classe é mais escura que a anterior, e a opacidade não diminui", () => {
    const brilho = (c: number[]) => 0.299 * c[0]! + 0.587 * c[1]! + 0.114 * c[2]!;
    for (let i = 1; i < CLASSES_FUNDIARIAS_VISUAIS.length; i++) {
      const [ant, atual] = [CLASSES_FUNDIARIAS_VISUAIS[i - 1]!.cor, CLASSES_FUNDIARIAS_VISUAIS[i]!.cor];
      expect(brilho(atual), `classe ${i}`).toBeLessThan(brilho(ant));
      expect(atual[3], `classe ${i}`).toBeGreaterThanOrEqual(ant[3]);
    }
  });

  it("fica fora do vermelho/laranja/amarelo/verde das rotas: nenhuma classe tem matiz quente nem verde", () => {
    for (const { classe, cor } of CLASSES_FUNDIARIAS_VISUAIS) {
      const [r, g, b] = cor;
      expect(b, classe).toBeGreaterThan(g);
      expect(b, classe).toBeGreaterThanOrEqual(r);
    }
  });
});

describe("a cópia da simbologia no publicador do portal", () => {
  it("traz o nome, o rótulo e a cor de cada classe, iguais às do tema", () => {
    for (const { classe, rotulo, cor } of CLASSES_FUNDIARIAS_VISUAIS) {
      expect(PUBLICADOR, classe).toContain(`classe: "${classe}"`);
      expect(PUBLICADOR, rotulo).toContain(`rotulo: "${rotulo}"`);
      expect(PUBLICADOR, `${classe}: cor`).toContain(`cor: [${cor.join(", ")}]`);
    }
  });

  it("publica o renderer pelo mesmo campo que o mapa usa, e a escala de troca do app", () => {
    expect(PUBLICADOR).toContain('field1: "classeFundiaria"');
    expect(PUBLICADOR).toContain("ESCALA_DE_TROCA_WEBMAP = 100_000");
  });
});

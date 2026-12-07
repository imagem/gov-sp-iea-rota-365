import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { LENTES } from "../../src/config/lentes";
import { CADEIAS_ORDEM } from "../../src/domain/cadeias";
import { ESPESSURA, GRADE, NOMES_DE_ICONE, TRACOS, icone, temIcone } from "../../src/ui/common/icones";

/*
 * O REGISTRO DE ÍCONES (Bloco S da Fase 3, D-038).
 *
 * O QUE ESTE ARQUIVO PRECISA PROVAR, e que é fácil testar errado: o ganho da extração NÃO é "cada lente
 * tem um ícone diferente" — isso já existia e já era garantido por `barraLentes.test.ts`. O ganho é que
 * passou a existir UMA fonte, e que ela cobre o vocabulário do contexto. Por isso os testes abaixo olham
 * duas coisas que um teste de forma não veria: que a barra deixou de declarar traços próprios (senão a
 * extração teria virado duplicação) e que as oito cadeias do CENÁRIO têm entrada — não oito quaisquer.
 */

/** Os traços de um ícone, concatenados: a assinatura visual, que é o que não pode repetir. */
const assinatura = (nome: string): string => (TRACOS as Record<string, readonly string[]>)[nome]!.join("|");

/** As entidades estruturais que S-002 exige além das cadeias. `aglomerado` já servia à lente de clusters. */
const ESTRUTURAIS = ["rota", "trecho", "upa", "municipio", "sede", "produtor", "aglomerado"] as const;

describe("o registro de ícones", () => {
  it("enxerga ícones (guarda anti-laço-vazio: um registro vazio passaria em tudo abaixo)", () => {
    expect(NOMES_DE_ICONE.length).toBeGreaterThan(0);
    expect(Object.keys(TRACOS).length).toBe(NOMES_DE_ICONE.length);
  });

  it("toda cadeia produtiva do cenário tem ícone próprio (S-002)", () => {
    // A lista vem do DOMÍNIO, não de uma cópia escrita aqui: acrescentar cadeia sem acrescentar ícone
    // precisa reprovar, e é isso que esta ligação garante.
    expect(CADEIAS_ORDEM.length).toBe(8);
    for (const cadeia of CADEIAS_ORDEM) {
      expect(temIcone(cadeia), `cadeia sem ícone no registro: ${cadeia}`).toBe(true);
    }
  });

  it("nenhum ícone foi criado para produto fora do cenário (S-006)", () => {
    // "milho e soja foram apenas exemplos de produtos" — o registro não pode ter ganhado entradas que o
    // cenário não conhece, senão a legenda promete um dado que não existe.
    const fora = ["milho", "soja", "trigo", "algodao", "arroz", "feijao"];
    for (const nome of fora) expect(temIcone(nome), `ícone de produto inexistente: ${nome}`).toBe(false);
  });

  it("as entidades estruturais do contexto têm ícone (S-002)", () => {
    for (const nome of ESTRUTURAIS) expect(temIcone(nome), `entidade sem ícone: ${nome}`).toBe(true);
  });

  it("todo ícone declarado por uma lente existe no registro", () => {
    expect(LENTES.length).toBeGreaterThan(0);
    for (const l of LENTES) expect(temIcone(l.icone), `lente ${l.id} aponta para ícone inexistente`).toBe(true);
  });

  it("nenhum ícone repete os traços de outro: o mesmo desenho nunca nomeia duas coisas (S-004)", () => {
    const assinaturas = NOMES_DE_ICONE.map(assinatura);
    const repetidas = assinaturas.filter((a, i) => assinaturas.indexOf(a) !== i);
    expect(repetidas, "dois nomes com o mesmo desenho: a leitura vira ambígua").toEqual([]);
  });

  it("nenhum ícone é vazio, e nenhum traço é vazio", () => {
    for (const nome of NOMES_DE_ICONE) {
      const tracos = (TRACOS as Record<string, readonly string[]>)[nome]!;
      expect(tracos.length, `${nome} sem traço nenhum`).toBeGreaterThan(0);
      for (const d of tracos) expect(d.trim().length, `${nome} tem traço vazio`).toBeGreaterThan(0);
    }
  });

  it("o `<svg>` sai na convenção do conjunto: 24×24, traço 2, currentColor, decorativo (S-003)", () => {
    const svg = icone("alerta");
    expect(svg.getAttribute("viewBox")).toBe(`0 0 ${GRADE} ${GRADE}`);
    expect(svg.getAttribute("stroke")).toBe("currentColor");
    expect(svg.getAttribute("stroke-width")).toBe(String(ESPESSURA));
    expect(svg.getAttribute("fill")).toBe("none");
    expect(svg.getAttribute("stroke-linecap")).toBe("round");
    expect(svg.getAttribute("stroke-linejoin")).toBe("round");
    // Decorativo SEMPRE: quem usa o ícone tem de ter rótulo ou nome acessível próprio (C-9).
    expect(svg.getAttribute("aria-hidden")).toBe("true");
  });

  it("a cor é HERDADA, nunca trazida pelo ícone: nenhum path pinta a si mesmo (C-16, R-17)", () => {
    // É isto que permite a mesma silhueta servir à barra (onde `--cor-lente` manda) e a um gráfico
    // monocromático. Um `fill="#…"` num path passaria despercebido e quebraria a cor-por-grupo.
    for (const nome of NOMES_DE_ICONE) {
      for (const p of [...icone(nome).querySelectorAll("path")]) {
        expect(p.getAttribute("fill"), `${nome}: path com fill próprio`).toBeNull();
        expect(p.getAttribute("stroke"), `${nome}: path com stroke próprio`).toBeNull();
      }
    }
    expect(readFileSync("src/ui/common/icones.ts", "utf8")).not.toMatch(/#[0-9a-fA-F]{6}\b/);
  });

  it("o tamanho é do chamador; o padrão é o da barra", () => {
    expect(icone("alerta").getAttribute("width")).toBe("18");
    const grande = icone("alerta", { tamanho: 32 });
    expect(grande.getAttribute("width")).toBe("32");
    expect(grande.getAttribute("height")).toBe("32");
    // A grade NÃO muda com o tamanho: é o viewBox que mantém os traços alinhados entre si.
    expect(grande.getAttribute("viewBox")).toBe(`0 0 ${GRADE} ${GRADE}`);
  });

  it("nome desconhecido LANÇA, em vez de devolver um quadrado vazio", () => {
    // Um ícone faltando é erro de programação, não estado possível da tela. Devolver vazio esconderia a
    // falha exatamente onde ela importa: numa legenda que passa a não dizer de que cadeia está falando.
    expect(() => icone("nao-existe")).toThrow(/registro/i);
  });
});

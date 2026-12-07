import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { LENTES } from "../../src/config/lentes";

/*
 * R-17: a cor marca o GRUPO, não a lente. Uma cor por lente foi medida no validate_palette.js da skill
 * dataviz e reprovou todos-contra-todos — violeta × azul a ΔE 1,9 para protanopia, laranja × vermelho
 * crítico a ΔE 6,8 em visão normal. Este arquivo trava as duas metades dessa decisão:
 *
 *   1. os hexes exatos que passaram na medição, para que trocar um deles exija rodar o validador de novo;
 *   2. a REGRA — um grupo, uma cor — que é o que a próxima pessoa quebraria sem perceber, ao acrescentar
 *      uma lente "com cor própria para destacar".
 *
 * O teste da regra não pergunta "as cores são estas?" (isso o item 1 já faz, e sozinho ele passaria mesmo
 * se alguém acrescentasse uma nona cor). Ele pergunta quantas cores DISTINTAS cada grupo usa, que é a
 * única coisa que distingue a opção escolhida da que foi descartada.
 */

const tokens = readFileSync("src/styles/tokens.css", "utf8");
const hexDoToken = (nome: string): string => {
  const m = new RegExp(`--cor-lente-${nome}:\\s*(#[0-9a-fA-F]{6})`).exec(tokens);
  expect(m, `--cor-lente-${nome} não é um hex literal em tokens.css`).not.toBeNull();
  return m![1]!.toLowerCase();
};

describe("paleta das lentes (R-17)", () => {
  it("os hexes validados estão travados — mudar um exige rodar o validador de novo", () => {
    // Medido com --pairs all contra a superfície #121a2b: pior par ΔE 25,7 (deuteranopia), 31,9 (normal).
    // A cor do grupo Alerta é a do topo da escala de status, travada logo abaixo como `critico`: não há
    // token `--cor-lente-alerta` separado, porque ele era duplicata exata e nada o renderizava.
    expect(hexDoToken("explorar")).toBe("#3987e5");
  });

  it("a escala de gravidade do grupo Alerta é a paleta de status, não cores escolhidas à parte", () => {
    expect(hexDoToken("critico")).toBe("#d03b3b");
    expect(hexDoToken("grave")).toBe("#ec835a");
    expect(hexDoToken("atencao")).toBe("#fab219");
  });

  it("nenhuma lente de Alerta usa cor fora da escala de status", () => {
    // A regra "um grupo, uma cor" não alcança Alerta, onde a cor varia por gravidade — e era por ali que
    // uma lente nova com cor própria entrava sem reprovar nada. O que vale aqui não é a CONTAGEM de
    // cores, é o CONJUNTO: três degraus de status, e nenhum outro.
    const daEscala = ["var(--cor-lente-critico)", "var(--cor-lente-grave)", "var(--cor-lente-atencao)"];
    const alerta = LENTES.filter((l) => l.grupo === "alerta");
    expect(alerta.length).toBeGreaterThan(1);
    for (const l of alerta) expect(daEscala, `${l.id} usa ${l.cor}, fora da escala de status`).toContain(l.cor);
  });

  it("o grupo Explorar usa UMA cor só — é isto que separa a opção escolhida da descartada", () => {
    const cores = new Set(LENTES.filter((l) => l.grupo === "explorar").map((l) => l.cor));
    expect(LENTES.filter((l) => l.grupo === "explorar").length).toBeGreaterThan(1);
    expect([...cores]).toEqual(["var(--cor-lente-explorar)"]);
  });

  it("o grupo Sessão usa UMA cor só", () => {
    const cores = new Set(LENTES.filter((l) => l.grupo === "sessao").map((l) => l.cor));
    expect([...cores]).toEqual(["var(--cor-lente-sessao)"]);
  });

  it("toda lente aponta para um dos tokens validados, e nenhum outro", () => {
    // cat-2 (laranja), cat-3 (água) e cat-7 (violeta) saíram justamente por reprovarem: cat-7 contra o
    // azul, cat-2 contra o vermelho crítico, cat-3 contra o laranja grave (ΔE 2,9 para PROTANOPIA).
    //
    // A guarda é por LISTA BRANCA, e não por padrão de nome: `/cat-[2-9]/` deixava passar tanto um
    // `cat-1` ressuscitado quanto qualquer nome novo inventado para a ocasião — que é justamente como
    // uma cor não medida entraria.
    const validados = ["critico", "grave", "atencao", "explorar", "sessao"];
    expect(LENTES.length).toBeGreaterThan(0); // guarda anti-laço-vazio
    for (const lente of LENTES) {
      const nome = /^var\(--cor-lente-([\w-]+)\)$/.exec(lente.cor)?.[1];
      expect(nome, `${lente.id}: a cor "${lente.cor}" não é um token de lente`).toBeDefined();
      expect(validados, `${lente.id} usa --cor-lente-${String(nome)}, que não passou pelo validador`).toContain(nome);
    }
    // E nenhuma matiz categórica aposentada sobrou em tokens.css, nem a cat-1.
    expect(tokens).not.toMatch(/--cor-lente-cat-\d/);
  });

  it("os três níveis de superfície resolvem para valores distintos NOS DOIS TEMAS", () => {
    /*
     * A lente usa os três para separar repouso, cursor e seleção. O teste de `barraLentes` afirma qual
     * declaração ganha a cascata, mas roda em jsdom, que **não substitui `var()`** — ele compara nomes de
     * token, não cores. Então colapsar `--superficie-forte` sobre `--superficie-fraca` aqui deixaria a
     * seleção e o repouso **idênticos na tela** com os 389 testes de `tests/ui/` verdes. É exatamente o
     * defeito que esta branch vem perseguindo — um canal que existe na folha e não existe na tela —, um
     * arquivo acima de onde o procurávamos.
     *
     * Por isso a verificação dos VALORES mora aqui, onde `tokens.css` é lido como texto, e cobre os dois
     * temas: o claro tem bloco próprio, e esquecer de mexer nele é a forma mais fácil de o defeito voltar.
     */
    const niveis = ["fraca", "media", "forte"] as const;
    const blocos = {
      escuro: tokens.slice(0, tokens.indexOf('[data-tema="claro"]')),
      claro: tokens.slice(tokens.indexOf('[data-tema="claro"]')),
    };
    expect(blocos.escuro.length, "o bloco do tema escuro não foi encontrado").toBeGreaterThan(0);
    expect(blocos.claro.length, '[data-tema="claro"] sumiu de tokens.css').toBeGreaterThan(0);

    for (const [tema, bloco] of Object.entries(blocos)) {
      const valores = niveis.map((n) => {
        const m = new RegExp(`--superficie-${n}:\\s*([^;]+);`).exec(bloco);
        expect(m, `--superficie-${n} ausente no tema ${tema}`).not.toBeNull();
        return m![1]!.trim();
      });
      expect(new Set(valores).size, `no tema ${tema} os três níveis não são distintos: ${valores.join(" · ")}`).toBe(3);
    }
  });

  it("a cor não identifica a lente, então ícone e rótulo precisam ser únicos", () => {
    // Esta é a contrapartida da decisão: se a cor deixa de distinguir, o que distingue tem de bastar.
    const icones = LENTES.map((l) => l.icone);
    const rotulos = LENTES.map((l) => l.rotulo);
    expect(new Set(icones).size).toBe(LENTES.length);
    expect(new Set(rotulos).size).toBe(LENTES.length);
  });
});

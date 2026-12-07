// @vitest-environment node
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// Guarda C-5 e C-6 durante todo o projeto. Escaneia apenas src/; este arquivo
// vive em tests/ e por isso não se autodetecta.
// Ancorado na raiz do repositório (via import.meta.url), não em process.cwd().
const RAIZ = fileURLToPath(new URL("..", import.meta.url));
const EXT = "{ts,tsx,mts,js,mjs}";

function arquivos(padrao: string): string[] {
  return globSync(padrao, { cwd: RAIZ }).sort();
}

function violacoes(padrao: string, proibido: RegExp): string[] {
  return arquivos(padrao).filter((arquivo) =>
    proibido.test(readFileSync(join(RAIZ, arquivo), "utf8")),
  );
}

describe("fronteiras de camada", () => {
  it("a varredura enxerga arquivos (glob vazio não vale como zero violações)", () => {
    // src/main.ts existe desde a Task 1. Se isto falhar, a raiz ou o glob está errado.
    // As duas regras de C-6 abaixo só valem alguma coisa se o glob DELAS achar arquivos: um glob
    // quebrado (pasta renomeada, separador do Windows) faz `violacoes(...)` devolver `[]` e os
    // testes passarem verdes afirmando conformidade sobre zero arquivos.
    expect(arquivos(`src/**/*.${EXT}`).length).toBeGreaterThan(0);
    expect(arquivos(`src/domain/**/*.${EXT}`).length).toBeGreaterThan(0);
    expect(arquivos(`src/ui/**/*.${EXT}`).length).toBeGreaterThan(0);
    expect(arquivos(`src/auth/**/*.${EXT}`).length).toBeGreaterThan(0);
  });

  it("nenhum arquivo de src/auth referencia CLIENT_SECRET (O-003)", () => {
    expect(violacoes(`src/auth/**/*.${EXT}`, /CLIENT_SECRET/)).toEqual([]);
  });

  it("nenhum arquivo de src/domain importa o SDK do ArcGIS", () => {
    expect(violacoes(`src/domain/**/*.${EXT}`, /@arcgis\//)).toEqual([]);
  });

  it("nenhum arquivo de src/ui instancia FeatureLayer", () => {
    expect(violacoes(`src/ui/**/*.${EXT}`, /new\s+FeatureLayer\b/)).toEqual([]);
  });

  it("nenhum módulo de src/ importa de scripts/", () => {
    // Guarda preventiva: scripts/ é ferramental de build (Node puro, devDependencies pesadas como o
    // parser de PBF) e não pode entrar no bundle do navegador. A seta só aponta no sentido inverso —
    // um script pode ler src/, nunca o contrário.
    // A regex cobre as QUATRO formas, e não só a estática: `from "…"`, `import("…")` dinâmico,
    // `import "…"` por efeito colateral e `require("…")`. O `import()` dinâmico é o caso que importa
    // na prática — virou o padrão idiomático do projeto para carregar dado congelado sob demanda
    // (`src/data/geo/base/index.ts`, `src/main.ts`), e é exatamente o que escapava da guarda antiga.
    expect(violacoes(`src/**/*.${EXT}`, /(?:from|import|require)\s*\(?\s*["'][^"']*scripts\//)).toEqual([]);
  });

  it("nenhum arquivo de src usa Math.random", () => {
    // C-5: determinismo. Não há exceção: nem src/domain/rng.ts (mulberry32)
    // pode mencionar Math.random, nem em comentário.
    expect(violacoes(`src/**/*.${EXT}`, /Math\s*(\.\s*|\[\s*["'`])random/)).toEqual([]);
  });
});

/*
 * UM DONO SÓ DA VISIBILIDADE DE CAMADA (D-026). `store.camadasVisiveis` é a fonte de verdade e o assinante de
 * `src/map/chrome.ts` é quem a traduz para o SDK. Um SEGUNDO escritor de `layer.visible` é invisível para toda
 * asserção de comportamento — o estado final coincide — e já aconteceu duas vezes: o botão de camada antes desta
 * task, e o "Relevo ao fundo" da página Aptidão, que escrevia direto no marcador e tinha a escrita DESFEITA pelo
 * assinante, deixando o botão aceso sobre um relevo que nunca aparecia. Este teste é o que teria pego os dois.
 */
describe("visibilidade de camada: um dono só (D-026)", () => {
  /*
   * Atribuição a `.visible` (não comparação): `x.visible =`, `x.visible ??=`, `x.visible ||=`, e também
   * `x.set("visible", v)` — esta última porque é a API IDIOMÁTICA do `Accessor` do SDK, não um contorno
   * rebuscado: quem quiser escrever visibilidade por fora do dono provavelmente escreve assim sem pensar.
   *
   * O QUE ESTE DETECTOR NÃO COBRE, e é deliberado: `m["visible"] = v` e `Object.assign(m, {visible: v})`
   * escapam. Endurecer a regex até pegá-los custaria falso positivo, e falso positivo numa guarda de
   * arquitetura é caro — ela passa a ser contornada em vez de respeitada. A fronteira fica escrita aqui
   * para quem precisar decidir se vale mexer.
   */
  const ATRIBUICAO = /\.visible\s*(?:\?\?|\|\||&&)?=(?!=)|\.set\(\s*["']visible["']/;

  const ocorrencias = (): { arquivo: string; linha: number; texto: string }[] => {
    const achados: { arquivo: string; linha: number; texto: string }[] = [];
    for (const arquivo of arquivos(`src/**/*.${EXT}`)) {
      const linhas = readFileSync(join(RAIZ, arquivo), "utf8").split(/\r?\n/);
      linhas.forEach((texto, i) => {
        if (ATRIBUICAO.test(texto)) achados.push({ arquivo: arquivo.split("\\").join("/"), linha: i + 1, texto: texto.trim() });
      });
    }
    return achados;
  };

  it("o detector reconhece atribuição e NÃO confunde com comparação (auto-teste)", () => {
    const detecta = ["layer.visible = true", "l.visible=!l.visible", "x.visible ??= false", "a.visible ||= b",
      'm.set("visible", ligado)', "m.set( 'visible' , v )"];
    const ignora = ["if (layer.visible === alvo)", "l.visible !== alvo", "const v = layer.visible;", "visible: true",
      'm.set("opacity", 0.6)', 'm.get("visible")'];
    for (const bom of detecta) expect(ATRIBUICAO.test(bom), bom).toBe(true);
    for (const ruim of ignora) expect(ATRIBUICAO.test(ruim), ruim).toBe(false);
  });

  it("a varredura enxerga arquivos e enxerga as atribuições que EXISTEM (guarda anti-varredura-vazia)", () => {
    expect(arquivos(`src/**/*.${EXT}`).length).toBeGreaterThan(20);
    expect(ocorrencias().length).toBeGreaterThan(0); // se zerar, o detector quebrou, não o código melhorou
  });

  it("toda escrita de layer.visible mora em src/map/chrome.ts, e são exatamente as duas conhecidas", () => {
    const achados = ocorrencias();
    expect(achados.filter((o) => o.arquivo !== "src/map/chrome.ts")).toEqual([]);
    expect(achados).toHaveLength(2);
    // Uma é o assinante da store (o tradutor oficial); a outra é a alternância das camadas FORA do contrato
    // (sobreposições de análise), que não têm campo na store. Qualquer terceira é um segundo dono.
    expect(achados[0]!.texto).toContain("if (layer.visible !== alvo) layer.visible = alvo;");
    expect(achados[1]!.texto).toContain("if (chave === null) layer.visible = !layer.visible;");
  });

  it("quem comanda o relevo PASSA pela store: o callback do hillshade escreve camadasVisiveis", () => {
    /*
     * A outra metade da mesma dobradiça, e a que o teste acima não alcança: ele pega "escreve `.visible`
     * no lugar errado" e NÃO pega "não escreve em lugar nenhum". Esvaziar `aoAlternarHillshade` deixa o
     * botão "Relevo ao fundo" inerte na tela com a suíte inteira verde — os testes do painel usam o
     * próprio stub de callback e não enxergam o que `main.ts` liga de verdade.
     *
     * É a MESMA dobradiça que já quebrou nesta task, na variante silenciosa, e por isso a afirmação é
     * sobre o texto de `main.ts`: é o único lugar onde o elo entre o painel e a store existe.
     */
    const main = readFileSync(join(RAIZ, "src/main.ts"), "utf8");
    const i = main.indexOf("aoAlternarHillshade");
    expect(i, "aoAlternarHillshade sumiu de src/main.ts").toBeGreaterThan(-1);
    // Janela generosa de propósito: a afirmação é sobre POR ONDE o comando passa, e não deve quebrar
    // quando alguém reformatar o callback de uma linha para um bloco.
    const corpo = main.slice(i, i + 300);
    expect(corpo, "o callback do hillshade não escreve na store — o botão fica inerte").toContain("camadasVisiveis");
    expect(corpo, "o callback voltou a escrever no SDK por fora da store").not.toMatch(/\.visible\s*=|\.set\(\s*["']visible["']/);
  });
});

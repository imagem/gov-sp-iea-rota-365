import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CAMPO_BIN_CONTAGEM, CAMPO_BIN_VALOR, CLASSES_PRIORIDADE, FAIXAS_VALOR_UPA } from "../../src/config/theme";
import { ESCALA_DE_TROCA, FORA_DA_LISTA, ORDEM_Z, TETO_VALOR_UPA, TITULOS } from "../../src/map/layers/index";
import { CAMADAS_ALTERNAVEIS, CAMADAS_VISIVEIS_PADRAO } from "../../src/state/store";

/*
 * A MANCHA DE DENSIDADE DAS UPAS (Bloco U da Fase 3, D-035/D-049).
 *
 * O QUE É FÁCIL TESTAR ERRADO AQUI. "A camada existe e tem renderer" passa com um banho de cor uniforme
 * sobre os 24 municípios, que foi exatamente o primeiro resultado desta task na tela: com o nível de bin
 * automático, o SDK escolhia células tão grandes que a região inteira caía em UMA. Nenhuma asserção de
 * configuração teria reprovado aquilo. Por isso os testes abaixo prendem os VALORES que fazem a mancha ser
 * mancha — o nível de bin, a escala de troca e as quebras —, e a fonte é lida como texto onde a asserção
 * precisaria de uma vista do SDK para existir.
 */

const fonte = readFileSync("src/map/layers/index.ts", "utf8");

describe("a mancha entra no mapa sem desalojar o que já existia", () => {
  it("a densidade fica ABAIXO dos talhões e ACIMA das rotas", () => {
    const z = [...ORDEM_Z] as string[];
    expect(z.indexOf("lupa")).toBeGreaterThan(z.indexOf("rotas"));
    expect(z.indexOf("lupa")).toBeLessThan(z.indexOf("upas"));
  });

  it("é camada que o usuário liga e desliga, e nasce ligada", () => {
    expect([...CAMADAS_ALTERNAVEIS] as string[]).toContain("lupa");
    expect(CAMADAS_VISIVEIS_PADRAO.lupa).toBe(true);
  });

  it("só a mancha tem linha na lista: os talhões saem do controle de camadas (2026-11-10)", () => {
    // O CONTRATO VIROU. Antes as duas camadas precisavam de títulos distintos porque as duas apareciam no
    // controle; quem o abria na escala regional via uma entrada pintada e outra acesa e VAZIA (os talhões só
    // desenham abaixo de 1:100.000) e concluía, com razão, que uma delas estava quebrada. Agora há uma linha
    // só — "Propriedades rurais", que é `lupa` — e `upas` entra em `FORA_DA_LISTA`, acompanhando-a no botão
    // de ligar e desligar (`itemDeCamada`, em chrome.ts). A troca por escala, essa, não mudou.
    expect(TITULOS.lupa.toLowerCase()).toBe("propriedades rurais");
    // Segue nomeada, e com nome distinto de `lupa`: some da lista, não da legenda. Desde D-062 são os limites reais do CAR.
    expect(TITULOS.upas.toLowerCase()).toContain("limites");
    expect(TITULOS.upas).not.toBe(TITULOS.lupa);
    expect(FORA_DA_LISTA).toContain("upas");
    expect(FORA_DA_LISTA).not.toContain("lupa");
  });

  it("os talhões continuam no mapa: a mancha não os substituiu, só mudou quando cada um aparece", () => {
    expect([...ORDEM_Z] as string[]).toContain("upas");
    expect(CAMADAS_VISIVEIS_PADRAO.upas).toBe(true);
  });
});

describe("a troca de resolução: mancha de longe, talhões de perto", () => {
  it("as duas camadas trocam NA MESMA escala, em sentidos opostos", () => {
    /*
     * Esta é a asserção que impede o pior resultado possível: as duas camadas desenhando ao mesmo tempo
     * (ruído sobre ruído) ou nenhuma das duas numa faixa de zoom (buraco). `minScale` esconde quando se
     * afasta MAIS que o valor; `maxScale` esconde quando se aproxima MAIS que ele. Com o mesmo número nos
     * dois, a cobertura é contínua e exclusiva.
     */
    expect(fonte).toMatch(/layer\.minScale\s*=\s*ESCALA_DE_TROCA/);
    expect(fonte).toMatch(/layer\.maxScale\s*=\s*ESCALA_DE_TROCA/);
    expect(ESCALA_DE_TROCA).toBe(100_000);
  });

  it("o nível do bin é FIXO: foi o automático que produziu uma célula só para a região inteira", () => {
    const m = /fixedBinLevel:\s*(\d+)/.exec(fonte);
    expect(m, "sem nível fixo o SDK volta a escolher, e volta a dar banho de cor").not.toBeNull();
    const nivel = Number(m![1]);
    // Nível 5 ≈ 5 km de célula. Abaixo de 4 a célula passa de 30 km e engole município inteiro; acima de 7
    // ela fica menor que 200 m e a mancha vira poeira de pontos, que é o problema que esta task resolve.
    expect(nivel).toBeGreaterThanOrEqual(4);
    expect(nivel).toBeLessThanOrEqual(7);
  });
});

describe("a cor do bin", () => {
  it("as faixas vêm da mais alta para a mais baixa e cobrem o domínio sem buraco", () => {
    expect(FAIXAS_VALOR_UPA.length).toBeGreaterThan(0);
    const mins = FAIXAS_VALOR_UPA.map((f) => f.min);
    expect(mins, "a ordem é a mesma de CLASSES_PRIORIDADE: da mais alta para a mais baixa").toEqual(
      [...mins].sort((a, b) => b - a),
    );
    expect(mins[mins.length - 1], "a faixa mais baixa tem de começar em zero, senão há valor sem classe").toBe(0);
    expect(new Set(mins).size, "duas faixas com o mesmo piso deixam a classe ambígua").toBe(mins.length);
  });

  it("as quebras cobrem a faixa MEDIDA das médias municipais, não um intervalo inventado", () => {
    /*
     * Medido no cenário da seed padrão: a média de valorProducaoRS por município vai de R$ 101 mil a
     * R$ 878 mil (mediana R$ 431 mil), e é isso que um bin agrega. Quebras fora dessa faixa jogariam todos
     * os bins numa classe só — a mancha ficaria de uma cor e não diria nada.
     */
    const mins = FAIXAS_VALOR_UPA.map((f) => f.min).sort((a, b) => a - b);
    const dentro = mins.filter((m) => m > 101_000 && m < 878_000);
    expect(dentro.length, "nenhuma quebra cai onde os dados estão: a mancha seria monocromática").toBeGreaterThanOrEqual(3);
  });

  it("nenhuma cor da mancha colide com a paleta de prioridade das rotas", () => {
    // Rotas e bins dividem o mapa. Um bin amarelo sobre uma rota amarela seria lido como a mesma coisa, e
    // as duas escalas significam coisas diferentes — por isso a mancha é azul e a prioridade não é.
    const prioridade = CLASSES_PRIORIDADE.map((c) => c.cor.toLowerCase());
    for (const f of FAIXAS_VALOR_UPA) {
      const [r, g, b] = f.cor;
      const hex = `#${[r, g, b].map((n) => n.toString(16).padStart(2, "0")).join("")}`;
      expect(prioridade, `a cor ${hex} já é de uma classe de prioridade`).not.toContain(hex);
      // E o canal azul domina: é o que garante a família de cor, não só a ausência de colisão exata.
      expect(b, `a faixa "${f.nome}" não é da família azul`).toBeGreaterThanOrEqual(r);
    }
  });

  it("a opacidade cresce junto com a classe: a ordem sobrevive no mapa claro e no escuro", () => {
    const alfas = [...FAIXAS_VALOR_UPA].sort((a, b) => a.min - b.min).map((f) => f.cor[3]);
    expect(alfas).toEqual([...alfas].sort((a, b) => a - b));
  });

  it("o teto da última classe é plausível, e não o máximo de um inteiro seguro", () => {
    // `Number.MAX_SAFE_INTEGER` atravessa o renderer até o shader WebGL como float. O máximo medido no
    // cenário é R$ 37,4 milhões; o teto precisa estar acima disso e dentro do razoável.
    expect(TETO_VALOR_UPA).toBeGreaterThan(37_400_000);
    expect(TETO_VALOR_UPA).toBeLessThan(Number.MAX_SAFE_INTEGER / 1000);
    expect(fonte).not.toMatch(/MAX_SAFE_INTEGER/);
  });
});

describe("o bin não comunica por cor sozinha (C-9)", () => {
  it("colore pela MÉDIA por propriedade, nunca pela soma: a soma mente quando o bin muda de tamanho", () => {
    expect(fonte).toMatch(/statisticType:\s*"avg"/);
    expect(fonte, "soma por bin volta a depender do tamanho do bin").not.toMatch(/statisticType:\s*"sum"/);
    expect(CAMPO_BIN_VALOR.length).toBeGreaterThan(0);
  });

  it("rotula o bin com a contagem embutida do SDK: a densidade chega por número, não por cor", () => {
    expect(CAMPO_BIN_CONTAGEM).toBe("aggregateCount");
    expect(fonte).toMatch(/labelsVisible:\s*true/);
    expect(fonte).toMatch(/\$feature\.\$\{CAMPO_BIN_CONTAGEM\}/);
  });

  it("toda classe tem NOME, que é o canal textual da legenda", () => {
    for (const f of FAIXAS_VALOR_UPA) expect(f.nome.trim().length).toBeGreaterThan(0);
    expect(new Set(FAIXAS_VALOR_UPA.map((f) => f.nome)).size).toBe(FAIXAS_VALOR_UPA.length);
    expect(fonte, "sem rótulo por classe a legenda sai só com cor").toMatch(/label:\s*f\.nome/);
  });
});

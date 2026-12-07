import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { SEED_PADRAO } from "../../src/config/app.config";
import { gerarCenario } from "../../src/data/scenario";
import { FAIXAS_REFERENCIA, bandaRisco, classificarAptidao, culturaDaCadeia, diagnosticarAptidao, riscoAmbiental } from "../../src/domain/aptidao";
import type { Cenario, Cultura, Upa } from "../../src/domain/types";
import { AVISO_FAIXAS, LIMITE_LINHAS, TITULO_APTIDAO, csvDaSelecao, montarAptidaoPanel, type DadosDoMapaAptidao } from "../../src/ui/panels/AptidaoPanel";
import { atualizar, reiniciarStore, store } from "../../src/state/store";
import { ativarLente, sairDaLente } from "../../src/state/lente";

// D-029: painel sem Calcite. Controles agora são HTML custom.
vi.mock("../../src/data/repository", async (original) => ({ ...(await original<typeof import("../../src/data/repository")>()), cenarioAtual: vi.fn(() => { throw new Error("cenarioAtual chamado"); }) }));

let cenario: Cenario;
beforeAll(() => {
  cenario = gerarCenario(SEED_PADRAO);
});

const upasDaCultura = (c: Cultura): Upa[] => cenario.upas.filter((u) => culturaDaCadeia(u.cadeia) === c);

let raiz: HTMLElement;
let mapa: (DadosDoMapaAptidao | null)[];
const montar = (extra: Parameters<typeof montarAptidaoPanel>[1] = {}) => {
  document.body.innerHTML = "";
  raiz = document.createElement("div");
  document.body.append(raiz);
  mapa = [];
  atualizar({ pagina: "aptidao" });
  return montarAptidaoPanel(raiz, { cenario, aoAtualizarMapa: (d) => mapa.push(d), ...extra });
};
beforeEach(() => montar());

const campo = (c: string) => raiz.querySelector(`[data-campo="${c}"]`);
const selecionarCultura = (c: string) => {
  const s = raiz.querySelector<HTMLSelectElement>('select[data-campo="cultura"]')!;
  s.value = c;
  s.dispatchEvent(new Event("change", { bubbles: true }));
};
const celulas = () => [...raiz.querySelectorAll("[data-celula]")];
const somaMatriz = () => celulas().reduce((a, td) => a + Number(td.textContent!.replace(/\D/g, "") || 0), 0);

describe("montagem e vocabulário", () => {
  it("tem título, o aviso de faixas indicativas (FR-083) e o vocabulário do cliente (FR-085)", () => {
    expect(raiz.querySelector("section")!.getAttribute("aria-label")).toBe(TITULO_APTIDAO);
    expect(campo("aviso-faixas")!.textContent).toContain(AVISO_FAIXAS);
    expect(raiz.textContent!.toLowerCase()).toContain("erosão");
    expect(raiz.textContent!.toLowerCase()).toContain("carreamento");
  });
});

describe("matriz aptidão × risco (FR-086)", () => {
  it("as células somam as propriedades da cultura na faixa cheia e cada célula bate com o domínio", () => {
    selecionarCultura("cafe");
    const alvo = upasDaCultura("cafe");
    expect(alvo.length).toBeGreaterThan(0);
    expect(somaMatriz()).toBe(alvo.length);
    // célula Apta × Baixo conferida de forma independente
    const esperado = alvo.filter((u) => classificarAptidao(u, "cafe") === "Apta" && bandaRisco(riscoAmbiental(u).score) === "Baixo").length;
    expect(Number(raiz.querySelector('[data-celula="Apta-Baixo"]')!.textContent!.replace(/\D/g, "") || 0)).toBe(esperado);
  });

  it("trocar a cultura reagrupa sobre a cadeia correspondente", () => {
    selecionarCultura("cana");
    expect(somaMatriz()).toBe(upasDaCultura("cana").length);
    expect(mapa.at(-1)!.cultura).toBe("cana");
  });
});

describe("faixa altimétrica (FR-080) e histograma (FR-089)", () => {
  it("as barras do histograma somam a seleção e estreitar a faixa reduz a contagem", () => {
    selecionarCultura("cafe");
    const total = upasDaCultura("cafe").length;
    const barras = [...raiz.querySelectorAll("[data-faixa50]")];
    const somaBarras = barras.reduce((a, b) => a + Number(b.getAttribute("data-n") || 0), 0);
    expect(somaBarras).toBe(total);
    // estreita a faixa para 50 m no meio do intervalo da regional
    const slider = raiz.querySelector<HTMLElement & { minValue: number; maxValue: number }>('[data-campo="faixa"]')!;
    slider.minValue = 500;
    slider.maxValue = 550;
    slider.dispatchEvent(new Event("input", { bubbles: true }));
    expect(somaMatriz()).toBeLessThan(total);
    const esperado = upasDaCultura("cafe").filter((u) => u.altitudeMediaM >= 500 && u.altitudeMediaM <= 550).length;
    expect(somaMatriz()).toBe(esperado);
  });
});

describe("faixa de referência editável (FR-083)", () => {
  it("baixar a declividade máxima da cultura tira propriedades de Apta", () => {
    // Cana, não café: sobre o relevo real a faixa do café (600–1.000 m) não tem UPA Apta, e o teste passaria a depender disso.
    selecionarCultura("cana");
    const aptaAntes = Number(raiz.querySelector('[data-celula="Apta-Baixo"]')!.textContent!.replace(/\D/g, "") || 0) +
      Number(raiz.querySelector('[data-celula="Apta-Médio"]')!.textContent!.replace(/\D/g, "") || 0) +
      Number(raiz.querySelector('[data-celula="Apta-Alto"]')!.textContent!.replace(/\D/g, "") || 0);
    const inp = raiz.querySelector<HTMLInputElement>('input[data-campo="ref-declmax"]')!;
    inp.value = "2"; // declividade apta <= 2%: quase nada continua Apta
    inp.dispatchEvent(new Event("change", { bubbles: true }));
    const aptaDepois = celulas().filter((td) => td.getAttribute("data-celula")!.startsWith("Apta-")).reduce((a, td) => a + Number(td.textContent!.replace(/\D/g, "") || 0), 0);
    expect(aptaAntes).toBeGreaterThan(0);
    expect(aptaDepois).toBeLessThan(aptaAntes);
  });
});

describe("exportação CSV (FR-090)", () => {
  it("o CSV tem cabeçalho e uma linha por propriedade da seleção", () => {
    const alvo = upasDaCultura("cafe");
    const csv = csvDaSelecao(alvo, "cafe", FAIXAS_REFERENCIA);
    const linhas = csv.trim().split("\r\n");
    expect(linhas).toHaveLength(alvo.length + 1);
    expect(linhas[0]).toContain("id;");
    expect(linhas[0]!.toLowerCase()).toContain("aptidao");
    expect(linhas[0]!.toLowerCase()).toContain("risco");
  });
});

describe("mapa (FR-080)", () => {
  it("o mapa recebe as propriedades filtradas com a aptidão de cada uma", () => {
    selecionarCultura("cafe");
    const d = mapa.at(-1)!;
    expect(d).not.toBeNull();
    expect(d!.upas.length).toBe(upasDaCultura("cafe").length);
    const amostra = d!.upas[0]!;
    expect(["Apta", "Marginal", "Inapta"]).toContain(amostra.aptidao);
    expect(amostra).toHaveProperty("centroide");
  });
});

// 2026-11-23: os losangos amarelos e quadrados vermelhos da Aptidão apareciam em TODAS as páginas (o usuário viu na
// Cobertura de serviços), porque o painel desenhava ao montar, no boot, e nunca apagava. Agora segue a página.
describe("o desenho só vive com a página aberta", () => {
  it("montada com outra página aberta, não desenha; abrir a Aptidão desenha; sair limpa", () => {
    atualizar({ pagina: "obras" });
    document.body.innerHTML = "";
    raiz = document.createElement("div");
    document.body.append(raiz);
    mapa = [];
    montarAptidaoPanel(raiz, { cenario, aoAtualizarMapa: (d) => mapa.push(d) });
    expect(mapa.every((d) => d === null), "nada no mapa com a página fechada").toBe(true);
    atualizar({ pagina: "aptidao" });
    expect(mapa.at(-1)?.upas.length).toBeGreaterThan(0);
    atualizar({ pagina: "obras" });
    expect(mapa.at(-1)).toBeNull();
  });
});

describe("relevo ao fundo (FR-087): um dono só, que é a store (D-026)", () => {
  // O defeito que isto tranca: o botão guardava um `hillshade` local e `main.ts` escrevia `layer.visible`
  // direto no marcador. O assinante do mapa desfazia a escrita, e o botão continuava dizendo "ligado" sobre
  // um relevo que nunca aparecia. Agora o botão PEDE (pelo callback) e LÊ a store; não guarda estado.
  const botao = (): HTMLButtonElement => raiz.querySelector<HTMLButtonElement>('[data-acao="hillshade"]')!;

  beforeEach(() => reiniciarStore());

  it("o botão não guarda estado: só acende quando a STORE diz que a altimetria está ligada", () => {
    const pedidos: boolean[] = [];
    montar({ aoAlternarHillshade: (ligado) => pedidos.push(ligado) });
    expect(botao().getAttribute("aria-checked")).toBe("false");
    botao().click();
    expect(pedidos).toEqual([true]); // pediu para ligar
    // Ninguém atendeu ao pedido (o callback de teste não escreve na store): o botão NÃO pode acender.
    expect(botao().getAttribute("aria-checked")).toBe("false");
  });

  it("com o pedido atendido na store, o botão acende; e acende também quando quem ligou foi OUTRA tela", () => {
    montar({ aoAlternarHillshade: (ligado) => atualizar({ camadasVisiveis: { ...store.camadasVisiveis, altimetria: ligado } }) });
    botao().click();
    expect(store.camadasVisiveis.altimetria).toBe(true);
    expect(botao().getAttribute("aria-checked")).toBe("true");
    // A ficha de Camadas (ou uma lente) desliga a altimetria: o botão acompanha, em vez de mentir.
    atualizar({ camadasVisiveis: { ...store.camadasVisiveis, altimetria: false } });
    expect(botao().getAttribute("aria-checked")).toBe("false");
  });

  it("Review Focus 2 pelo caminho da Aptidão: o relevo ligado AQUI sobrevive a entrar e sair de uma lente", () => {
    montar({ aoAlternarHillshade: (ligado) => atualizar({ camadasVisiveis: { ...store.camadasVisiveis, altimetria: ligado } }) });
    botao().click();
    expect(store.camadasVisiveis.altimetria).toBe(true);
    ativarLente("prioridade-critica");
    expect(store.camadasVisiveis.upas).toBe(false); // pré-condição: a lente mexeu em camada
    expect(store.camadasVisiveis.altimetria).toBe(true); // e não desfez o que era do usuário
    sairDaLente();
    // Esta é a asserção que faz o teste valer o nome. Sem ela ele só provava que a lente NÃO MEXE na
    // altimetria — verdade trivial, porque `MAPA_DE_TRECHOS` é `{ rotas: true, upas: false }` e nunca
    // toca nesse campo. Com restauração zero o teste continuava verde. O que ele precisa guardar é que
    // a restauração ACONTECEU, e quem prova isso é a camada que a lente de fato mexeu.
    expect(store.camadasVisiveis.upas, "a lente saiu sem devolver as UPAs: a restauração não rodou").toBe(true);
    expect(store.camadasVisiveis.altimetria).toBe(true);
    expect(botao().getAttribute("aria-checked")).toBe("true");
  });

  it("o assinante do painel é cancelado no desmonte (painel morto não repinta)", () => {
    /*
     * O painel assina a store para acompanhar quem ligue o relevo por outra tela. Assinante que não é
     * cancelado no desmonte não quebra nada visível de imediato — ele vaza, e o sintoma aparece em sessão
     * longa, quando um nó descartado volta a pintar sobre a tela viva. Guardar isso agora é barato;
     * descobrir depois custa uma sessão de depuração.
     */
    const desmontar = montar({
      aoAlternarHillshade: (ligado) => atualizar({ camadasVisiveis: { ...store.camadasVisiveis, altimetria: ligado } }),
    });
    const morto = botao();
    expect(morto.getAttribute("aria-checked"), "pré-condição: o botão começa desligado").toBe("false");
    desmontar();
    atualizar({ camadasVisiveis: { ...store.camadasVisiveis, altimetria: true } });
    expect(morto.getAttribute("aria-checked"), "assinante vazado: o painel desmontado ainda repinta").toBe("false");
  });
});

// Orientação do Raul (2026-11): filtros à esquerda, resultados à direita, tabela embaixo. A Aptidão é a primeira
// página no layout em três zonas; sem zonas (os testes acima), tudo continua no contêiner único.
describe("layout em três zonas", () => {
  let resultados: HTMLElement;
  let tabela: HTMLElement;
  let focos: [number, number][];
  const montarEmZonas = () => {
    document.body.innerHTML = "";
    raiz = document.createElement("div");
    resultados = document.createElement("div");
    tabela = document.createElement("div");
    document.body.append(raiz, resultados, tabela);
    mapa = [];
    focos = [];
    montarAptidaoPanel(raiz, { cenario, aoAtualizarMapa: (d) => mapa.push(d), zonas: { resultados, tabela }, aoFocar: (c) => focos.push([c[0], c[1]]) });
  };
  beforeEach(montarEmZonas);

  const linhas = () => [...tabela.querySelectorAll<HTMLTableRowElement>("tbody tr[data-upa]")];
  const ordemEsperada = (us: readonly Upa[]) =>
    [...us].sort((a, b) => riscoAmbiental(b).score - riscoAmbiental(a).score || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  it("filtros ficam no painel; matriz e histograma vão para a direita; a tabela e o CSV, para baixo", () => {
    expect(raiz.querySelector('select[data-campo="cultura"]')).not.toBeNull();
    expect(raiz.querySelector('input[data-campo="ref-declmax"]')).not.toBeNull();
    expect(raiz.querySelector("[data-celula]")).toBeNull();
    expect(resultados.querySelector("[data-celula]")).not.toBeNull();
    expect(resultados.querySelector("[data-faixa50]")).not.toBeNull();
    expect(tabela.querySelector("table")).not.toBeNull();
    expect(tabela.querySelector('[data-acao="csv"]')).not.toBeNull();
    expect(raiz.querySelector('[data-acao="csv"]')).toBeNull();
  });

  it("a tabela lista a seleção, da propriedade de maior risco para a de menor (empate pelo id, C-5)", () => {
    const esperado = ordemEsperada(upasDaCultura("cafe"));
    expect(linhas()).toHaveLength(Math.min(esperado.length, LIMITE_LINHAS));
    expect(linhas().slice(0, 5).map((tr) => tr.dataset["upa"])).toEqual(esperado.slice(0, 5).map((u) => u.id));
  });

  it("acima do limite de linhas, a tabela diz quantas mostra e que o CSV traz todas", () => {
    const total = upasDaCultura("cafe").length;
    expect(total).toBeGreaterThan(LIMITE_LINHAS); // pré-condição do cenário padrão
    expect(tabela.querySelector('[data-campo="contagem"]')!.textContent).toContain(`${LIMITE_LINHAS}`);
    expect(tabela.querySelector('[data-campo="contagem"]')!.textContent).toContain(total.toLocaleString("pt-BR"));
    expect(tabela.querySelector('[data-campo="contagem"]')!.textContent!.toLowerCase()).toContain("csv");
  });

  it("clicar numa célula da matriz estreita a tabela a essa célula", () => {
    const celula = [...resultados.querySelectorAll<HTMLButtonElement>("button[data-celula]")].find((b) => Number(b.textContent!.replace(/\D/g, "")) > 0)!;
    const [apt, banda] = celula.dataset["celula"]!.split("-");
    celula.click();
    expect(linhas().length).toBeGreaterThan(0);
    for (const tr of linhas()) {
      expect(tr.dataset["aptidao"]).toBe(apt);
      expect(tr.dataset["banda"]).toBe(banda);
    }
  });

  it("as células da matriz são botões (teclado) e a selecionada fica marcada", () => {
    const celula = resultados.querySelector<HTMLButtonElement>("button[data-celula]")!;
    expect(celula.type).toBe("button");
    celula.click();
    expect(resultados.querySelector(`button[data-celula="${celula.dataset["celula"]}"]`)!.getAttribute("aria-pressed")).toBe("true");
  });

  it("clicar na propriedade da tabela leva o mapa até ela", () => {
    const tr = linhas()[0]!;
    tr.querySelector<HTMLButtonElement>("button")!.click();
    const upa = cenario.upas.find((u) => u.id === tr.dataset["upa"])!;
    expect(focos).toEqual([[upa.centroide[0], upa.centroide[1]]]);
  });

  it("os números de Apta, Marginal e Inapta somam a seleção da faixa", () => {
    const base = upasDaCultura("cafe");
    const soma = ["Apta", "Marginal", "Inapta"].reduce((a, k) => a + Number(resultados.querySelector(`[data-total="${k}"]`)!.textContent!.replace(/\D/g, "") || 0), 0);
    expect(soma).toBe(base.length);
  });

  it("explica um 'Apta: 0' pela faixa de referência, com as altitudes que a seleção tem", () => {
    const base = upasDaCultura("cafe");
    const d = diagnosticarAptidao(base, "cafe");
    expect(d.aptas).toBe(0); // pré-condição: a regional está abaixo dos 600 m do café
    expect(d.foraDaAltitude).toBe(d.total);
    const leitura = resultados.querySelector('[data-campo="leitura"]')!.textContent!;
    expect(leitura).toContain("Nenhuma propriedade de Café é apta");
    expect(leitura).toContain("600");
    expect(leitura).toContain(Math.round(d.altitudeMax!).toLocaleString("pt-BR"));
  });

  const leituraAtual = () => resultados.querySelector('[data-campo="leitura"]')!.textContent!;

  it("com todas aptas, a leitura diz isso, sem enumerar zeros", () => {
    selecionarCultura("cana");
    const d = diagnosticarAptidao(upasDaCultura("cana"), "cana");
    expect(d.aptas).toBe(d.total); // pré-condição: a cana inteira da regional cabe na faixa de 350 a 700 m
    expect(leituraAtual()).toContain(`Todas as ${d.total.toLocaleString("pt-BR")} propriedades de Cana`);
    expect(leituraAtual()).not.toContain("Fora da faixa");
  });

  it("só a declividade reprovando: a leitura conta essas e não fala de altitude", () => {
    selecionarCultura("cana");
    const inp = raiz.querySelector<HTMLInputElement>('input[data-campo="ref-declmax"]')!;
    inp.value = "5";
    inp.dispatchEvent(new Event("change", { bubbles: true }));
    const faixas = { ...FAIXAS_REFERENCIA, cana: { ...FAIXAS_REFERENCIA.cana, declMax: 5 } };
    const d = diagnosticarAptidao(upasDaCultura("cana"), "cana", faixas);
    expect(d.foraDaDeclividade).toBeGreaterThan(0);
    expect(d.foraDaAltitude).toBe(0);
    expect(leituraAtual()).toContain(`${d.aptas.toLocaleString("pt-BR")} de ${d.total.toLocaleString("pt-BR")}`);
    expect(leituraAtual()).toContain(`${d.foraDaDeclividade.toLocaleString("pt-BR")} pela declividade`);
    expect(leituraAtual()).not.toContain("pela altitude");
    expect(leituraAtual()).not.toContain("nas duas");
  });

  it("o histograma tem eixo: a altitude do começo e do fim da regional", () => {
    const eixo = resultados.querySelector('[data-campo="eixo"]')!.textContent!;
    const barras = [...resultados.querySelectorAll<HTMLElement>("[data-faixa50]")];
    const ini = Number(barras[0]!.dataset["faixa50"]);
    const fim = Number(barras.at(-1)!.dataset["faixa50"]) + 50;
    expect(eixo).toContain(`${ini.toLocaleString("pt-BR")} m`);
    expect(eixo).toContain(`${fim.toLocaleString("pt-BR")} m`);
  });
});

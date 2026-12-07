import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { SEED_PADRAO } from "../../src/config/app.config";
import { gerarCenario } from "../../src/data/scenario";
import { NOMES_FATORES, PERGUNTA_DO_FATOR } from "../../src/config/fatores";
import { explicarLider, participacoes, variacaoDePosicao } from "../../src/domain/calibracao";
import { PERFIS } from "../../src/domain/weights";
import type { SegmentoRota } from "../../src/domain/types";
import { contagemPorClasse, filtrarSegmentos, pontuar, segmentosVisiveis } from "../../src/state/selectors";
import { atualizar, definirCenario, reiniciarStore, store } from "../../src/state/store";
import { TAMANHO_RANKING, montarPesosPanel, perfilDe, textoMudancaDeClasse } from "../../src/ui/panels/PesosPanel";

// Os controles agora são HTML custom (D-029): `input[type=range]`, `select`, `button`, `.iea-tooltip`,
// `.iea-aviso`. Não há mais componente Calcite nos painéis, então nenhum mock de calcite-* é necessário.

let segmentos: SegmentoRota[];
beforeAll(() => {
  segmentos = gerarCenario(SEED_PADRAO).segmentos;
});

let raiz: HTMLElement;
beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  reiniciarStore();
  definirCenario(segmentos);
  document.body.innerHTML = "";
  raiz = document.createElement("div");
  document.body.append(raiz);
  montarPesosPanel(raiz);
});
afterEach(() => {
  vi.useRealTimers();
});

const slider = (id: string) => raiz.querySelector<HTMLInputElement>(`input.iea-slider[data-fator="${id}"]`)!;
const mexer = (id: string, valor: number) => {
  const s = slider(id);
  s.value = String(valor);
  s.dispatchEvent(new Event("input", { bubbles: true }));
};
const soltar = (id: string) => slider(id).dispatchEvent(new Event("change", { bubbles: true }));
/** O perfil marcado agora; sem nenhum marcado, a calibração é própria. */
const perfilAtivo = (): string => raiz.querySelector<HTMLElement>('button[data-perfil][aria-pressed="true"]')?.dataset["perfil"] ?? "personalizado";
const escolherPerfil = (nome: string) => raiz.querySelector<HTMLButtonElement>(`button[data-perfil="${nome}"]`)!.click();
const botao = (acao: string) => raiz.querySelector<HTMLButtonElement>(`button[data-acao="${acao}"]`)!;
const linhasRanking = (): HTMLElement[] => [...raiz.querySelectorAll<HTMLElement>('table[data-campo="ranking"] tbody tr')];
const topo = () => linhasRanking().map((tr) => tr.getAttribute("data-id"));
/** O ranking que o perfil Equilibrado daria, calculado por fora do painel: é a referência da coluna de variação. */
const rankingEquilibrado = () => filtrarSegmentos(pontuar(store.segmentos, PERFIS.Equilibrado, store.contexto!), store.filtros, store.contexto, null);
const aviso = () => raiz.querySelector<HTMLElement>(".iea-pesos__aviso")!;

describe("os seis sliders (FR-023)", () => {
  it("são seis, de 0 a 10, passo 1, com nome acessível e valor inicial do perfil Equilibrado", () => {
    const sliders = raiz.querySelectorAll("input.iea-slider");
    expect(sliders.length).toBe(6);
    for (const id of ["F1", "F2", "F3", "F4", "F5", "F6"] as const) {
      const s = slider(id);
      expect(s.getAttribute("min")).toBe("0");
      expect(s.getAttribute("max")).toBe("10");
      expect(s.getAttribute("step")).toBe("1");
      expect(s.getAttribute("aria-label")).toBe(PERGUNTA_DO_FATOR[id]);
      expect(Number(s.value)).toBe(PERFIS.Equilibrado[id]);
    }
  });

  it("mexer num slider muda o peso na store, só aquele", () => {
    mexer("F3", 10);
    expect(store.pesos).toEqual({ ...PERFIS.Equilibrado, F3: 10 });
  });

  it("valor fora de 0–10 ou fracionário é contido no intervalo e arredondado", () => {
    mexer("F1", 14);
    expect(store.pesos.F1).toBe(10);
    mexer("F1", 2.6);
    expect(store.pesos.F1).toBe(3);
  });

  it("não deixa zerar o último fator com peso: o slider volta e o aviso explica", () => {
    for (const id of ["F1", "F2", "F3", "F4", "F5"] as const) mexer(id, 0);
    const antes = { ...store.pesos };
    expect(Object.values(antes).filter((v) => v > 0)).toEqual([7]);
    mexer("F6", 0);
    expect(store.pesos).toEqual(antes);
    expect(Number(slider("F6").value)).toBe(7);
    expect(aviso().textContent).toMatch(/pelo menos um fator/i);
  });
});

describe("os controles sempre refletem a store", () => {
  it("se a store recusa um conjunto (aqui, um perfil corrompido), sliders e seletor voltam ao estado real e não fica passo de desfazer fantasma", () => {
    const corrompido = PERFIS["Foco em custo"] as { F1: number };
    const original = corrompido.F1;
    corrompido.F1 = NaN;
    const avisoSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      const antes = store.pesos;
      escolherPerfil("Foco em custo");
      expect(store.pesos).toBe(antes);
      for (const id of ["F1", "F2", "F3", "F4", "F5", "F6"] as const) expect(Number(slider(id).value)).toBe(antes[id]);
      expect(perfilAtivo()).toBe("Equilibrado");
      expect(botao("desfazer").disabled).toBe(true);
    } finally {
      corrompido.F1 = original;
      avisoSpy.mockRestore();
    }
  });
});

describe("regra de normalização por fator (FR-021)", () => {
  it("cada fator tem tooltip ligado a um botão focável, com a regra e o limiar do cenário", () => {
    const tooltips = [...raiz.querySelectorAll(".iea-tooltip")];
    expect(tooltips.length).toBe(6);
    for (const t of tooltips) {
      const ref = t.getAttribute("reference-element")!;
      const alvo = raiz.querySelector(`#${ref}`)!;
      expect(alvo.tagName.toLowerCase()).toBe("button");
    }
    const f1 = tooltips[0]!.textContent!;
    expect(f1).toContain(String(Math.round(store.contexto!.p95Upas)));
    expect(f1).toMatch(/p95/);
    expect(tooltips[3]!.textContent).toMatch(/terra/i);
  });

  it("a regra está no nome acessível do botão (leitor de tela), não só no tooltip", () => {
    const botoes = raiz.querySelectorAll("button[data-fator]");
    expect(botoes.length).toBe(6);
    const tooltips = [...raiz.querySelectorAll(".iea-tooltip")];
    botoes.forEach((b, i) => {
      const nome = b.getAttribute("aria-label")!;
      expect(nome).toMatch(/^Regra de normalização de F\d, /);
      expect(nome).toContain(tooltips[i]!.textContent!);
    });
  });
});

describe("perfis, restaurar e desfazer (FR-025, FR-026)", () => {
  it("os quatro perfis são botões, e cada um diz em uma frase o que prioriza", () => {
    const botoes = [...raiz.querySelectorAll<HTMLButtonElement>("button[data-perfil]")];
    expect(botoes.map((b) => b.dataset["perfil"])).toEqual(Object.keys(PERFIS));
    for (const b of botoes) expect(b.querySelector(".iea-pesos__perfil-frase")?.textContent).toMatch(/\w{4,}/);
    expect(perfilAtivo()).toBe("Equilibrado");
  });

  it("escolher um perfil define os seis pesos de uma vez e move os sliders", () => {
    escolherPerfil("Foco em inclusão");
    expect(store.pesos).toEqual(PERFIS["Foco em inclusão"]);
    expect(Number(slider("F3").value)).toBe(10);
    expect(perfilAtivo()).toBe("Foco em inclusão");
  });

  it("mexer um slider desmarca todos os perfis e o painel diz que a calibração é própria", () => {
    mexer("F1", 2);
    expect(perfilAtivo()).toBe("personalizado");
    expect(raiz.querySelector('[data-campo="perfil-atual"]')?.textContent).toMatch(/própria/);
  });

  it("Restaurar padrão volta ao Equilibrado", () => {
    escolherPerfil("Foco em custo");
    botao("restaurar").click();
    expect(store.pesos).toEqual(PERFIS.Equilibrado);
    expect(perfilAtivo()).toBe("Equilibrado");
  });

  it("a troca de perfil é um passo só desfazível", () => {
    escolherPerfil("Foco em inclusão");
    botao("desfazer").click();
    expect(store.pesos).toEqual(PERFIS.Equilibrado);
    expect(botao("desfazer").disabled).toBe(true);
  });

  it("escolher o mesmo perfil, ou restaurar já no padrão, não empilha passo de desfazer vazio", () => {
    escolherPerfil("Equilibrado");
    botao("restaurar").click();
    expect(botao("desfazer").disabled).toBe(true);
    escolherPerfil("Foco em inclusão");
    escolherPerfil("Foco em inclusão");
    botao("desfazer").click();
    expect(store.pesos).toEqual(PERFIS.Equilibrado);
  });

  it("um gesto de arrasto num slider é um passo só desfazível", () => {
    mexer("F1", 3);
    mexer("F1", 2);
    mexer("F1", 1);
    soltar("F1");
    botao("desfazer").click();
    expect(store.pesos).toEqual(PERFIS.Equilibrado);
  });

  it("perfilDe reconhece os perfis e devolve null para uma calibração própria", () => {
    for (const [nome, p] of Object.entries(PERFIS)) expect(perfilDe(p)).toBe(nome);
    expect(perfilDe({ ...PERFIS.Equilibrado, F1: 0 })).toBeNull();
  });

  it("a calibração persiste (FR-027): recarregar remonta com os pesos salvos", () => {
    mexer("F2", 1);
    reiniciarStore();
    definirCenario(segmentos);
    raiz.replaceChildren();
    montarPesosPanel(raiz);
    expect(Number(slider("F2").value)).toBe(1);
  });
});

describe("painel acompanha a store (FR-024)", () => {
  it("o ranking do painel reordena quando um peso muda, e é o mesmo da store", () => {
    const antes = topo();
    expect(antes.length).toBe(TAMANHO_RANKING);
    expect(antes).toEqual(segmentosVisiveis().slice(0, TAMANHO_RANKING).map((s) => s.id));
    escolherPerfil("Foco em inclusão");
    const depois = topo();
    expect(depois).not.toEqual(antes);
    expect(depois).toEqual(segmentosVisiveis().slice(0, TAMANHO_RANKING).map((s) => s.id));
  });

  it("os contadores por classe somam as vias físicas, sem as cópias paralelas, e anunciam mudanças (aria-live)", () => {
    const vivo = raiz.querySelector<HTMLElement>(".iea-pesos__contadores")!;
    expect(vivo.getAttribute("aria-live")).toBe("polite");
    const total = segmentosVisiveis().length;
    expect(total).toBeLessThan(segmentos.length);
    expect(vivo.textContent).toContain(`${total.toLocaleString("pt-BR")} trechos`);
    const antes = vivo.textContent;
    escolherPerfil("Foco em inclusão");
    expect(vivo.textContent).not.toBe(antes);
  });

  it("os contadores respeitam os filtros da store", () => {
    atualizar({ filtros: { classes: ["Crítica"] } });
    const vivo = raiz.querySelector<HTMLElement>(".iea-pesos__contadores")!;
    expect(vivo.textContent).toContain(`${segmentosVisiveis().length.toLocaleString("pt-BR")} trechos`);
  });

  it("cada linha do ranking traz a classe em texto, nunca só cor (C-9)", () => {
    expect(linhasRanking().length).toBeGreaterThan(0);
    for (const tr of linhasRanking()) expect(tr.querySelector('[data-col="classe"]')?.textContent).toMatch(/Crítica|Alta|Média|Baixa/);
  });

  it("clicar no trecho do ranking o seleciona (abre a ficha e destaca no mapa)", () => {
    const tr = linhasRanking()[0]!;
    tr.querySelector<HTMLButtonElement>("button[data-trecho]")!.click();
    expect(store.selecionado).toBe(tr.dataset["id"]);
  });
});

describe("aviso de mudança de classe (FR-028)", () => {
  it("texto no singular, plural e zero", () => {
    expect(textoMudancaDeClasse(1)).toBe("1 segmento mudou de classe");
    expect(textoMudancaDeClasse(37)).toBe("37 segmentos mudaram de classe");
    expect(textoMudancaDeClasse(1234)).toBe("1.234 segmentos mudaram de classe");
    expect(textoMudancaDeClasse(0)).toMatch(/^Nenhum segmento mudou de classe/);
  });

  it("mudar de perfil mostra quantos segmentos mudaram de classe, conferido contra o cálculo", () => {
    const antes = new Map(segmentosVisiveis().map((s) => [s.id, s.classe]));
    escolherPerfil("Foco em inclusão");
    const n = segmentosVisiveis().filter((s) => antes.get(s.id) !== s.classe).length;
    expect(n).toBeGreaterThan(0);
    expect(aviso().textContent).toContain(textoMudancaDeClasse(n));
    expect(aviso().hasAttribute("open")).toBe(true);
  });

  it("quando nada muda de classe, o aviso diz isso com clareza e não some em silêncio", () => {
    mexer("F1", 9);
    expect(aviso().textContent).not.toMatch(/^Nenhum/);
    mexer("F1", 8);
    soltar("F1");
    expect(store.pesos).toEqual(PERFIS.Equilibrado);
    expect(aviso().textContent).toMatch(/^Nenhum segmento mudou de classe/);
    expect(aviso().hasAttribute("open")).toBe(true);
  });

  it("dentro de um mesmo gesto o aviso compara com o estado ANTES do gesto, não com o passo anterior", () => {
    const antes = new Map(segmentosVisiveis().map((s) => [s.id, s.classe]));
    mexer("F3", 9);
    mexer("F3", 10);
    const n = segmentosVisiveis().filter((s) => antes.get(s.id) !== s.classe).length;
    expect(aviso().textContent).toContain(textoMudancaDeClasse(n));
  });

  it("é transitório: some sozinho e a próxima mudança compara com o novo ponto de partida", () => {
    escolherPerfil("Foco em inclusão");
    expect(aviso().hasAttribute("open")).toBe(true);
    vi.advanceTimersByTime(6_000);
    expect(aviso().hasAttribute("open")).toBe(false);
    const antes = new Map(segmentosVisiveis().map((s) => [s.id, s.classe]));
    escolherPerfil("Foco em custo");
    const n = segmentosVisiveis().filter((s) => antes.get(s.id) !== s.classe).length;
    expect(aviso().textContent).toContain(textoMudancaDeClasse(n));
  });

  it("está numa região aria-live, para o leitor de tela anunciar", () => {
    expect(aviso().closest("[aria-live]")?.getAttribute("aria-live")).toBe("polite");
  });
});

describe("os critérios falam a língua do gestor", () => {
  it("cada um tem título em linguagem comum e uma frase do que sobe no ranking quando ele pesa mais", () => {
    for (const id of ["F1", "F2", "F3", "F4", "F5", "F6"] as const) {
      const caixa = slider(id).closest<HTMLElement>(".iea-fator")!;
      expect(caixa.textContent).toContain(PERGUNTA_DO_FATOR[id]);
      expect(caixa.querySelector(".iea-fator__frase")?.textContent).toMatch(/sobe/);
    }
  });

  it("acima da pergunta vem o nome curto do critério com a cor dele: o mesmo nome e a mesma cor da legenda e do 1º colocado", () => {
    for (const id of ["F1", "F2", "F3", "F4", "F5", "F6"] as const) {
      const nome = slider(id).closest(".iea-fator")!.querySelector(".iea-fator__nome")!;
      expect(nome.textContent).toBe(NOMES_FATORES[id]);
      expect(nome.querySelector(`.iea-pesos__parte--${id}`)).not.toBeNull();
    }
  });

  it("o valor do critério é uma palavra e a fatia da nota, não um número solto", () => {
    const p = participacoes(PERFIS.Equilibrado);
    const valor = slider("F1").closest(".iea-fator")!.querySelector(".iea-slider-caixa__valor")!;
    expect(valor.textContent).toBe(`Muito · ${p.F1}% da nota`);
    expect(slider("F1").getAttribute("aria-valuetext")).toBe(`Muito, ${p.F1}% da nota`);
  });

  it("mexer num critério muda a fatia de TODOS: a nota é uma divisão", () => {
    mexer("F2", 10);
    const p = participacoes(store.pesos);
    const valor = (id: string) => slider(id).closest(".iea-fator")!.querySelector(".iea-slider-caixa__valor")!.textContent;
    expect(valor("F1")).toBe(`Muito · ${p.F1}% da nota`);
    expect(valor("F2")).toBe(`Decisivo · ${p.F2}% da nota`);
  });
});

describe("o efeito da calibração", () => {
  it("a barra 'do que a nota é feita' tem uma parte por critério com peso, na largura da fatia, e legenda em texto", () => {
    const p = participacoes(store.pesos);
    const partes = [...raiz.querySelectorAll<HTMLElement>(".iea-pesos__composicao [data-fator]")];
    expect(partes).toHaveLength(6);
    for (const parte of partes) expect(parte.style.width).toBe(`${p[parte.dataset["fator"] as "F1"]}%`);
    expect(raiz.querySelector(".iea-pesos__legenda")?.textContent).toContain(`${p.F2}%`);
  });

  it("explica por que o 1º lugar é o 1º, com os pontos de cada critério", () => {
    const lider = segmentosVisiveis()[0]!;
    const caixa = raiz.querySelector<HTMLElement>('[data-campo="lider"]')!;
    expect(caixa.textContent).toContain(lider.id);
    expect(caixa.textContent).toContain(explicarLider(lider.score, lider.contribuicoes));
    escolherPerfil("Foco em produção");
    const novo = segmentosVisiveis()[0]!;
    expect(caixa.textContent).toContain(explicarLider(novo.score, novo.contribuicoes));
  });

  it("no Equilibrado não há com o que comparar: a variação é '—' e o painel diz como comparar", () => {
    for (const tr of linhasRanking()) expect(tr.querySelector('[data-col="variacao"]')?.textContent).toBe("—");
    expect(raiz.querySelector('[data-campo="comparacao"]')?.textContent).toMatch(/Equilibrado/);
  });

  it("em outro perfil, cada linha diz quantas posições subiu ou desceu em relação ao Equilibrado", () => {
    escolherPerfil("Foco em inclusão");
    const v = variacaoDePosicao(segmentosVisiveis(), rankingEquilibrado());
    const esperado = (d: number | null | undefined): string => (d === null || d === undefined ? "novo" : d > 0 ? `▲ ${d.toLocaleString("pt-BR")}` : d < 0 ? `▼ ${(-d).toLocaleString("pt-BR")}` : "=");
    for (const tr of linhasRanking()) expect(tr.querySelector('[data-col="variacao"]')?.textContent).toBe(esperado(v.get(tr.dataset["id"]!)));
    expect(linhasRanking().some((tr) => /▲/.test(tr.textContent ?? ""))).toBe(true);
  });

  it("os cartões por classe mostram a contagem e a diferença em relação ao Equilibrado", () => {
    escolherPerfil("Foco em inclusão");
    const agora = contagemPorClasse(segmentosVisiveis());
    const base = contagemPorClasse(rankingEquilibrado());
    const d = agora.Crítica - base.Crítica;
    const cartao = raiz.querySelector<HTMLElement>('[data-classe="Crítica"]')!;
    expect(cartao.textContent).toContain(agora.Crítica.toLocaleString("pt-BR"));
    expect(cartao.textContent).toContain(d === 0 ? "igual ao Equilibrado" : `${d > 0 ? "+" : "−"}${Math.abs(d).toLocaleString("pt-BR")} vs. Equilibrado`);
  });

  it("diz onde a calibração age: o mapa, o ranking de trechos e também a ordem das obras", () => {
    const t = raiz.querySelector('[data-campo="onde-age"]')?.textContent ?? "";
    expect(t).toMatch(/mapa/);
    expect(t).toMatch(/ordem das obras/i);
    expect(t).not.toMatch(/não muda/);
  });
});

describe("as três zonas: critérios à esquerda, efeito à direita, ranking embaixo", () => {
  let resultados: HTMLElement;
  let tabela: HTMLElement;
  beforeEach(() => {
    resultados = document.createElement("div");
    tabela = document.createElement("div");
    document.body.append(resultados, tabela);
    raiz.replaceChildren();
    montarPesosPanel(raiz, { zonas: { resultados, tabela } });
  });

  it("à esquerda, perfis e critérios; à direita, o efeito; embaixo, o ranking", () => {
    expect(raiz.querySelectorAll("input.iea-slider")).toHaveLength(6);
    expect(raiz.querySelectorAll("button[data-perfil]")).toHaveLength(4);
    expect(raiz.querySelector('[data-campo="lider"]')).toBeNull();
    expect(resultados.querySelector('[data-campo="lider"]')).not.toBeNull();
    expect(resultados.querySelector(".iea-pesos__composicao")).not.toBeNull();
    expect(tabela.querySelector('table[data-campo="ranking"]')).not.toBeNull();
    expect(raiz.querySelector('table[data-campo="ranking"]')).toBeNull();
  });
});

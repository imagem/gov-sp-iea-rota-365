import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { SEED_PADRAO } from "../../src/config/app.config";
import { gerarCenario } from "../../src/data/scenario";
import { buscar } from "../../src/domain/ranking";
import type { SegmentoRota } from "../../src/domain/types";
import { PERFIS } from "../../src/domain/weights";
import { contagemPorClasse, segmentosPontuados, segmentosVisiveis } from "../../src/state/selectors";
import { atualizar, definirCenario, reiniciarStore, store } from "../../src/state/store";
import {
  ALTURA_LINHA_PX,
  ALTURA_LINHA_ZONA_PX,
  ATRASO_BUSCA_MS,
  MAX_LINHAS,
  SOBRELEITURA,
  montarRankingPanel,
  textoContador,
  textosDaLinha,
} from "../../src/ui/panels/RankingPanel";

// D-029: painel sem Calcite. Controles agora são HTML custom (`.iea-combo`, `<input>`, `<select>`, switch).

let segmentos: SegmentoRota[];
let copiaId: string;
beforeAll(() => {
  const c = gerarCenario(SEED_PADRAO);
  const melhor = [...c.segmentos].sort((a, b) => b.producaoValorRS - a.producaoValorRS)[0]!;
  copiaId = "SEG-COPIA";
  const copia: SegmentoRota = { ...melhor, id: copiaId, nUpas: 0, producaoValorRS: 0, fracSemAlternativa: 0, nUpasServico: 0, upasAtendidas: [] };
  segmentos = [...c.segmentos, copia];
});

let raiz: HTMLElement;
let aoSelecionar: ReturnType<typeof vi.fn<(id: string) => void>>;
beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  reiniciarStore();
  definirCenario(segmentos);
  document.body.innerHTML = "";
  raiz = document.createElement("div");
  document.body.append(raiz);
  aoSelecionar = vi.fn<(id: string) => void>();
  montarRankingPanel(raiz, { aoSelecionar });
});
afterEach(() => vi.useRealTimers());

const area = () => raiz.querySelector<HTMLElement>(".iea-ranking__area")!;
const linhas = () => [...raiz.querySelectorAll<HTMLElement>(".iea-linha")];
const contador = () => raiz.querySelector(".iea-ranking__contador")!;
const ctl = (chave: string) => raiz.querySelector<HTMLElement & Record<string, unknown>>(`[data-filtro="${chave}"]`)!;
const rolar = (topo: number) => {
  area().scrollTop = topo;
  area().dispatchEvent(new Event("scroll"));
  vi.advanceTimersByTime(50);
};
const tecla = (key: string) => area().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
const escolherCombo = (chave: string, valores: string[]) => {
  // Interage com o combobox custom: marca os itens cujos valores vêm na lista, desmarca o resto.
  const alvo = ctl(chave);
  const itens = [...alvo.querySelectorAll<HTMLElement & { selected: boolean }>(".iea-combo__item")];
  for (const it of itens) it.selected = valores.includes(it.getAttribute("value") ?? "");
  alvo.dispatchEvent(new Event("change", { bubbles: true }));
};
const ordenados = () => segmentosVisiveis();
/** Vias físicas contadas de forma independente do painel: tudo que não é cópia paralela perdedora. */
const viasFisicas = () => segmentos.filter((s) => !store.contexto!.principalDe.has(s.id));
const ehPosinset = (l: HTMLElement) => Number(l.getAttribute("aria-posinset"));

describe("virtualização (FR-047)", () => {
  it("com o cenário inteiro, o DOM da lista fica dentro do teto, e a lista tem uma entrada por via física", () => {
    const vias = viasFisicas().length;
    expect(vias).toBeLessThan(segmentos.length); // o cenário tem cópias paralelas, e elas não são vias
    expect(linhas().length).toBeGreaterThan(0);
    expect(linhas().length).toBeLessThanOrEqual(MAX_LINHAS);
    // O trilho reserva a altura de TODAS as linhas, senão a barra de rolagem mentiria sobre o tamanho da lista.
    expect(vias).toBeGreaterThan(2000);
    expect(area().querySelector<HTMLElement>(".iea-ranking__trilho")!.style.height).toBe(`${vias * ALTURA_LINHA_PX}px`);
    expect(linhas()[0]!.getAttribute("aria-setsize")).toBe(String(vias));
    expect(area().querySelectorAll("*").length).toBeLessThanOrEqual(60);
  });

  it("rolar troca a janela: as linhas seguem o scrollTop e o teto se mantém do início ao fim", () => {
    const vias = ordenados().length;
    for (const topo of [0, 5000, 100_000, vias * ALTURA_LINHA_PX]) {
      rolar(topo);
      const posicoes = linhas().map(ehPosinset);
      const esperadaPrimeira = Math.max(0, Math.floor(topo / ALTURA_LINHA_PX) - SOBRELEITURA) + 1;
      expect(posicoes[0]).toBe(esperadaPrimeira);
      expect(posicoes).toEqual(posicoes.map((_, i) => esperadaPrimeira + i)); // contíguas
      expect(linhas().length).toBeLessThanOrEqual(MAX_LINHAS);
      expect(area().querySelectorAll("*").length).toBeLessThanOrEqual(60);
    }
    // No fim da lista aparece a última via, e só ela.
    rolar(vias * ALTURA_LINHA_PX);
    expect(ehPosinset(linhas().at(-1)!)).toBe(vias);
  });
});

describe("teto da virtualização (FR-047)", () => {
  it("numa área altíssima o DOM para no teto de linhas: apagar o Math.min faria este teste falhar", () => {
    // jsdom não tem layout (clientHeight 0 cai no fallback de 6 linhas, que nunca chega ao teto). Uma altura de 5.000 px
    // pediria 78 linhas; só o teto as segura em MAX_LINHAS.
    Object.defineProperty(area(), "clientHeight", { configurable: true, value: 5000 });
    rolar(3000);
    expect(Math.ceil(5000 / ALTURA_LINHA_PX) + 2 * SOBRELEITURA).toBeGreaterThan(MAX_LINHAS);
    expect(linhas().length).toBe(MAX_LINHAS);
    expect(area().querySelectorAll("*").length).toBeLessThanOrEqual(60);
  });
});

describe("aoMostrar (gancho para sair do pool escondido)", () => {
  it("aoMostrar remede a altura visível depois do contêiner sair de display:none", () => {
    raiz.style.display = "none";
    Object.defineProperty(area(), "clientHeight", { configurable: true, value: 0 });
    const { aoMostrar } = montarRankingPanel(raiz, {});
    // Escondida, a área cai no fallback de 6 linhas de alturaVisivel(): min(MAX_LINHAS, 6+2*SOBRELEITURA) = 10,
    // bem abaixo do teto, ao contrário do que acontece depois de aoMostrar() com altura real.
    expect(linhas().length).toBe(10);
    raiz.style.display = "";
    Object.defineProperty(area(), "clientHeight", { configurable: true, value: 5000 });
    aoMostrar();
    // Só passa se aoMostrar() de fato remediu: min(MAX_LINHAS, ceil(5000/68)+2*SOBRELEITURA) = MAX_LINHAS,
    // bem acima do baseline escondido (10) — um aoMostrar no-op deixaria as 10 linhas montadas no mount.
    expect(linhas().length).toBe(MAX_LINHAS);
  });
});

describe("linhas (FR-041, FR-042)", () => {
  it("a primeira linha é a de maior score e mostra posição, score, classe, município, km, propriedades e valor", () => {
    const top = ordenados()[0]!;
    const l = linhas()[0]!;
    expect(l.dataset["id"]).toBe(top.id);
    const t = l.textContent ?? "";
    expect(t).toContain("1º");
    expect(t).toContain(`Score ${top.score}`);
    expect(t).toContain(top.classe);
    expect(t).toContain(top.municipios[0]!);
    expect(t).toMatch(/\d,\d km/);
    expect(t).toMatch(/\d+ propriedades?/);
    expect(t).toContain("R$");
    expect(t).not.toMatch(/undefined|NaN|null|Infinity/);
    expect(t).toBe(Object.values(textosDaLinha(top, 1)).join(""));
  });

  it("a lista vem em score decrescente e a cópia paralela não aparece", () => {
    const ids = ordenados().map((s) => s.id);
    expect(ids).not.toContain(copiaId);
    const scores = ordenados().map((s) => s.score);
    expect(scores.every((v, i) => i === 0 || scores[i - 1]! >= v)).toBe(true);
    expect(linhas().map((l) => l.dataset["id"])).toEqual(ids.slice(0, linhas().length));
  });

  it("a classe está no texto e a cor é só reforço (C-9)", () => {
    for (const l of linhas()) {
      expect(l.querySelector(".iea-linha__cab")!.textContent).toContain(l.dataset["classe"]);
    }
  });
});

describe("contador (FR-048)", () => {
  it("diz 'X de Y segmentos' numa região aria-live, com Y sem contar a cópia", () => {
    const vias = viasFisicas().length;
    expect(contador().getAttribute("aria-live")).toBe("polite");
    expect(contador().textContent).toBe(textoContador(vias, vias, false));
    expect(contador().textContent).toMatch(/^[\d.]+ de [\d.]+ segmentos$/);
    escolherCombo("classes", ["Crítica"]);
    const criticas = ordenados().length;
    expect(criticas).toBeGreaterThan(0);
    expect(criticas).toBeLessThan(vias);
    expect(contador().textContent).toBe(textoContador(criticas, vias, false));
  });
});

describe("filtros e busca (FR-043, FR-044)", () => {
  it("município e classe combinam por E; a lista e o contador acompanham", () => {
    escolherCombo("municipios", ["Tanabi"]);
    const soMun = ordenados().length;
    escolherCombo("classes", ["Crítica"]);
    expect(store.filtros).toEqual({ municipios: ["Tanabi"], classes: ["Crítica"] });
    const r = ordenados();
    expect(r.length).toBeGreaterThan(0);
    expect(r.length).toBeLessThan(soMun);
    expect(r.every((s) => s.municipios.includes("Tanabi") && s.classe === "Crítica")).toBe(true);
    expect(linhas().length).toBe(Math.min(r.length, linhas().length));
    expect(contador().textContent).toContain(`${r.length} de`);
  });

  it("a busca ignora acento e caixa e só filtra depois da pausa na digitação", () => {
    const campo = ctl("termo");
    campo.value = "GUAPIACU";
    campo.dispatchEvent(new Event("input", { bubbles: true }));
    expect(store.filtros.termo).toBeUndefined(); // ainda digitando
    vi.advanceTimersByTime(ATRASO_BUSCA_MS + 1);
    expect(store.filtros.termo).toBe("GUAPIACU");
    const esperado = buscar(segmentosPontuados().filter((s) => !store.contexto!.principalDe.has(s.id)), "Guapiaçu");
    expect(esperado.length).toBeGreaterThan(0);
    expect(ordenados().length).toBe(esperado.length);
    expect(contador().textContent).toContain(`${esperado.length} de`);
  });

  it("filtro sem resultado mostra a mensagem e esconde a lista, sem lançar", () => {
    atualizar({ filtros: { municipios: ["Inexistente"] } });
    expect(contador().textContent).toContain("0 de");
    expect(raiz.querySelector<HTMLElement>(".iea-ranking__vazio")!.hidden).toBe(false);
    expect(area().hidden).toBe(true);
    atualizar({ filtros: {} });
    expect(raiz.querySelector<HTMLElement>(".iea-ranking__vazio")!.hidden).toBe(true);
    expect(area().hidden).toBe(false);
    expect(linhas().length).toBeGreaterThan(0);
  });

  it("os controles sempre mostram a store: um filtro vindo de fora aparece na busca e na chave 'seguir'", () => {
    atualizar({ filtros: { termo: "tanabi" }, seguirMapa: true });
    expect(ctl("termo").value).toBe("tanabi");
    expect(ctl("seguir").checked).toBe(true);
    atualizar({ filtros: {}, seguirMapa: false });
    expect(ctl("termo").value).toBe("");
    expect(ctl("seguir").checked).toBe(false);
  });

  it("'Limpar filtros' zera filtros e o seguir-mapa", () => {
    atualizar({ filtros: { classes: ["Alta"], termo: "x" }, seguirMapa: true });
    raiz.querySelector<HTMLElement>('[data-acao="limpar"]')!.click();
    expect(store.filtros).toEqual({});
    expect(store.seguirMapa).toBe(false);
  });

  it("'seguir o mapa' liga a store e o contador diz que a lista está restrita à área visível", () => {
    ctl("seguir").checked = true;
    ctl("seguir").dispatchEvent(new Event("change", { bubbles: true }));
    expect(store.seguirMapa).toBe(true);
    expect(contador().textContent).toContain("na área visível do mapa");
  });

  it("com o mapa seguido, a lista é só o que toca a janela", () => {
    const alvo = ordenados()[0]!;
    const [x, y] = alvo.paths[0]![0]!;
    atualizar({ seguirMapa: true, janelaMapa: [x - 0.001, y - 0.001, x + 0.001, y + 0.001] });
    const r = ordenados();
    expect(r.length).toBeGreaterThan(0);
    expect(r.length).toBeLessThan(segmentos.length / 10);
    expect(r.map((s) => s.id)).toContain(alvo.id);
  });
});

describe("ordenação (FR-049)", () => {
  const ordenarPor = (v: string) => {
    ctl("ordem").value = v;
    ctl("ordem").dispatchEvent(new Event("change", { bubbles: true }));
  };

  it("por extensão, a primeira linha é a via mais longa", () => {
    const maisLonga = [...ordenados()].sort((a, b) => b.extensaoKm - a.extensaoKm || b.score - a.score)[0]!;
    ordenarPor("extensao");
    expect(linhas()[0]!.dataset["id"]).toBe(maisLonga.id);
    expect(ehPosinset(linhas()[0]!)).toBe(1);
  });

  it("preserva a seleção: o trecho escolhido continua marcado e à vista depois de reordenar", () => {
    const escolhido = ordenados()[700]!;
    atualizar({ selecionado: escolhido.id });
    for (const por of ["extensao", "nUpas", "producao", "score"]) {
      ordenarPor(por);
      const marcada = linhas().filter((l) => l.getAttribute("aria-selected") === "true");
      expect(marcada.map((l) => l.dataset["id"])).toEqual([escolhido.id]);
    }
  });

  it("valor desconhecido no seletor é ignorado, sem quebrar a lista", () => {
    const antes = linhas()[0]!.dataset["id"];
    ordenarPor("banana");
    expect(linhas()[0]!.dataset["id"]).toBe(antes);
  });
});

describe("seleção e teclado (FR-046, C-9)", () => {
  it("clicar numa linha seleciona aquele trecho", () => {
    const l = linhas()[3]!;
    l.click();
    expect(aoSelecionar).toHaveBeenCalledExactlyOnceWith(l.dataset["id"]);
  });

  it("sem callback, a seleção vai direto para a store", () => {
    montarRankingPanel(raiz);
    linhas()[2]!.click();
    expect(store.selecionado).toBe(ordenados()[2]!.id);
  });

  it("a linha da store fica marcada com aria-selected e destaque, e selecionar no mapa a traz à vista", () => {
    const longe = ordenados()[1500]!;
    atualizar({ selecionado: longe.id });
    const marcada = linhas().find((l) => l.getAttribute("aria-selected") === "true");
    expect(marcada?.dataset["id"]).toBe(longe.id);
    expect(marcada!.classList.contains("iea-linha--selecionada")).toBe(true);
    expect(area().scrollTop).toBeGreaterThan(0);
  });

  it("a área é um listbox focável e as linhas são options com posição e total", () => {
    expect(area().getAttribute("role")).toBe("listbox");
    expect(area().tabIndex).toBe(0);
    expect(area().getAttribute("aria-label")).toMatch(/setas/);
    for (const l of linhas()) {
      expect(l.getAttribute("role")).toBe("option");
      expect(Number(l.getAttribute("aria-posinset"))).toBeGreaterThan(0);
      expect(Number(l.getAttribute("aria-setsize"))).toBe(ordenados().length);
    }
  });

  it("setas movem a linha ativa (aria-activedescendant) e Enter a seleciona", () => {
    expect(area().hasAttribute("aria-activedescendant")).toBe(false);
    tecla("ArrowDown"); // primeira seta entra na lista pelo topo
    expect(area().getAttribute("aria-activedescendant")).toBe(`iea-rk-${ordenados()[0]!.id}`);
    tecla("ArrowDown");
    tecla("ArrowDown");
    expect(area().getAttribute("aria-activedescendant")).toBe(`iea-rk-${ordenados()[2]!.id}`);
    tecla("ArrowUp");
    expect(area().getAttribute("aria-activedescendant")).toBe(`iea-rk-${ordenados()[1]!.id}`);
    tecla("Enter");
    expect(aoSelecionar).toHaveBeenCalledExactlyOnceWith(ordenados()[1]!.id);
  });

  it("Espaço também seleciona; Home e End vão às pontas e a linha ativa sempre existe no DOM", () => {
    const vias = ordenados();
    tecla("End");
    expect(area().getAttribute("aria-activedescendant")).toBe(`iea-rk-${vias.at(-1)!.id}`);
    expect(document.getElementById(area().getAttribute("aria-activedescendant")!)).not.toBeNull();
    tecla(" ");
    expect(aoSelecionar).toHaveBeenLastCalledWith(vias.at(-1)!.id);
    tecla("Home");
    expect(area().getAttribute("aria-activedescendant")).toBe(`iea-rk-${vias[0]!.id}`);
    expect(area().scrollTop).toBe(0);
  });

  it("PageDown avança várias linhas e a ativa continua no DOM; teclas alheias não são engolidas", () => {
    tecla("PageDown");
    const id = area().getAttribute("aria-activedescendant")!;
    const pos = ordenados().findIndex((s) => `iea-rk-${s.id}` === id);
    expect(pos).toBeGreaterThan(1);
    expect(document.getElementById(id)).not.toBeNull();
    const ev = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
    area().dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(false);
  });

  it("descer com a seta por toda a janela rola a área e mantém a ativa montada", () => {
    for (let i = 0; i < 40; i++) tecla("ArrowDown");
    expect(area().scrollTop).toBeGreaterThan(0);
    const id = area().getAttribute("aria-activedescendant")!;
    expect(ordenados().findIndex((s) => `iea-rk-${s.id}` === id)).toBe(39);
    expect(document.getElementById(id)).not.toBeNull();
    expect(linhas().length).toBeLessThanOrEqual(MAX_LINHAS);
  });
});

describe("pesos (FR-024 continua valendo com a lista)", () => {
  it("mudar os pesos reordena a lista sem levar o usuário ao topo", () => {
    rolar(20 * ALTURA_LINHA_PX);
    const topoAntes = area().scrollTop;
    const antes = ordenados().map((s) => s.id).join();
    atualizar({ pesos: PERFIS["Foco em produção"] });
    expect(ordenados().map((s) => s.id).join()).not.toBe(antes);
    expect(area().scrollTop).toBe(topoAntes);
    const l = linhas()[0]!;
    expect(l.dataset["id"]).toBe(ordenados()[ehPosinset(l) - 1]!.id);
    expect(l.textContent).toContain(`Score ${ordenados()[ehPosinset(l) - 1]!.score}`);
  });
});

describe("chip de vintage (C-2)", () => {
  it("a lista exibe valor de produção, então carrega o chip de vintage", () => {
    expect(raiz.querySelector("iea-vintage-chip")).not.toBeNull();
  });
});

describe("as três zonas: filtros à esquerda, resumo à direita, lista embaixo", () => {
  let resultados: HTMLElement;
  let tabela: HTMLElement;
  beforeEach(() => {
    resultados = document.createElement("div");
    tabela = document.createElement("div");
    document.body.append(resultados, tabela);
    montarRankingPanel(raiz, { aoSelecionar, zonas: { resultados, tabela } });
  });

  it("à esquerda os filtros; à direita o contador e os trechos por classe; embaixo a lista", () => {
    expect(raiz.querySelector('[data-filtro="termo"]')).not.toBeNull();
    expect(raiz.querySelector(".iea-ranking__area")).toBeNull();
    expect(resultados.querySelector(".iea-ranking__contador")).not.toBeNull();
    expect(tabela.querySelector('.iea-ranking__area[role="listbox"]')).not.toBeNull();
  });

  it("os cartões por classe contam a lista filtrada, com a classe escrita (C-9)", () => {
    atualizar({ filtros: { municipios: ["Tanabi"] } });
    const c = contagemPorClasse(segmentosVisiveis());
    for (const k of ["Crítica", "Alta", "Média", "Baixa"] as const) {
      const cartao = resultados.querySelector(`[data-classe="${k}"]`)!;
      expect(cartao.textContent).toContain(k);
      expect(cartao.textContent).toContain(c[k].toLocaleString("pt-BR"));
    }
  });

  it("embaixo as linhas são de uma linha só, mais baixas, e o trilho acompanha essa altura", () => {
    const vias = segmentosVisiveis().length;
    const area = tabela.querySelector<HTMLElement>(".iea-ranking__area")!;
    expect(area.querySelector<HTMLElement>(".iea-ranking__trilho")!.style.height).toBe(`${vias * ALTURA_LINHA_ZONA_PX}px`);
    expect(tabela.querySelector<HTMLElement>(".iea-linha")!.style.height).toBe(`${ALTURA_LINHA_ZONA_PX}px`);
    expect(area.style.maxHeight).toBe(""); // a zona dá a altura; o teto fixo é do painel único
  });

  it("um cabeçalho diz o que cada coluna da linha traz", () => {
    expect(tabela.querySelector(".iea-ranking__cabecalho")!.textContent).toMatch(/Trecho/);
  });

  it("a ordem vem da nota da calibração, e o resumo leva até ela", () => {
    resultados.querySelector<HTMLButtonElement>('[data-acao="calibracao"]')!.click();
    expect(store.pagina).toBe("pesos");
  });
});

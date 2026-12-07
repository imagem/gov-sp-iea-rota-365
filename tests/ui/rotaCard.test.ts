import { readFileSync } from "node:fs";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { SEED_PADRAO } from "../../src/config/app.config";
import { gerarCenario } from "../../src/data/scenario";
import type { NoGrafo, SegmentoRota, Upa } from "../../src/domain/types";
import { tomarPedido } from "../../src/state/interdicaoPedido";
import { segmentosPontuados } from "../../src/state/selectors";
import { atualizar, definirCenario, reiniciarStore, store } from "../../src/state/store";
import { ordenarContribuicoes } from "../../src/ui/common/BarrasContribuicao";
import { definirVintageChip } from "../../src/ui/common/VintageChip";
import { montarRotaCard, resolverVia, vincularRotaCard } from "../../src/ui/panels/RotaCard";
import type MapView from "@arcgis/core/views/MapView.js";

let segmentos: SegmentoRota[];
let upas: Upa[];
let nos: NoGrafo[];
let copiaId: string;
let principalId: string;
beforeAll(() => {
  const c = gerarCenario(SEED_PADRAO);
  upas = c.upas;
  nos = c.nos;
  const melhor = [...c.segmentos].sort((a, b) => b.producaoValorRS - a.producaoValorRS)[0]!;
  principalId = melhor.id;
  copiaId = "SEG-COPIA";
  // Cópia paralela perdedora: mesmo par de nós, fatores zerados (como o grafo produz).
  const copia: SegmentoRota = { ...melhor, id: copiaId, nUpas: 0, producaoValorRS: 0, fracSemAlternativa: 0, nUpasServico: 0, upasAtendidas: [] };
  segmentos = [...c.segmentos, copia];
});

const VP = { w: 1280, h: 800 };
const ESCALA = 40000; // px por grau: um trecho de ~300 m fica com dezenas de px
/** Vista falsa: projeta lon/lat linearmente, com o canto superior esquerdo do trecho em `ancora` (o que se testa é a lógica do cartão, não o SDK). */
function vistaFalsa(seg: { paths: [number, number][][] }, ancora: { x: number; y: number }) {
  const pts = seg.paths.flat();
  const minLon = Math.min(...pts.map((p) => p[0]));
  const maxLat = Math.max(...pts.map((p) => p[1]));
  const maxLon = Math.max(...pts.map((p) => p[0]));
  const minLat = Math.min(...pts.map((p) => p[1]));
  const view = {
    width: VP.w,
    height: VP.h,
    extent: { tipo: "falso" },
    toScreen: (p: { longitude: number; latitude: number }) => ({ x: ancora.x + (p.longitude - minLon) * ESCALA, y: ancora.y + (maxLat - p.latitude) * ESCALA }),
  };
  const rect = { left: ancora.x, top: ancora.y, right: ancora.x + (maxLon - minLon) * ESCALA, bottom: ancora.y + (maxLat - minLat) * ESCALA };
  return { view: view as unknown as MapView, rect };
}
let raiz: HTMLElement;
let cartao: ReturnType<typeof montarRotaCard>;
let alvoRect = { left: 0, top: 0, right: 0, bottom: 0 };
/** Faz o que a ligação com a store faz: resolve a via (cópia vira principal) e mostra. */
function montar(id: string, opcoes: Parameters<typeof montarRotaCard>[2] = {}, ancora: { x: number; y: number } = { x: 400, y: 300 }): void {
  const via = resolverVia(id);
  if (via === null) throw new Error(`via ${id} não resolvida`);
  raiz.replaceChildren();
  const v = vistaFalsa(via.principal, ancora);
  alvoRect = v.rect;
  cartao = montarRotaCard(v.view, raiz, opcoes);
  cartao.mostrar(via.principal, via.solicitado);
}
beforeEach(() => {
  localStorage.clear();
  reiniciarStore();
  definirCenario(segmentos);
  definirVintageChip();
  document.body.innerHTML = "";
  raiz = document.createElement("div");
  document.body.append(raiz);
});

const topo = () => [...segmentosPontuados()].filter((s) => s.id !== copiaId).sort((a, b) => b.score - a.score)[0]!;
const texto = () => raiz.textContent ?? "";
const linhas = () => [...raiz.querySelectorAll<HTMLTableRowElement>("table.iea-decomposicao tbody tr")];
const celulas = (tr: HTMLTableRowElement) => [...tr.children].map((c) => c.textContent ?? "");

describe("decomposição (FR-031)", () => {
  it("tem seis linhas com bruto, normalizado, peso e pontos, e a soma confere com o score exibido", () => {
    const s = topo();
    montar(s.id, { upas });
    const ls = linhas();
    expect(ls.length).toBe(6);
    for (const tr of ls) expect(celulas(tr).length).toBe(5);
    const pontos = ls.map((tr) => Number(celulas(tr)[4]));
    expect(pontos).toEqual(s.contribuicoes.map((c) => c.pontos));
    const soma = pontos.reduce((a, b) => a + b, 0);
    expect(soma).toBe(s.score);
    expect(raiz.querySelector(".iea-decomposicao tfoot")!.textContent).toContain(String(s.score));
    expect(raiz.querySelector("[data-score]")!.textContent).toBe(String(s.score));
  });

  it("a soma confere para 120 segmentos (o que está na tela é o que o motor entrega)", () => {
    for (const s of segmentosPontuados().filter((x) => x.id !== copiaId).slice(0, 120)) {
      montar(s.id, { upas });
      const soma = linhas().reduce((a, tr) => a + Number(celulas(tr)[4]), 0);
      expect(soma).toBe(s.score);
    }
  });
});

describe("barras (FR-032)", () => {
  it("ordenam do maior para o menor contribuição, de forma estável", () => {
    const o = ordenarContribuicoes([
      { id: "F1", bruto: 0, norm: 0, peso: 1, pontos: 5 },
      { id: "F2", bruto: 0, norm: 0, peso: 1, pontos: 20 },
      { id: "F3", bruto: 0, norm: 0, peso: 1, pontos: 5 },
      { id: "F4", bruto: 0, norm: 0, peso: 1, pontos: 0 },
    ]);
    expect(o.map((c) => c.id)).toEqual(["F2", "F1", "F3", "F4"]);
  });

  it("largura proporcional à contribuição, rótulo em texto e ordem decrescente na tela", () => {
    const s = topo();
    montar(s.id, { upas });
    const barras = [...raiz.querySelectorAll<HTMLElement>(".iea-barras li")];
    expect(barras.length).toBe(6);
    const pts = barras.map((b) => Number(b.dataset.pontos));
    expect([...pts].sort((a, b) => b - a)).toEqual(pts);
    for (const b of barras) {
      expect(b.textContent).toMatch(/\d+ pts?/);
      const larg = parseFloat(b.querySelector<HTMLElement>(".iea-barra__preench")!.style.width);
      expect(larg).toBeCloseTo((Number(b.dataset.pontos) / s.score) * 100, 5);
    }
  });
});

describe("ficha territorial (FR-033) e frase (FR-034)", () => {
  it("mostra município, km, superfície, declividade, UPAs, valor e tempo, sem undefined/NaN/null", () => {
    const s = topo();
    montar(s.id, { upas });
    const t = texto();
    expect(t).toContain(s.municipios.join(", "));
    expect(t).toContain(s.classeSuperficie);
    expect(t).toMatch(/km/);
    expect(t).not.toMatch(/undefined|NaN|null|Infinity/);
    expect(raiz.querySelector(".iea-sintese")!.textContent).toMatch(/^Prioridade /);
  });

  it("segmento sem UPA atendida: campos ausentes viram '—'", () => {
    const vazio = segmentosPontuados().find((s) => s.nUpas === 0 && s.id !== copiaId);
    expect(vazio).toBeDefined(); // sem isto o teste viraria vazio se a seed mudasse
    montar(vazio!.id, { upas });
    expect(raiz.querySelector('[data-campo="tempo"]')!.textContent).toBe("—");
    expect(texto()).not.toMatch(/undefined|NaN|null|Infinity/);
    expect(raiz.querySelector(".iea-sintese")!.textContent).toContain("nenhuma UPA depende");
  });

  it("id desconhecido não quebra: o cartão fica escondido, sem undefined", () => {
    const v = vistaFalsa(segmentos[0]!, { x: 400, y: 300 });
    cartao = montarRotaCard(v.view, raiz, { upas });
    const desligar = vincularRotaCard(cartao);
    atualizar({ selecionado: "SEG-INEXISTENTE" });
    expect(raiz.querySelector<HTMLElement>(".iea-rota-cartao")!.hidden).toBe(true);
    expect(texto()).not.toMatch(/undefined|NaN|null/);
    desligar();
  });

});

describe("vintage (FR-036)", () => {
  it("a ficha, que mostra valor de produção, carrega o chip de vintage reaproveitado", () => {
    montar(topo().id, { upas });
    const chip = raiz.querySelector("iea-vintage-chip")!;
    expect(chip.textContent).toMatch(/^LUPA 2016\/17 · \d+ anos? de defasagem$/);
  });
});

describe("UPAs atendidas (FR-035)", () => {
  it("lista paginada, com contagem anunciada e seleção que destaca no mapa", () => {
    const s = topo();
    const aoDestacarUpa = vi.fn();
    montar(s.id, { upas, aoDestacarUpa });
    const itens = () => [...raiz.querySelectorAll<HTMLButtonElement>(".iea-upas button[data-upa]")];
    expect(itens().length).toBe(Math.min(10, s.upasAtendidas.length));
    const status = raiz.querySelector<HTMLElement>(".iea-upas__status")!;
    expect(status.getAttribute("aria-live")).toBe("polite");
    expect(status.textContent).toContain(String(s.upasAtendidas.length));
    itens()[0]!.click();
    expect(aoDestacarUpa).toHaveBeenCalledWith(itens()[0]!.dataset.upa);
    expect(itens()[0]!.getAttribute("aria-pressed")).toBe("true");
    expect(s.upasAtendidas.length).toBeGreaterThan(10);
    const antes = itens().map((b) => b.dataset.upa);
    raiz.querySelector<HTMLButtonElement>('button[data-pagina="proxima"]')!.click();
    expect(itens().map((b) => b.dataset.upa)).not.toEqual(antes);
    expect(status.textContent).toMatch(/Página 2 de/);
  });

  it("toneladas nunca são somadas entre cadeias: a ficha não exibe 't/ano' agregado", () => {
    montar(topo().id, { upas });
    expect(texto()).not.toMatch(/mil t\/ano/);
  });
});

describe("cópia paralela", () => {
  it("resolve para a via principal, com os mesmos números, e avisa", () => {
    const via = resolverVia(copiaId)!;
    expect(via.ehCopia).toBe(true);
    expect(via.principal.id).toBe(principalId);
    montar(copiaId, { upas });
    expect(raiz.querySelector("[data-id-via]")!.getAttribute("data-id-via")).toBe(principalId);
    expect(raiz.querySelector(".iea-copia-aviso")!.textContent).toContain(principalId);
    const s = segmentosPontuados().find((x) => x.id === principalId)!;
    const soma = linhas().reduce((a, tr) => a + Number(celulas(tr)[4]), 0);
    expect(soma).toBe(s.score);
    expect(raiz.querySelector("[data-score]")!.textContent).toBe(String(s.score));
  });

  it("uma via normal não mostra o aviso de cópia", () => {
    montar(topo().id, { upas });
    expect(raiz.querySelector(".iea-copia-aviso")).toBeNull();
  });
});

describe("ações (FR-037)", () => {
  it("Ver no mapa chama o mapa com a via; sem ligação fica desabilitado", () => {
    const aoVerNoMapa = vi.fn();
    const s = topo();
    montar(s.id, { upas, aoVerNoMapa });
    raiz.querySelector<HTMLButtonElement>('button[data-acao="mapa"]')!.click();
    expect(aoVerNoMapa).toHaveBeenCalledWith(s.id);
    montar(s.id, { upas });
    expect(raiz.querySelector<HTMLButtonElement>('button[data-acao="mapa"]')!.disabled).toBe(true);
  });

  it("Copiar resumo escreve frase, números, selo e vintage na área de transferência e anuncia", async () => {
    const escrever = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText: escrever } });
    const s = topo();
    montar(s.id, { upas });
    raiz.querySelector<HTMLButtonElement>('button[data-acao="copiar"]')!.click();
    await Promise.resolve();
    await Promise.resolve();
    const copiado = escrever.mock.calls[0]![0] as string;
    expect(copiado).toContain(s.id);
    expect(copiado).toContain(String(s.score));
    expect(copiado).toContain("Dados simulados");
    expect(copiado).toMatch(/LUPA 2016\/17/);
    expect(copiado).not.toMatch(/undefined|NaN|null/);
    expect(raiz.querySelector('[role="status"]')!.textContent).toContain("copiado");
    vi.unstubAllGlobals();
  });

  it("Copiar resumo sem área de transferência: avisa com texto, sem lançar", async () => {
    vi.stubGlobal("navigator", {});
    montar(topo().id, { upas });
    raiz.querySelector<HTMLButtonElement>('button[data-acao="copiar"]')!.click();
    expect(raiz.querySelector('[role="status"]')!.textContent).toContain("Não foi possível copiar");
    vi.unstubAllGlobals();
  });

  it("Adicionar ao plano grava na store (a via principal) e não duplica", () => {
    montar(copiaId, { upas });
    const b = () => raiz.querySelector<HTMLButtonElement>('button[data-acao="plano"]')!;
    b().click();
    expect(store.plano).toEqual([principalId]);
    expect(b().disabled).toBe(true);
    expect(b().textContent).toContain("No plano");
    atualizar({ plano: [principalId] });
    montar(principalId, { upas });
    expect(b().disabled).toBe(true);
  });
});

describe("contrato do '—': ausente vira '—', zero real vira '0'", () => {
  it("segmento sintético com NaN e vazios mostra '—' célula a célula, e zero real não vira '—'", () => {
    const base = segmentos[0]!;
    const sintetico: SegmentoRota = {
      ...base,
      id: "SEG-SINT",
      noA: "NX",
      noB: "NY",
      nUpas: 0,
      producaoValorRS: 0,
      fracSemAlternativa: 0,
      nUpasServico: 0,
      upasAtendidas: [],
      extensaoKm: Number.NaN,
      declividadeMediaPct: 0,
      municipios: [],
    };
    definirCenario([...segmentos, sintetico]);
    montar("SEG-SINT", { upas });
    const campo = (k: string) => raiz.querySelector(`[data-campo="${k}"]`)!.textContent;
    expect(campo("municipios")).toBe("—");
    expect(campo("extensao")).toBe("—");
    expect(campo("tempo")).toBe("—");
    // zeros reais: não são ausência
    expect(campo("upas")).toBe("0");
    expect(campo("declividade")).toBe("0,0%");
    expect(campo("valor")).toBe("R$ 0/ano");
    expect(texto()).not.toMatch(/undefined|NaN|null|Infinity/);
    expect(raiz.querySelector(".iea-sintese")!.textContent).toContain("nenhuma UPA depende");
  });

  it("nUpas ausente: a frase não afirma 'nenhuma UPA' (a tabela mostra '—')", () => {
    const base = segmentos[0]!;
    definirCenario([...segmentos, { ...base, id: "SEG-NAN", noA: "NX", noB: "NZ", nUpas: Number.NaN, upasAtendidas: [] }]);
    montar("SEG-NAN", { upas });
    expect(raiz.querySelector('[data-campo="upas"]')!.textContent).toBe("—");
    expect(raiz.querySelector(".iea-sintese")!.textContent).not.toContain("nenhuma UPA");
    expect(raiz.querySelector(".iea-sintese")!.textContent).toContain("indisponível");
  });
});


const comOrigem = (origem: "observada" | "inferida", classe?: string) =>
  segmentosPontuados().find((s) => s.id !== copiaId && s.origemSuperficie === origem && (classe === undefined || s.classeSuperficie === classe))!;
const campoSup = () => raiz.querySelector('[data-campo="superficie"]')!;

describe("revestimento: observado ou inferido (C-13)", () => {
  it("o cartão declara a origem: inferido diz que foi inferido, observado não diz", () => {
    const inferido = comOrigem("inferida");
    const observado = comOrigem("observada");
    expect(inferido).toBeDefined();
    expect(observado).toBeDefined();
    montar(inferido.id, { upas });
    expect(texto()).toMatch(/inferid/i);
    expect(campoSup().getAttribute("data-origem")).toBe("inferida");
    montar(observado.id, { upas });
    expect(texto()).not.toMatch(/inferid/i);
    expect(campoSup().textContent).toContain("registrado no OpenStreetMap");
    expect(campoSup().getAttribute("data-origem")).toBe("observada");
  });

  it("Cascalho inferido nunca aparece como medição: traz a origem e o que significa", () => {
    montar(comOrigem("inferida", "Cascalho").id, { upas });
    const t = campoSup().textContent!;
    expect(t).toContain("Cascalho");
    expect(t).toMatch(/inferido/);
    expect(t).toMatch(/unclassified/);
    expect(t).toMatch(/não medido em campo/);
  });

  it("trecho que a base não conhece: não afirma observado nem inferido", () => {
    const { origemSuperficie: _tira, ...base } = segmentos[0]!;
    definirCenario([...segmentos, { ...base, id: "SEG-SEM-ORIGEM", noA: "NX", noB: "NW" }]);
    montar("SEG-SEM-ORIGEM", { upas });
    const t = campoSup().textContent!;
    expect(t).toContain("origem não informada");
    expect(t).not.toMatch(/inferid|observad|registrad/i);
  });

  it("o resumo copiado leva a mesma declaração", () => {
    const escrever = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText: escrever } });
    montar(comOrigem("inferida").id, { upas });
    raiz.querySelector<HTMLButtonElement>('button[data-acao="copiar"]')!.click();
    expect(escrever.mock.calls[0]![0]).toMatch(/Revestimento: .*inferido/);
    vi.unstubAllGlobals();
  });
});

describe("decomposição a um clique (C-4)", () => {
  it("as barras estão à vista; a tabela fator a fator aparece com UM clique e soma o score", () => {
    const s = topo();
    montar(s.id, { upas });
    const tabela = raiz.querySelector<HTMLElement>("#iea-rota-decomposicao")!;
    const botao = raiz.querySelector<HTMLButtonElement>('button[data-alternar="decomposicao"]')!;
    expect(raiz.querySelectorAll(".iea-barras li").length).toBe(6);
    expect(tabela.hidden).toBe(true);
    expect(botao.getAttribute("aria-expanded")).toBe("false");
    botao.click();
    expect(tabela.hidden).toBe(false);
    expect(botao.getAttribute("aria-expanded")).toBe("true");
    expect(botao.getAttribute("aria-controls")).toBe(tabela.id);
    expect(linhas().reduce((a, tr) => a + Number(celulas(tr)[4]), 0)).toBe(s.score);
    botao.click();
    expect(tabela.hidden).toBe(true);
  });

  it("o estado aberto sobrevive a recalcular (mexer nos pesos não fecha o que a pessoa abriu)", () => {
    const s = topo();
    montar(s.id, { upas });
    raiz.querySelector<HTMLButtonElement>('button[data-alternar="decomposicao"]')!.click();
    cartao.mostrar(segmentosPontuados().find((x) => x.id === s.id)!);
    expect(raiz.querySelector<HTMLElement>("#iea-rota-decomposicao")!.hidden).toBe(false);
  });
});

const cartaoEl = () => raiz.querySelector<HTMLElement>(".iea-rota-cartao")!;
const sentinela = () => {
  const b = document.createElement("button");
  b.textContent = "antes";
  document.body.append(b);
  b.focus();
  expect(document.activeElement).toBe(b); // a sentinela de fato tem o foco: sem isto os testes abaixo seriam vazios
  return b;
};

describe("teclado e foco (C-9)", () => {
  it("uma seleção nova leva o foco ao título; Escape fecha, limpa a seleção e devolve o foco a quem o tinha", () => {
    const antes = sentinela();
    atualizar({ selecionado: topo().id });
    montar(topo().id, { upas });
    expect(document.activeElement).toBe(raiz.querySelector("#iea-rota-titulo"));
    expect(cartaoEl().hidden).toBe(false);
    (document.activeElement as HTMLElement).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(cartaoEl().hidden).toBe(true);
    expect(store.selecionado).toBeNull();
    expect(document.activeElement).toBe(antes);
  });

  it("o botão Fechar faz o mesmo, e tem nome acessível", () => {
    const antes = sentinela();
    atualizar({ selecionado: topo().id });
    montar(topo().id, { upas });
    const fechar = raiz.querySelector<HTMLButtonElement>('button[data-acao="fechar"]')!;
    expect(fechar.getAttribute("aria-label")).toBe("Fechar ficha da rota");
    fechar.click();
    expect(cartaoEl().hidden).toBe(true);
    expect(store.selecionado).toBeNull();
    expect(document.activeElement).toBe(antes);
  });

  it("mostrar a MESMA via de novo (recálculo) não rouba o foco de quem está em outro lugar", () => {
    const s = topo();
    montar(s.id, { upas });
    const outro = sentinela();
    cartao.mostrar(segmentosPontuados().find((x) => x.id === s.id)!);
    expect(document.activeElement).toBe(outro);
  });

  it("repintar com o foco DENTRO do cartão devolve o foco ao mesmo controle", () => {
    const s = topo();
    montar(s.id, { upas });
    const botao = raiz.querySelector<HTMLButtonElement>('button[data-alternar="decomposicao"]')!;
    botao.focus();
    expect(document.activeElement).toBe(botao);
    cartao.mostrar(segmentosPontuados().find((x) => x.id === s.id)!);
    expect(document.activeElement).toBe(raiz.querySelector('button[data-alternar="decomposicao"]'));
    expect(document.activeElement).not.toBe(botao); // o nó foi trocado: o foco foi realmente devolvido, não sobrou por acaso
  });
});

describe("dicas não vazam nós para o body", () => {
  it("re-renderizar descarta a dica anterior; esconder descarta todas", () => {
    const s = topo();
    montar(s.id, { upas });
    expect(document.querySelectorAll(".iea-dica").length).toBe(1);
    for (let i = 0; i < 5; i++) cartao.mostrar(segmentosPontuados().find((x) => x.id === s.id)!);
    expect(document.querySelectorAll(".iea-dica").length).toBe(1);
    cartao.esconder();
    expect(document.querySelectorAll(".iea-dica").length).toBe(0);
  });
});

/*
 * DOCA FIXA (2026-11-10). O cartão não persegue mais o trecho: quem o posiciona é `.iea-rota-cartao` em
 * app.css (top/right fixos), e o script não escreve `left`/`top` nenhum. Os dois testes que havia aqui
 * mediam exatamente o comportamento retirado — "fica ao lado do trecho" e "segue o trecho" —, e por isso
 * foram SUBSTITUÍDOS, não consertados: o que eles exigiam virou o defeito relatado (a ficha abrindo sobre
 * o polígono que acabou de ser clicado, em lugar diferente a cada clique).
 *
 * A matemática da âncora segue coberta, e intacta, em `tests/map/ancora.test.ts`.
 */
describe("posição do cartão sobre o mapa", () => {
  it("não escreve posição no estilo: quem ancora a doca é o CSS", () => {
    for (const ancora of [{ x: 600, y: 300 }, { x: 5, y: 5 }, { x: 1180, y: 700 }]) {
      montar(topo().id, { upas }, ancora);
      expect(cartaoEl().style.left, "o cartão voltou a calcular left").toBe("");
      expect(cartaoEl().style.top, "o cartão voltou a calcular top").toBe("");
    }
  });

  it("a doca é a MESMA para qualquer trecho: a ficha está onde o olho já a procura", () => {
    montar(topo().id, { upas }, { x: 300, y: 200 });
    const a = cartaoEl().getAttribute("style");
    montar(topo().id, { upas }, { x: 700, y: 400 });
    expect(cartaoEl().getAttribute("style")).toBe(a);
  });

  it("o CSS fixa a doca no alto à direita do mapa", () => {
    const css = readFileSync("src/styles/app.css", "utf8");
    const regra = /\.iea-rota-cartao\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(regra).toMatch(/position\s*:\s*absolute/);
    expect(regra).toMatch(/right\s*:/);
    expect(regra).toMatch(/top\s*:/);
    expect(regra, "a doca é ancorada pelo canto superior direito, não pela esquerda").not.toMatch(/\bleft\s*:/);
  });

  it("com as zonas abertas, a doca sai da frente dos resultados e ancora logo acima da tabela", () => {
    // Revisão final (2026-11-22): a ficha abria sobre a zona da direita (x de 1048 a 1428, medido a 1440 px).
    const css = readFileSync("src/styles/app.css", "utf8");
    const regra = /\.iea-rota-cartao\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(regra).toMatch(/right\s*:\s*calc\(var\(--espaco-3\)\s*\+\s*var\(--ocupa-dir\)\)/);
    const comTabela = /\.iea-mapa\[data-zona-baixo\]\s*\.iea-rota-cartao\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(comTabela).toMatch(/top\s*:\s*auto/);
    // Acima da tabela E da faixa de controles da base (botões de 40 px), onde moram a escala, as coordenadas e o assistente.
    expect(comTabela).toMatch(/bottom\s*:\s*calc\(var\(--espaco-3\)\s*\*\s*2\s*\+\s*var\(--ocupa-baixo\)\s*\+\s*40px\)/);
  });
});

describe("ligação com a store", () => {
  it("seleção abre o cartão na via (cópia vira principal, com aviso); limpar a seleção o esconde", () => {
    const v = vistaFalsa(segmentos.find((x) => x.id === principalId)!, { x: 400, y: 300 });
    cartao = montarRotaCard(v.view, raiz, { upas });
    const desligar = vincularRotaCard(cartao);
    expect(cartaoEl().hidden).toBe(true);
    atualizar({ selecionado: copiaId });
    expect(cartaoEl().hidden).toBe(false);
    expect(raiz.querySelector("[data-id-via]")!.getAttribute("data-id-via")).toBe(principalId);
    expect(raiz.querySelector(".iea-copia-aviso")!.textContent).toContain(copiaId);
    atualizar({ selecionado: null });
    expect(cartaoEl().hidden).toBe(true);
    desligar();
  });

  it("mudar os pesos repinta o cartão com o score novo", () => {
    const s = topo();
    const v = vistaFalsa(s, { x: 400, y: 300 });
    cartao = montarRotaCard(v.view, raiz, { upas });
    const desligar = vincularRotaCard(cartao);
    atualizar({ selecionado: s.id });
    const antes = raiz.querySelector("[data-score]")!.textContent;
    atualizar({ pesos: { ...store.pesos, F1: store.pesos.F1 === 0 ? 5 : 0 } });
    const novo = segmentosPontuados().find((x) => x.id === s.id)!.score;
    expect(raiz.querySelector("[data-score]")!.textContent).toBe(String(novo));
    expect(String(novo)).not.toBe(antes);
    desligar();
  });
});

// --- Task 7: o cartão contra a área útil da grade da Task 4 -------------------------------------------------------
//
// jsdom não calcula layout: sem retângulo nenhum a área útil cairia no caminho degradado (só a reserva do selo) e
// qualquer comparação aqui seria entre zeros. Por isso o host e o cromo recebem retângulos MEDIDOS no preview de
// produção (1440x900), e cada caso afirma antes que as medidas têm tamanho.
function comRect(elemento: HTMLElement, r: { left: number; top: number; right: number; bottom: number }): void {
  const rect = { ...r, x: r.left, y: r.top, width: r.right - r.left, height: r.bottom - r.top, toJSON: () => r } as DOMRect;
  elemento.getBoundingClientRect = () => rect;
  Object.defineProperty(elemento, "clientWidth", { configurable: true, value: rect.width });
  Object.defineProperty(elemento, "clientHeight", { configurable: true, value: rect.height });
}
/** Área do mapa com a faixa na altura padrão e com ela recolhida, as duas lidas na tela (1440x900). */
const AREA_FAIXA_ABERTA = { left: 52, top: 97, right: 1440, bottom: 537 };
const AREA_FAIXA_RECOLHIDA = { left: 52, top: 97, right: 1440, bottom: 815 };

class ObservadorFalso {
  static instancias: ObservadorFalso[] = [];
  alvos: Element[] = [];
  desconectado = false;
  constructor(readonly callback: ResizeObserverCallback) {
    ObservadorFalso.instancias.push(this);
  }
  observe(alvo: Element): void {
    this.alvos.push(alvo);
  }
  unobserve(): void {}
  disconnect(): void {
    this.desconectado = true;
  }
}

// Com a doca fixa (2026-11-10) o cartão não tem mais `left`/`top` calculados: a única medida que o script
// ainda faz é a ALTURA disponível, e é ela que estes testes guardam. O que some de cada caso é a asserção de
// posição, não a de reserva — o cartão continua obrigado a não passar por cima do cromo que invade o mapa.
describe("área útil: a trilha, a faixa e o cartão (Task 7)", () => {
  const lido = () => ({ maxH: parseFloat(cartaoEl().style.maxHeight) });

  it("faixa que INVADE o mapa é reservada, e o cartão fica inteiro acima dela", () => {
    // A faixa de hoje é linha da grade e não invade (ver o caso seguinte). Esta é a alternativa recusada em D-024,
    // e é o que falha se o cartão deixar de olhar para `.iea-faixa`: 13 (o cartão) perde para 20 (a faixa), então o
    // que o mantém à vista é a GEOMETRIA, como no popover da Task 6 — não o empilhamento.
    const faixa = document.createElement("section");
    faixa.className = "iea-faixa";
    document.body.append(faixa);
    comRect(faixa, { left: 0, top: 400, right: 1440, bottom: 856 });
    comRect(raiz, AREA_FAIXA_ABERTA);
    montar(topo().id, { upas }, { x: 600, y: 300 });
    const p = lido();
    // A faixa come 137 px da base do host (537 − 400); sobram 440 − 137 − 2 × 12 de margem.
    expect(p.maxH).toBe(440 - 137 - 24);
    expect(p.maxH).toBeGreaterThan(100); // a medida não é degenerada
  });

  it("a zona de tabela embaixo é reservada na base: a ficha não desce por cima dela", () => {
    const zona = document.createElement("section");
    zona.className = "iea-zona iea-zona--baixo";
    document.body.append(zona);
    comRect(zona, { left: 416, top: 337, right: 1428, bottom: 525 }); // invade 200 px da base da área
    comRect(raiz, AREA_FAIXA_ABERTA);
    montar(topo().id, { upas }, { x: 600, y: 300 });
    expect(lido().maxH).toBe(440 - 200 - 24);
  });

  it("a faixa de controles da base (escala, coordenadas) é reservada: a ficha não a cobre", () => {
    // Revisão final: ancorada logo acima da tabela, a ficha cobria a leitura de coordenadas e o botão do assistente.
    const base = document.createElement("div");
    base.className = "iea-mapa-controles iea-mapa-controles--base";
    document.body.append(base);
    comRect(base, { left: 416, top: 445, right: 720, bottom: 485 }); // 92 px a partir da base da área
    comRect(raiz, AREA_FAIXA_ABERTA);
    montar(topo().id, { upas }, { x: 600, y: 300 });
    expect(lido().maxH).toBe(440 - 92 - 24);
  });

  it("a grade de verdade não invade: com a trilha e a faixa nas suas linhas, o cartão usa o mapa inteiro", () => {
    const trilha = document.createElement("nav");
    trilha.className = "iea-trilha";
    document.body.append(trilha);
    comRect(trilha, { left: 0, top: 97, right: 52, bottom: 537 });
    const faixa = document.createElement("section");
    faixa.className = "iea-faixa";
    document.body.append(faixa);
    comRect(faixa, { left: 0, top: 537, right: 1440, bottom: 856 });
    comRect(raiz, AREA_FAIXA_ABERTA);
    montar(topo().id, { upas }, { x: 600, y: 300 });
    const p = lido();
    // 440 de área, 64 do piso mínimo da base, 2 x 12 de margem: nada mais é descontado porque nada mais invade.
    expect(p.maxH).toBe(440 - 64 - 24);
  });

  it("a área útil mudando SEM o mapa se mexer recoloca o cartão aberto (faixa recolhida, expandida ou arrastada)", () => {
    const anterior = globalThis.ResizeObserver;
    ObservadorFalso.instancias = [];
    globalThis.ResizeObserver = ObservadorFalso as unknown as typeof ResizeObserver;
    try {
      comRect(raiz, AREA_FAIXA_ABERTA);
      montar(topo().id, { upas }, { x: 600, y: 300 });
      const antes = lido();
      // A dobradiça: quem é observado é o HOST do cartão (a célula do mapa), não o cartão nem a janela.
      expect(ObservadorFalso.instancias).toHaveLength(1);
      expect(ObservadorFalso.instancias[0]!.alvos).toEqual([raiz]);
      // A faixa recolhe: só a altura do host muda. A vista falsa não muda de extensão, então o `watch` do SDK
      // não dispara — se o cartão só tivesse aquele canal, ficaria onde estava.
      comRect(raiz, AREA_FAIXA_RECOLHIDA);
      ObservadorFalso.instancias[0]!.callback([], ObservadorFalso.instancias[0] as unknown as ResizeObserver);
      const depois = lido();
      expect(AREA_FAIXA_RECOLHIDA.bottom - AREA_FAIXA_ABERTA.bottom).toBe(278); // a mudança é grande, não ruído
      expect(depois.maxH - antes.maxH).toBe(278);
    } finally {
      globalThis.ResizeObserver = anterior;
    }
  });

  it("fechar solta o observador da área, e reabrir põe outro de volta no host", () => {
    const anterior = globalThis.ResizeObserver;
    ObservadorFalso.instancias = [];
    globalThis.ResizeObserver = ObservadorFalso as unknown as typeof ResizeObserver;
    try {
      comRect(raiz, AREA_FAIXA_ABERTA);
      montar(topo().id, { upas }, { x: 600, y: 300 });
      cartao.esconder();
      expect(ObservadorFalso.instancias[0]!.desconectado).toBe(true);
      cartao.mostrar(topo());
      expect(ObservadorFalso.instancias).toHaveLength(2);
      expect(ObservadorFalso.instancias[1]!.desconectado).toBe(false);
      expect(ObservadorFalso.instancias[1]!.alvos).toEqual([raiz]);
    } finally {
      globalThis.ResizeObserver = anterior;
    }
  });

  it("faixa arrastada ao limite: o cartão encolhe com o mapa e não passa da área", () => {
    // Medido na tela: com a faixa em 631 px o mapa fica com 128 px, e o piso de altura útil punha 4 px do cartão
    // para fora da área (clipados por `overflow: hidden`, invisíveis, e do mesmo tamanho de um erro de z).
    const area = { left: 52, top: 97, right: 1440, bottom: 225 };
    comRect(raiz, area);
    montar(topo().id, { upas }, { x: 600, y: 60 });
    const p = lido();
    const altura = area.bottom - area.top;
    expect(altura).toBe(128);
    expect(p.maxH).toBeLessThanOrEqual(altura);
  });
});

describe("Simular interdição", () => {
  it("fecha o CORREDOR da via (não o pedaço), abre a página de Interdição e deixa o pedido à espera", () => {
    tomarPedido();
    montar(topo().id, { upas, malha: { segmentos, nos } });
    raiz.querySelector<HTMLButtonElement>('button[data-acao="interdicao"]')!.click();
    expect(store.pagina).toBe("interdicao");
    const pedido = tomarPedido()!;
    expect(pedido.segIds).toContain(topo().id);
    expect(pedido.rotulo).toMatch(/ · \d/);
  });

  it("a cópia paralela pede a interdição da via principal, que é a estrada física", () => {
    tomarPedido();
    montar(copiaId, { upas, malha: { segmentos, nos } });
    raiz.querySelector<HTMLButtonElement>('button[data-acao="interdicao"]')!.click();
    expect(tomarPedido()!.segIds).toContain(principalId);
  });
});

describe("Ver relações (D-061)", () => {
  it("sem a página Relações liberada, o botão não existe", () => {
    montar(topo().id, { upas, malha: { segmentos, nos }, relacoesLiberadas: false });
    expect(raiz.querySelector('button[data-acao="relacoes"]')).toBeNull();
  });

  it("liberada: abre Relações no corredor da via", () => {
    montar(topo().id, { upas, malha: { segmentos, nos }, relacoesLiberadas: true });
    raiz.querySelector<HTMLButtonElement>('button[data-acao="relacoes"]')!.click();
    expect(store.pagina).toBe("relacoes");
    expect(store.consultaRelacoes[0]).toBe("REG");
    expect(store.consultaRelacoes[1]).toMatch(/^COR-/);
    expect(store.consultaRelacoes).toHaveLength(2);
  });
});

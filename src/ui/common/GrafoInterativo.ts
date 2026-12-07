// O grafo interativo da página Relações (D-061) e da Interdição: desenha a `CenaDoGrafo` que `domain/vizinhanca.ts`
// monta. Zoom e arrasto pelo d3 (d3-zoom, d3-drag); o resto é SVG à mão, sem shadow DOM (D-029), para o CSS do shell
// valer dentro.
//
// - CLIQUE (ou Enter/Espaço com foco) num nó NAVEGA para ele: quem decide o que isso significa é quem chama.
// - ARRASTAR move o nó e as arestas dele, e NÃO navega (`deveNavegar`): soltar um nó não é escolher o nó.
// - PASSAR o ponteiro (ou focar) realça o nó, os vizinhos e as arestas entre eles; o resto esmaece.
// - FORMA, COR E TEXTO (C-9): cada tipo tem forma própria (`FORMA_POR_TIPO`), cor por token e o nome no `aria-label`.

import { drag } from "d3-drag";
import { select } from "d3-selection";
import { zoom, zoomIdentity, type ZoomBehavior } from "d3-zoom";
import { NOME_DO_TIPO, type CenaDoGrafo, type FormaDoNo, type NoDaCena } from "../../domain/vizinhanca";

const NS = "http://www.w3.org/2000/svg";
/** Meia largura do desenho: cobre o anel (170) mais o rótulo do lado de fora. */
const LADO = 300;
const RAIO_NO = 10;
const RAIO_FOCO = 16;
/** Abaixo disto (px), soltar o nó conta como clique; acima, foi arrasto. */
const LIMIAR_ARRASTO_PX = 4;
const MAX_ROTULO = 24;

export const deveNavegar = (deslocamentoPx: number): boolean => deslocamentoPx < LIMIAR_ARRASTO_PX;

export interface OpcoesGrafo {
  aoNavegar(id: string): void;
  rotuloAcessivel: string;
  legenda?: boolean;
}

export interface GrafoInterativo {
  readonly elemento: HTMLElement;
  /** Substitui a cena; mantém o zoom atual. */
  desenhar(cena: CenaDoGrafo): void;
  /** Volta ao enquadramento inicial (o anel inteiro à vista). */
  enquadrar(): void;
  ampliar(fator: number): void;
  destruir(): void;
}

const svg = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}): SVGElementTagNameMap[K] => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
};

const poligono = (n: number, r: number, giro = -Math.PI / 2): string =>
  Array.from({ length: n }, (_, i) => {
    const a = giro + (i * 2 * Math.PI) / n;
    return `${(Math.cos(a) * r).toFixed(2)},${(Math.sin(a) * r).toFixed(2)}`;
  }).join(" ");

const estrela = (r: number): string =>
  Array.from({ length: 10 }, (_, i) => {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const raio = i % 2 === 0 ? r : r * 0.45;
    return `${(Math.cos(a) * raio).toFixed(2)},${(Math.sin(a) * raio).toFixed(2)}`;
  }).join(" ");

/** O símbolo de cada forma, centrado em (0,0). */
export function simbolo(forma: FormaDoNo, r: number): SVGElement {
  const classe = { class: "iea-grafo__simbolo" };
  switch (forma) {
    case "circulo":
      return svg("circle", { ...classe, r });
    case "anel":
      return svg("circle", { class: "iea-grafo__simbolo iea-grafo__simbolo--anel", r });
    case "quadrado":
      return svg("rect", { ...classe, x: -r * 0.9, y: -r * 0.9, width: r * 1.8, height: r * 1.8, rx: 2 });
    case "losango":
      return svg("polygon", { ...classe, points: poligono(4, r * 1.25) });
    case "triangulo":
      return svg("polygon", { ...classe, points: poligono(3, r * 1.2) });
    case "triangulo-invertido":
      return svg("polygon", { ...classe, points: poligono(3, r * 1.2, Math.PI / 2) });
    case "hexagono":
      return svg("polygon", { ...classe, points: poligono(6, r * 1.1, 0) });
    case "pentagono":
      return svg("polygon", { ...classe, points: poligono(5, r * 1.15) });
    case "estrela":
      return svg("polygon", { ...classe, points: estrela(r * 1.35) });
    case "cruz": {
      const a = r * 0.38;
      const b = r;
      return svg("polygon", { ...classe, points: `${-a},${-b} ${a},${-b} ${a},${-a} ${b},${-a} ${b},${a} ${a},${a} ${a},${b} ${-a},${b} ${-a},${a} ${-b},${a} ${-b},${-a} ${-a},${-a}` });
    }
  }
}

const nomeDoTipo = (n: NoDaCena): string => (n.tipo === "Outras" ? "agrupadas" : NOME_DO_TIPO[n.tipo]);
const curto = (t: string): string => (t.length > MAX_ROTULO ? `${t.slice(0, MAX_ROTULO - 1)}…` : t);

export function montarGrafoInterativo(opcoes: OpcoesGrafo): GrafoInterativo {
  const elemento = document.createElement("div");
  elemento.className = "iea-grafo";

  const barra = document.createElement("div");
  barra.className = "iea-grafo__barra";
  const botao = (acao: string, rotulo: string, simbolo: string): HTMLButtonElement => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "botao iea-grafo__botao";
    b.dataset["acao"] = acao;
    b.title = rotulo;
    b.setAttribute("aria-label", rotulo);
    b.textContent = simbolo;
    barra.append(b);
    return b;
  };
  const bAmpliar = botao("ampliar", "Ampliar", "+");
  const bReduzir = botao("reduzir", "Reduzir", "−");
  const bEnquadrar = botao("enquadrar", "Enquadrar", "⤢");

  const raiz = svg("svg", { class: "iea-grafo__svg", viewBox: `${-LADO} ${-LADO} ${2 * LADO} ${2 * LADO}`, role: "group", "aria-label": opcoes.rotuloAcessivel });
  const camada = svg("g", { class: "iea-grafo__camada", transform: "translate(0,0) scale(1)" });
  const gArestas = svg("g", { class: "iea-grafo__arestas" });
  const gNos = svg("g", { class: "iea-grafo__nos" });
  camada.append(gArestas, gNos);
  raiz.append(camada);
  const legenda = document.createElement("ul");
  legenda.className = "iea-grafo__legenda";
  legenda.setAttribute("aria-label", "Legenda: forma de cada tipo");
  elemento.append(barra, raiz);
  if (opcoes.legenda === true) elemento.append(legenda);

  // --- Zoom -------------------------------------------------------------------------------------------
  const comportamento: ZoomBehavior<SVGSVGElement, unknown> = zoom<SVGSVGElement, unknown>()
    .extent([
      [-LADO, -LADO],
      [LADO, LADO],
    ])
    .scaleExtent([0.3, 4])
    .on("zoom", (ev: { transform: { toString(): string } }) => camada.setAttribute("transform", ev.transform.toString()));
  const selecao = select(raiz);
  selecao.call(comportamento).on("dblclick.zoom", null);
  bAmpliar.addEventListener("click", () => comportamento.scaleBy(selecao, 1.4));
  bReduzir.addEventListener("click", () => comportamento.scaleBy(selecao, 1 / 1.4));
  bEnquadrar.addEventListener("click", () => comportamento.transform(selecao, zoomIdentity));

  // --- Cena ---------------------------------------------------------------------------------------------
  let cena: CenaDoGrafo = { nos: [], arestas: [] };
  const pos = new Map<string, { x: number; y: number }>();
  const grupoDoNo = new Map<string, SVGGElement>();
  const linhas: SVGLineElement[] = [];
  let deslocamento = 0;

  const posicionarLinhas = (): void => {
    for (const l of linhas) {
      const a = pos.get(l.dataset["de"]!);
      const b = pos.get(l.dataset["para"]!);
      if (a === undefined || b === undefined) continue;
      l.setAttribute("x1", a.x.toFixed(1));
      l.setAttribute("y1", a.y.toFixed(1));
      l.setAttribute("x2", b.x.toFixed(1));
      l.setAttribute("y2", b.y.toFixed(1));
    }
  };

  const limparRealce = (): void => {
    for (const e of raiz.querySelectorAll("[data-realce],[data-esmaecido]")) {
      e.removeAttribute("data-realce");
      e.removeAttribute("data-esmaecido");
    }
  };
  const realcar = (id: string): void => {
    limparRealce();
    const perto = new Set<string>([id]);
    for (const a of cena.arestas) {
      if (a.de === id) perto.add(a.para);
      if (a.para === id) perto.add(a.de);
    }
    for (const [nid, g] of grupoDoNo) g.setAttribute(perto.has(nid) ? "data-realce" : "data-esmaecido", "");
    for (const l of linhas) l.setAttribute(l.dataset["de"] === id || l.dataset["para"] === id ? "data-realce" : "data-esmaecido", "");
  };

  const arrasto = drag<SVGGElement, unknown>()
    .on("start", () => {
      deslocamento = 0;
    })
    .on("drag", function (this: SVGGElement, ev: { dx: number; dy: number }) {
      const id = this.dataset["no"]!;
      const p = pos.get(id);
      if (p === undefined) return;
      p.x += ev.dx;
      p.y += ev.dy;
      deslocamento += Math.hypot(ev.dx, ev.dy);
      this.setAttribute("transform", `translate(${p.x.toFixed(1)},${p.y.toFixed(1)})`);
      posicionarLinhas();
    });

  function desenharNo(n: NoDaCena): SVGGElement {
    const navegavel = n.tipo !== "Outras";
    const g = svg("g", {
      class: "iea-grafo__no",
      "data-no": n.id,
      "data-forma": n.forma,
      "data-tipo": n.tipo,
      transform: `translate(${n.x.toFixed(1)},${n.y.toFixed(1)})`,
      role: "button",
      tabindex: 0,
      "aria-label": `${n.rotulo}, ${nomeDoTipo(n)}`,
    });
    if (n.foco) g.setAttribute("data-foco", "");
    if (n.variante !== undefined) g.setAttribute("data-variante", n.variante);
    if (!navegavel) g.setAttribute("aria-disabled", "true");
    const titulo = svg("title");
    titulo.textContent = `${n.rotulo} (${nomeDoTipo(n)})`;
    g.append(titulo, simbolo(n.forma, n.foco ? RAIO_FOCO : RAIO_NO));
    // Rótulo para fora do anel: à direita de quem está à direita, à esquerda de quem está à esquerda.
    const ang = Math.atan2(n.y, n.x);
    const fora = n.foco ? { x: 0, y: RAIO_FOCO + 16, ancora: "middle" } : { x: Math.cos(ang) * 18, y: Math.sin(ang) * 18 + 4, ancora: n.x > 1 ? "start" : n.x < -1 ? "end" : "middle" };
    const texto = svg("text", { class: "iea-grafo__rotulo", x: fora.x.toFixed(1), y: fora.y.toFixed(1), "text-anchor": fora.ancora });
    texto.textContent = curto(n.rotulo);
    g.append(texto);

    const navegar = (): void => {
      if (navegavel) opcoes.aoNavegar(n.id);
    };
    g.addEventListener("click", () => {
      const moveu = deslocamento;
      deslocamento = 0;
      if (deveNavegar(moveu)) navegar();
    });
    g.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" || ev.key === " ") {
        ev.preventDefault();
        navegar();
      }
    });
    g.addEventListener("pointerenter", () => realcar(n.id));
    g.addEventListener("pointerleave", limparRealce);
    g.addEventListener("focus", () => realcar(n.id));
    g.addEventListener("blur", limparRealce);
    return g;
  }

  function desenharLegenda(): void {
    const vistos = new Map<string, NoDaCena>();
    for (const n of cena.nos) if (!vistos.has(n.tipo)) vistos.set(n.tipo, n);
    legenda.replaceChildren(
      ...[...vistos.values()].map((n) => {
        const li = document.createElement("li");
        li.className = "iea-grafo__legenda-item";
        li.dataset["tipo"] = n.tipo;
        const ic = svg("svg", { viewBox: "-12 -12 24 24", width: 14, height: 14, "aria-hidden": "true", "data-forma": n.forma, class: "iea-grafo__legenda-simbolo" });
        ic.append(simbolo(n.forma, 8));
        const nome = document.createElement("span");
        nome.textContent = n.tipo === "Outras" ? "Outras (agrupadas)" : NOME_DO_TIPO[n.tipo];
        li.append(ic, nome);
        return li;
      }),
    );
  }

  function desenhar(nova: CenaDoGrafo): void {
    cena = nova;
    pos.clear();
    grupoDoNo.clear();
    linhas.length = 0;
    for (const n of cena.nos) pos.set(n.id, { x: n.x, y: n.y });
    gArestas.replaceChildren(
      ...cena.arestas.map((a) => {
        const l = svg("line", { class: "iea-grafo__aresta", "data-de": a.de, "data-para": a.para, "data-tipo": a.tipo });
        const t = svg("title");
        t.textContent = a.rotulo;
        l.append(t);
        linhas.push(l);
        return l;
      }),
    );
    posicionarLinhas();
    const grupos = cena.nos.map((n) => {
      const g = desenharNo(n);
      grupoDoNo.set(n.id, g);
      return g;
    });
    gNos.replaceChildren(...grupos);
    select(gNos).selectAll<SVGGElement, unknown>("g.iea-grafo__no").call(arrasto);
    if (opcoes.legenda === true) desenharLegenda();
  }

  return {
    elemento,
    desenhar,
    enquadrar: () => comportamento.transform(selecao, zoomIdentity),
    ampliar: (fator) => comportamento.scaleBy(selecao, fator),
    destruir: () => {
      selecao.on(".zoom", null);
      select(gNos).selectAll("g.iea-grafo__no").on(".drag", null);
    },
  };
}

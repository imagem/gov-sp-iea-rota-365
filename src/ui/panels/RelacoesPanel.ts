// Página Relações (D-061, 2026-11-26): análise por grafo, liberada só com sessão.
//
// É uma ANALOGIA ao que um grafo de conhecimento faria num servidor: as relações foram montadas uma vez
// (`scripts/gerar-grafo-relacoes.ts`) e publicadas como tabelas no Enterprise; a página só CONSULTA a vizinhança do nó
// em foco, a cada clique. A nota no topo diz isso com todas as letras.
//
// Três zonas, como as outras páginas: no painel, a nota, a trilha da consulta e o grafo; à direita, o nó em foco
// (atributos, relações por tipo e a matriz porte × tempo); embaixo, as propriedades relacionadas, com CSV.
//
// O ESTADO da consulta mora na store (`consultaRelacoes`, `filtroRelacoes`) e na URL (`?rel=`), para um link reabrir o
// mesmo caminho. Cada clique num nó é um passo; a trilha volta a qualquer passo.

import type { NoRelacao } from "../../domain/grafoRelacoes";
import { NOME_DA_CADEIA } from "../../domain/cadeias";
import type { Cadeia, ClassePorte } from "../../domain/types";
import { NOME_DO_TIPO, agruparVizinhos, cenaDaVizinhanca, type GrupoDeVizinhos, type Vizinhanca } from "../../domain/vizinhanca";
import type { DadosDoMapaRelacoes } from "../../map/relacoesOverlay";
import type { FonteDeRelacoes } from "../../providers/relacoesProvider";
import { avancar, consultaParaUrl, faixaCurtaDaChave, voltar, voltarPara, type FaixaCurta, type FiltroDaMatriz } from "../../state/consultaRelacoes";
import { assinar, atualizar, store } from "../../state/store";
import { montarControleDasPropriedades } from "../common/ControleDasPropriedades";
import { montarGrafoInterativo } from "../common/GrafoInterativo";
import { mapaDaPagina } from "../common/mapaDaPagina";

export type { DadosDoMapaRelacoes } from "../../map/relacoesOverlay";

export const TITULO_RELACOES = "Relações";
export const NOTA_RELACOES =
  "Demonstração da análise por grafo. Num cenário real, um grafo de conhecimento no ArcGIS Enterprise processaria estas relações no servidor. Dado simulado; classes de prioridade calculadas com o perfil Equilibrado.";
export const LIMITE_LINHAS_TABELA = 500;
const AVISO_PASSO_RETIRADO = "Um passo da consulta não existe mais e foi retirado.";

export interface OpcoesRelacoes {
  fonte: FonteDeRelacoes;
  zonas?: { resultados: HTMLElement; tabela: HTMLElement };
  aoAtualizarMapa?: (dados: DadosDoMapaRelacoes | null) => void;
  aoEnquadrar?: (dados: DadosDoMapaRelacoes) => void;
}

const ROTULO_FAIXA: Record<string, string> = {
  "0-15": "até 15 min",
  "15-30": "15 a 30 min",
  "30-60": "30 a 60 min",
  "60-mais": "mais de 60 min",
  inalcancavel: "inalcançável",
};
const PORTES: readonly ClassePorte[] = ["Grande", "Média", "Pequena"];
const FAIXAS: readonly { faixa: FaixaCurta; rotulo: string }[] = [
  { faixa: "ate-30", rotulo: "até 30 min" },
  { faixa: "30-60", rotulo: "30 a 60 min" },
  { faixa: "mais-60", rotulo: "mais de 60" },
];

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, classe?: string, texto?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (classe !== undefined) e.className = classe;
  if (texto !== undefined) e.textContent = texto;
  return e;
};
const inteiro = (n: number): string => Math.round(n).toLocaleString("pt-BR");
const reais = (n: number): string => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const decimal = (n: number | null, casas = 1): string => (n === null ? "—" : n.toLocaleString("pt-BR", { maximumFractionDigits: casas }));
const nomeDaCadeia = (c: string | null): string => (c === null ? "—" : (NOME_DA_CADEIA[c as Cadeia] ?? c));
const faixaLegivel = (f: string | null): string => (f === null ? "—" : (ROTULO_FAIXA[f] ?? f));

function linhasDoCsv(props: readonly NoRelacao[]): string {
  const cab = ["Propriedade", "Município", "Cadeia", "Porte", "Tempo até a sede", "Equipamentos", "Área total (ha)", "Área de produção (ha)", "Valor da produção (R$)"];
  const celula = (v: string | number | null): string => {
    const t = v === null ? "" : String(v);
    return /[",;\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  const corpo = props.map((p) =>
    [p.id, p.municipio, nomeDaCadeia(p.cadeia), p.classePorte, faixaLegivel(p.faixaTempo), p.nEquipamentos, p.areaTotalHa, p.areaProducaoHa, p.valorRS].map(celula).join(";"),
  );
  return `${[cab.join(";"), ...corpo].join("\n")}\n`;
}

export function montarRelacoesPanel(container: HTMLElement, opcoes: OpcoesRelacoes): () => void {
  // --- Painel: nota, trilha, estado e grafo -------------------------------------------------------------------
  const raiz = el("div", "iea-relacoes");
  const nota = el("p", "iea-relacoes__nota", NOTA_RELACOES);
  const trilha = el("nav", "iea-relacoes__trilha");
  trilha.setAttribute("aria-label", "Caminho da consulta");
  const passos = el("ol", "iea-relacoes__passos");
  const bVoltar = el("button", "botao iea-relacoes__voltar", "← Voltar");
  bVoltar.type = "button";
  bVoltar.dataset["acao"] = "voltar";
  trilha.append(bVoltar, passos);
  const estado = el("p", "iea-relacoes__estado");
  estado.setAttribute("role", "status");
  const grafo = montarGrafoInterativo({
    rotuloAcessivel: "Grafo de relações do nó em foco",
    legenda: true,
    aoNavegar: (id) => atualizar({ consultaRelacoes: avancar(store.consultaRelacoes, id), filtroRelacoes: null }),
  });
  raiz.append(nota, trilha, estado, grafo.elemento);

  // --- Zona da direita: o nó em foco ---------------------------------------------------------------------------
  const blocoNo = el("section", "iea-relacoes__no");
  const tituloNo = el("h3", "iea-relacoes__titulo");
  const atributos = el("dl", "iea-relacoes__atributos");
  const secaoGrupos = el("section", "iea-relacoes__grupos");
  secaoGrupos.append(el("h4", "iea-relacoes__subtitulo", "Relações por tipo"));
  const barras = el("ul", "iea-relacoes__barras");
  secaoGrupos.append(barras);
  const secaoMatriz = el("section", "iea-relacoes__matriz");
  secaoMatriz.append(el("h4", "iea-relacoes__subtitulo", "Propriedades por porte e tempo até a sede"), el("p", "iea-relacoes__dica", "Clique numa célula para filtrar o grafo e a tabela."));
  const tabelaMatriz = el("table", "iea-relacoes__tabela-matriz");
  secaoMatriz.append(tabelaMatriz);
  // Propriedades por cadeia: barras clicáveis, com a escala de cor pelo valor da produção; clicar abre a cadeia.
  const secaoCadeias = el("section", "iea-relacoes__cadeias");
  secaoCadeias.append(el("h4", "iea-relacoes__subtitulo", "Propriedades por cadeia"), el("p", "iea-relacoes__dica", "A cor é o valor da produção; clique para abrir a cadeia."));
  const listaCadeias = el("ul", "iea-relacoes__barras");
  secaoCadeias.append(listaCadeias);
  blocoNo.append(tituloNo, atributos, secaoGrupos, secaoMatriz, secaoCadeias);

  // --- Zona de baixo: as propriedades relacionadas -------------------------------------------------------------
  const secaoTabela = el("section", "iea-relacoes__tabela");
  const barraTabela = el("div", "iea-relacoes__barra-tabela");
  const contagem = el("span", "iea-relacoes__contagem");
  const bCsv = el("button", "botao", "Exportar CSV");
  bCsv.type = "button";
  bCsv.dataset["acao"] = "csv";
  barraTabela.append(contagem, bCsv);
  const tabela = el("table", "iea-tabela");
  const cabecalho = el("thead");
  const linhaCab = el("tr");
  for (const c of ["Propriedade", "Município", "Cadeia", "Porte", "Tempo até a sede", "Equipamentos", "Área total (ha)", "Área de produção (ha)", "Valor da produção"]) linhaCab.append(el("th", undefined, c));
  cabecalho.append(linhaCab);
  const corpo = el("tbody");
  tabela.append(cabecalho, corpo);
  secaoTabela.append(barraTabela, tabela);

  const controleDePropriedades = montarControleDasPropriedades();
  if (opcoes.zonas !== undefined) {
    opcoes.zonas.resultados.replaceChildren(controleDePropriedades.elemento, blocoNo);
    opcoes.zonas.tabela.replaceChildren(secaoTabela);
  } else {
    raiz.append(controleDePropriedades.elemento, blocoNo, secaoTabela);
  }
  container.replaceChildren(raiz);

  const mapa = mapaDaPagina<DadosDoMapaRelacoes>("relacoes", opcoes.aoAtualizarMapa);
  const rotulos = new Map<string, string>([["REG", "Regional"]]);
  let viz: Vizinhanca | null = null;
  let carregadoPara: string | null = null;
  let pedido: string | null = null;
  let aviso: string | null = null;
  let propsDaTabela: NoRelacao[] = [];

  // --- Trilha ------------------------------------------------------------------------------------------------
  function desenharTrilha(): void {
    const pilha = store.consultaRelacoes;
    bVoltar.disabled = pilha.length <= 1;
    passos.replaceChildren(
      ...pilha.map((id, i) => {
        const li = el("li", "iea-relacoes__passo");
        if (i > 0) {
          const sep = el("span", "iea-relacoes__sep", "›");
          sep.setAttribute("aria-hidden", "true");
          li.append(sep);
        }
        const b = el("button", "iea-relacoes__passo-botao", rotulos.get(id) ?? id);
        b.type = "button";
        b.dataset["passo"] = String(i);
        if (i === pilha.length - 1) b.setAttribute("aria-current", "step");
        b.addEventListener("click", () => atualizar({ consultaRelacoes: voltarPara(store.consultaRelacoes, i), filtroRelacoes: null }));
        li.append(b);
        return li;
      }),
    );
  }
  bVoltar.addEventListener("click", () => atualizar({ consultaRelacoes: voltar(store.consultaRelacoes), filtroRelacoes: null }));

  // --- Desenho do nó em foco ---------------------------------------------------------------------------------
  const filtroAtual = (f: FiltroDaMatriz | null): ((n: NoRelacao) => boolean) | undefined =>
    f === null ? undefined : (n) => n.tipo !== "Propriedade" || (n.classePorte === f.porte && faixaCurtaDaChave(n.faixaTempo) === f.faixa);

  function vizinhasPropriedades(v: Vizinhanca): NoRelacao[] {
    const out: NoRelacao[] = [];
    for (const n of v.nos.values()) if (n.id !== v.centro.id && n.tipo === "Propriedade") out.push(n);
    return out;
  }

  function desenharAtributos(n: NoRelacao): void {
    tituloNo.textContent = `${n.rotulo} · ${NOME_DO_TIPO[n.tipo]}`;
    const linhas: [string, string][] = [
      ["Propriedades", inteiro(n.nPropriedades)],
      ["Valor da produção (LUPA 2016/17)", reais(n.valorRS)],
    ];
    if (n.tipo === "Propriedade") {
      linhas.push(
        ["Município", n.municipio ?? "—"],
        ["Cadeia", nomeDaCadeia(n.cadeia)],
        ["Porte", n.classePorte ?? "—"],
        ["Tempo até a sede", faixaLegivel(n.faixaTempo)],
        ["Altitude média", n.altitudeM === null ? "—" : `${decimal(n.altitudeM, 0)} m`],
        ["Equipamentos", n.nEquipamentos === null ? "—" : inteiro(n.nEquipamentos)],
        ["Área total", `${decimal(n.areaTotalHa)} ha`],
        ["Área de produção", `${decimal(n.areaProducaoHa)} ha`],
      );
    }
    if (n.tipo === "Corredor") {
      linhas.push(["Extensão", `${decimal(n.extensaoKm)} km`], ["Trechos", inteiro((n.trechos ?? "").split(";").filter(Boolean).length)]);
    }
    atributos.replaceChildren(...linhas.flatMap(([k, v]) => [el("dt", undefined, k), el("dd", undefined, v)]));
  }

  function desenharGrupos(grupos: readonly GrupoDeVizinhos[]): void {
    const maior = Math.max(1, ...grupos.map((g) => g.total));
    barras.replaceChildren(
      ...grupos.map((g) => {
        const li = el("li", "iea-relacoes__barra-item");
        const rotulo = el("span", "iea-relacoes__barra-rotulo", `${g.sentido === "sai" ? "→" : "←"} ${g.rotulo}`);
        const trilho = el("span", "iea-relacoes__barra-trilho");
        const barra = el("span", "iea-relacoes__barra");
        barra.style.width = `${Math.max(2, (100 * g.total) / maior).toFixed(1)}%`;
        trilho.append(barra);
        li.append(rotulo, trilho, el("span", "iea-relacoes__barra-valor", inteiro(g.total)));
        return li;
      }),
    );
  }

  function desenharCadeias(props: readonly NoRelacao[]): void {
    secaoCadeias.hidden = props.length === 0;
    const por = new Map<string, { n: number; valor: number }>();
    for (const p of props) {
      if (p.cadeia === null) continue;
      const a = por.get(p.cadeia) ?? { n: 0, valor: 0 };
      por.set(p.cadeia, { n: a.n + 1, valor: a.valor + p.valorRS });
    }
    const linhas = [...por.entries()].sort((a, b) => b[1].n - a[1].n || (a[0] < b[0] ? -1 : 1));
    const maiorN = Math.max(1, ...linhas.map(([, v]) => v.n));
    const maiorValor = Math.max(1, ...linhas.map(([, v]) => v.valor));
    listaCadeias.replaceChildren(
      ...linhas.map(([cadeia, v]) => {
        const li = el("li", "iea-relacoes__barra-item");
        const b = el("button", "iea-relacoes__barra-botao");
        b.type = "button";
        b.dataset["cadeia"] = cadeia;
        b.style.setProperty("--intensidade", (v.valor / maiorValor).toFixed(3));
        b.setAttribute("aria-label", `${nomeDaCadeia(cadeia)}: ${inteiro(v.n)} propriedades, ${reais(v.valor)}. Abrir a cadeia`);
        const trilho = el("span", "iea-relacoes__barra-trilho");
        const barra = el("span", "iea-relacoes__barra iea-relacoes__barra--escala");
        barra.style.width = `${Math.max(2, (100 * v.n) / maiorN).toFixed(1)}%`;
        trilho.append(barra);
        b.append(el("span", "iea-relacoes__barra-rotulo", nomeDaCadeia(cadeia)), trilho, el("span", "iea-relacoes__barra-valor", inteiro(v.n)));
        b.addEventListener("click", () => atualizar({ consultaRelacoes: avancar(store.consultaRelacoes, `CAD-${cadeia}`), filtroRelacoes: null }));
        li.append(b);
        return li;
      }),
    );
  }

  function desenharMatriz(props: readonly NoRelacao[]): void {
    secaoMatriz.hidden = props.length === 0;
    if (props.length === 0) return;
    const conta = new Map<string, number>();
    for (const p of props) {
      const k = `${p.classePorte}|${faixaCurtaDaChave(p.faixaTempo)}`;
      conta.set(k, (conta.get(k) ?? 0) + 1);
    }
    const f = store.filtroRelacoes;
    const maiorCelula = Math.max(0, ...conta.values());
    const cab = el("tr");
    cab.append(el("th", undefined, "Porte"), ...FAIXAS.map((x) => el("th", undefined, x.rotulo)));
    const linhas = PORTES.map((porte) => {
      const tr = el("tr");
      tr.append(el("th", undefined, porte));
      for (const x of FAIXAS) {
        const td = el("td");
        const n = conta.get(`${porte}|${x.faixa}`) ?? 0;
        const b = el("button", "iea-relacoes__celula", inteiro(n));
        b.style.setProperty("--intensidade", (maiorCelula === 0 ? 0 : n / maiorCelula).toFixed(3)); // escala de cores
        b.type = "button";
        b.dataset["porte"] = porte;
        b.dataset["faixa"] = x.faixa;
        const ativa = f !== null && f.porte === porte && f.faixa === x.faixa;
        b.setAttribute("aria-pressed", String(ativa));
        b.setAttribute("aria-label", `${porte}, ${x.rotulo}: ${inteiro(n)} propriedades`);
        b.disabled = n === 0 && !ativa;
        b.addEventListener("click", () => atualizar({ filtroRelacoes: ativa ? null : { porte, faixa: x.faixa } }));
        td.append(b);
        tr.append(td);
      }
      return tr;
    });
    const thead = el("thead");
    thead.append(cab);
    const tbody = el("tbody");
    tbody.append(...linhas);
    tabelaMatriz.replaceChildren(thead, tbody);
  }

  function desenharTabela(props: readonly NoRelacao[]): void {
    propsDaTabela = [...props].sort((a, b) => b.valorRS - a.valorRS || (a.id < b.id ? -1 : 1));
    const mostradas = propsDaTabela.slice(0, LIMITE_LINHAS_TABELA);
    contagem.textContent =
      propsDaTabela.length > LIMITE_LINHAS_TABELA
        ? `${inteiro(mostradas.length)} de ${inteiro(propsDaTabela.length)} propriedades (as de maior produção)`
        : `${inteiro(propsDaTabela.length)} propriedades`;
    bCsv.disabled = propsDaTabela.length === 0;
    if (mostradas.length === 0) {
      const vazia = el("td", "iea-tabela__vazia", "Este nó não liga propriedades diretamente. Escolha um município, uma cadeia ou uma classe no grafo para listá-las.");
      vazia.colSpan = linhaCab.children.length;
      const trVazia = el("tr");
      trVazia.append(vazia);
      corpo.replaceChildren(trVazia);
      return;
    }
    corpo.replaceChildren(
      ...mostradas.map((p) => {
        const tr = el("tr");
        for (const v of [p.id, p.municipio ?? "—", nomeDaCadeia(p.cadeia), p.classePorte ?? "—", faixaLegivel(p.faixaTempo), p.nEquipamentos === null ? "—" : inteiro(p.nEquipamentos), decimal(p.areaTotalHa), decimal(p.areaProducaoHa), reais(p.valorRS)])
          tr.append(el("td", undefined, v));
        return tr;
      }),
    );
  }

  function dadosDoMapa(v: Vizinhanca, idsNaCena: ReadonlySet<string>, emFoco: readonly NoRelacao[]): DadosDoMapaRelacoes {
    const pontos: DadosDoMapaRelacoes["pontos"] = [];
    const trechos: string[] = [];
    for (const id of idsNaCena) {
      const n = v.nos.get(id);
      if (n === undefined) continue;
      if (n.lon !== null && n.lat !== null) pontos.push({ id: n.id, lon: n.lon, lat: n.lat, tipo: n.tipo, foco: n.id === v.centro.id });
      if (n.tipo === "Corredor" && n.trechos !== null) trechos.push(...n.trechos.split(";").filter(Boolean));
    }
    const propriedades = emFoco.map((p) => p.id);
    if (v.centro.tipo === "Propriedade" && !propriedades.includes(v.centro.id)) propriedades.push(v.centro.id);
    return { pontos, trechos, propriedades };
  }

  function redesenhar(enquadrar: boolean): void {
    if (viz === null) return;
    const grupos = agruparVizinhos(viz, filtroAtual(store.filtroRelacoes));
    const cena = cenaDaVizinhanca(viz, grupos);
    grafo.desenhar(cena);
    desenharAtributos(viz.centro);
    desenharGrupos(grupos);
    const props = vizinhasPropriedades(viz);
    desenharMatriz(props);
    desenharCadeias(props);
    const filtro = filtroAtual(store.filtroRelacoes);
    const emFoco = filtro === undefined ? props : props.filter(filtro);
    desenharTabela(emFoco);
    const total = grupos.reduce((s, g) => s + g.total, 0);
    const desenhados = cena.nos.filter((n) => !n.foco && n.tipo !== "Outras").length;
    const partes = [`Mostrando ${inteiro(desenhados)} de ${inteiro(total)} relações no desenho.`];
    if (viz.truncada) partes.push("A consulta foi limitada: há mais relações do que as trazidas.");
    if (aviso !== null) partes.push(aviso);
    aviso = null;
    estado.textContent = partes.join(" ");
    const dados = dadosDoMapa(viz, new Set(cena.nos.map((n) => n.id)), emFoco);
    mapa.enviar(dados);
    if (enquadrar && (dados.pontos.length > 0 || dados.trechos.length > 0)) opcoes.aoEnquadrar?.(dados);
  }

  function carregar(id: string): void {
    pedido = id;
    estado.textContent = "Carregando relações…";
    void opcoes.fonte.vizinhanca(id).then((r) => {
      if (pedido !== id) return; // resposta de um pedido antigo: o gestor já está noutro nó
      pedido = null;
      if (!r.ok) {
        const pilha = store.consultaRelacoes;
        if (r.motivo === "nó não encontrado" && pilha.length > 1 && pilha.at(-1) === id) {
          aviso = AVISO_PASSO_RETIRADO;
          atualizar({ consultaRelacoes: voltar(pilha), filtroRelacoes: null });
          return;
        }
        carregadoPara = null;
        estado.textContent = `Não foi possível consultar as relações: ${r.motivo}.`;
        return;
      }
      carregadoPara = id;
      viz = r.valor;
      for (const n of viz.nos.values()) rotulos.set(n.id, n.rotulo);
      desenharTrilha();
      redesenhar(true);
    });
  }

  // --- URL ---------------------------------------------------------------------------------------------------
  function gravarUrl(): void {
    const p = new URLSearchParams(window.location.search);
    p.delete("rel");
    p.delete("relf");
    const base = p.toString();
    const consulta = store.pagina === "relacoes" ? consultaParaUrl(store.consultaRelacoes, store.filtroRelacoes) : "";
    const q = [base, consulta].filter(Boolean).join("&");
    const nova = `${window.location.pathname}${q ? `?${q}` : ""}${window.location.hash}`;
    if (nova !== `${window.location.pathname}${window.location.search}${window.location.hash}`) window.history.replaceState(window.history.state, "", nova);
  }

  // --- Store -------------------------------------------------------------------------------------------------
  let consultaVista = store.consultaRelacoes;
  let filtroVisto = store.filtroRelacoes;
  let paginaVista = store.pagina;
  const garantir = (): void => {
    if (store.pagina !== "relacoes") return;
    const id = store.consultaRelacoes.at(-1) ?? "REG";
    if (id === carregadoPara || id === pedido) return;
    carregar(id);
  };
  const cancelar = assinar((e) => {
    const consultaMudou = e.consultaRelacoes !== consultaVista;
    const filtroMudou = e.filtroRelacoes !== filtroVisto;
    const paginaMudou = e.pagina !== paginaVista;
    consultaVista = e.consultaRelacoes;
    filtroVisto = e.filtroRelacoes;
    paginaVista = e.pagina;
    if (!consultaMudou && !filtroMudou && !paginaMudou) return;
    if (consultaMudou) desenharTrilha();
    if (consultaMudou || paginaMudou) garantir();
    if (filtroMudou && !consultaMudou) redesenhar(false);
    gravarUrl();
  });
  bCsv.addEventListener("click", () => {
    void import("../common/exportarCsv").then(({ baixarCsv }) => {
      const hoje = new Date().toISOString().slice(0, 10);
      baixarCsv(`iea-relacoes-${store.consultaRelacoes.at(-1) ?? "REG"}-${hoje}.csv`, linhasDoCsv(propsDaTabela));
    });
  });

  desenharTrilha();
  garantir();
  gravarUrl();

  return () => {
    cancelar();
    controleDePropriedades.desmontar();
    grafo.destruir();
    mapa.desligar();
  };
}

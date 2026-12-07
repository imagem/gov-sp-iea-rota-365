// Interdição de vias: "e se esta via fechar?" (2026-11-21).
//
// O painel responde a pergunta do dia em que a chuva leva uma ponte: QUEM fica sem sair, e quem sai mais tarde. Abre
// com a resposta, não com um controle: ao entrar, ele examina as vias mais usadas da regional, ordena pelas que mais
// deixam propriedades ISOLADAS e já mostra a pior no mapa. Para outra via, é um clique na lista — ou o botão
// "Simular interdição" que as obras e a ficha do trecho oferecem (`state/interdicaoPedido.ts`).
//
// O CÁLCULO MORA NO DOMÍNIO (`domain/interdicao.ts`): aqui só se escolhe, se lê e se desenha. O exame das vias roda aos
// poucos, em lotes, para a tela não congelar (são ~100 simulações, ~2,5 s no total), e só começa quando a página abre —
// montar o painel no boot custaria esse tempo à primeira tela. Um token cancela o exame se o painel for desmontado.
//
// TRÊS ZONAS (orientação do Raul, 2026-11): a lista de vias é o que se ESCOLHE, então fica à esquerda, com a explicação;
// o efeito da via fechada (cartões e resumos) vai para a zona da direita; a tabela das propriedades afetadas, com o CSV,
// para a de baixo. Sem `zonas`, as três partes empilham no mesmo contêiner, como antes.
//
// HTML custom (D-029): sem Calcite dentro do painel. Reusa as classes de cartão e de linha das obras, que já são o
// vocabulário visual desta trilha, e a grade de tabela da zona de baixo (`iea-grade`); só o que é novo (resumos,
// selos de efeito) tem classe própria.

import { cenaDoIsolamento, montarGrafoDeIsolamento, notaDasOmitidas } from "../../domain/grafoIsolamento";
import { montarGrafoInterativo } from "../common/GrafoInterativo";
import { sessaoDoPortal } from "../../auth/portalAuth";
import { configDeRelacoes, relacoesLiberadas } from "../../config/relacoes";
import { reais } from "../../config/fatores";
import { aneisDoImovel } from "../../data/geo/base";
import { cenarioAtual } from "../../data/repository";
import { NOME_DA_CADEIA } from "../../domain/cadeias";
import type { Corredor } from "../../domain/corredores";
import {
  candidatosCriticos,
  compararItens,
  type EfeitoDaInterdicao,
  type ItemDoRanking,
  type PropriedadeAfetada,
  type ResultadoInterdicao,
  type Simulador,
} from "../../domain/interdicao";
import { paraCsv } from "../../domain/plano";
import type { Ponto, SegmentoRota, Upa } from "../../domain/types";
import { VINTAGE_LUPA } from "../../domain/vintage";
import { assinarPedidos, tomarPedido } from "../../state/interdicaoPedido";
import { corredoresDe, simuladorDe, type FonteDaMalha } from "../../state/malha";
import { assinar, atualizar, store } from "../../state/store";
import { montarControleDasPropriedades } from "../common/ControleDasPropriedades";
import { definirVintageChip, TAG_VINTAGE_CHIP } from "../common/VintageChip";

export const TITULO_INTERDICAO = "Interdição de vias";

/** Quantas vias o exame inicial simula: as mais usadas, que é onde o efeito está. */
export const N_CANDIDATOS = 100;
/** Quantas aparecem na lista de pontos críticos. */
export const N_NA_LISTA = 15;
/** Quantas linhas a tabela de propriedades afetadas mostra; o CSV leva todas. */
export const N_PROPRIEDADES = 200;
/** Quantos limites de propriedade por efeito o mapa desenha; passando disso a camada vira mancha. O esmaecimento do resto vale para todas. */
export const MAX_POLIGONOS_POR_EFEITO = 400;
const N_LINHAS_TABELA = 6;
/** Simulações por quadro do exame. Cada uma custa ~25 ms na base real: 4 deixam o quadro abaixo de ~100 ms. */
const LOTE = 4;

type Paths = readonly (readonly Ponto[])[];

/** O que o painel lê do cenário. Estrutural de propósito: o teste passa uma fixture. */
export interface FonteDoPainelInterdicao extends FonteDaMalha {
  upas: readonly Upa[];
}

/** Os anéis de um imóvel do CAR: o que o mapa desenha da propriedade (nunca o centroide). */
type Poligono = readonly (readonly Ponto[])[];

/** Forma do que o mapa precisa. Declarada aqui, e não importada de `map/`, para a UI não depender do mapa. */
export interface DadosDoMapaInterdicao {
  interditadas: Paths;
  /** Os limites das propriedades isoladas e das em desvio: é o que o mapa colore. */
  isoladas: readonly Poligono[];
  desviadas: readonly Poligono[];
  /** Ids de TODAS as propriedades em foco (sem o corte do que é desenhado): o resto da camada de limites esmaece. */
  propriedades: readonly string[];
  /** Ids dos trechos relacionados (a via fechada e, escolhida uma propriedade, o caminho dela): as demais rotas esmaecem. */
  rotas: readonly string[];
  caminho: { propriedade: Poligono | null; antes: Paths; depois: Paths | null } | null;
}

export interface OpcoesInterdicao {
  cenario?: FonteDoPainelInterdicao;
  aoAtualizarMapa?: (dados: DadosDoMapaInterdicao | null) => void;
  aoEnquadrar?: (paths: Paths) => void;
  /** Como o exame agenda o próximo lote. O teste passa uma execução imediata. */
  agendar?: (fn: () => void) => void;
  candidatos?: number;
  /** Os contêineres das zonas da direita e de baixo (`Shell.zonasDaPagina`). Sem eles, tudo empilha em `container`. */
  zonas?: { resultados: HTMLElement; tabela: HTMLElement };
  /** A página Relações está liberada? Por padrão, a sessão e a configuração de agora (D-061). Injetável para teste. */
  relacoesLiberadas?: boolean;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, classe?: string, texto?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (classe !== undefined) e.className = classe;
  if (texto !== undefined) e.textContent = texto;
  return e;
};

const inteiro = (n: number): string => n.toLocaleString("pt-BR", { maximumFractionDigits: 0 });
const km1 = (n: number): string => `${n.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km`;
const num = (n: number, casas: number): string => n.toLocaleString("pt-BR", { useGrouping: false, minimumFractionDigits: casas, maximumFractionDigits: casas });
const plural = (n: number, um: string, varios: string): string => `${inteiro(n)} ${n === 1 ? um : varios}`;

/** Minutos legíveis: "42 min" abaixo de uma hora, "1 h 05" daí em diante. */
export function minutos(m: number): string {
  if (!Number.isFinite(m)) return "sem acesso";
  const r = Math.round(m);
  if (r < 60) return `${r} min`;
  return `${Math.floor(r / 60)} h ${String(r % 60).padStart(2, "0")}`;
}

export const ROTULO_EFEITO: Record<EfeitoDaInterdicao, string> = {
  isolada: "Isolada",
  "desvio-longo": "Desvio longo",
  "desvio-curto": "Desvio curto",
};

let desmontarAnterior: (() => void) | undefined;

/** Monta o painel em `container`. Devolve a função que o desmonta. */
export function montarInterdicaoPanel(container: HTMLElement, opcoes: OpcoesInterdicao = {}): () => void {
  // O grafo de quem fica isolado, agora no componente interativo (D-061): moldura maior, zoom, arrasto e realce. Com a
  // página Relações liberada, "Abrir em Relações" leva ao corredor simulado; os nós daqui não navegam.
  const liberadas = opcoes.relacoesLiberadas ?? relacoesLiberadas(sessaoDoPortal() !== null, configDeRelacoes(import.meta.env, import.meta.env.DEV));
  const grafoDoIsolamento = (r: ResultadoInterdicao, sel: { id: string | null; rotulo: string }): HTMLElement => {
    const figura = el("figure", "iea-grafo-iso");
    const g = montarGrafoDeIsolamento(r, sel.rotulo);
    const grafo = montarGrafoInterativo({ rotuloAcessivel: `Quem fica isolado se ${sel.rotulo} fechar`, aoNavegar: () => undefined });
    grafo.desenhar(cenaDoIsolamento(g));
    figura.append(grafo.elemento);
    const nota = notaDasOmitidas(g.omitidas);
    if (nota !== null) figura.append(el("figcaption", "iea-obras__nota", nota));
    if (liberadas) {
      const abrir = el("button", "botao iea-interd__relacoes", "Abrir em Relações");
      abrir.type = "button";
      abrir.dataset["acao"] = "abrir-relacoes";
      abrir.addEventListener("click", () =>
        atualizar({ pagina: "relacoes", provenienciaAberta: false, consultaRelacoes: sel.id === null ? ["REG"] : ["REG", sel.id], filtroRelacoes: null }),
      );
      figura.append(abrir);
    }
    return figura;
  };
  desmontarAnterior?.();
  definirVintageChip();

  const fonte = opcoes.cenario ?? (cenarioAtual() as FonteDoPainelInterdicao);
  const agendar = opcoes.agendar ?? ((fn: () => void) => void setTimeout(fn, 0));
  const nCandidatos = opcoes.candidatos ?? N_CANDIDATOS;
  const segPorId = new Map<string, SegmentoRota>(fonte.segmentos.map((s) => [s.id, s]));
  const centroidePorUpa = new Map(fonte.upas.map((u) => [u.id, u.centroide]));
  const codCarPorUpa = new Map(fonte.upas.map((u) => [u.id, u.codCar]));
  const pathsDe = (ids: readonly string[]): Paths => ids.flatMap((id) => segPorId.get(id)?.paths ?? []);
  /** Os limites do imóvel no CAR; sem eles (base não carregada), a propriedade fica de fora do desenho, nunca vira ponto. */
  const poligonosDe = (ids: readonly string[]): Poligono[] => {
    const r: Poligono[] = [];
    for (const id of ids) {
      const cod = codCarPorUpa.get(id);
      const aneis = cod === undefined ? undefined : aneisDoImovel(cod);
      if (aneis !== undefined) r.push(aneis);
    }
    return r;
  };
  /** Os centroides das propriedades. Não é `flatMap`: ele achataria o par [lon, lat] em dois números soltos. */
  const centroidesDe = (ids: readonly string[]): Ponto[] => {
    const r: Ponto[] = [];
    for (const id of ids) {
      const c = centroidePorUpa.get(id);
      if (c !== undefined) r.push(c);
    }
    return r;
  };

  // Estado local do painel: nada disto precisa sobreviver a fechar a página.
  let simulador: Simulador | null = null;
  let corredorPorId = new Map<string, Corredor>();
  let itens: ItemDoRanking[] = [];
  let examinadas = 0;
  let totalAExaminar = 0;
  let examinando = false;
  let examinado = false;
  let token = 0;
  let selecionado: { id: string | null; rotulo: string; segIds: readonly string[] } | null = null;
  let resultado: ResultadoInterdicao | null = null;
  let propriedadeEscolhida: string | null = null;
  /** O município escolhido na tabela "Por município": só as propriedades afetadas dele ficam em foco no mapa e na tabela de baixo. */
  let municipioEscolhido: string | null = null;
  const afetadasEmFoco = (): readonly PropriedadeAfetada[] =>
    (resultado?.afetadas ?? []).filter((a) => municipioEscolhido === null || a.municipio === municipioEscolhido);

  // --- Estrutura fixa ---------------------------------------------------------------------------------
  const raiz = el("section", "iea-interd");
  raiz.setAttribute("aria-label", TITULO_INTERDICAO);

  const explicacao = el("details", "iea-obras__explicacao");
  explicacao.append(
    el("summary", undefined, "Como ler esta simulação?"),
    el(
      "p",
      undefined,
      "Fechar uma via refaz o caminho mais rápido de cada propriedade até a sede do seu município, sem aquela estrada. Quem não encontra caminho fica ISOLADA. Quem encontra mas leva mais do que o dobro do tempo tem DESVIO LONGO; com acréscimo menor, DESVIO CURTO — a mesma régua que o ranking de trechos usa para dizer que uma via não tem alternativa.",
    ),
    el(
      "p",
      undefined,
      "O destino é a sede do município: a base não traz usinas, laticínios nem entrepostos, então a sede é a aproximação de \"para onde a produção vai\". O tempo vem da velocidade por revestimento e do declive, os mesmos do resto do app. Nada no cenário é alterado.",
    ),
  );

  const blocoPontos = el("section", "iea-interd__bloco");
  const tituloPontos = el("h3", "iea-interd__titulo", "Vias mais críticas da regional");
  const notaPontos = el("p", "iea-obras__nota");
  const lista = el("ol", "iea-obras__lista iea-interd__lista");
  lista.setAttribute("aria-label", "Vias, da mais para a menos crítica");
  const progresso = el("p", "iea-obras__estado iea-interd__progresso");
  progresso.setAttribute("role", "status");
  progresso.setAttribute("aria-live", "polite");
  blocoPontos.append(tituloPontos, notaPontos, lista, progresso);

  const chip = document.createElement(TAG_VINTAGE_CHIP);
  chip.classList.add("iea-chip-vintage");
  raiz.append(explicacao, blocoPontos, chip);

  // --- À direita: o efeito da via fechada ---------------------------------------------------------------------
  const blocoResultado = el("section", "iea-interd iea-interd__bloco iea-interd__resultado");
  blocoResultado.setAttribute("aria-live", "polite");

  // --- Embaixo: as propriedades afetadas e o CSV -------------------------------------------------------------
  const tabelaSecao = el("section", "iea-interd iea-grade");
  tabelaSecao.setAttribute("aria-label", `${TITULO_INTERDICAO}: propriedades afetadas`);
  const barraTabela = el("div", "iea-grade__ferramentas");
  const contagem = el("p", "iea-grade__contagem");
  contagem.dataset["campo"] = "contagem";
  const csv = el("button", "botao", "Exportar CSV");
  csv.type = "button";
  csv.dataset["acao"] = "csv";
  const estado = el("p", "iea-grade__estado");
  estado.setAttribute("role", "status");
  estado.setAttribute("aria-live", "polite");
  csv.addEventListener("click", () => {
    void exportar();
  });
  barraTabela.append(contagem, csv, estado);
  const tabelaRolagem = el("div", "iea-grade__rolagem");
  tabelaSecao.append(barraTabela, tabelaRolagem);

  // Os limites das propriedades são o assunto desta página: o parâmetro de cor mora no topo do painel da direita.
  const controleDePropriedades = montarControleDasPropriedades();
  if (opcoes.zonas === undefined) {
    raiz.append(controleDePropriedades.elemento, blocoResultado, tabelaSecao);
  } else {
    opcoes.zonas.resultados.replaceChildren(controleDePropriedades.elemento, blocoResultado);
    opcoes.zonas.tabela.replaceChildren(tabelaSecao);
  }

  // --- Mapa -------------------------------------------------------------------------------------------
  const pintarMapa = (): void => {
    if (opcoes.aoAtualizarMapa === undefined) return;
    if (store.pagina !== "interdicao" || selecionado === null || resultado === null) {
      opcoes.aoAtualizarMapa(null);
      return;
    }
    const emFoco = afetadasEmFoco();
    const idsDe = (...efeitos: EfeitoDaInterdicao[]): string[] => emFoco.filter((a) => efeitos.includes(a.efeito)).map((a) => a.upaId);
    const isoladas = idsDe("isolada");
    const desviadas = idsDe("desvio-longo", "desvio-curto");
    const rotas = [...selecionado.segIds];
    let caminho: DadosDoMapaInterdicao["caminho"] = null;
    if (propriedadeEscolhida !== null && simulador !== null) {
      const c = simulador.caminhosDe(propriedadeEscolhida, selecionado.segIds);
      if (c !== null) {
        caminho = { propriedade: poligonosDe([propriedadeEscolhida])[0] ?? null, antes: pathsDe(c.antes), depois: c.depois === null ? null : pathsDe(c.depois) };
        rotas.push(...c.antes, ...(c.depois ?? []));
      }
    }
    opcoes.aoAtualizarMapa({
      interditadas: pathsDe(selecionado.segIds),
      isoladas: poligonosDe(isoladas.slice(0, MAX_POLIGONOS_POR_EFEITO)),
      desviadas: poligonosDe(desviadas.slice(0, MAX_POLIGONOS_POR_EFEITO)),
      propriedades: [...isoladas, ...desviadas],
      rotas,
      caminho,
    });
  };

  /** Enquadra a via fechada E as propriedades que ela afeta: uma via de 270 m sozinha daria um zoom sem contexto. */
  const enquadrarSelecao = (): void => {
    if (opcoes.aoEnquadrar === undefined || selecionado === null || resultado === null) return;
    opcoes.aoEnquadrar([...pathsDe(selecionado.segIds), centroidesDe(afetadasEmFoco().slice(0, 400).map((a) => a.upaId))]);
  };

  // --- Lista de pontos críticos -----------------------------------------------------------------------
  const rotuloDoCorredor = (c: Corredor | undefined): string =>
    c === undefined ? "Via" : `${c.municipios[0] ?? "—"}${c.municipios.length > 1 ? ` +${c.municipios.length - 1}` : ""} · ${km1(c.extensaoKm)}`;

  const marca = (efeito: EfeitoDaInterdicao): HTMLElement => {
    const m = el("span", `iea-interd__marca iea-interd__marca--${efeito === "isolada" ? "isolada" : "desvio"}`);
    m.setAttribute("aria-hidden", "true");
    return m;
  };

  function linhaDoItem(item: ItemDoRanking, ordem: number): HTMLLIElement {
    const r = item.resultado;
    const li = el("li", "iea-obra");
    const b = el("button", "botao iea-obra__corpo");
    b.type = "button";
    b.dataset["via"] = item.id;
    b.setAttribute("aria-pressed", String(selecionado?.id === item.id));
    const topo = el("span", "iea-obra__topo");
    topo.append(el("span", "iea-obra__pos", String(ordem)), el("span", "iea-obra__titulo", rotuloDoCorredor(corredorPorId.get(item.id))));
    b.append(topo);
    b.append(
      el(
        "span",
        "iea-obra__metricas",
        r.nIsoladas > 0 ? `${plural(r.nIsoladas, "propriedade isolada", "propriedades isoladas")} · ${reais(r.valorIsoladoRS)}/ano` : "Nenhuma propriedade isolada",
      ),
    );
    const desvios = r.nDesvioLongo + r.nDesvioCurto;
    b.append(
      el(
        "span",
        "iea-obra__intervencao",
        desvios > 0 ? `${plural(desvios, "propriedade com desvio", "propriedades com desvio")} · +${minutos(r.acrescimoMedioMin)} em média` : "Ninguém precisa desviar",
      ),
    );
    b.addEventListener("click", () => selecionar(rotuloDoCorredor(corredorPorId.get(item.id)), item.segIds, item.id));
    li.append(b);
    return li;
  }

  const pintarLista = (): void => {
    lista.replaceChildren(...itens.slice(0, N_NA_LISTA).map((it, i) => linhaDoItem(it, i + 1)));
    if (examinando) progresso.textContent = `Examinando as vias mais usadas… ${inteiro(examinadas)} de ${inteiro(totalAExaminar)}.`;
    else if (examinado) progresso.textContent = `${inteiro(totalAExaminar)} vias examinadas: as mais usadas pelas propriedades. Vias pouco usadas ficam de fora do exame, e o desvio de uma via pode ser simulado pelas obras.`;
    else progresso.textContent = "";
    notaPontos.textContent =
      itens.length === 0 && !examinando
        ? "Abra esta página para examinar a malha."
        : "Ordenadas pelas que mais deixam propriedades sem acesso à sede; depois, pelo valor da produção afetada. Clique numa via para ver o efeito no mapa.";
  };

  // --- Resultado --------------------------------------------------------------------------------------
  const cartao = (rotulo: string, valor: string, detalhe: string, campo: string, efeito?: EfeitoDaInterdicao): HTMLElement => {
    const c = el("div", "iea-obras__cartao");
    c.dataset["campo"] = campo;
    const r = el("span", "iea-obras__cartao-rotulo");
    if (efeito !== undefined) r.append(marca(efeito), " ");
    r.append(rotulo);
    c.append(r, el("strong", "iea-obras__cartao-valor", valor), el("span", "iea-obras__cartao-detalhe", detalhe));
    return c;
  };

  /** `aoEscolher`: torna a primeira coluna (o nome) um botão de seleção, como nas figuras do Panorama. */
  function tabela(titulo: string, colunas: readonly string[], linhas: readonly (readonly string[])[], campo: string, aoEscolher?: (nome: string) => void): HTMLElement {
    const t = el("table", "iea-interd__tabela");
    t.dataset["campo"] = campo;
    t.append(el("caption", undefined, titulo));
    const cab = el("tr");
    colunas.forEach((c, i) => {
      const th = el("th", i === 0 ? undefined : "iea-interd__num", c);
      th.scope = "col";
      cab.append(th);
    });
    const cabeca = el("thead");
    cabeca.append(cab);
    t.append(cabeca);
    const corpo = el("tbody");
    for (const l of linhas) {
      const tr = el("tr");
      l.forEach((c, i) => {
        const celula = el(i === 0 ? "th" : "td", i === 0 ? undefined : "iea-interd__num");
        if (i === 0 && aoEscolher !== undefined) {
          const escolher = el("button", "iea-grade__acao", c);
          escolher.type = "button";
          escolher.dataset["municipio"] = c;
          escolher.setAttribute("aria-pressed", String(municipioEscolhido === c));
          escolher.title = `Realçar no mapa as propriedades afetadas de ${c}`;
          escolher.addEventListener("click", () => aoEscolher(c));
          celula.append(escolher);
        } else celula.textContent = c;
        tr.append(celula);
      });
      (tr.firstElementChild as HTMLTableCellElement).scope = "row";
      corpo.append(tr);
    }
    t.append(corpo);
    return t;
  }

  /** Clicar no município realça os limites das propriedades afetadas dele e esmaece o resto; clicar de novo desfaz. */
  function escolherMunicipio(nome: string): void {
    municipioEscolhido = municipioEscolhido === nome ? null : nome;
    propriedadeEscolhida = null;
    for (const b of blocoResultado.querySelectorAll<HTMLElement>("[data-municipio]")) b.setAttribute("aria-pressed", String(b.dataset["municipio"] === municipioEscolhido));
    pintarTabela();
    pintarMapa();
    enquadrarSelecao();
  }

  const escolherPropriedade = (id: string): void => {
    propriedadeEscolhida = propriedadeEscolhida === id ? null : id;
    for (const o of tabelaSecao.querySelectorAll<HTMLElement>("[data-propriedade]")) o.setAttribute("aria-pressed", String(o.dataset["propriedade"] === propriedadeEscolhida));
    pintarMapa();
    if (propriedadeEscolhida !== null) enquadrarCaminho();
  };

  /** A tabela de baixo: uma linha por propriedade afetada, da mais para a menos afetada (a ordem vem do domínio). */
  const pintarTabela = (): void => {
    estado.textContent = "";
    const afetadas = resultado?.afetadas ?? [];
    csv.disabled = afetadas.length === 0;
    if (selecionado === null || resultado === null) {
      contagem.textContent = "Escolha uma via para ver as propriedades afetadas.";
      tabelaRolagem.replaceChildren();
      return;
    }
    if (afetadas.length === 0) {
      contagem.textContent = "Nenhuma propriedade afetada por esta via.";
      tabelaRolagem.replaceChildren();
      return;
    }
    const emFoco = afetadasEmFoco();
    const visiveis = emFoco.slice(0, N_PROPRIEDADES);
    const onde = municipioEscolhido === null ? "" : ` em ${municipioEscolhido}`;
    const quantas =
      emFoco.length > visiveis.length
        ? `Mostrando as ${inteiro(visiveis.length)} mais afetadas${onde}, de ${inteiro(emFoco.length)}. O CSV traz todas.`
        : `${plural(emFoco.length, "propriedade", "propriedades")}${onde}, da mais para a menos afetada.`;
    contagem.textContent = `${quantas} Clique no código para ver o caminho antes (tracejado cinza) e depois (azul).`;

    const t = el("table", "iea-grade__tabela");
    t.dataset["campo"] = "afetadas";
    const cabeca = t.createTHead().insertRow();
    const colunas: [string, boolean][] = [
      ["Propriedade", false],
      ["Efeito", false],
      ["Município", false],
      ["Cadeia", false],
      ["Antes", true],
      ["Depois", true],
      ["Acréscimo", true],
      ["Produção/ano", true],
    ];
    for (const [rotulo, numerica] of colunas) {
      const th = el("th", numerica ? "iea-grade__num" : undefined, rotulo);
      th.scope = "col";
      cabeca.append(th);
    }
    const corpo = t.createTBody();
    for (const a of visiveis) {
      const tr = corpo.insertRow();
      tr.dataset["efeito"] = a.efeito;
      const thId = el("th");
      thId.scope = "row";
      const ir = el("button", "iea-grade__ir", a.upaId);
      ir.type = "button";
      ir.dataset["propriedade"] = a.upaId;
      ir.setAttribute("aria-pressed", String(propriedadeEscolhida === a.upaId));
      ir.title = `Mostrar no mapa o caminho de ${a.upaId} antes e depois`;
      ir.addEventListener("click", () => escolherPropriedade(a.upaId));
      thId.append(ir);
      const efeito = el("td");
      efeito.append(marca(a.efeito), document.createTextNode(ROTULO_EFEITO[a.efeito]));
      const isolada = a.efeito === "isolada";
      tr.append(
        thId,
        efeito,
        el("td", undefined, a.municipio),
        el("td", undefined, NOME_DA_CADEIA[a.cadeia]),
        el("td", "iea-grade__num", minutos(a.antesMin)),
        el("td", "iea-grade__num", isolada ? "sem acesso" : minutos(a.depoisMin)),
        el("td", "iea-grade__num", isolada ? "—" : `+${minutos(a.acrescimoMin)}`),
        el("td", "iea-grade__num", reais(a.valorRS)),
      );
    }
    tabelaRolagem.replaceChildren(t);
  };

  /** Enquadra o caminho de antes e o de depois da propriedade escolhida, com ela dentro. */
  function enquadrarCaminho(): void {
    if (opcoes.aoEnquadrar === undefined || selecionado === null || propriedadeEscolhida === null || simulador === null) return;
    const c = simulador.caminhosDe(propriedadeEscolhida, selecionado.segIds);
    const p = centroidePorUpa.get(propriedadeEscolhida);
    if (c === null || p === undefined) return;
    opcoes.aoEnquadrar([...pathsDe(c.antes), ...pathsDe(c.depois ?? []), [p]]);
  }

  const pintarResultado = (): void => {
    if (selecionado === null || resultado === null) {
      blocoResultado.replaceChildren(
        el("h3", "iea-interd__titulo", "Efeito da interdição"),
        el("p", "iea-obras__nota", "Escolha uma via na lista de vias críticas para ver quem perde o acesso, quanto a produção afetada vale e quanto tempo o desvio custa."),
      );
      return;
    }
    const r = resultado;
    const cabecalho = el("div", "iea-interd__cabecalho");
    const textos = el("div", "iea-interd__cabecalho-textos");
    textos.append(
      el("h3", "iea-interd__titulo", `Via fechada: ${selecionado.rotulo}`),
      el("p", "iea-obras__nota", `${km1(r.extensaoKm)} · ${plural(r.trechosFisicos, "trecho", "trechos")}${r.trechosFisicos > 0 ? "" : " (nenhum reconhecido)"}`),
    );
    const limpar = el("button", "botao", "Limpar");
    limpar.type = "button";
    limpar.dataset["acao"] = "limpar";
    limpar.addEventListener("click", () => {
      selecionado = null;
      resultado = null;
      propriedadeEscolhida = null;
      municipioEscolhido = null;
      pintarTudo();
    });
    cabecalho.append(textos, limpar);

    if (r.nAtingidas === 0) {
      blocoResultado.replaceChildren(cabecalho, el("p", "iea-obras__nota", "Nenhuma propriedade muda de caminho: nenhuma usa esta via no trajeto mais rápido até a sede."));
      return;
    }

    const desvios = r.nDesvioLongo + r.nDesvioCurto;
    const cartoes = el("div", "iea-obras__resumo");
    cartoes.append(
      cartao("Isoladas", inteiro(r.nIsoladas), `${reais(r.valorIsoladoRS)}/ano sem escoamento`, "isoladas", "isolada"),
      cartao("Desvio longo", inteiro(r.nDesvioLongo), "o tempo mais que dobra", "desvio-longo", "desvio-longo"),
      cartao("Desvio curto", inteiro(r.nDesvioCurto), "acréscimo menor", "desvio-curto", "desvio-curto"),
    );
    if (desvios > 0) cartoes.append(cartao("Acréscimo médio", `+${minutos(r.acrescimoMedioMin)}`, `máximo +${minutos(r.acrescimoMaxMin)}`, "acrescimo"));

    const filhos: HTMLElement[] = [cabecalho, cartoes];
    filhos.push(
      el(
        "p",
        "iea-obras__nota",
        `${plural(r.nAtingidas, "propriedade afetada", "propriedades afetadas")}, ${reais(r.valorIsoladoRS + r.valorEmDesvioRS)}/ano em produção. O acréscimo médio conta só quem ainda chega.`,
      ),
    );
    if (r.semAcessoAntes > 0)
      filhos.push(el("p", "iea-obras__nota", `${plural(r.semAcessoAntes, "propriedade", "propriedades")} da regional já não alcançava a sede antes desta interdição e fica fora destas contas.`));

    filhos.push(
      el("h4", "iea-interd__subtitulo", "Quem fica isolado"),
      grafoDoIsolamento(r, selecionado),
    );

    filhos.push(
      el("h4", "iea-interd__subtitulo", "Onde e em que cadeia"),
      tabela(
        "Por município",
        ["Município", "Isoladas", "Afetadas", "Produção/ano"],
        r.porMunicipio.slice(0, N_LINHAS_TABELA).map((m) => [m.municipio, inteiro(m.nIsoladas), inteiro(m.nAtingidas), reais(m.valorRS)]),
        "por-municipio",
        escolherMunicipio,
      ),
      tabela(
        "Por cadeia produtiva",
        ["Cadeia", "Isoladas", "Afetadas", "Produção/ano"],
        r.porCadeia.map((c) => [NOME_DA_CADEIA[c.cadeia], inteiro(c.nIsoladas), inteiro(c.nAtingidas), reais(c.valorRS)]),
        "por-cadeia",
      ),
    );

    blocoResultado.replaceChildren(...filhos);
  };

  async function exportar(): Promise<void> {
    if (resultado === null || selecionado === null) return;
    try {
      const { baixarCsv, nomeDoArquivoDeInterdicao } = await import("../common/exportarCsv");
      const nome = nomeDoArquivoDeInterdicao(new Date());
      baixarCsv(nome, paraCsv(linhasDoCsv(resultado, selecionado.rotulo)));
      estado.textContent = `Arquivo ${nome} gerado neste computador.`;
    } catch (e) {
      console.warn("[IEA] falha ao exportar a interdição", e);
      estado.textContent = "Não foi possível gerar o arquivo CSV.";
    }
  }

  // --- Seleção ----------------------------------------------------------------------------------------
  /** `rolar`: leva o resultado ao topo da vista. Só um pedido de fora precisa: quem clica na lista já está olhando para ela. */
  function selecionar(rotulo: string, segIds: readonly string[], id: string | null, rolar = false): void {
    if (simulador === null) simulador = simuladorDe(fonte);
    selecionado = { id, rotulo, segIds };
    resultado = simulador.simular(segIds);
    propriedadeEscolhida = null;
    municipioEscolhido = null;
    pintarTudo();
    enquadrarSelecao();
    if (rolar) blocoResultado.scrollIntoView?.({ block: "start" });
  }

  function pintarTudo(): void {
    pintarLista();
    pintarResultado();
    pintarTabela();
    pintarMapa();
  }

  // --- Exame das vias mais usadas ---------------------------------------------------------------------
  function examinar(): void {
    if (examinando || examinado) return;
    examinando = true;
    const meu = ++token;
    if (simulador === null) simulador = simuladorDe(fonte);
    const sim = simulador;
    const corredores = corredoresDe(fonte);
    corredorPorId = new Map(corredores.map((c) => [c.id, c]));
    const candidatos = candidatosCriticos(corredores, fonte.segmentos, nCandidatos);
    totalAExaminar = candidatos.length;
    examinadas = 0;
    itens = [];
    pintarLista();

    const passo = (): void => {
      if (meu !== token) return;
      const fim = Math.min(examinadas + LOTE, candidatos.length);
      for (; examinadas < fim; examinadas++) {
        const c = candidatos[examinadas]!;
        const r = sim.simular(c.segIds);
        if (r.nAtingidas > 0) itens.push({ id: c.id, segIds: c.segIds, resultado: r });
      }
      itens.sort(compararItens);
      if (examinadas < candidatos.length) {
        pintarLista();
        agendar(passo);
        return;
      }
      examinando = false;
      examinado = true;
      // A pior via já aberta: o painel abre com a resposta, não com um controle à espera de clique.
      const pior = itens[0];
      if (selecionado === null && pior !== undefined) selecionar(rotuloDoCorredor(corredorPorId.get(pior.id)), pior.segIds, pior.id);
      else pintarTudo();
    };
    agendar(passo);
  }

  // --- Pedidos de outros painéis ----------------------------------------------------------------------
  const atenderPedido = (): void => {
    const p = tomarPedido();
    if (p === null) return;
    selecionar(p.rotulo, p.segIds, null, true);
    // Quem pediu quer ver o resultado dele; o exame das vias críticas continua em segundo plano.
    examinar();
  };
  const cancelarPedidos = assinarPedidos(atenderPedido);

  container.replaceChildren(raiz);
  pintarLista();
  pintarResultado();
  pintarTabela();

  // --- Store ------------------------------------------------------------------------------------------
  let paginaVista = store.pagina;
  const abrir = (): void => {
    atenderPedido();
    examinar();
  };
  if (store.pagina === "interdicao") abrir();
  else atenderPedido();
  const cancelar = assinar((e) => {
    if (e.pagina === paginaVista) return;
    paginaVista = e.pagina;
    if (e.pagina === "interdicao") abrir();
    // A sobreposição só vive enquanto a página está aberta: um X preto sobre a análise de obras seria ruído.
    pintarMapa();
  });

  desmontarAnterior = () => {
    token++;
    cancelar();
    cancelarPedidos();
    controleDePropriedades.desmontar();
    opcoes.aoAtualizarMapa?.(null);
  };
  return desmontarAnterior;
}

/** As linhas do CSV: uma por propriedade afetada, com os tempos antes e depois e o efeito. */
export function linhasDoCsv(r: ResultadoInterdicao, via: string): Record<string, string>[] {
  return r.afetadas.map((a) => ({
    "Via interditada": via,
    Propriedade: a.upaId,
    Município: a.municipio,
    Cadeia: NOME_DA_CADEIA[a.cadeia],
    "Valor da produção (R$/ano)": num(a.valorRS, 2),
    "Tempo até a sede antes (min)": num(a.antesMin, 1),
    "Tempo até a sede depois (min)": Number.isFinite(a.depoisMin) ? num(a.depoisMin, 1) : "sem acesso",
    "Acréscimo (min)": Number.isFinite(a.acrescimoMin) ? num(a.acrescimoMin, 1) : "sem acesso",
    Efeito: ROTULO_EFEITO[a.efeito],
    "Base da produção": VINTAGE_LUPA,
  }));
}

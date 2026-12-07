// Ranking de trechos (FR-041 a FR-049): lista ordenada por score com filtros, busca, "seguir mapa" e seleção.
//
// VIRTUALIZAÇÃO (FR-047). Com 2.804 segmentos, o DOM guarda só a janela visível mais uma margem, com teto duro de
// `MAX_LINHAS` linhas de quatro elementos cada. Cada linha tem altura fixa, então a posição vem de aritmética.
//
// TECLADO (C-9). A área de rolagem é um `listbox` focável e as linhas são `option` que nunca recebem foco (padrão
// `aria-activedescendant`). Setas, Home, End, PageUp/PageDown movem a linha ativa; Enter ou Espaço a seleciona.
//
// TRÊS ZONAS (orientação do Raul, 2026-11-21): filtros à esquerda; o contador, os trechos por classe e o atalho para a
// calibração à direita; a lista embaixo, com LINHAS DE UMA LINHA SÓ (`ALTURA_LINHA_ZONA_PX`), em colunas, enchendo a
// altura da zona. A virtualização e o teclado são os mesmos: só a altura da linha muda, e ela é a única constante da
// aritmética. Sem `zonas`, a página é a de sempre, com as linhas de três linhas de texto.
//
// HTML custom (D-029): sem Calcite. Combobox e switch vêm de `common/Controles.ts`.

import { reais } from "../../config/fatores";
import { MUNICIPIOS } from "../../config/municipios";
import { CLASSES_PRIORIDADE } from "../../config/theme";
import { ordenar, type CriterioOrdem } from "../../domain/ranking";
import type { ClassePrioridade, ClasseSuperficie, SegmentoComScore } from "../../domain/types";
import { contagemPorClasse, segmentosVisiveis } from "../../state/selectors";
import { assinar, atualizar, store, type Filtros } from "../../state/store";
import { criarCombo, criarInput, criarSelect, criarSwitch, type ElementoCombo } from "../common/Controles";
import { definirVintageChip, TAG_VINTAGE_CHIP } from "../common/VintageChip";

export const TITULO_RANKING = "Ranking de trechos";
/** Altura fixa de cada linha (px): 3 linhas de texto com respiro. */
export const ALTURA_LINHA_PX = 68;
/** Altura da linha na zona de baixo: uma linha de texto, as três informações lado a lado. */
export const ALTURA_LINHA_ZONA_PX = 36;
/** Linhas extras montadas acima e abaixo da janela visível. */
export const SOBRELEITURA = 2;
/** Teto de linhas no DOM, qualquer que seja a altura da tela. */
export const MAX_LINHAS = 14;
/** Espera após a última tecla da busca antes de filtrar 2.800 segmentos e refazer o efeito no mapa. */
export const ATRASO_BUSCA_MS = 200;

const SUPERFICIES: ClasseSuperficie[] = ["Pavimentada", "Cascalho", "Terra"];
const ORDENS: { valor: CriterioOrdem; rotulo: string }[] = [
  { valor: "score", rotulo: "Score (maior primeiro)" },
  { valor: "extensao", rotulo: "Extensão (maior primeiro)" },
  { valor: "nUpas", rotulo: "Propriedades atendidas (mais primeiro)" },
  { valor: "producao", rotulo: "Valor da produção (maior primeiro)" },
];

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, classe?: string, texto?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (classe !== undefined) e.className = classe;
  if (texto !== undefined) e.textContent = texto;
  return e;
};

const inteiro = (n: number): string => n.toLocaleString("pt-BR");
const decimal = (n: number): string => n.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const corDaClasse = (c: ClassePrioridade): string => CLASSES_PRIORIDADE.find((x) => x.nome === c)?.cor ?? "currentColor";

/** Texto do contador (FR-048). */
export function textoContador(mostrados: number, total: number, seguindoMapa: boolean): string {
  const base = `${inteiro(mostrados)} de ${inteiro(total)} ${total === 1 ? "segmento" : "segmentos"}`;
  return seguindoMapa ? `${base}, na área visível do mapa` : base;
}

/** Os três textos de uma linha (posição 1-based). */
export function textosDaLinha(seg: SegmentoComScore, posicao: number): { cab: string; tit: string; meta: string } {
  return {
    cab: `${inteiro(posicao)}º · Score ${seg.score} · ${seg.classe}`,
    tit: `${seg.municipios.join(", ")} · ${decimal(seg.extensaoKm)} km · ${seg.id}`,
    meta: `${inteiro(seg.nUpas)} ${seg.nUpas === 1 ? "propriedade" : "propriedades"} · ${reais(seg.producaoValorRS)}/ano`,
  };
}

export const idDaLinha = (segId: string): string => `iea-rk-${segId}`;

export interface OpcoesRanking {
  aoSelecionar?: (idSegmento: string) => void;
  /** Os contêineres das zonas da direita e de baixo (`Shell.zonasDaPagina`). Sem eles, tudo empilha em `container`. */
  zonas?: { resultados: HTMLElement; tabela: HTMLElement };
}

/** O que `montarRankingPanel` devolve: limpeza e o gancho de remedição ao voltar de um pool escondido. */
export interface RankingPanelMontado {
  desmontar: () => void;
  /** Painel saiu do pool escondido (deixou de ser `display:none`): remede `area.clientHeight` e redesenha. */
  aoMostrar: () => void;
}

let desmontarAnterior: (() => void) | undefined;

export function montarRankingPanel(container: HTMLElement, opcoes: OpcoesRanking = {}): RankingPanelMontado {
  desmontarAnterior?.();
  definirVintageChip();
  const nasZonas = opcoes.zonas !== undefined;
  const alturaLinha = nasZonas ? ALTURA_LINHA_ZONA_PX : ALTURA_LINHA_PX;

  const raiz = el("section", "iea-ranking");
  raiz.setAttribute("aria-label", TITULO_RANKING);

  // --- Controles -----------------------------------------------------------------------------------------
  const buscaCfg = criarInput({
    rotulo: "Buscar por trecho ou município",
    placeholder: "Ex.: Guapiaçu ou SEG-0012",
    limpavel: true,
  });
  const busca = buscaCfg.input;
  busca.dataset["filtro"] = "termo";

  const envolventeDoCombo = el("div", "iea-ranking__combos");
  const criarComboDoFiltro = (chave: string, rotulo: string, itens: readonly { valor: string; texto: string }[]): ElementoCombo => {
    const cfg = criarCombo({ campo: chave, rotulo, itens: itens.map((i) => ({ valor: i.valor, rotulo: i.texto })) });
    envolventeDoCombo.append(cfg.envelope);
    return cfg.elemento;
  };
  const cbMunicipios = criarComboDoFiltro("municipios", "Município", MUNICIPIOS.map((m) => ({ valor: m.nome, texto: m.nome })));
  const cbClasses = criarComboDoFiltro("classes", "Classe de prioridade", CLASSES_PRIORIDADE.map((c) => ({ valor: c.nome, texto: c.nome })));
  const cbSuperficies = criarComboDoFiltro("superficies", "Superfície", SUPERFICIES.map((s) => ({ valor: s, texto: s })));

  const seletorOrdemCfg = criarSelect({
    rotulo: "Ordenar por",
    opcoes: ORDENS.map((o) => ({ valor: o.valor, rotulo: o.rotulo })),
  });
  const seletorOrdem = seletorOrdemCfg.select;
  seletorOrdem.dataset["filtro"] = "ordem";

  const seguirCfg = criarSwitch({ campo: "seguir", rotulo: "Seguir o mapa: só o que aparece na tela" });
  const seguir = seguirCfg.input;
  seguir.dataset["filtro"] = "seguir";

  const limpar = el("button", "iea-botao");
  limpar.type = "button";
  limpar.dataset["acao"] = "limpar";
  limpar.textContent = "Limpar filtros";

  const filtros = el("div", "iea-ranking__filtros");
  filtros.append(buscaCfg.envelope, envolventeDoCombo, seletorOrdemCfg.envelope, seguirCfg.envelope, limpar);

  // --- Contador (FR-048) e chip de vintage (C-2) ----------------------------------------------------------
  const contador = el("p", "iea-ranking__contador");
  contador.setAttribute("aria-live", "polite");
  contador.setAttribute("aria-atomic", "true");
  const chip = document.createElement(TAG_VINTAGE_CHIP);
  chip.classList.add("iea-chip-vintage");

  // --- Lista virtualizada -----------------------------------------------------------------------------------
  const vazio = el("p", "iea-aviso iea-ranking__vazio");
  vazio.hidden = true;
  const area = el("div", "iea-ranking__area");
  area.setAttribute("role", "listbox");
  area.setAttribute("aria-label", "Trechos, do maior para o menor pelo critério escolhido. Use as setas para percorrer e Enter para abrir.");
  area.tabIndex = 0;
  // No painel único a área tem teto fixo; na zona de baixo, quem dá a altura é a zona (a área enche o espaço).
  if (!nasZonas) area.style.maxHeight = `${(MAX_LINHAS - 2 * SOBRELEITURA) * alturaLinha}px`;
  else area.classList.add("iea-grade__rolagem", "iea-ranking__area--zona");
  const trilho = el("div", "iea-ranking__trilho");
  area.append(trilho);

  // --- Resumo: trechos por classe e o caminho até a calibração ----------------------------------------------
  const classes = el("div", "iea-ranking__classes");
  const notaCalibracao = el("p", "iea-ranking__nota", "A ordem padrão é a da nota de cada trecho, que vem da calibração de pesos.");
  const botaoCalibracao = el("button", "iea-botao", "Abrir a calibração");
  botaoCalibracao.type = "button";
  botaoCalibracao.dataset["acao"] = "calibracao";
  botaoCalibracao.addEventListener("click", () => atualizar({ pagina: "pesos" }));
  const resumo = el("section", "iea-ranking iea-ranking__resumo");
  resumo.setAttribute("aria-label", `${TITULO_RANKING}: resumo`);
  resumo.append(contador, classes, chip, notaCalibracao, botaoCalibracao);

  // --- A lista ------------------------------------------------------------------------------------------------
  const listaSecao = el("section", "iea-ranking iea-grade iea-ranking__lista");
  listaSecao.setAttribute("aria-label", `${TITULO_RANKING}: lista`);
  const barra = el("div", "iea-grade__ferramentas");
  barra.append(el("p", "iea-grade__contagem", "Clique num trecho para abrir a ficha. No teclado: setas para percorrer, Enter para abrir."));
  const cabecalho = el("div", "iea-ranking__cabecalho");
  cabecalho.setAttribute("aria-hidden", "true"); // o listbox já anuncia cada linha inteira
  cabecalho.append(el("span", undefined, "Posição · nota · classe"), el("span", undefined, "Trecho: município · extensão · código"), el("span", undefined, "Atendimento"));
  listaSecao.append(barra, cabecalho, vazio, area);

  raiz.append(filtros);
  if (opcoes.zonas === undefined) {
    raiz.append(resumo, listaSecao);
  } else {
    opcoes.zonas.resultados.replaceChildren(resumo);
    opcoes.zonas.tabela.replaceChildren(listaSecao);
  }
  container.replaceChildren(raiz);

  // --- Estado -----------------------------------------------------------------------------------------------
  let ordem: CriterioOrdem = "score";
  let lista: SegmentoComScore[] = [];
  let baseVista: SegmentoComScore[] | null = null;
  let ordemVista: CriterioOrdem | null = null;
  let ativo = -1;
  let timerBusca: ReturnType<typeof setTimeout> | undefined;
  let quadro = 0;
  let filtrosVistos = store.filtros;
  let selecionadoVisto = store.selecionado;
  let seguirVisto = store.seguirMapa;

  const alturaVisivel = (): number => (area.clientHeight > 0 ? area.clientHeight : 6 * alturaLinha);
  const indiceDe = (id: string | null): number => (id === null ? -1 : lista.findIndex((s) => s.id === id));

  const recalcularLista = (): boolean => {
    const base = segmentosVisiveis();
    if (base === baseVista && ordem === ordemVista) return false;
    baseVista = base;
    ordemVista = ordem;
    lista = ordenar(base, ordem);
    return true;
  };

  const criarLinha = (seg: SegmentoComScore, i: number): HTMLElement => {
    const t = textosDaLinha(seg, i + 1);
    const linha = el("div", "iea-linha");
    linha.id = idDaLinha(seg.id);
    linha.setAttribute("role", "option");
    linha.setAttribute("aria-selected", String(seg.id === store.selecionado));
    linha.setAttribute("aria-posinset", String(i + 1));
    linha.setAttribute("aria-setsize", String(lista.length));
    linha.dataset.id = seg.id;
    linha.dataset.classe = seg.classe;
    if (i === ativo) linha.classList.add("iea-linha--ativa");
    if (seg.id === store.selecionado) linha.classList.add("iea-linha--selecionada");
    linha.style.top = `${i * alturaLinha}px`;
    linha.style.height = `${alturaLinha}px`;
    linha.style.borderLeftColor = corDaClasse(seg.classe);
    linha.append(el("span", "iea-linha__cab", t.cab), el("span", "iea-linha__tit", t.tit), el("span", "iea-linha__meta", t.meta));
    return linha;
  };

  const desenhar = (): void => {
    trilho.style.height = `${lista.length * alturaLinha}px`;
    const primeira = Math.max(0, Math.floor(area.scrollTop / alturaLinha) - SOBRELEITURA);
    const qtd = Math.min(MAX_LINHAS, Math.ceil(alturaVisivel() / alturaLinha) + 2 * SOBRELEITURA);
    const ultima = Math.min(lista.length, primeira + qtd);
    const linhas: HTMLElement[] = [];
    for (let i = primeira; i < ultima; i++) linhas.push(criarLinha(lista[i]!, i));
    trilho.replaceChildren(...linhas);
    const linhaAtiva = ativo >= 0 ? lista[ativo] : undefined;
    if (linhaAtiva !== undefined && ativo >= primeira && ativo < ultima) area.setAttribute("aria-activedescendant", idDaLinha(linhaAtiva.id));
    else area.removeAttribute("aria-activedescendant");
  };

  const agendarDesenho = (): void => {
    if (quadro !== 0) return;
    quadro = requestAnimationFrame(() => {
      quadro = 0;
      desenhar();
    });
  };

  const rolarPara = (i: number, centralizar: boolean): void => {
    const topo = i * alturaLinha;
    const h = alturaVisivel();
    if (centralizar) area.scrollTop = Math.max(0, topo - (h - alturaLinha) / 2);
    else if (topo < area.scrollTop) area.scrollTop = topo;
    else if (topo + alturaLinha > area.scrollTop + h) area.scrollTop = topo + alturaLinha - h;
  };

  /** Os trechos da lista por classe, com a extensão somada (trechos são distintos: somar km é honesto). */
  const pintarClasses = (): void => {
    const n = contagemPorClasse(lista);
    const kmPor: Record<string, number> = {};
    for (const s of lista) kmPor[s.classe] = (kmPor[s.classe] ?? 0) + s.extensaoKm;
    classes.replaceChildren(
      ...CLASSES_PRIORIDADE.map((k) => {
        const c = el("div", "iea-ranking__classe");
        c.dataset["classe"] = k.nome;
        const rot = el("span", "iea-ranking__classe-rotulo");
        const marca = el("span", "iea-ranking__marca");
        marca.style.background = k.cor;
        marca.setAttribute("aria-hidden", "true");
        rot.append(marca, k.nome);
        c.append(rot, el("strong", "iea-ranking__classe-valor", inteiro(n[k.nome as ClassePrioridade])), el("span", "iea-ranking__classe-detalhe", `${decimal(kmPor[k.nome] ?? 0)} km`));
        return c;
      }),
    );
  };

  const atualizarTextos = (): void => {
    const total = Math.max(0, store.segmentos.length - (store.contexto?.principalDe.size ?? 0));
    if (store.contexto === null) {
      contador.textContent = "Carregando o cenário…";
      vazio.hidden = true;
      return;
    }
    contador.textContent = textoContador(lista.length, total, store.seguirMapa);
    pintarClasses();
    const semResultado = lista.length === 0;
    vazio.hidden = !semResultado;
    vazio.textContent = store.seguirMapa
      ? "Nenhum trecho corresponde aos filtros na área visível do mapa. Afaste o mapa ou limpe os filtros."
      : "Nenhum trecho corresponde aos filtros. Limpe os filtros para ver a lista completa.";
    area.hidden = semResultado;
  };

  // --- Controles <-> store ---------------------------------------------------------------------------------
  const lerItens = (c: ElementoCombo): string[] => c.selectedItems.map((i) => i.value);

  const sincronizarControles = (): void => {
    const f = store.filtros;
    if ((busca.value ?? "") !== (f.termo ?? "")) busca.value = f.termo ?? "";
    const marcar = (c: HTMLElement, valores: readonly string[] | undefined): void => {
      for (const item of c.querySelectorAll<HTMLElement & { selected: boolean }>(".iea-combo__item")) {
        const quer = valores?.includes(item.getAttribute("value") ?? "") ?? false;
        if (item.selected !== quer) item.selected = quer;
      }
    };
    marcar(cbMunicipios, f.municipios);
    marcar(cbClasses, f.classes);
    marcar(cbSuperficies, f.superficies);
    if (seguir.checked !== store.seguirMapa) seguir.checked = store.seguirMapa;
    if (seletorOrdem.value !== ordem) seletorOrdem.value = ordem;
  };

  const aplicarFiltrosDosControles = (): void => {
    clearTimeout(timerBusca);
    const f: Filtros = {
      municipios: lerItens(cbMunicipios),
      classes: lerItens(cbClasses) as ClassePrioridade[],
      superficies: lerItens(cbSuperficies) as ClasseSuperficie[],
      termo: String(busca.value ?? ""),
    };
    atualizar({ filtros: f });
  };

  for (const c of [cbMunicipios, cbClasses, cbSuperficies]) c.addEventListener("change", aplicarFiltrosDosControles);
  busca.addEventListener("input", () => {
    clearTimeout(timerBusca);
    timerBusca = setTimeout(aplicarFiltrosDosControles, ATRASO_BUSCA_MS);
  });
  busca.addEventListener("change", aplicarFiltrosDosControles);
  seguir.addEventListener("change", () => atualizar({ seguirMapa: seguir.checked }));
  seletorOrdem.addEventListener("change", () => {
    const v = String(seletorOrdem.value) as CriterioOrdem;
    if (!ORDENS.some((o) => o.valor === v) || v === ordem) return;
    ordem = v;
    reagir();
  });
  limpar.addEventListener("click", () => {
    clearTimeout(timerBusca);
    atualizar({ filtros: {}, seguirMapa: false });
    sincronizarControles();
  });

  // --- Seleção e teclado -----------------------------------------------------------------------------------
  const escolher = (i: number): void => {
    const seg = lista[i];
    if (seg === undefined) return;
    ativo = i;
    if (opcoes.aoSelecionar !== undefined) opcoes.aoSelecionar(seg.id);
    else atualizar({ selecionado: seg.id });
    desenhar();
  };

  area.addEventListener("click", (ev) => {
    const alvo = (ev.target as HTMLElement).closest<HTMLElement>(".iea-linha");
    const id = alvo?.dataset["id"];
    if (id === undefined) return;
    const i = indiceDe(id);
    if (i >= 0) escolher(i);
  });

  area.addEventListener("keydown", (ev) => {
    if (lista.length === 0) return;
    const passo = Math.max(1, Math.floor(alturaVisivel() / alturaLinha) - 1);
    let destino = ativo < 0 ? 0 : ativo;
    switch (ev.key) {
      case "ArrowDown":
        destino = ativo < 0 ? 0 : Math.min(lista.length - 1, ativo + 1);
        break;
      case "ArrowUp":
        destino = Math.max(0, ativo - 1);
        break;
      case "PageDown":
        destino = Math.min(lista.length - 1, Math.max(0, ativo) + passo);
        break;
      case "PageUp":
        destino = Math.max(0, Math.max(0, ativo) - passo);
        break;
      case "Home":
        destino = 0;
        break;
      case "End":
        destino = lista.length - 1;
        break;
      case "Enter":
      case " ":
        ev.preventDefault();
        if (ativo >= 0) escolher(ativo);
        return;
      default:
        return;
    }
    ev.preventDefault();
    ativo = destino;
    rolarPara(destino, false);
    desenhar();
  });

  area.addEventListener("scroll", agendarDesenho, { passive: true });

  // --- Reação à store -----------------------------------------------------------------------------------------
  const reagir = (manterPosicao = false): void => {
    if (recalcularLista()) {
      const i = indiceDe(store.selecionado);
      ativo = i;
      if (i >= 0) rolarPara(i, true);
      else if (!manterPosicao) area.scrollTop = 0;
      else area.scrollTop = Math.min(area.scrollTop, Math.max(0, lista.length * alturaLinha - alturaVisivel()));
    }
    atualizarTextos();
    if (!area.hidden) desenhar();
  };

  const cancelar = assinar((e) => {
    const filtrosMudaram = e.filtros !== filtrosVistos;
    const selecionadoMudou = e.selecionado !== selecionadoVisto;
    const seguirMudou = e.seguirMapa !== seguirVisto;
    filtrosVistos = e.filtros;
    selecionadoVisto = e.selecionado;
    seguirVisto = e.seguirMapa;
    if (filtrosMudaram || seguirMudou) sincronizarControles();
    reagir(!filtrosMudaram && !seguirMudou);
    if (selecionadoMudou && e.selecionado !== null) {
      const i = indiceDe(e.selecionado);
      if (i >= 0) {
        ativo = i;
        rolarPara(i, false);
        desenhar();
      }
    } else if (selecionadoMudou) {
      desenhar();
    }
  });

  sincronizarControles();
  reagir();

  desmontarAnterior = () => {
    cancelar();
    clearTimeout(timerBusca);
    if (quadro !== 0) cancelAnimationFrame(quadro);
  };
  return { desmontar: desmontarAnterior, aoMostrar: desenhar };
}

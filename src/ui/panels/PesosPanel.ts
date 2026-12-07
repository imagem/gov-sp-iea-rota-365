// Calibração de pesos: o que deve pesar na prioridade de uma estrada (FR-019 a FR-028; refeito em 2026-11-21).
//
// A versão anterior eram seis sliders "F1 · Propriedades atendidas", de 0 a 10, e uma lista dos dez primeiros. O
// parceiro não via para que servia: "even changing the params, it is confuse to use. The controls are not
// suggestive". Faltavam duas coisas, e as duas estão aqui agora:
//
//  1. O QUE CADA CONTROLE MEDE E O QUE ELE MUDA, antes de mexer. Os perfis são botões com uma frase do que
//     priorizam; cada critério tem um título em linguagem comum, a frase do que sobe quando ele pesa mais, e o
//     valor dito como palavra e fatia da nota ("Muito · 21% da nota"), não como "8".
//  2. O EFEITO, depois de mexer: do que a nota é feita (uma barra), por que o 1º lugar é o 1º (os pontos de cada
//     critério), quantos trechos há em cada classe e quantas posições cada trecho subiu ou desceu — sempre contra o
//     Equilibrado, uma referência fixa, e não contra o último passo, que muda a cada clique.
//
// O painel também diz ONDE a calibração age — inclusive na ordem das obras de perenização, que passou a seguir a
// nota (`domain/obras.ts`); antes não seguia, e quem mexia nos pesos olhando as obras não via nada mudar.
//
// TRÊS ZONAS (orientação do Raul): perfis e critérios à esquerda; o efeito à direita; o ranking embaixo. Sem
// `zonas`, as três partes empilham no mesmo contêiner. Fala só com a store: o mapa e as outras páginas reagem à
// mesma mudança de estado (`map/sincronia`, `state/selectors`), então nunca divergem.
//
// HTML custom (D-029). Teclado: `<input type="range">` responde a setas/Home/End e anuncia `aria-valuetext`; o
// tooltip da regra técnica abre por foco no botão de informação (C-9).

import { FRASE_DO_FATOR, NOMES_FATORES, PERGUNTA_DO_FATOR, TITULO_PESOS, regraDeNormalizacao } from "../../config/fatores";
import { CLASSES_PRIORIDADE } from "../../config/theme";
import { explicarLider, nivelDoPeso, participacoes, variacaoDePosicao } from "../../domain/calibracao";
import type { ContextoNormalizacao } from "../../domain/scoring";
import type { ClassePrioridade, SegmentoComScore, SegmentoRota } from "../../domain/types";
import { DESCRICAO_DO_PERFIL, IDS_FATORES, PERFIL_PADRAO, PERFIS, perfilDe, type IdFator, type NomePerfil, type PesoSet } from "../../domain/weights";
import {
  classesPorVia,
  contagemPorClasse,
  contarMudancasDeClasse,
  filtrarSegmentos,
  pontuar,
  segmentosPontuados,
  segmentosVisiveis,
} from "../../state/selectors";
import { assinar, atualizar, LIMITE_PESO, store } from "../../state/store";
import { criarAviso, criarSlider, criarTooltip, ligarTooltip } from "../common/Controles";

/** Quanto tempo o aviso de mudança de classe fica na tela depois da última alteração. */
export const DURACAO_AVISO_MS = 5000;
/** Quantos trechos a tabela de baixo lista. */
export const TAMANHO_RANKING = 50;

export interface OpcoesPesos {
  /** Os contêineres das zonas da direita e de baixo (`Shell.zonasDaPagina`). Sem eles, tudo empilha em `container`. */
  zonas?: { resultados: HTMLElement; tabela: HTMLElement };
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, classe?: string, texto?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (classe !== undefined) e.className = classe;
  if (texto !== undefined) e.textContent = texto;
  return e;
};

const numero = (n: number): string => n.toLocaleString("pt-BR");
const corDaClasse = (c: ClassePrioridade): string => CLASSES_PRIORIDADE.find((k) => k.nome === c)?.cor ?? "#78909c";

/** Mora no domínio (as Obras também a usam); reexportada aqui para quem já a importava deste painel. */
export { perfilDe };

/**
 * FR-028. Quando a resposta é zero, o aviso ainda diz algo útil: perfis como "Foco em produção" e "Foco em
 * custo" reordenam o ranking sem trocar nenhum trecho de faixa, e o usuário precisa saber que a tela respondeu.
 */
export function textoMudancaDeClasse(n: number): string {
  if (n === 0) return "Nenhum segmento mudou de classe. A ordem do ranking pode ter mudado dentro das classes.";
  return n === 1 ? "1 segmento mudou de classe" : `${numero(n)} segmentos mudaram de classe`;
}

/** "▲ 3", "▼ 12", "=" ou "novo" (sem posição na referência). */
const textoVariacao = (d: number | null | undefined): string =>
  d === null || d === undefined ? "novo" : d > 0 ? `▲ ${numero(d)}` : d < 0 ? `▼ ${numero(-d)}` : "=";

// O ranking do Equilibrado com os mesmos filtros: a referência da comparação. Um cálculo por cenário e filtro, não por
// gesto no slider — os pesos mudam a cada passo, a referência não.
let memoReferencia:
  | { segmentos: readonly SegmentoRota[]; filtros: object; ctx: ContextoNormalizacao; janela: unknown; lista: SegmentoComScore[] }
  | undefined;
function rankingDeReferencia(): SegmentoComScore[] {
  const ctx = store.contexto;
  if (ctx === null) return [];
  const janela = store.seguirMapa ? store.janelaMapa : null;
  const m = memoReferencia;
  if (m !== undefined && m.segmentos === store.segmentos && m.filtros === store.filtros && m.ctx === ctx && m.janela === janela) return m.lista;
  const lista = filtrarSegmentos(pontuar(store.segmentos, PERFIS[PERFIL_PADRAO], ctx), store.filtros, ctx, janela);
  memoReferencia = { segmentos: store.segmentos, filtros: store.filtros, ctx, janela, lista };
  return lista;
}

let desmontarAnterior: (() => void) | undefined;

export function montarPesosPanel(container: HTMLElement, opcoes: OpcoesPesos = {}): void {
  desmontarAnterior?.();

  // --- À esquerda: perfis e critérios --------------------------------------------------------------------------
  const raiz = el("section", "iea-pesos");
  raiz.setAttribute("aria-label", TITULO_PESOS);
  const intro = el(
    "p",
    "iea-pesos__intro",
    "A nota de cada trecho de estrada, de 0 a 100, soma seis critérios. Aqui você decide quanto cada um vale: as cores das estradas no mapa, o ranking de trechos e a ficha de cada trecho se recalculam na hora.",
  );

  const tituloPerfis = el("h3", "iea-pesos__subtitulo", "Comece por um perfil");
  const perfis = el("div", "iea-pesos__perfis");
  perfis.setAttribute("role", "group");
  perfis.setAttribute("aria-label", "Perfis de calibração");
  const botoesPerfil = new Map<NomePerfil, HTMLButtonElement>();
  for (const nome of Object.keys(PERFIS) as NomePerfil[]) {
    const b = el("button", "iea-pesos__perfil");
    b.type = "button";
    b.dataset["perfil"] = nome;
    b.append(el("strong", "iea-pesos__perfil-nome", nome), el("span", "iea-pesos__perfil-frase", DESCRICAO_DO_PERFIL[nome]));
    botoesPerfil.set(nome, b);
    perfis.append(b);
  }
  const perfilAtual = el("p", "iea-pesos__perfil-atual");
  perfilAtual.dataset["campo"] = "perfil-atual";

  const tituloFatores = el("h3", "iea-pesos__subtitulo", "Ou ajuste cada critério");
  const grupo = el("div", "iea-pesos__fatores");
  grupo.setAttribute("role", "group");
  grupo.setAttribute("aria-label", "Quanto cada critério pesa na nota");
  const sliders = new Map<IdFator, { input: HTMLInputElement; valor: HTMLElement }>();
  const regras = new Map<IdFator, { tooltip: HTMLElement; botao: HTMLButtonElement; desligar: () => void }>();

  for (const id of IDS_FATORES) {
    const linha = el("div", "iea-fator");
    linha.dataset["fator"] = id;
    const idBotao = `iea-regra-${id}`;
    const sliderCfg = criarSlider({ campo: id, fator: id, rotulo: PERGUNTA_DO_FATOR[id], min: 0, max: LIMITE_PESO, passo: 1, valor: store.pesos[id], ticks: 1 });
    sliders.set(id, { input: sliderCfg.input, valor: sliderCfg.valor });

    // A regra técnica (percentis, saturação) continua a um foco de distância, para quem quer conferir a conta.
    const info = el("button", "iea-botao-info");
    info.type = "button";
    info.id = idBotao;
    info.dataset["fator"] = id;
    info.textContent = "ⓘ";
    const tooltip = criarTooltip({ idAlvo: idBotao, texto: "", campo: `tooltip-${id}` });
    const desligar = ligarTooltip(info, tooltip);
    regras.set(id, { tooltip, botao: info, desligar });
    const cab = sliderCfg.envelope.querySelector(".iea-slider-caixa__cab");
    cab?.insertBefore(info, cab.querySelector(".iea-slider-caixa__valor"));

    const escala = el("div", "iea-fator__escala");
    escala.setAttribute("aria-hidden", "true");
    escala.append(el("span", undefined, "não conta"), el("span", undefined, "decisivo"));
    // O nome curto, com a cor do critério: é como a legenda e o 1º colocado, à direita, chamam este controle.
    const nomeCurto = el("p", "iea-fator__nome");
    const amostra = el("span", `iea-pesos__amostra iea-pesos__parte--${id}`);
    amostra.setAttribute("aria-hidden", "true");
    nomeCurto.append(amostra, NOMES_FATORES[id]);
    linha.append(nomeCurto, sliderCfg.envelope, escala, el("p", "iea-fator__frase", FRASE_DO_FATOR[id]), tooltip);
    grupo.append(linha);
  }

  const restaurar = el("button", "botao", "Restaurar padrão");
  restaurar.type = "button";
  restaurar.dataset["acao"] = "restaurar";
  const desfazer = el("button", "botao", "Desfazer");
  desfazer.type = "button";
  desfazer.dataset["acao"] = "desfazer";
  desfazer.disabled = true;
  const acoes = el("div", "iea-pesos__acoes");
  acoes.append(restaurar, desfazer);

  // Aviso de mudança de classe (FR-028), dentro de uma região aria-live. Fica junto dos controles: é a resposta
  // imediata ao gesto, e é lá que a pessoa está olhando.
  const regiaoAviso = el("div", "iea-pesos__regiao-aviso");
  regiaoAviso.setAttribute("aria-live", "polite");
  regiaoAviso.setAttribute("aria-atomic", "true");
  const aviso = criarAviso({ tipo: "info", dispensavel: true });
  aviso.classList.add("iea-pesos__aviso");
  regiaoAviso.append(aviso);
  const mensagem = aviso.querySelector(".iea-aviso__mensagem")!;

  raiz.append(intro, tituloPerfis, perfis, perfilAtual, tituloFatores, grupo, acoes, regiaoAviso);

  // --- À direita: o efeito -------------------------------------------------------------------------------------
  const efeito = el("section", "iea-pesos iea-pesos__efeito");
  efeito.setAttribute("aria-label", `${TITULO_PESOS}: efeito`);
  const composicao = el("div", "iea-pesos__composicao");
  composicao.setAttribute("aria-hidden", "true"); // a legenda, logo abaixo, diz o mesmo em texto
  const partes = new Map<IdFator, HTMLElement>();
  for (const id of IDS_FATORES) {
    const parte = el("span", `iea-pesos__parte iea-pesos__parte--${id}`);
    parte.dataset["fator"] = id;
    partes.set(id, parte);
    composicao.append(parte);
  }
  const legenda = el("ul", "iea-pesos__legenda");
  legenda.setAttribute("aria-label", "Fatia de cada critério na nota");

  const lider = el("div", "iea-pesos__lider");
  lider.dataset["campo"] = "lider";
  lider.setAttribute("aria-live", "polite");

  const contadores = el("div", "iea-pesos__contadores");
  contadores.setAttribute("aria-live", "polite");
  contadores.setAttribute("aria-atomic", "true");
  const comparacao = el("p", "iea-pesos__nota");
  comparacao.dataset["campo"] = "comparacao";
  const ondeAge = el(
    "p",
    "iea-pesos__nota iea-pesos__onde-age",
    "Onde isto age: nas cores das estradas no mapa, no ranking de trechos, no plano, na ficha de cada trecho e na ordem das obras de perenização — a nota de cada obra é a média das notas dos seus trechos.",
  );
  ondeAge.dataset["campo"] = "onde-age";

  efeito.append(
    el("h3", "iea-pesos__subtitulo", "Do que a nota é feita"),
    composicao,
    legenda,
    el("h3", "iea-pesos__subtitulo", "Por que o 1º lugar é o 1º"),
    lider,
    el("h3", "iea-pesos__subtitulo", "Trechos por classe"),
    contadores,
    comparacao,
    ondeAge,
  );

  // --- Embaixo: o ranking ----------------------------------------------------------------------------------------
  const tabelaSecao = el("section", "iea-pesos iea-grade");
  tabelaSecao.setAttribute("aria-label", `${TITULO_PESOS}: ranking de trechos`);
  const barraTabela = el("div", "iea-grade__ferramentas");
  const contagem = el("p", "iea-grade__contagem");
  contagem.dataset["campo"] = "contagem";
  barraTabela.append(contagem);
  const tabelaRolagem = el("div", "iea-grade__rolagem");
  tabelaSecao.append(barraTabela, tabelaRolagem);

  if (opcoes.zonas === undefined) {
    raiz.append(efeito, tabelaSecao);
  } else {
    opcoes.zonas.resultados.replaceChildren(efeito);
    opcoes.zonas.tabela.replaceChildren(tabelaSecao);
  }
  container.replaceChildren(raiz);

  // --- Estado local ------------------------------------------------------------------------------------
  const pilhaDesfazer: PesoSet[] = [];
  let emGesto = false;
  /** Classes de cada via ANTES da rajada de mudanças em curso (zerado quando o aviso some). */
  let base: Map<string, ClassePrioridade> | null = null;
  let timerAviso: ReturnType<typeof setTimeout> | undefined;
  let pesosVistos = store.pesos;
  let contextoVisto = store.contexto;

  const mostrarAviso = (texto: string): void => {
    mensagem.textContent = texto;
    aviso.setAttribute("open", "");
    clearTimeout(timerAviso);
    timerAviso = setTimeout(() => {
      aviso.removeAttribute("open");
      base = null;
    }, DURACAO_AVISO_MS);
  };

  // --- Desenho -----------------------------------------------------------------------------------------
  /** Sliders, palavras, fatias e perfil marcado: tudo vem da store, nunca do último evento. */
  const desenharControles = (): void => {
    const fatias = participacoes(store.pesos);
    for (const id of IDS_FATORES) {
      const { input, valor } = sliders.get(id)!;
      const alvo = String(store.pesos[id]);
      if (input.value !== alvo) input.value = alvo;
      const nivel = nivelDoPeso(store.pesos[id]);
      valor.textContent = `${nivel} · ${fatias[id]}% da nota`;
      input.setAttribute("aria-valuetext", `${nivel}, ${fatias[id]}% da nota`);
    }
    const nome = perfilDe(store.pesos);
    for (const [n, b] of botoesPerfil) b.setAttribute("aria-pressed", String(n === nome));
    perfilAtual.textContent =
      nome === null ? "Calibração própria: nenhum perfil corresponde aos pesos atuais." : `Perfil ${nome}${nome === PERFIL_PADRAO ? ", a referência" : ""}.`;
    desfazer.disabled = pilhaDesfazer.length === 0;
  };

  const aplicar = (novos: PesoSet, empilhar: boolean): void => {
    if (IDS_FATORES.every((id) => store.pesos[id] === novos[id])) return;
    if (base === null) base = classesPorVia(segmentosPontuados(), store.contexto);
    const anterior = store.pesos;
    if (empilhar) {
      pilhaDesfazer.push({ ...anterior });
      if (pilhaDesfazer.length > 50) pilhaDesfazer.shift();
    }
    atualizar({ pesos: novos });
    if (store.pesos === anterior && empilhar) pilhaDesfazer.pop();
    desenharControles();
  };

  const desenharRegras = (): void => {
    for (const id of IDS_FATORES) {
      const r = regras.get(id)!;
      const texto = regraDeNormalizacao(id, store.contexto);
      r.tooltip.textContent = texto;
      r.botao.setAttribute("aria-label", `Regra de normalização de ${id}, ${NOMES_FATORES[id]}: ${texto}`);
    }
  };

  const desenharComposicao = (): void => {
    const fatias = participacoes(store.pesos);
    const itens: HTMLElement[] = [];
    for (const id of IDS_FATORES) {
      partes.get(id)!.style.width = `${fatias[id]}%`;
      const li = el("li", "iea-pesos__legenda-item");
      const amostra = el("span", `iea-pesos__amostra iea-pesos__parte--${id}`);
      amostra.setAttribute("aria-hidden", "true");
      li.append(amostra, el("span", "iea-pesos__legenda-nome", NOMES_FATORES[id]), el("span", "iea-pesos__legenda-pct", `${fatias[id]}%`));
      if (fatias[id] === 0) li.dataset["zero"] = "true";
      itens.push(li);
    }
    legenda.replaceChildren(...itens);
  };

  const desenharLider = (visiveis: readonly SegmentoComScore[]): void => {
    const s = visiveis[0];
    if (s === undefined) {
      lider.replaceChildren(el("p", "iea-pesos__nota", "Nenhum trecho com os filtros atuais."));
      return;
    }
    const topo = el("p", "iea-pesos__lider-topo");
    const marca = el("span", "iea-pesos__marca");
    marca.style.background = corDaClasse(s.classe);
    marca.setAttribute("aria-hidden", "true");
    topo.append(marca, el("strong", undefined, `Trecho ${s.id}`), ` · ${s.municipios.join(" / ")} · nota ${s.score}, ${s.classe}`);
    const barras = el("ul", "iea-pesos__lider-barras");
    barras.setAttribute("aria-hidden", "true"); // a frase já diz os pontos; as barras só os desenham
    for (const c of [...s.contribuicoes].filter((x) => x.pontos > 0).sort((a, b) => b.pontos - a.pontos)) {
      const li = el("li", "iea-pesos__lider-barra");
      const trilho = el("span", "iea-pesos__lider-trilho");
      const preenchido = el("span", `iea-pesos__lider-valor iea-pesos__parte--${c.id}`);
      preenchido.style.width = `${s.score > 0 ? (100 * c.pontos) / s.score : 0}%`;
      trilho.append(preenchido);
      li.append(el("span", "iea-pesos__lider-nome", NOMES_FATORES[c.id as IdFator] ?? c.id), trilho, el("span", "iea-pesos__lider-pts", String(c.pontos)));
      barras.append(li);
    }
    lider.replaceChildren(topo, el("p", "iea-pesos__lider-frase", explicarLider(s.score, s.contribuicoes)), barras);
  };

  const desenharContadores = (visiveis: readonly SegmentoComScore[], referencia: readonly SegmentoComScore[] | null): void => {
    const agora = contagemPorClasse(visiveis);
    const antes = referencia === null ? null : contagemPorClasse(referencia);
    const cartoes = el("div", "iea-pesos__classes");
    for (const k of CLASSES_PRIORIDADE) {
      const c = k.nome as ClassePrioridade;
      const cartao = el("div", "iea-pesos__classe");
      cartao.dataset["classe"] = c;
      const rotulo = el("span", "iea-pesos__classe-rotulo");
      const marca = el("span", "iea-pesos__marca");
      marca.style.background = k.cor;
      marca.setAttribute("aria-hidden", "true");
      rotulo.append(marca, c);
      let detalhe = "";
      if (antes !== null) {
        const d = agora[c] - antes[c];
        detalhe = d === 0 ? "igual ao Equilibrado" : `${d > 0 ? "+" : "−"}${numero(Math.abs(d))} vs. Equilibrado`;
      }
      cartao.append(rotulo, el("strong", "iea-pesos__classe-valor", numero(agora[c])), el("span", "iea-pesos__classe-detalhe", detalhe));
      cartoes.append(cartao);
    }
    contadores.replaceChildren(el("p", "iea-pesos__nota", `${numero(visiveis.length)} trechos de estrada com os filtros atuais.`), cartoes);
  };

  const desenharTabela = (visiveis: readonly SegmentoComScore[], variacao: Map<string, number | null> | null): void => {
    const lista = visiveis.slice(0, TAMANHO_RANKING);
    if (lista.length === 0) {
      contagem.textContent = "Nenhum trecho com os filtros atuais.";
      tabelaRolagem.replaceChildren();
      return;
    }
    contagem.textContent = `Os ${numero(lista.length)} primeiros de ${numero(visiveis.length)} trechos, pela nota com a calibração atual. Clique no trecho para abrir a ficha e vê-lo no mapa.`;
    const t = el("table", "iea-grade__tabela");
    t.dataset["campo"] = "ranking";
    const cabeca = t.createTHead().insertRow();
    const colunas: [string, boolean][] = [
      ["Nº", true],
      ["Variação", true],
      ["Trecho", false],
      ["Município(s)", false],
      ["Nota", true],
      ["Classe", false],
      ["Critério que mais soma", false],
    ];
    for (const [rotulo, numerica] of colunas) {
      const th = el("th", numerica ? "iea-grade__num" : undefined, rotulo);
      th.scope = "col";
      cabeca.append(th);
    }
    const corpo = t.createTBody();
    lista.forEach((s, i) => {
      const tr = corpo.insertRow();
      tr.dataset["id"] = s.id;
      const td = (col: string, texto: string, numerica = false): HTMLTableCellElement => {
        const c = el("td", numerica ? "iea-grade__num" : undefined, texto);
        c.dataset["col"] = col;
        return c;
      };
      const d = variacao === null ? undefined : variacao.get(s.id);
      const celVar = td("variacao", variacao === null ? "—" : textoVariacao(d), true);
      if (typeof d === "number" && d !== 0) celVar.dataset["sentido"] = d > 0 ? "subiu" : "desceu";
      const thId = el("th");
      thId.scope = "row";
      const ir = el("button", "iea-grade__ir", s.id);
      ir.type = "button";
      ir.dataset["trecho"] = s.id;
      ir.setAttribute("aria-pressed", String(store.selecionado === s.id));
      ir.title = `Abrir a ficha de ${s.id}`;
      ir.addEventListener("click", () => atualizar({ selecionado: s.id }));
      thId.append(ir);
      const classe = td("classe", "");
      const marca = el("span", "iea-pesos__marca");
      marca.style.background = corDaClasse(s.classe);
      marca.setAttribute("aria-hidden", "true");
      classe.append(marca, document.createTextNode(s.classe));
      const maior = [...s.contribuicoes].sort((a, b) => b.pontos - a.pontos)[0];
      tr.append(
        td("pos", String(i + 1), true),
        celVar,
        thId,
        td("municipios", s.municipios.join(" / ")),
        td("nota", String(s.score), true),
        classe,
        td("criterio", maior === undefined || maior.pontos === 0 ? "—" : `${NOMES_FATORES[maior.id as IdFator] ?? maior.id} · ${maior.pontos} pts`),
      );
    });
    tabelaRolagem.replaceChildren(t);
  };

  const desenharEfeito = (): void => {
    desenharComposicao();
    if (store.contexto === null) {
      lider.replaceChildren(el("p", "iea-pesos__nota", "Aguardando o cenário…"));
      contadores.replaceChildren(el("p", "iea-pesos__nota", "Aguardando o cenário…"));
      comparacao.textContent = "";
      contagem.textContent = "Aguardando o cenário…";
      tabelaRolagem.replaceChildren();
      return;
    }
    const visiveis = segmentosVisiveis();
    const naReferencia = perfilDe(store.pesos) === PERFIL_PADRAO;
    const referencia = naReferencia ? null : rankingDeReferencia();
    desenharLider(visiveis);
    desenharContadores(visiveis, referencia);
    if (referencia === null) {
      comparacao.textContent = "Você está no Equilibrado, a referência. Escolha outro perfil ou mexa num critério para ver, na tabela, o que sobe e o que desce.";
      desenharTabela(visiveis, null);
    } else {
      const mudaram = contarMudancasDeClasse(new Map(referencia.map((s) => [s.id, s.classe])), new Map(visiveis.map((s) => [s.id, s.classe])));
      comparacao.textContent = `Comparado com o Equilibrado: ${mudaram === 1 ? "1 trecho mudou" : `${numero(mudaram)} trechos mudaram`} de classe. A coluna Variação da tabela mostra quantas posições cada trecho subiu ou desceu.`;
      desenharTabela(visiveis, variacaoDePosicao(visiveis, referencia));
    }
  };

  const desenhar = (): void => {
    if (store.contexto !== contextoVisto) {
      contextoVisto = store.contexto;
      desenharRegras();
    }
    if (store.pesos !== pesosVistos) {
      pesosVistos = store.pesos;
      desenharControles();
      if (base !== null && store.contexto !== null) {
        mostrarAviso(textoMudancaDeClasse(contarMudancasDeClasse(base, classesPorVia(segmentosPontuados(), store.contexto))));
      }
    }
    desenharEfeito();
  };

  // --- Eventos -----------------------------------------------------------------------------------------
  for (const id of IDS_FATORES) {
    const { input: s } = sliders.get(id)!;
    s.addEventListener("input", () => {
      const bruto = Number(s.value);
      if (!Number.isFinite(bruto)) return;
      const v = Math.min(LIMITE_PESO, Math.max(0, Math.round(bruto)));
      const novos: PesoSet = { ...store.pesos, [id]: v };
      if (IDS_FATORES.every((f) => novos[f] === 0)) {
        mostrarAviso("Pelo menos um fator precisa ter peso maior que zero.");
        desenharControles(); // devolve o slider e o texto ao valor da store
        return;
      }
      const inicioDoGesto = !emGesto;
      emGesto = true;
      aplicar(novos, inicioDoGesto);
    });
    s.addEventListener("change", () => {
      emGesto = false;
    });
  }

  for (const [nome, b] of botoesPerfil) {
    b.addEventListener("click", () => {
      emGesto = false;
      aplicar({ ...PERFIS[nome] }, true);
    });
  }

  restaurar.addEventListener("click", () => {
    emGesto = false;
    aplicar({ ...PERFIS[PERFIL_PADRAO] }, true);
  });

  desfazer.addEventListener("click", () => {
    const anterior = pilhaDesfazer.pop();
    if (anterior === undefined) return;
    emGesto = false;
    aplicar(anterior, false);
    desenharControles();
  });

  aviso.addEventListener("aviso-fechar", () => {
    clearTimeout(timerAviso);
    base = null;
  });

  desenharControles();
  desenharRegras();
  desenharEfeito();
  const cancelar = assinar(desenhar);
  desmontarAnterior = () => {
    cancelar();
    clearTimeout(timerAviso);
    for (const r of regras.values()) r.desligar();
  };
}

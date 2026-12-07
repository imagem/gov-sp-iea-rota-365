// Plano de perenização (FR-038, FR-039): os trechos escolhidos, o que eles entregam e a exportação em CSV.
//
// Os totais vêm de `resumoDoPlano`: propriedades e valor são a UNIÃO das propriedades atendidas, não a soma por
// trecho (uma propriedade atendida por dois trechos do plano conta uma vez). O painel diz isso na tela e mostra
// quantas propriedades dependem de mais de um trecho, para o gestor poder conferir a conta.
//
// O plano guarda ids de VIAS. Se um id de cópia paralela chegar (URL, integração futura), ele é resolvido para o
// principal e deduplicado: senão o mesmo quilômetro de estrada entraria duas vezes.
//
// TRÊS ZONAS (orientação do Raul, 2026-11-21): o que é o plano e as ações (limpar, montar pelas Obras) à esquerda;
// os totais à direita; a tabela dos trechos, com o CSV, embaixo. Sem `zonas`, as três partes empilham no contêiner.
// O plano vazio aponta para as Obras de perenização, que montam um plano inteiro por orçamento de uma vez — clicar
// trecho a trecho era a queixa do parceiro sobre esta página.

import { reais } from "../../config/fatores";
import { CLASSES_PRIORIDADE } from "../../config/theme";
import { linhasDoPlano, paraCsv, resumoDoPlano } from "../../domain/plano";
import type { SegmentoComScore, Upa } from "../../domain/types";
import { cenarioAtual } from "../../data/repository";
import { assinar, atualizar, store } from "../../state/store";
import { resolverVia } from "./RotaCard";
import { definirVintageChip, TAG_VINTAGE_CHIP } from "../common/VintageChip";

export const TITULO_PLANO = "Plano de perenização";

export interface OpcoesPlano {
  /** UPAs do cenário; por padrão, as do cenário carregado. */
  upas?: readonly Upa[];
  /** "Ver": seleciona e centraliza o trecho no mapa. */
  aoSelecionar?: (idSegmento: string) => void;
  /** Os contêineres das zonas da direita e de baixo (`Shell.zonasDaPagina`). Sem eles, tudo empilha em `container`. */
  zonas?: { resultados: HTMLElement; tabela: HTMLElement };
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, classe?: string, texto?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (classe !== undefined) e.className = classe;
  if (texto !== undefined) e.textContent = texto;
  return e;
};
const botao = (acao: string, texto: string, rotuloAcessivel?: string): HTMLButtonElement => {
  const b = el("button", "iea-botao", texto);
  b.type = "button";
  b.dataset["acao"] = acao;
  if (rotuloAcessivel !== undefined) b.setAttribute("aria-label", rotuloAcessivel);
  return b;
};

const inteiro = (n: number): string => n.toLocaleString("pt-BR");
const km = (n: number): string => `${n.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km`;
const km1 = (n: number): string => n.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** Trechos do plano como vias físicas: cópia paralela vira o principal, repetição some, id desconhecido é ignorado. */
export function trechosDoPlano(ids: readonly string[] = store.plano): SegmentoComScore[] {
  const vistos = new Set<string>();
  const saida: SegmentoComScore[] = [];
  for (const id of ids) {
    const via = resolverVia(id);
    if (via === null || vistos.has(via.principal.id)) continue;
    vistos.add(via.principal.id);
    saida.push(via.principal);
  }
  return saida;
}

/** Quantas propriedades dependem de mais de um trecho do plano (as que a soma ingênua contaria em dobro). */
export function propriedadesCompartilhadas(segs: readonly SegmentoComScore[]): number {
  const contagem = new Map<string, number>();
  for (const s of segs) for (const id of s.upasAtendidas) contagem.set(id, (contagem.get(id) ?? 0) + 1);
  let n = 0;
  for (const c of contagem.values()) if (c > 1) n++;
  return n;
}

let desmontarAnterior: (() => void) | undefined;

/** Monta o painel em `container`. Devolve a função que o desmonta. */
export function montarPlanoPanel(container: HTMLElement, opcoes: OpcoesPlano = {}): () => void {
  desmontarAnterior?.();
  definirVintageChip();

  // --- À esquerda: o que é o plano e as ações ------------------------------------------------------------
  const raiz = el("section", "iea-plano");
  raiz.setAttribute("aria-label", TITULO_PLANO);
  const intro = el(
    "p",
    "iea-plano__nota",
    "O plano é a lista de trechos que você vai perenizar. A forma mais rápida de montá-lo é pelas Obras de perenização, que escolhem as obras por orçamento e as mandam para cá de uma vez; um trecho avulso entra pela ficha da rota.",
  );
  const acoes = el("div", "iea-plano__acoes");
  const irObras = botao("ir-obras", "Montar pelas Obras");
  // A família `.botao` (glass.css) é a que tem o destaque; `.iea-botao` sobrescreveria o fundo do primário.
  irObras.className = "botao botao-primario";
  irObras.addEventListener("click", () => atualizar({ pagina: "obras" }));
  const limpar = botao("limpar", "Limpar plano");
  limpar.addEventListener("click", () => {
    atualizar({ plano: [] });
    estado.textContent = "Plano esvaziado.";
    vazio.focus();
  });
  acoes.append(irObras, limpar);
  // O conteúdo é repintado; a região de aviso não: um elemento `aria-live` recriado a cada mudança não anuncia nada.
  const estado = el("p", "iea-plano__estado");
  estado.setAttribute("role", "status");
  estado.setAttribute("aria-live", "polite");
  raiz.append(intro, acoes, estado);

  // --- À direita: os totais --------------------------------------------------------------------------------
  const resultados = el("section", "iea-plano iea-plano__resultados");
  resultados.setAttribute("aria-label", `${TITULO_PLANO}: totais`);
  const vazio = el("p", "iea-plano__vazio", "Nenhum trecho no plano. Monte um pelas Obras de perenização ou use “Adicionar ao plano” na ficha da rota.");
  vazio.tabIndex = -1; // recebe o foco quando o último trecho sai, para o foco não cair no vazio
  const conteudo = el("div", "iea-plano__conteudo");
  resultados.append(vazio, conteudo);

  // --- Embaixo: a tabela dos trechos e o CSV --------------------------------------------------------------------
  const tabelaSecao = el("section", "iea-plano iea-grade");
  tabelaSecao.setAttribute("aria-label", `${TITULO_PLANO}: trechos`);
  const barraTabela = el("div", "iea-grade__ferramentas");
  const tabelaRolagem = el("div", "iea-grade__rolagem");
  tabelaSecao.append(barraTabela, tabelaRolagem);

  if (opcoes.zonas === undefined) {
    raiz.append(resultados, tabelaSecao);
  } else {
    opcoes.zonas.resultados.replaceChildren(resultados);
    opcoes.zonas.tabela.replaceChildren(tabelaSecao);
  }

  const pintar = (): void => {
    const segs = trechosDoPlano();
    limpar.disabled = segs.length === 0;

    if (segs.length === 0) {
      vazio.hidden = false;
      conteudo.replaceChildren();
      barraTabela.replaceChildren(el("p", "iea-grade__contagem", "Nenhum trecho no plano."));
      tabelaRolagem.replaceChildren();
      return;
    }
    vazio.hidden = true;
    // Só aqui: `cenarioAtual()` GERA o cenário inteiro no navegador (segundos de CPU, e um cenário que difere do artefato)
    // se ele ainda não carregou. Plano vazio ou cenário ausente nunca chega a este ponto.
    const upas = opcoes.upas ?? cenarioAtual().upas;
    const r = resumoDoPlano(segs, upas);
    const compartilhadas = propriedadesCompartilhadas(segs);

    const resumo = el("dl", "iea-campos iea-plano__resumo");
    const campo = (chave: string, rotulo: string, valor: string): void => {
      const dt = el("dt", undefined, rotulo);
      const dd = el("dd", undefined, valor);
      dd.dataset["campo"] = chave;
      resumo.append(dt, dd);
    };
    campo("trechos", "Trechos no plano", inteiro(segs.length));
    campo("km", "Extensão total", km(r.km));
    campo("upas", "Propriedades beneficiadas", inteiro(r.nUpas));
    campo("valor", "Produção atendida", `${reais(r.producaoValorRS)}/ano`);
    const chip = document.createElement(TAG_VINTAGE_CHIP);
    chip.classList.add("iea-chip-vintage");
    const nota = el(
      "p",
      "iea-plano__nota",
      compartilhadas > 0
        ? `Cada propriedade é contada uma vez: ${inteiro(compartilhadas)} ${compartilhadas === 1 ? "depende" : "dependem"} de mais de um trecho do plano.`
        : "Cada propriedade é contada uma vez, mesmo quando depende de mais de um trecho.",
    );
    nota.dataset["campo"] = "nota";
    conteudo.replaceChildren(resumo, chip, nota);

    // Barra: a contagem e o CSV (recriados a cada pintura: sem trecho, não há o que exportar).
    const contagem = el("p", "iea-grade__contagem", `${segs.length === 1 ? "1 trecho" : `${inteiro(segs.length)} trechos`} no plano, na ordem de inclusão. Clique no trecho para vê-lo no mapa.`);
    contagem.dataset["campo"] = "contagem";
    const exportar = botao("exportar", "Exportar CSV");
    exportar.addEventListener("click", () => {
      void exportarCsv(segs, upas, estado);
    });
    barraTabela.replaceChildren(contagem, exportar);

    const t = el("table", "iea-grade__tabela");
    t.dataset["campo"] = "plano";
    t.setAttribute("aria-label", "Trechos do plano, na ordem de inclusão");
    const cab = t.createTHead().insertRow();
    const colunas: [string, boolean][] = [
      ["Nº", true],
      ["Trecho", false],
      ["Município(s)", false],
      ["Extensão (km)", true],
      ["Nota", true],
      ["Classe", false],
      ["Propriedades", true],
      ["Ação", false],
    ];
    for (const [rotulo, numerica] of colunas) {
      const th = el("th", numerica ? "iea-grade__num" : undefined, rotulo);
      th.scope = "col";
      cab.append(th);
    }
    const corpo = t.createTBody();
    segs.forEach((s, i) => {
      const tr = corpo.insertRow();
      tr.dataset["id"] = s.id;
      const td = (col: string, texto: string, numerica = false): HTMLTableCellElement => {
        const x = el("td", numerica ? "iea-grade__num" : undefined, texto);
        x.dataset["col"] = col;
        return x;
      };
      const th = el("th");
      th.scope = "row";
      const ver = el("button", "iea-grade__ir", s.id);
      ver.type = "button";
      ver.dataset["acao"] = "ver";
      ver.setAttribute("aria-label", `Ver o trecho ${s.id} no mapa`);
      ver.addEventListener("click", () => {
        if (opcoes.aoSelecionar !== undefined) opcoes.aoSelecionar(s.id);
        else atualizar({ selecionado: s.id });
      });
      th.append(ver);
      const classe = td("classe", "");
      const marca = el("span", "iea-plano__marca");
      marca.style.background = CLASSES_PRIORIDADE.find((c) => c.nome === s.classe)?.cor ?? "currentColor";
      marca.setAttribute("aria-hidden", "true");
      classe.append(marca, document.createTextNode(s.classe));
      const acao = td("acao", "");
      const remover = botao("remover", "Remover", `Remover o trecho ${s.id} do plano`);
      remover.addEventListener("click", () => {
        atualizar({ plano: store.plano.filter((id) => resolverVia(id)?.principal.id !== s.id) });
        estado.textContent = `Trecho ${s.id} removido do plano.`;
        // O botão clicado saiu do DOM: o foco vai para o "Remover" que ocupou o lugar, ou para o aviso de plano vazio.
        const restantes = tabelaSecao.querySelectorAll<HTMLElement>('[data-acao="remover"]');
        (restantes[Math.min(i, restantes.length - 1)] ?? vazio).focus();
      });
      acao.append(remover);
      tr.append(td("pos", String(i + 1), true), th, td("municipios", s.municipios.join(", ")), td("km", km1(s.extensaoKm), true), td("nota", String(s.score), true), classe, td("upas", inteiro(s.nUpas), true), acao);
    });
    tabelaRolagem.replaceChildren(t);
  };

  container.replaceChildren(raiz);
  pintar();

  let plano = store.plano;
  let pesos = store.pesos;
  let segmentos = store.segmentos;
  const cancelar = assinar((e) => {
    const mudou = e.plano !== plano || e.pesos !== pesos || e.segmentos !== segmentos;
    plano = e.plano;
    pesos = e.pesos;
    segmentos = e.segmentos;
    if (mudou) pintar(); // score e classe dos trechos mudam com os pesos: o plano nunca mostra um valor velho
  });
  desmontarAnterior = cancelar;
  return cancelar;
}

/** Gera o CSV no navegador e o entrega como download. O módulo de exportação só é carregado neste momento (C-8). */
async function exportarCsv(segs: readonly SegmentoComScore[], upas: readonly Upa[], estado: HTMLElement): Promise<void> {
  try {
    const { baixarCsv, nomeDoArquivoDoPlano } = await import("../common/exportarCsv");
    const nome = nomeDoArquivoDoPlano(new Date());
    baixarCsv(nome, paraCsv(linhasDoPlano(segs, upas)));
    estado.textContent = `Arquivo ${nome} gerado neste computador.`;
  } catch (e) {
    console.warn("[IEA] falha ao exportar o plano", e);
    estado.textContent = "Não foi possível gerar o arquivo CSV.";
  }
}

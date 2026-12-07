// Seletores derivados da store, memoizados por referência.
//
// Dois níveis, para que mudar só o filtro não repontue os 2.804 segmentos:
//   segmentosPontuados  chave: (segmentos, pesos)      -> todos os segmentos com score, cópias paralelas incluídas
//   segmentosVisiveis   chave: (pontuados, filtros, seguirMapa, janelaMapa) -> a lista de ranking
//
// CÓPIAS PARALELAS: a cópia perdedora de uma via com arestas paralelas é pontuada como a principal, então
// listá-la (ou somá-la) mostraria a mesma estrada física duas vezes e dobraria propriedades e produção em
// qualquer agregado. `segmentosVisiveis` as exclui, e por isso é a ÚNICA fonte para listas, contadores e somas.
// `segmentosPontuados` as mantém porque a camada do mapa precisa do score de todas as feições.

import { compilarFiltros, porScore } from "../domain/ranking";
import { computeScore, ehCopiaParalela, type ContextoNormalizacao } from "../domain/scoring";
import type { ClassePrioridade, SegmentoComScore, SegmentoRota } from "../domain/types";
import { store, type Filtros, type Janela } from "./store";

const contadores = { pontuacao: 0, filtro: 0 };

/** Quantas vezes cada etapa foi de fato recalculada (para testar o memo e medir). */
export const contagemDeCalculos = (): { pontuacao: number; filtro: number } => ({ ...contadores });

// --- Funções puras -------------------------------------------------------------------------------------

/** Pontua todos os segmentos (cópias paralelas incluídas, cada uma como a sua principal). */
export function pontuar(segmentos: readonly SegmentoRota[], pesos: Parameters<typeof computeScore>[1], ctx: ContextoNormalizacao): SegmentoComScore[] {
  return segmentos.map((s) => ({ ...s, ...computeScore(s, pesos, ctx) }));
}

/** Ordem do ranking: score decrescente; empate pelo id, para a ordem ser estável e reproduzível (C-5). */
export const porRanking = porScore;

const caixas = new WeakMap<SegmentoRota, Janela>();
/** Caixa envolvente do segmento em graus, calculada uma vez por segmento. */
function caixaDe(s: SegmentoRota): Janela {
  let c = caixas.get(s);
  if (c === undefined) {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const caminho of s.paths)
      for (const [x, y] of caminho) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    c = [x0, y0, x1, y1];
    caixas.set(s, c);
  }
  return c;
}

const intersecta = (a: Janela, b: Janela): boolean => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];

/** Aplica filtros e, se houver, a janela do mapa. Cópias paralelas ficam de fora. */
export function filtrarSegmentos(
  pontuados: readonly SegmentoComScore[],
  filtros: Filtros,
  ctx: ContextoNormalizacao | null,
  janela: Janela | null,
): SegmentoComScore[] {
  const passa = compilarFiltros(filtros);
  const saida: SegmentoComScore[] = [];
  for (const s of pontuados) {
    if (ctx !== null && ehCopiaParalela(s, ctx)) continue;
    if (!passa(s)) continue;
    if (janela !== null && !intersecta(caixaDe(s), janela)) continue;
    saida.push(s);
  }
  return saida.sort(porRanking);
}

/** Contagem por classe de prioridade de uma lista (use a lista de `segmentosVisiveis`, sem cópias). */
export function contagemPorClasse(lista: readonly SegmentoComScore[]): Record<ClassePrioridade, number> {
  const c: Record<ClassePrioridade, number> = { Crítica: 0, Alta: 0, Média: 0, Baixa: 0 };
  for (const s of lista) c[s.classe]++;
  return c;
}

/** Classe de cada via física (cópias paralelas de fora): base para contar quantos segmentos mudaram de classe (FR-028). */
export function classesPorVia(pontuados: readonly SegmentoComScore[], ctx: ContextoNormalizacao | null): Map<string, ClassePrioridade> {
  const m = new Map<string, ClassePrioridade>();
  for (const s of pontuados) if (ctx === null || !ehCopiaParalela(s, ctx)) m.set(s.id, s.classe);
  return m;
}

/** Quantas vias mudaram de classe entre dois mapas de `classesPorVia`. Via ausente em qualquer um não conta. */
export function contarMudancasDeClasse(antes: ReadonlyMap<string, ClassePrioridade>, depois: ReadonlyMap<string, ClassePrioridade>): number {
  let n = 0;
  for (const [id, classe] of depois) {
    const a = antes.get(id);
    if (a !== undefined && a !== classe) n++;
  }
  return n;
}

// --- Memoização ----------------------------------------------------------------------------------------

let memoPont: { segmentos: readonly SegmentoRota[]; pesos: object; resultado: SegmentoComScore[] } | undefined;

/** Todos os segmentos pontuados com os pesos atuais. Cópias paralelas INCLUÍDAS: não use para listas nem somas. */
export function segmentosPontuados(): SegmentoComScore[] {
  const { segmentos, pesos, contexto } = store;
  if (contexto === null) return [];
  if (memoPont !== undefined && memoPont.segmentos === segmentos && memoPont.pesos === pesos) return memoPont.resultado;
  contadores.pontuacao++;
  const resultado = pontuar(segmentos, pesos, contexto);
  memoPont = { segmentos, pesos, resultado };
  return resultado;
}

let memoVis:
  | { base: SegmentoComScore[]; filtros: Filtros; janela: Janela | null; resultado: SegmentoComScore[] }
  | undefined;

/**
 * O ranking: vias físicas (sem cópias paralelas), filtradas, por score decrescente. Reage a `pesos`, `filtros` e,
 * com `seguirMapa`, a `janelaMapa`. Memoizado: a mesma referência volta enquanto nada disso mudar.
 */
export function segmentosVisiveis(): SegmentoComScore[] {
  const base = segmentosPontuados();
  const janela = store.seguirMapa ? store.janelaMapa : null;
  const { filtros } = store;
  if (memoVis !== undefined && memoVis.base === base && memoVis.filtros === filtros && memoVis.janela === janela) return memoVis.resultado;
  contadores.filtro++;
  const resultado = filtrarSegmentos(base, filtros, store.contexto, janela);
  memoVis = { base, filtros, janela, resultado };
  return resultado;
}

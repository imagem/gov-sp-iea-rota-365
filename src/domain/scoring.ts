// Motor de score de rota (§3.4): seis fatores normalizados em [0,1], ponderados por um PesoSet.
// Funções puras; sem SDK, sem DOM, sem estado global. A decomposição por fator é a própria explicação (C-4).

import { CLASSES_PRIORIDADE } from "../config/theme";
import type { ClassePrioridade, Contribuicao, ScoreDetalhado, SegmentoRota } from "./types";
import { IDS_FATORES, type PesoSet } from "./weights";

/** F4: declividade (em terra) a partir da qual a criticidade física satura. */
export const DECLIVIDADE_SATURACAO_PCT = 15;
/** F4: peso da declividade no composto; o restante vem da superfície. Terra íngreme (>= 15%) soma 1. */
const PESO_DECLIVIDADE_F4 = 0.6;
const PENALIDADE_SUPERFICIE_F4: Record<SegmentoRota["classeSuperficie"], number> = {
  Terra: 1,
  Cascalho: 0.5,
  Pavimentada: 0,
};

/** Parâmetros de normalização do cenário, calculados uma vez por cenário (não por segmento). */
export interface ContextoNormalizacao {
  /** p95 de `nUpas` entre as vias do cenário: saturação de F1 (relativa às outras estradas da regional) e escala do termo de contagem de F6. */
  p95Upas: number;
  /** p95 de `producaoValorRS` (R$): saturação de F2 e escala do termo de valor de F6. */
  p95Producao: number;
  /** p90 de `nUpasServico`: saturação de F5. */
  p90Servico: number;
  /** p95 do retorno por km (F6 bruto) entre as vias do cenário. */
  p95Retorno: number;
  /**
   * Cópia paralela perdedora -> segmento principal da mesma via física. Só as perdedoras têm entrada.
   * O grafo atribui os fatores a UMA cópia e zera a outra; sem isto a perdedora pontuaria como uma
   * estrada à parte de baixo valor. `computeScore` a pontua exatamente como a principal, e as listas
   * (ranking) devem contá-la fora — ver `ehCopiaParalela`.
   */
  principalDe: ReadonlyMap<string, SegmentoRota>;
}

/** Identidade da via física: mesmo par de nós (sem ordem) = mesma estrada. Mesma regra de `construirGrafo`. */
export const viaIdDe = (noA: string, noB: string): string => (noA < noB ? `${noA}|${noB}` : `${noB}|${noA}`);

/** Verdadeiro para a cópia perdedora de uma via com arestas paralelas: não é uma estrada à parte. */
export const ehCopiaParalela = (seg: SegmentoRota, ctx: ContextoNormalizacao): boolean =>
  ctx.principalDe.has(seg.id);

const clamp01 = (x: number): number => (Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0);

/** Linear de 0 a `max`; `max` não positivo (cenário degenerado) normaliza tudo para 0. */
const normLinear = (x: number, max: number): number => (max > 0 ? clamp01(x / max) : 0);

/** `log1p(x) / log1p(p)` saturado em 1. `p` não positivo normaliza tudo para 0. */
const normLog = (x: number, p: number): number => (p > 0 && x > 0 ? clamp01(Math.log1p(x) / Math.log1p(p)) : 0);

/** Percentil por interpolação linear sobre valores ordenados; determinístico. Vazio -> 0. */
function percentil(ordenados: readonly number[], p: number): number {
  const n = ordenados.length;
  if (n === 0) return 0;
  const pos = (n - 1) * p;
  const i = Math.floor(pos);
  const a = ordenados[i] ?? 0;
  const b = ordenados[Math.min(i + 1, n - 1)] ?? a;
  return a + (b - a) * (pos - i);
}

const ordenado = (valores: number[]): number[] => valores.sort((a, b) => a - b);

/**
 * F6 bruto — retorno por km.
 *
 * Cada termo é normalizado SEPARADAMENTE contra o p95 do cenário, e só então somados; depois divide-se
 * pela extensão. Uma contagem de propriedades e um valor em reais não têm a mesma grandeza: somar `nUpas`
 * a `producaoValorRS` crus seria adicionar 87 propriedades a R$ 2,49 milhões (o valor engoliria a contagem).
 * Dois números em [0,1] podem ser somados; por isso a normalização vem antes da soma. NÃO "simplificar"
 * para `(nUpas + producaoValorRS) / extensaoKm`. (Isto substitui a fórmula da §3.4, que somava um termo
 * bruto a um normalizado.)
 */
function retornoPorKm(seg: SegmentoRota, p95Upas: number, p95Producao: number): number {
  if (!(seg.extensaoKm > 0)) return 0;
  const termoUpas = normLinear(seg.nUpas, p95Upas);
  const termoValor = normLog(seg.producaoValorRS, p95Producao);
  return (termoUpas + termoValor) / seg.extensaoKm;
}

/** Vias físicas: por `viaId`, a principal é a de maior `producaoValorRS`; empate, menor `id`. Regra de `src/map/vias`. */
function agruparVias(segmentos: readonly SegmentoRota[]): { principais: SegmentoRota[]; principalDe: Map<string, SegmentoRota> } {
  const porVia = new Map<string, SegmentoRota>();
  for (const s of segmentos) {
    const via = viaIdDe(s.noA, s.noB);
    const atual = porVia.get(via);
    if (
      atual === undefined ||
      s.producaoValorRS > atual.producaoValorRS ||
      (s.producaoValorRS === atual.producaoValorRS && s.id < atual.id)
    )
      porVia.set(via, s);
  }
  const principalDe = new Map<string, SegmentoRota>();
  const principais: SegmentoRota[] = [];
  for (const s of segmentos) {
    const p = porVia.get(viaIdDe(s.noA, s.noB))!;
    if (p.id === s.id) principais.push(s);
    else principalDe.set(s.id, p);
  }
  return { principais, principalDe };
}

/**
 * Parâmetros de normalização do cenário. Os percentis contam uma vez cada via física (as cópias
 * paralelas perdedoras, todas zeradas, não entram). Valores ordenados: o resultado não depende
 * da ordem de entrada (C-5).
 */
export function contextoDe(segmentos: readonly SegmentoRota[]): ContextoNormalizacao {
  const { principais, principalDe } = agruparVias(segmentos);
  const p95Upas = percentil(ordenado(principais.map((s) => s.nUpas)), 0.95);
  const p95Producao = percentil(ordenado(principais.map((s) => s.producaoValorRS)), 0.95);
  const p90Servico = percentil(ordenado(principais.map((s) => s.nUpasServico)), 0.9);
  const p95Retorno = percentil(ordenado(principais.map((s) => retornoPorKm(s, p95Upas, p95Producao))), 0.95);
  return { p95Upas, p95Producao, p90Servico, p95Retorno, principalDe };
}

/** Classe de prioridade de um score, pelos cortes de `CLASSES_PRIORIDADE`. */
const CLASSES_DESC = [...CLASSES_PRIORIDADE].sort((a, b) => b.min - a.min);

export function classify(score: number): ClassePrioridade {
  const c = CLASSES_DESC.find((x) => score >= x.min) ?? CLASSES_DESC[CLASSES_DESC.length - 1]!;
  return c.nome as ClassePrioridade;
}

/** F4 — criticidade física: declividade (saturando em 15%) e penalidade por superfície, terra > cascalho > pavimentada. */
function normCriticidade(seg: SegmentoRota): number {
  const relevo = normLinear(seg.declividadeMediaPct, DECLIVIDADE_SATURACAO_PCT);
  return PESO_DECLIVIDADE_F4 * relevo + (1 - PESO_DECLIVIDADE_F4) * PENALIDADE_SUPERFICIE_F4[seg.classeSuperficie];
}

export function computeScore(seg: SegmentoRota, pesos: PesoSet, ctx: ContextoNormalizacao): ScoreDetalhado {
  // Cópia paralela perdedora: pontua como a via principal (mesma estrada).
  const s = ctx.principalDe.get(seg.id) ?? seg;
  const retorno = retornoPorKm(s, ctx.p95Upas, ctx.p95Producao);
  const brutos: Record<(typeof IDS_FATORES)[number], [number, number]> = {
    F1: [s.nUpas, normLinear(s.nUpas, ctx.p95Upas)],
    F2: [s.producaoValorRS, normLog(s.producaoValorRS, ctx.p95Producao)],
    F3: [s.fracSemAlternativa, clamp01(s.fracSemAlternativa)],
    F4: [s.declividadeMediaPct, normCriticidade(s)],
    F5: [s.nUpasServico, normLinear(s.nUpasServico, ctx.p90Servico)],
    F6: [retorno, normLog(retorno, ctx.p95Retorno)],
  };
  // O domínio não confia no chamador: peso negativo ou não finito vale 0.
  const peso = (id: (typeof IDS_FATORES)[number]): number => (Number.isFinite(pesos[id]) && pesos[id] > 0 ? pesos[id] : 0);
  const somaPesos = IDS_FATORES.reduce((a, id) => a + peso(id), 0);
  // Todos os pesos zerados (o usuário pode zerar os seis sliders): nada a ponderar, score 0, sem divisão por zero.
  const escala = somaPesos > 0 ? 100 / somaPesos : 0;
  const exatos = IDS_FATORES.map((id) => escala * peso(id) * brutos[id][1]);
  const score = Math.min(100, Math.max(0, Math.round(exatos.reduce((a, x) => a + x, 0))));
  const pontos = alocarPorMaiorResto(exatos, score);
  const contribuicoes: Contribuicao[] = IDS_FATORES.map((id, i) => ({
    id,
    bruto: brutos[id][0],
    norm: brutos[id][1],
    peso: peso(id),
    pontos: pontos[i]!,
  }));
  return { score, classe: classify(score), contribuicoes };
}

/**
 * Alocação por maior resto (Hamilton): pontos INTEIROS por fator cuja soma é exatamente `total`.
 * A ficha exibe as seis parcelas; se elas não somassem o score, a conta não fecharia no único painel feito
 * para prová-la (C-4, FR-031). Cada fator fica a menos de 1 ponto do valor exato. Empate de resto: fator de
 * menor índice (determinístico).
 */
export function alocarPorMaiorResto(exatos: readonly number[], total: number): number[] {
  const pisos = exatos.map((x) => Math.floor(x));
  let faltam = total - pisos.reduce((a, x) => a + x, 0);
  const ordem = exatos
    .map((x, i) => ({ i, resto: x - Math.floor(x) }))
    .sort((a, b) => b.resto - a.resto || a.i - b.i);
  for (const { i } of ordem) {
    if (faltam <= 0) break;
    pisos[i] = (pisos[i] ?? 0) + 1;
    faltam--;
  }
  return pisos;
}

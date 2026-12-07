// Ranking: ordenação, filtros (E entre categorias, OU dentro de cada uma) e busca sem acento/caixa
// (FR-041 a FR-044, FR-049). Funções puras sobre listas já pontuadas; quem decide QUAIS segmentos entram
// (cópias paralelas de fora) é `state/selectors`, que também reusa `compilarFiltros` para que lista e mapa
// falem o mesmo dialeto de filtro.

import type { Filtros } from "../state/store";
import type { SegmentoComScore } from "./types";

export type CriterioOrdem = "score" | "extensao" | "nUpas" | "producao";

/** Ordem do ranking: score decrescente; empate pelo id, para a ordem ser estável e reproduzível (C-5). */
export const porScore = (a: SegmentoComScore, b: SegmentoComScore): number => b.score - a.score || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

const CHAVES: Record<Exclude<CriterioOrdem, "score">, (s: SegmentoComScore) => number> = {
  extensao: (s) => s.extensaoKm,
  nUpas: (s) => s.nUpas,
  producao: (s) => s.producaoValorRS,
};

/** Nova lista, do maior para o menor pelo critério; empate pelo score e, depois, pelo id. Não altera a entrada. */
export function ordenar(segs: readonly SegmentoComScore[], por: CriterioOrdem): SegmentoComScore[] {
  const copia = [...segs];
  if (por === "score") return copia.sort(porScore);
  const chave = CHAVES[por];
  return copia.sort((a, b) => chave(b) - chave(a) || porScore(a, b));
}

/** Minúsculas e sem diacríticos: "Guapiaçu" e "GUAPIACU" são o mesmo termo (FR-044). */
export const semAcento = (t: string): string => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Predicado do filtro: E entre municípios, classes, superfícies e termo; OU dentro de cada lista. */
export function compilarFiltros(f: Filtros): (s: SegmentoComScore) => boolean {
  const municipios = f.municipios !== undefined && f.municipios.length > 0 ? new Set(f.municipios) : undefined;
  const classes = f.classes !== undefined && f.classes.length > 0 ? new Set(f.classes) : undefined;
  const superficies = f.superficies !== undefined && f.superficies.length > 0 ? new Set(f.superficies) : undefined;
  const termo = f.termo !== undefined && f.termo.trim() !== "" ? semAcento(f.termo.trim()) : undefined;
  return (s) =>
    (municipios === undefined || s.municipios.some((m) => municipios.has(m))) &&
    (classes === undefined || classes.has(s.classe)) &&
    (superficies === undefined || superficies.has(s.classeSuperficie)) &&
    (termo === undefined || semAcento(s.id).includes(termo) || s.municipios.some((m) => semAcento(m).includes(termo)));
}

/** Segmentos que passam em todos os filtros, na ordem de entrada. Sem resultado: lista vazia. */
export const filtrar = (segs: readonly SegmentoComScore[], f: Filtros): SegmentoComScore[] => segs.filter(compilarFiltros(f));

/** Busca por id ou município, sem distinção de acento e caixa. Termo vazio não restringe. */
export const buscar = (segs: readonly SegmentoComScore[], termo: string): SegmentoComScore[] => filtrar(segs, { termo });

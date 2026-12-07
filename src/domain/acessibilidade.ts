// Acessibilidade das propriedades a um ponto de serviço (§3.7): quanto tempo de deslocamento separa cada
// propriedade de uma origem, e em qual faixa ou lado de um limiar isso a coloca. Pergunta 3 do cliente. Camada pura.
//
// O tempo é o custo do caminho mínimo na malha mais a perna de acesso da propriedade até a via, a
// `VELOCIDADE_ACESSO_KMH`. É uma aproximação sobre o grafo de rotas (FR-066), não uma service area real.
//
// Inalcançável é uma classe, não um valor grande: propriedade sem caminho (ilha, nó sem via, id inexistente) tem
// tempo `Infinity` e cai em `Inalcançável`, nunca em `>60` nem em `fora`. Cada operação roda UM Dijkstra por
// origem (`custosDesde`), não um por propriedade.

import { FAIXAS_ACESSO_MIN, VELOCIDADE_ACESSO_KMH } from "../config/app.config";
import { UPA_INALCANCAVEL, custosDesde, type Grafo } from "./graph";
import type { Faixa, Upa } from "./types";

/** As faixas, na ordem de exibição; `Inalcançável` por último. */
export const FAIXAS: readonly Faixa[] = ["0–15", "15–30", "30–45", "45–60", ">60", "Inalcançável"];

const acessoMin = (u: Pick<Upa, "distRotaM">): number => (u.distRotaM / 1000 / VELOCIDADE_ACESSO_KMH) * 60;

/** Nó da sede urbana de `municipio`; `null` se o município não tem sede no grafo. */
export function noDaSede(g: Grafo, municipio: string): string | null {
  for (const n of g.nos) if (n.sedeDe === municipio) return n.id;
  return null;
}

/**
 * Tempo, em minutos, da propriedade até a origem (id de nó): acesso à via a 5 km/h mais o caminho mínimo.
 * `UPA_INALCANCAVEL` quando não há caminho ou algum id não existe.
 */
export function tempoAteOrigem(g: Grafo, upa: Pick<Upa, "noAcessoId" | "distRotaM">, origemNoId: string): number {
  return temposAteOrigem(g, [upa], origemNoId)[0]!;
}

/** Os tempos de várias propriedades (mesma ordem de `upas`) com uma única árvore de caminhos mínimos. */
export function temposAteOrigem(g: Grafo, upas: readonly Pick<Upa, "noAcessoId" | "distRotaM">[], origemNoId: string): number[] {
  const dist = custosDesde(g, origemNoId);
  return upas.map((u) => {
    if (dist === null) return UPA_INALCANCAVEL;
    const i = g.indiceNo.get(u.noAcessoId);
    if (i === undefined || !Number.isFinite(dist[i]!)) return UPA_INALCANCAVEL;
    return dist[i]! + acessoMin(u);
  });
}

/** Faixa de um tempo; limite superior inclusivo, a mesma regra de `dentroDoLimiar`. Não finito é `Inalcançável`. */
export function faixaDoTempo(minutos: number): Faixa {
  if (!Number.isFinite(minutos)) return "Inalcançável";
  const i = FAIXAS_ACESSO_MIN.findIndex((limite) => minutos <= limite);
  return i < 0 ? ">60" : FAIXAS[i]!;
}

/** Particiona `upas` pelas faixas, dados os tempos já calculados. Todas as faixas existem no resultado, mesmo vazias. */
export function classificarTempos<T>(upas: readonly T[], tempos: readonly number[]): Map<Faixa, T[]> {
  const r = new Map<Faixa, T[]>(FAIXAS.map((f) => [f, []]));
  upas.forEach((u, i) => r.get(faixaDoTempo(tempos[i]!))!.push(u));
  return r;
}

/** Separa `upas` em dentro (tempo <= limiar), fora (tempo > limiar) e inalcançáveis, dados os tempos já calculados. */
export function separarPorLimiar<T>(upas: readonly T[], tempos: readonly number[], minutos: number): { dentro: T[]; fora: T[]; inalcancaveis: T[] } {
  const r: { dentro: T[]; fora: T[]; inalcancaveis: T[] } = { dentro: [], fora: [], inalcancaveis: [] };
  upas.forEach((u, i) => {
    const t = tempos[i]!;
    if (!Number.isFinite(t)) r.inalcancaveis.push(u);
    else if (t <= minutos) r.dentro.push(u);
    else r.fora.push(u);
  });
  return r;
}

export function classificarPorFaixa(g: Grafo, upas: readonly Upa[], origemNoId: string): Map<Faixa, Upa[]> {
  return classificarTempos(upas, temposAteOrigem(g, upas, origemNoId));
}

export function dentroDoLimiar(g: Grafo, upas: readonly Upa[], origemNoId: string, minutos: number): { dentro: Upa[]; fora: Upa[]; inalcancaveis: Upa[] } {
  return separarPorLimiar(upas, temposAteOrigem(g, upas, origemNoId), minutos);
}

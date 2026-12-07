// A malha viária do cenário, montada UMA vez e compartilhada pelos painéis que precisam dela (2026-11-21).
//
// Antes, cada painel que queria o grafo ou os corredores os construía por conta própria: o de obras guardava os
// corredores num cache privado, e a barra de lentes, noutro. Isso era tolerável enquanto só os corredores importavam,
// mas o grafo (28 mil trechos, 21 mil nós) também alimenta a simulação de interdição, e montá-lo duas vezes é trabalho
// jogado fora. Aqui os três — grafo, corredores e simulador — vivem juntos, indexados pela referência dos segmentos do
// cenário: trocou o cenário, trocou a referência, o cache se renova sozinho e o antigo é coletado.
//
// Nada daqui depende dos pesos nem do score: a geometria e as propriedades não mudam quando o gestor recalibra.

import { agruparEmCorredores, type Corredor } from "../domain/corredores";
import { construirGrafo, type Grafo } from "../domain/graph";
import { criarSimulador, type Simulador, type UpaDaSimulacao } from "../domain/interdicao";
import type { NoGrafo, SegmentoRota } from "../domain/types";

/** O que a malha precisa do cenário. Estrutural de propósito: a fixture de teste satisfaz. */
export interface FonteDaMalha {
  segmentos: SegmentoRota[];
  nos: NoGrafo[];
  upas: readonly UpaDaSimulacao[];
}

const grafos = new WeakMap<object, Grafo>();
const corredores = new WeakMap<object, readonly Corredor[]>();
const simuladores = new WeakMap<object, Simulador>();
const corredorPorTrecho = new WeakMap<object, ReadonlyMap<string, Corredor>>();

export function grafoDe(f: Pick<FonteDaMalha, "segmentos" | "nos">): Grafo {
  const feito = grafos.get(f.segmentos);
  if (feito !== undefined) return feito;
  const g = construirGrafo(f.segmentos, f.nos);
  grafos.set(f.segmentos, g);
  return g;
}

export function corredoresDe(f: Pick<FonteDaMalha, "segmentos" | "nos">): readonly Corredor[] {
  const feito = corredores.get(f.segmentos);
  if (feito !== undefined) return feito;
  const c = agruparEmCorredores(f.segmentos, grafoDe(f));
  corredores.set(f.segmentos, c);
  return c;
}

/** O simulador lê `upasAtendidas` dos segmentos do CENÁRIO, não dos do grafo (que `construirGrafo` zera). */
export function simuladorDe(f: FonteDaMalha): Simulador {
  const feito = simuladores.get(f.segmentos);
  if (feito !== undefined) return feito;
  const s = criarSimulador(grafoDe(f), f.upas, f.segmentos);
  simuladores.set(f.segmentos, s);
  return s;
}

/**
 * O corredor a que o trecho pertence, ou `undefined` (cópia paralela, ou trecho que o agrupamento não alcançou).
 * "A via" que o gestor aponta no mapa é o corredor, não o pedaço de 270 m: fechar só o pedaço mediria uma interdição
 * que nenhuma chuva faz.
 */
export function corredorDoTrecho(f: Pick<FonteDaMalha, "segmentos" | "nos">, segId: string): Corredor | undefined {
  let indice = corredorPorTrecho.get(f.segmentos);
  if (indice === undefined) {
    const m = new Map<string, Corredor>();
    for (const c of corredoresDe(f)) for (const id of c.segIds) m.set(id, c);
    corredorPorTrecho.set(f.segmentos, m);
    indice = m;
  }
  return indice.get(segId);
}

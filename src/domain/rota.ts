// Rota A→B (Bloco W, D-039/D-040): o percurso de menor custo entre dois extremos semânticos, as
// alternativas que o evitam por trecho, e a comparação entre elas.
//
// O QUE ESTE MÓDULO NÃO FAZ, e é a metade mais importante do contrato:
//
//   NÃO OTIMIZA. Ele não escolhe a rota "melhor". Enuncia o compromisso — desviar do trecho mais
//   crítico custa tempo — marca UMA sugestão com o critério escrito ao lado, e para por aí. Não há
//   peso configurável entre tempo e criticidade, e não haverá: um slider ali daria ao operador a
//   impressão de estar calibrando uma otimização que não existe (D-040, recusa nº 7 da spec).
//
//   NÃO INVENTA CAMPO NO SEGMENTO. A criticidade do percurso é derivada em tempo de execução, a
//   partir dos scores que `computeScore` já calcula (W-003). O artefato do cenário tem 0,91% de
//   folga; um campo novo por segmento não cabe nele.
//
//   NÃO CHAMA O SDK. É domínio: recebe o grafo e um índice de segmentos pontuados, devolve números.
//
// A ESTRATÉGIA DE ALTERNATIVA, dita por extenso porque ela é uma ESCOLHA e não um algoritmo óbvio.
// `caminhoMinimo` já aceita `excluir`, e já derruba os paralelos físicos junto (W-005) — então uma
// alternativa é "o melhor caminho quando este trecho não existe". A pergunta é QUAIS trechos testar.
// Testar os 30 a 60 do percurso principal seria 30 a 60 Dijkstras a cada mudança de extremo. Testamos
// os `CANDIDATOS_A_GARGALO` trechos MAIS CRÍTICOS do percurso, porque são eles que a pergunta de
// negócio quer evitar: uma alternativa que contorna um trecho irrelevante não interessa a ninguém.
// Isso é heurística, está escrito na tela, e não é apresentado como ótimo.

import { caminhoMinimo, type Grafo } from "./graph";
import type { ClassePrioridade, SegmentoComScore } from "./types";

/** Quantas rotas no máximo, incluindo a principal (W-004). O limite vem de V-003: são quatro faixas. */
export const MAX_ROTAS = 4;

/** Quantos trechos do percurso principal são testados como gargalo, do mais crítico para o menos. */
export const CANDIDATOS_A_GARGALO = 12;

/** As classes que contam como "trecho crítico" na comparação. Mesma escala do mapa, sem nova régua. */
export const CLASSES_CRITICAS: readonly ClassePrioridade[] = ["Crítica", "Alta"];

/** Ordem da escala de gravidade, da pior para a melhor. */
const ORDEM_CLASSE: readonly ClassePrioridade[] = ["Crítica", "Alta", "Média", "Baixa"];

export interface Percurso {
  /** `principal`, `alt-1`, `alt-2`… Estável para a mesma entrada (C-5). */
  readonly id: string;
  readonly rotulo: string;
  readonly segIds: readonly string[];
  /** Custo do caminho, em minutos: o mesmo `custoMin` que o grafo usa, sem segunda régua. */
  readonly tempoMin: number;
  readonly extensaoKm: number;
  readonly scoreMax: number;
  readonly scoreMedio: number;
  readonly piorClasse: ClassePrioridade;
  /** Quantos trechos do percurso estão em `CLASSES_CRITICAS`. */
  readonly nCriticos: number;
  readonly kmNaoPavimentada: number;
  /** O trecho que esta alternativa foi obrigada a evitar; `null` no principal. */
  readonly evita: string | null;
}

export type IndiceDeSegmentos = ReadonlyMap<string, SegmentoComScore>;

const piorDe = (a: ClassePrioridade, b: ClassePrioridade): ClassePrioridade =>
  ORDEM_CLASSE.indexOf(a) <= ORDEM_CLASSE.indexOf(b) ? a : b;

/**
 * Agrega um percurso já traçado. Trecho ausente do índice é IGNORADO nas somas e contado em
 * `desconhecidos` pelo chamador, nunca tratado como score zero: zero afirmaria "este trecho é
 * irrelevante", que é uma afirmação, e o que há é ausência de dado.
 */
export function medirPercurso(
  id: string,
  rotulo: string,
  segIds: readonly string[],
  tempoMin: number,
  porId: IndiceDeSegmentos,
  evita: string | null,
): Percurso {
  let extensaoKm = 0;
  let kmNaoPavimentada = 0;
  let soma = 0;
  let scoreMax = 0;
  let nCriticos = 0;
  let conhecidos = 0;
  let pior: ClassePrioridade = "Baixa";
  for (const sid of segIds) {
    const s = porId.get(sid);
    if (s === undefined) continue;
    conhecidos += 1;
    extensaoKm += s.extensaoKm;
    if (s.classeSuperficie !== "Pavimentada") kmNaoPavimentada += s.extensaoKm;
    if (Number.isFinite(s.score)) {
      soma += s.score;
      if (s.score > scoreMax) scoreMax = s.score;
    }
    if (CLASSES_CRITICAS.includes(s.classe)) nCriticos += 1;
    pior = piorDe(pior, s.classe);
  }
  return {
    id,
    rotulo,
    segIds,
    tempoMin,
    extensaoKm,
    scoreMax,
    scoreMedio: conhecidos > 0 ? soma / conhecidos : 0,
    piorClasse: pior,
    nCriticos,
    kmNaoPavimentada,
    evita,
  };
}

/**
 * O trecho que manda no percurso: o de maior score; empate pelo id, para a escolha ser determinística
 * (C-5) e não depender da ordem em que o Dijkstra devolveu os trechos. É ele que a sugestão tenta
 * evitar, e é ele que a frase do compromisso nomeia.
 */
export function gargaloDe(segIds: readonly string[], porId: IndiceDeSegmentos): SegmentoComScore | null {
  let melhor: SegmentoComScore | null = null;
  for (const sid of segIds) {
    const s = porId.get(sid);
    if (s === undefined) continue;
    if (melhor === null || s.score > melhor.score || (s.score === melhor.score && s.id < melhor.id)) melhor = s;
  }
  return melhor;
}

export interface Comparacao {
  /** O percurso de menor custo, sempre primeiro; vazio quando não há caminho entre os extremos. */
  readonly percursos: readonly Percurso[];
  /** O trecho mais crítico do percurso principal. `null` quando não há percurso. */
  readonly gargalo: SegmentoComScore | null;
  /** Id do percurso sugerido, ou `null` quando nenhuma alternativa evita o gargalo. */
  readonly sugerido: string | null;
  /** Quantos trechos do percurso principal foram testados como gargalo. Vai à tela: é heurística. */
  readonly candidatosTestados: number;
}

/**
 * Traça o percurso principal e até `MAX_ROTAS - 1` alternativas, cada uma obtida excluindo um dos
 * trechos mais críticos do principal (e, com ele, seus paralelos físicos — `caminhoMinimo` já faz isso,
 * então nenhuma alternativa é a mesma estrada com id diferente, que é o que W-005 cobra).
 *
 * As alternativas saem ordenadas por TEMPO crescente, e o desempate é pelo id do trecho evitado. Sem o
 * desempate, duas alternativas de mesmo custo trocariam de lugar entre execuções e a tela mudaria
 * sozinha.
 */
export function compararRotas(g: Grafo, origem: string, destino: string, porId: IndiceDeSegmentos): Comparacao {
  const vazio: Comparacao = { percursos: [], gargalo: null, sugerido: null, candidatosTestados: 0 };
  if (origem === destino) return vazio;
  const base = caminhoMinimo(g, origem, destino);
  if (base === null) return vazio;

  const principal = medirPercurso("principal", "Principal", base.segIds, base.custoMin, porId, null);
  const gargalo = gargaloDe(base.segIds, porId);

  // Os candidatos: os trechos do principal com maior score, do maior para o menor, empate pelo id.
  const candidatos = [...base.segIds]
    .map((sid) => porId.get(sid))
    .filter((s): s is SegmentoComScore => s !== undefined)
    .sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1))
    .slice(0, CANDIDATOS_A_GARGALO);

  const vistos = new Set<string>([base.segIds.join("|")]);
  const alternativas: Percurso[] = [];
  for (const c of candidatos) {
    const alt = caminhoMinimo(g, origem, destino, c.id);
    if (alt === null) continue;
    const chave = alt.segIds.join("|");
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    alternativas.push(medirPercurso("", "", alt.segIds, alt.custoMin, porId, c.id));
  }
  alternativas.sort((a, b) => a.tempoMin - b.tempoMin || (a.evita! < b.evita! ? -1 : 1));

  const escolhidas = alternativas.slice(0, MAX_ROTAS - 1).map((p, i) =>
    medirPercurso(`alt-${i + 1}`, `Alternativa ${i + 1}`, p.segIds, p.tempoMin, porId, p.evita),
  );
  const percursos = [principal, ...escolhidas];

  /*
   * A SUGESTÃO (W-006). O critério é um só, e está escrito na tela: entre as alternativas que NÃO
   * passam pelo trecho mais crítico do principal, a de menor tempo. Repare que o teste é "não contém o
   * gargalo", e não "foi obtida excluindo o gargalo": uma alternativa traçada para desviar de outro
   * trecho pode acabar evitando o gargalo também, e fingir que não seria mentir por tecnicismo.
   * Nenhuma alternativa evitando o gargalo => nenhuma sugestão, e a tela diz isso.
   */
  const sugerido =
    gargalo === null
      ? null
      : (escolhidas.find((p) => !p.segIds.includes(gargalo.id))?.id ?? null);

  return { percursos, gargalo, sugerido, candidatosTestados: candidatos.length };
}

/** Diferença de tempo de um percurso contra o principal, em minutos; positiva quando é mais lento. */
export const acrescimoMin = (p: Percurso, principal: Percurso): number => p.tempoMin - principal.tempoMin;

/** O mesmo acréscimo em percentual; `0` quando o principal custa zero (extremos coincidentes). */
export function acrescimoPct(p: Percurso, principal: Percurso): number {
  if (!(principal.tempoMin > 0)) return 0;
  return (acrescimoMin(p, principal) / principal.tempoMin) * 100;
}

/**
 * Grau mínimo para um nó contar como ENTRONCAMENTO. Quatro arcos é um cruzamento de verdade; três é
 * uma bifurcação, que na malha rural do OSM aparece a cada entrada de propriedade. O número é a única
 * maneira honesta de dizer "troncal" nesta base: o segmento não carrega classe de via, só superfície,
 * então inventar um campo seria fingir um dado que não foi baixado.
 */
export const GRAU_DE_ENTRONCAMENTO = 4;

/**
 * O entroncamento alcançável mais barato a partir de `origem` (W-002). Empate pelo id do nó, para a
 * resposta não depender da ordem interna do grafo. `null` quando não há nenhum alcançável.
 */
export function entroncamentoMaisProximo(g: Grafo, origem: string, custos: Float64Array | null): string | null {
  if (custos === null) return null;
  const o = g.indiceNo.get(origem);
  let melhorId: string | null = null;
  let melhorCusto = Number.POSITIVE_INFINITY;
  for (let i = 0; i < g.nos.length; i += 1) {
    if (i === o) continue;
    if ((g.adj[i]?.length ?? 0) < GRAU_DE_ENTRONCAMENTO) continue;
    const c = custos[i]!;
    if (!Number.isFinite(c)) continue;
    const id = g.nos[i]!.id;
    if (c < melhorCusto || (c === melhorCusto && melhorId !== null && id < melhorId)) {
      melhorCusto = c;
      melhorId = id;
    }
  }
  return melhorId;
}

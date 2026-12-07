// Corredores: agregação de APRESENTAÇÃO dos trechos da malha viária (§9 da spec).
//
// O PROBLEMA QUE ISTO RESOLVE. O ranking de perenização ordena trechos, e trecho da base real é curto:
// mediana 0,27 km, 67,7% abaixo de 0,5 km. Medido no build de produção, os onze primeiros colocados tinham
// todos extensão ≤ 0,2 km, três deles 0,0 km. O modelo está certo — há de fato centenas de propriedades
// escoando por um afunilamento de cem metros, e o trecho é topologicamente crítico —, mas "perenizar cem
// metros" não é uma obra. A providência real é perenizar o CORREDOR a que aquele trecho pertence.
//
// O QUE ISTO NÃO É. Não é contração do grafo. O ramo H2-A tentou contrair cadeias de trechos na topologia e
// a tentativa foi recusada com evidência (ruling R-9): passar por uma junção de grau 3 ou 4 apaga justamente
// o nó por onde uma rota entra e sai da estrada, o que destrói a roteabilidade em vez de degradá-la. Aqui os
// 28.467 trechos e os 21.090 nós ficam INTACTOS e continuam sendo o que calcula caminho mínimo, tempo até a
// sede e dependência exclusiva. `agruparEmCorredores` não escreve em nada que recebe — `tests/domain/
// corredores.test.ts` afirma isso comparando o cenário byte a byte antes e depois.
//
// E é por ser de apresentação que o corredor PODE atravessar uma junção de grau 3: no grafo, fundir ali
// apagaria o acesso; num agrupamento de recomendação, é apenas dizer que a estrada segue reto depois do
// entroncamento com a servidão lateral — que é o que ela faz.
//
// A REGRA (registrada em DECISIONS.md, D-022). Dois trechos vizinhos pertencem ao mesmo corredor quando, no
// nó que compartilham:
//   1. têm o MESMO REVESTIMENTO (`classeSuperficie`) — perenizar uma estrada de terra e uma pavimentada não
//      é a mesma obra, e a mudança de revestimento é onde a via muda de natureza;
//   2. a DEFLEXÃO entre eles é ≤ `DEFLEXAO_MAX_GRAUS` — acima disso não é continuação da mesma estrada, é
//      uma curva fechada ou uma conversão;
//   3. não há AMBIGUIDADE: o melhor candidato de cada lado tem de vencer o segundo colocado por pelo menos
//      `MARGEM_BIFURCACAO_GRAUS`. É isto que faz o corredor parar "onde a estrada se bifurca de verdade" (o Y
//      simétrico, em que não existe continuação óbvia) e seguir no T (em que existe);
//   4. a escolha é MÚTUA: cada um é o melhor candidato do outro. Sem isso, um ramo lateral se enxertaria num
//      corredor que não o escolheu.
// A classe funcional do OSM (`highway`) não entra na regra porque não existe aqui: ela é consumida na
// nodificação e NÃO viaja no `SegmentoRota` nem no artefato; com 0,91% de folga (C-15) não cabe acrescentá-la.
// O que a substitui é a geometria — continuidade de traçado é o que distingue a estrada da servidão lateral.
//
// A FORMA QUE ISSO GARANTE. Cada ponta escolhe no máximo um vizinho (regras 3 e 4), e a união só acontece
// quando a escolha é recíproca. Então, na cadeia de emparelhamentos, cada trecho tem no máximo dois vizinhos
// — um por ponta — e um corredor é um CAMINHO ou um CICLO, nunca uma estrela. É o que garante que o corredor
// seja uma estrada, e não um arbusto de ramos que por acaso se tocam.
//
// Cuidado com a forma FORTE dessa afirmação, que é falsa: "nenhum nó tem três trechos do mesmo corredor".
// Num cruzamento de grau 4 a regra pode formar dois pares disjuntos, e se os quatro trechos se reencontrarem
// adiante o corredor volta a passar pelo mesmo nó. É traçado que cruza a si mesmo, não estrela — cada trecho
// segue emparelhado no máximo uma vez por ponta. Medido na rede real: 12.721 dos 12.931 corredores são
// caminho puro (k trechos sobre k+1 nós) e 135 (1,0%) tocam algum nó com três ou mais trechos seus, em boa
// parte por causa dos 90 laços (`noA === noB`) da base. O teste registra os quatro números.

import { distanciaM } from "./geometry";
import type { Grafo } from "./graph";
import { resumoDoPlano, type ResumoPlano } from "./plano";
import type { Ponto, SegmentoComScore, SegmentoRota, Upa } from "./types";

/** Deflexão (graus) acima da qual dois trechos não são a mesma estrada: é conversão, não continuação. */
export const DEFLEXAO_MAX_GRAUS = 60;
/** Vantagem mínima (graus) do melhor candidato sobre o segundo. Abaixo disso a estrada bifurca de verdade. */
export const MARGEM_BIFURCACAO_GRAUS = 20;
/**
 * Corda (m) sobre a qual se mede a direção de saída de um trecho. O primeiro vértice da polilinha do OSM
 * costuma estar a menos de um metro do nó; medir sobre ele daria ângulo de ruído, não direção de estrada.
 */
const TANGENTE_M = 25;

const RAD = Math.PI / 180;
const GRAU = 180 / Math.PI;

/** Agrupamento de trechos contíguos que formam uma obra única. Não é entidade do grafo: é recomendação. */
export interface Corredor {
  id: string;
  /** Ids dos trechos que o compõem, em ordem crescente de id (determinística). */
  segIds: readonly string[];
  /** Soma das extensões dos trechos. Extensão SOMA; propriedade não (ver `resumoDoCorredor`). */
  extensaoKm: number;
  municipios: readonly string[];
}

/** Resumo do corredor: o do plano (união de propriedades, sem dupla contagem) mais os municípios cruzados. */
export type ResumoCorredor = ResumoPlano & { municipios: readonly string[] };

/** O que `resumoDoCorredor` precisa do cenário. Estrutural de propósito: fixture de teste satisfaz. */
export interface FonteDoCorredor {
  segmentos: readonly SegmentoComScore[];
  upas: readonly Upa[];
}

/** Municípios cruzados por um conjunto de trechos: união, sem repetição, em ordem fixa. */
const municipiosDe = (segs: readonly Pick<SegmentoRota, "municipios">[]): string[] =>
  [...new Set(segs.flatMap((s) => s.municipios))].sort();

/** Polilinha do trecho como sequência única de pontos, sem repetir vértice consecutivo. */
function polilinha(paths: readonly (readonly Ponto[])[]): Ponto[] {
  const pts: Ponto[] = [];
  for (const parte of paths) {
    for (const p of parte) {
      const u = pts[pts.length - 1];
      if (!u || u[0] !== p[0] || u[1] !== p[1]) pts.push(p);
    }
  }
  return pts;
}

/**
 * Direção (radianos) com que o trecho SAI da ponta indicada, medida do vértice da ponta até o primeiro
 * vértice a pelo menos `TANGENTE_M` de corda — ou até a outra ponta, se o trecho for mais curto que isso.
 * `null` quando não há direção a medir (trecho degenerado, de um vértice só ou de comprimento zero).
 */
function rumoSaindo(pts: readonly Ponto[], doInicio: boolean): number | null {
  const n = pts.length;
  if (n < 2) return null;
  const origem = doInicio ? pts[0]! : pts[n - 1]!;
  let alvo = origem;
  for (let k = 1; k < n; k++) {
    alvo = pts[doInicio ? k : n - 1 - k]!;
    if (distanciaM(origem, alvo) >= TANGENTE_M) break;
  }
  if (alvo[0] === origem[0] && alvo[1] === origem[1]) return null;
  // Plano local isotrópico: a longitude encolhe por cos(lat), como no resto da camada geométrica.
  return Math.atan2(alvo[1] - origem[1], (alvo[0] - origem[0]) * Math.cos(origem[1] * RAD));
}

/**
 * Deflexão, em graus, entre dois trechos que compartilham um nó, a partir das direções com que SAEM dele.
 * Seguir reto é sair em direções opostas, então a deflexão é o que falta para 180°: 0 é reta perfeita e
 * 180 é voltar por cima de si mesmo.
 */
export function deflexaoGraus(rumoA: number, rumoB: number): number {
  let d = Math.abs(rumoA - rumoB) % (2 * Math.PI);
  if (d > Math.PI) d = 2 * Math.PI - d;
  return (Math.PI - d) * GRAU;
}

/** Uma ponta de trecho chegando num nó. */
interface Ponta {
  seg: number;
  rumo: number;
}

/**
 * Agrupa os trechos em corredores contíguos. NÃO altera `segmentos` nem `grafo`: só lê.
 *
 * `grafo` entra para que os nós sejam os do grafo de verdade — um trecho que referencie nó inexistente é
 * erro, do mesmo jeito que em `construirGrafo`, e não um corredor silenciosamente solitário.
 */
export function agruparEmCorredores(segmentos: readonly SegmentoRota[], grafo: Grafo): Corredor[] {
  const n = segmentos.length;
  const linhas = segmentos.map((s) => polilinha(s.paths));

  // --- 1. Pontas incidentes em cada nó. Um laço (noA === noB) entra duas vezes, e nunca se emparelha consigo.
  const pontasPorNo = new Map<number, Ponta[]>();
  const registrar = (noId: string, seg: number, rumo: number | null): void => {
    const idx = grafo.indiceNo.get(noId);
    if (idx === undefined) throw new Error(`Segmento ${segmentos[seg]!.id} referencia nó inexistente (${noId}).`);
    if (rumo === null) return; // sem direção medível não há contiguidade a afirmar: fica corredor de um só.
    const lista = pontasPorNo.get(idx);
    if (lista) lista.push({ seg, rumo });
    else pontasPorNo.set(idx, [{ seg, rumo }]);
  };
  segmentos.forEach((s, i) => {
    registrar(s.noA, i, rumoSaindo(linhas[i]!, true));
    registrar(s.noB, i, rumoSaindo(linhas[i]!, false));
  });

  // --- 2. Emparelhamento por nó: melhor candidato mútuo, sem ambiguidade.
  const pai = Array.from({ length: n }, (_, i) => i);
  const raiz = (i: number): number => {
    let r = i;
    while (pai[r] !== r) r = pai[r]!;
    for (let j = i; pai[j] !== r; ) {
      const prox = pai[j]!;
      pai[j] = r;
      j = prox;
    }
    return r;
  };
  const unir = (a: number, b: number): void => {
    const ra = raiz(a);
    const rb = raiz(b);
    if (ra !== rb) pai[Math.max(ra, rb)] = Math.min(ra, rb);
  };

  /** Melhor continuação admissível para a ponta `p`, ou -1 se não há ou se a escolha é ambígua. */
  const melhorEm = (pontas: readonly Ponta[], p: Ponta): number => {
    let melhor = -1;
    let dMelhor = Number.POSITIVE_INFINITY;
    let dSegundo = Number.POSITIVE_INFINITY;
    for (const q of pontas) {
      if (q.seg === p.seg) continue;
      if (segmentos[q.seg]!.classeSuperficie !== segmentos[p.seg]!.classeSuperficie) continue;
      const d = deflexaoGraus(p.rumo, q.rumo);
      if (d > DEFLEXAO_MAX_GRAUS) continue;
      // Empate exato de deflexão desempata pelo id, para a saída não depender da ordem de entrada (C-5).
      const vence = d < dMelhor || (d === dMelhor && melhor >= 0 && segmentos[q.seg]!.id < segmentos[melhor]!.id);
      if (vence) {
        if (melhor >= 0) dSegundo = Math.min(dSegundo, dMelhor);
        dMelhor = d;
        melhor = q.seg;
      } else if (d < dSegundo) dSegundo = d;
    }
    if (melhor < 0) return -1;
    // Dois candidatos igualmente plausíveis: a estrada bifurca de verdade e o corredor para aqui.
    if (dSegundo - dMelhor < MARGEM_BIFURCACAO_GRAUS) return -1;
    return melhor;
  };

  for (const pontas of pontasPorNo.values()) {
    const escolha = pontas.map((p) => melhorEm(pontas, p));
    pontas.forEach((p, i) => {
      const alvo = escolha[i]!;
      if (alvo < 0) return;
      // Mútua: o escolhido tem de ter escolhido de volta, NESTE nó (daí comparar por índice de ponta).
      const j = pontas.findIndex((q, k) => q.seg === alvo && escolha[k] === p.seg);
      if (j >= 0) unir(p.seg, alvo);
    });
  }

  // --- 3. Materialização dos grupos, em ordem determinística.
  const porRaiz = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    const r = raiz(i);
    const lista = porRaiz.get(r);
    if (lista) lista.push(i);
    else porRaiz.set(r, [i]);
  }
  const grupos = [...porRaiz.values()].map((membros) => membros.map((i) => segmentos[i]!));
  for (const g of grupos) g.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  grupos.sort((a, b) => (a[0]!.id < b[0]!.id ? -1 : a[0]!.id > b[0]!.id ? 1 : 0));

  return grupos.map((membros, i) => ({
    id: `COR-${String(i + 1).padStart(5, "0")}`,
    segIds: membros.map((s) => s.id),
    extensaoKm: membros.reduce((t, s) => t + s.extensaoKm, 0),
    municipios: municipiosDe(membros),
  }));
}

/**
 * Resumo de um corredor: extensão, propriedades atendidas e valor da produção escoada.
 *
 * DELEGA a `resumoDoPlano`, que já agrega pela UNIÃO das propriedades atendidas (ruling D-015): uma
 * propriedade costuma depender de vários trechos do corredor, e somar por trecho a contaria uma vez por
 * trecho, inflando o benefício que o gestor vai defender. Uma segunda agregação aqui seria uma segunda
 * chance de errar o mesmo erro.
 */
export function resumoDoCorredor(corredor: Corredor, cenario: FonteDoCorredor): ResumoCorredor {
  const alvo = new Set(corredor.segIds);
  const segs = cenario.segmentos.filter((s) => alvo.has(s.id));
  return {
    ...resumoDoPlano(segs, cenario.upas),
    municipios: municipiosDe(segs),
  };
}

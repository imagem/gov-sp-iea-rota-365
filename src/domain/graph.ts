// Grafo da malha viária: caminho mínimo e atribuição UPA → segmento (§3.5).
// Camada pura de domínio: sem SDK, sem DOM. Determinístico: nenhum desempate depende da ordem de
// inserção em Map/Set; empates de custo se resolvem pelo menor id de segmento e, na fila, pelo menor índice de nó.

import { VELOCIDADE_ACESSO_KMH, VELOCIDADE_KMH } from "../config/app.config";
import type {
  Municipio,
  NoGrafo,
  SegmentoDerivado,
  SegmentoRota,
  SegmentoRotaBase,
  UpaBase,
  UpaDerivada,
} from "./types";

/** `tempoSedeMin` de uma UPA sem caminho até a sede; a interface a exibe como `Inalcançável`. */
export const UPA_INALCANCAVEL = Number.POSITIVE_INFINITY;

/** Declividade (%) a partir da qual a penalidade de relevo deixa de crescer. */
export const DECLIVIDADE_SATURA_PCT = 20;
/** Acréscimo de tempo na declividade de saturação: fator 1,5. */
export const PENALIDADE_RELEVO_MAX = 0.5;
/**
 * F3: um segundo caminho só conta como alternativa se custar no máximo este múltiplo do original. A simulação de
 * interdição usa o MESMO limite para separar desvio longo de desvio curto, para as duas telas não discordarem.
 */
export const LIMITE_ALTERNATIVA = 2;

/**
 * Tempo de percurso do segmento, em minutos: extensão sobre a velocidade da superfície, vezes
 * `1 + 0,5 × min(declividade, 20) / 20`.
 */
export function custoMin(seg: Pick<SegmentoRotaBase, "extensaoKm" | "classeSuperficie" | "declividadeMediaPct">): number {
  const declividade = Math.min(Math.max(seg.declividadeMediaPct, 0), DECLIVIDADE_SATURA_PCT);
  const fatorRelevo = 1 + (PENALIDADE_RELEVO_MAX * declividade) / DECLIVIDADE_SATURA_PCT;
  return (seg.extensaoKm / VELOCIDADE_KMH[seg.classeSuperficie]) * 60 * fatorRelevo;
}

interface Arco {
  para: number;
  seg: number;
  custo: number;
}

export interface Grafo {
  nos: NoGrafo[];
  /** Cópias dos segmentos de entrada com os campos derivados zerados; `atribuirUpasASegmentos` os preenche. */
  segmentos: SegmentoRota[];
  indiceNo: Map<string, number>;
  indiceSegmento: Map<string, number>;
  adj: Arco[][];
  /** Grupo de via física de cada segmento: segmentos entre o mesmo par de nós são a mesma estrada. */
  grupo: number[];
  /** Quantos segmentos excedem o primeiro em algum par de nós (arestas paralelas). */
  nParalelos: number;
}

const derivadoZerado = (): SegmentoDerivado => ({
  nUpas: 0,
  producaoValorRS: 0,
  fracSemAlternativa: 0,
  nUpasServico: 0,
  upasAtendidas: [],
});

export function construirGrafo(segmentos: SegmentoRotaBase[], nos: NoGrafo[]): Grafo {
  const indiceNo = new Map(nos.map((n, i) => [n.id, i]));
  const adj: Arco[][] = nos.map(() => []);
  const grupoPorPar = new Map<string, number>();
  const grupo: number[] = [];
  const completos: SegmentoRota[] = [];
  const indiceSegmento = new Map<string, number>();
  let nParalelos = 0;

  segmentos.forEach((s, i) => {
    const a = indiceNo.get(s.noA);
    const b = indiceNo.get(s.noB);
    if (a === undefined || b === undefined) throw new Error(`Segmento ${s.id} referencia nó inexistente (${s.noA}, ${s.noB}).`);
    completos.push({ ...s, ...derivadoZerado() });
    indiceSegmento.set(s.id, i);
    const chave = a < b ? `${a}|${b}` : `${b}|${a}`;
    const existente = grupoPorPar.get(chave);
    if (existente === undefined) grupoPorPar.set(chave, i);
    else if (a !== b) nParalelos++;
    grupo.push(existente ?? i);
    if (a === b) return; // laço: não leva a lugar nenhum
    const c = custoMin(s);
    adj[a]!.push({ para: b, seg: i, custo: c });
    adj[b]!.push({ para: a, seg: i, custo: c });
  });

  return { nos, segmentos: completos, indiceNo, indiceSegmento, adj, grupo, nParalelos };
}

/** Segmentos excedentes entre o mesmo par de nós: alternativas falsas que F3 precisa desconsiderar. */
export const contarParalelos = (g: Grafo): number => g.nParalelos;

/** Fila de prioridade binária por (custo, índice do nó), para desempate determinístico. */
class Fila {
  private chaves: number[] = [];
  private nos: number[] = [];
  get tamanho(): number {
    return this.nos.length;
  }
  limpar(): void {
    this.chaves.length = 0;
    this.nos.length = 0;
  }
  private menor(i: number, j: number): boolean {
    const ci = this.chaves[i]!;
    const cj = this.chaves[j]!;
    return ci < cj || (ci === cj && this.nos[i]! < this.nos[j]!);
  }
  private troca(i: number, j: number): void {
    [this.chaves[i], this.chaves[j]] = [this.chaves[j]!, this.chaves[i]!];
    [this.nos[i], this.nos[j]] = [this.nos[j]!, this.nos[i]!];
  }
  empurrar(chave: number, no: number): void {
    this.chaves.push(chave);
    this.nos.push(no);
    let i = this.nos.length - 1;
    while (i > 0) {
      const pai = (i - 1) >> 1;
      if (!this.menor(i, pai)) break;
      this.troca(i, pai);
      i = pai;
    }
  }
  /** Devolve `[chave, no]` do menor elemento. */
  retirar(): [number, number] {
    const topo: [number, number] = [this.chaves[0]!, this.nos[0]!];
    const ultimoC = this.chaves.pop()!;
    const ultimoN = this.nos.pop()!;
    if (this.nos.length > 0) {
      this.chaves[0] = ultimoC;
      this.nos[0] = ultimoN;
      let i = 0;
      for (;;) {
        const e = 2 * i + 1;
        const d = e + 1;
        let m = i;
        if (e < this.nos.length && this.menor(e, m)) m = e;
        if (d < this.nos.length && this.menor(d, m)) m = d;
        if (m === i) break;
        this.troca(i, m);
        i = m;
      }
    }
    return topo;
  }
}

/** Árvore de caminhos mínimos a partir de uma raiz. */
interface Arvore {
  dist: Float64Array;
  /** Segmento que liga o nó ao pai na árvore (-1 na raiz e nos inalcançáveis). */
  predSeg: Int32Array;
  predNo: Int32Array;
  /** Nós alcançados, na ordem em que foram fechados (raiz primeiro). */
  ordem: number[];
}

/** Menor id vence o empate de custo entre dois caminhos até o mesmo nó. */
function empataPeloId(g: Grafo, candidato: number, atual: number): boolean {
  return atual < 0 || g.segmentos[candidato]!.id < g.segmentos[atual]!.id;
}

/**
 * Grupos de via física dos segmentos de `ids`. Segmento entre o mesmo par de nós é a mesma estrada, então interditar
 * um fecha os paralelos. Id inexistente é ignorado.
 */
function gruposDe(g: Grafo, ids: readonly string[]): Set<number> {
  const grupos = new Set<number>();
  for (const id of ids) {
    const i = g.indiceSegmento.get(id);
    if (i !== undefined) grupos.add(g.grupo[i]!);
  }
  return grupos;
}

function dijkstra(g: Grafo, raiz: number, grupoExcluido: number, alvo = -1, bloqueados?: ReadonlySet<number>): Arvore {
  const n = g.nos.length;
  const dist = new Float64Array(n).fill(Infinity);
  const predSeg = new Int32Array(n).fill(-1);
  const predNo = new Int32Array(n).fill(-1);
  const fechado = new Uint8Array(n);
  const ordem: number[] = [];
  const fila = new Fila();
  dist[raiz] = 0;
  fila.empurrar(0, raiz);
  while (fila.tamanho > 0) {
    const [c, u] = fila.retirar();
    if (fechado[u]) continue;
    fechado[u] = 1;
    ordem.push(u);
    if (u === alvo) break;
    for (const arco of g.adj[u]!) {
      if (grupoExcluido >= 0 && g.grupo[arco.seg] === grupoExcluido) continue;
      if (bloqueados !== undefined && bloqueados.has(g.grupo[arco.seg]!)) continue;
      const v = arco.para;
      if (fechado[v]) continue;
      const nova = c + arco.custo;
      if (nova < dist[v]! || (nova === dist[v]! && empataPeloId(g, arco.seg, predSeg[v]!))) {
        const melhorou = nova < dist[v]!;
        dist[v] = nova;
        predSeg[v] = arco.seg;
        predNo[v] = u;
        if (melhorou) fila.empurrar(nova, v);
      }
    }
  }
  return { dist, predSeg, predNo, ordem };
}

/**
 * Caminho de menor custo de `origem` a `destino` (ids de nó). `segIds` vem na ordem do percurso, da
 * origem ao destino. `excluir` remove um segmento (ou vários) e seus paralelos (a mesma via física). Devolve
 * `null` quando não há caminho ou algum id de nó não existe; id de segmento inexistente em `excluir` é ignorado.
 */
export function caminhoMinimo(
  g: Grafo,
  origem: string,
  destino: string,
  excluir?: string | readonly string[],
): { segIds: string[]; custoMin: number } | null {
  const o = g.indiceNo.get(origem);
  const d = g.indiceNo.get(destino);
  if (o === undefined || d === undefined) return null;
  const ids = excluir === undefined ? [] : typeof excluir === "string" ? [excluir] : excluir;
  const arvore = dijkstra(g, d, -1, o, ids.length > 0 ? gruposDe(g, ids) : undefined);
  if (!Number.isFinite(arvore.dist[o]!)) return null;
  const segIds: string[] = [];
  for (let v = o; v !== d; v = arvore.predNo[v]!) segIds.push(g.segmentos[arvore.predSeg[v]!]!.id);
  return { segIds, custoMin: arvore.dist[o]! };
}

/**
 * Custo mínimo, em minutos, de `origem` a todos os nós: UMA árvore de caminhos mínimos, indexada por `g.indiceNo`.
 * `Infinity` nos nós sem caminho. `null` quando o id de origem não existe no grafo.
 */
export function custosDesde(g: Grafo, origem: string): Float64Array | null {
  const o = g.indiceNo.get(origem);
  if (o === undefined) return null;
  return dijkstra(g, o, -1).dist;
}

/**
 * Como `custosDesde`, com as vias de `excluir` (e seus paralelos) fechadas: é a malha de um dia de interdição.
 * Não altera o grafo — o bloqueio vale só para esta árvore. `Infinity` nos nós que a interdição isola.
 */
export function custosDesdeSem(g: Grafo, origem: string, excluir: readonly string[]): Float64Array | null {
  const o = g.indiceNo.get(origem);
  if (o === undefined) return null;
  return dijkstra(g, o, -1, -1, gruposDe(g, excluir)).dist;
}

/** UPA como `atribuirUpasASegmentos` a recebe: com acesso à malha; `tempoSedeMin` é preenchido aqui. */
export type UpaParaAtribuir = UpaBase & Pick<UpaDerivada, "noAcessoId" | "distRotaM"> & { tempoSedeMin?: number };

/**
 * Atribui cada UPA aos segmentos do seu caminho mínimo até a sede do município e preenche os fatores
 * brutos F1, F2 (em R$), F3 e F5 dos segmentos, além de `tempoSedeMin` nas UPAs (rede + perna de
 * acesso a pé a `VELOCIDADE_ACESSO_KMH`; UPA sem caminho recebe `UPA_INALCANCAVEL`).
 *
 * F3 é calculada por segmento, não por UPA: uma árvore de caminhos mínimos por sede dá o caminho de
 * base de todas as UPAs; remover um segmento só muda o custo de quem o usa, isto é, da subárvore
 * abaixo dele, e um Dijkstra restrito a essa subárvore (semeado pelas bordas que restam) dá o custo novo.
 */
export function atribuirUpasASegmentos(g: Grafo, upas: UpaParaAtribuir[], municipios: Pick<Municipio, "nome">[]): void {
  const nSeg = g.segmentos.length;
  const nN = g.nos.length;
  const nUpas = new Float64Array(nSeg);
  const producao = new Float64Array(nSeg);
  const servico = new Float64Array(nSeg);
  const semAlternativa = new Float64Array(nSeg);
  const atendidas: string[][] = g.segmentos.map(() => []);

  const sedePorMunicipio = new Map<string, number>();
  g.nos.forEach((no, i) => {
    if (no.sedeDe !== undefined && !sedePorMunicipio.has(no.sedeDe)) sedePorMunicipio.set(no.sedeDe, i);
  });
  const upasPorMunicipio = new Map<string, UpaParaAtribuir[]>();
  for (const u of upas) {
    const lista = upasPorMunicipio.get(u.municipio);
    if (lista) lista.push(u);
    else upasPorMunicipio.set(u.municipio, [u]);
  }

  // Buffers reutilizados entre municípios e segmentos.
  const contagemNo = new Int32Array(nN);
  const subarvore = new Int32Array(nN);
  const carimbo = new Int32Array(nN);
  const novaDist = new Float64Array(nN);
  const primeiroFilho = new Int32Array(nN);
  const proximoIrmao = new Int32Array(nN);
  let carimboAtual = 0;
  const fila = new Fila();

  const nomes = new Set(municipios.map((m) => m.nome));
  for (const u of upas) if (!nomes.has(u.municipio)) u.tempoSedeMin = UPA_INALCANCAVEL;

  for (const nome of [...nomes].sort()) {
    const grupoUpas = upasPorMunicipio.get(nome);
    if (!grupoUpas) continue;
    const sede = sedePorMunicipio.get(nome);
    if (sede === undefined) {
      for (const u of grupoUpas) u.tempoSedeMin = UPA_INALCANCAVEL;
      continue;
    }
    const arvore = dijkstra(g, sede, -1);
    const { dist, predSeg, predNo, ordem } = arvore;

    contagemNo.fill(0);
    for (const u of grupoUpas) {
      const no = g.indiceNo.get(u.noAcessoId);
      if (no === undefined || !Number.isFinite(dist[no]!)) {
        u.tempoSedeMin = UPA_INALCANCAVEL;
        continue;
      }
      const acessoMin = (u.distRotaM / 1000 / VELOCIDADE_ACESSO_KMH) * 60;
      const tempo = dist[no]! + acessoMin;
      u.tempoSedeMin = tempo;
      contagemNo[no]!++;
      const peso = 1 / (1 + tempo / 60);
      for (let v = no; v !== sede; v = predNo[v]!) {
        const s = predSeg[v]!;
        nUpas[s]!++;
        producao[s]! += u.valorProducaoRS;
        servico[s]! += peso;
        atendidas[s]!.push(u.id);
      }
    }

    // Contagem de UPAs por subárvore e lista de filhos, para achar o conjunto afetado por cada remoção.
    subarvore.set(contagemNo);
    primeiroFilho.fill(-1);
    for (let k = ordem.length - 1; k > 0; k--) {
      const v = ordem[k]!;
      const p = predNo[v]!;
      subarvore[p]! += subarvore[v]!;
      proximoIrmao[v] = primeiroFilho[p]!;
      primeiroFilho[p] = v;
    }

    for (let k = 1; k < ordem.length; k++) {
      const raizT = ordem[k]!;
      if (subarvore[raizT] === 0) continue;
      const segRemovido = predSeg[raizT]!;
      const grupoEx = g.grupo[segRemovido]!;

      // Nós da subárvore abaixo do segmento.
      carimboAtual++;
      const T: number[] = [raizT];
      carimbo[raizT] = carimboAtual;
      for (let i = 0; i < T.length; i++) {
        for (let f = primeiroFilho[T[i]!]!; f >= 0; f = proximoIrmao[f]!) {
          carimbo[f] = carimboAtual;
          T.push(f);
        }
      }

      // Custo novo: semeia com a melhor borda para fora de T e propaga dentro de T.
      fila.limpar();
      for (const u of T) {
        let melhor = Infinity;
        for (const arco of g.adj[u]!) {
          if (g.grupo[arco.seg] === grupoEx || carimbo[arco.para] === carimboAtual) continue;
          const c = dist[arco.para]! + arco.custo;
          if (c < melhor) melhor = c;
        }
        novaDist[u] = melhor;
        if (Number.isFinite(melhor)) fila.empurrar(melhor, u);
      }
      while (fila.tamanho > 0) {
        const [c, u] = fila.retirar();
        if (c > novaDist[u]!) continue;
        for (const arco of g.adj[u]!) {
          if (g.grupo[arco.seg] === grupoEx || carimbo[arco.para] !== carimboAtual) continue;
          const nova = c + arco.custo;
          if (nova < novaDist[arco.para]!) {
            novaDist[arco.para] = nova;
            fila.empurrar(nova, arco.para);
          }
        }
      }

      let ruins = 0;
      for (const u of T) {
        const n = contagemNo[u]!;
        if (n === 0) continue;
        if (!Number.isFinite(novaDist[u]!) || novaDist[u]! > LIMITE_ALTERNATIVA * dist[u]!) ruins += n;
      }
      semAlternativa[segRemovido]! += ruins;
    }
  }

  g.segmentos.forEach((s, i) => {
    s.nUpas = nUpas[i]!;
    s.producaoValorRS = producao[i]!;
    s.nUpasServico = servico[i]!;
    // Sem UPA atendida: 0 por convenção (nenhuma propriedade depende deste trecho), não 1.
    s.fracSemAlternativa = nUpas[i]! > 0 ? semAlternativa[i]! / nUpas[i]! : 0;
    s.upasAtendidas = atendidas[i]!;
  });
}

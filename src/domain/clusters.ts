// Bloco G (§3.8): índice de porte por UPA e clusterização espacial por densidade (DBSCAN).
// Domínio puro — sem ArcGIS e sem sorteio aleatório. O painel (Task 27) escolhe a classe, chama `agrupar` e desenha.

import { distanciaM } from "./geometry";
import type { Cadeia, ClassePorte, Cluster, Ponto, Upa } from "./types";

// --- Porte -----------------------------------------------------------------------------------------------

const clamp01 = (x: number): number => (Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0);
/** Linear de 0 a `max`; `max` não positivo (cenário degenerado) normaliza para 0. Igual ao `normLinear` do score. */
const normLinear = (x: number, max: number): number => (max > 0 ? clamp01(x / max) : 0);

/** Percentil por interpolação linear sobre valores ordenados; determinístico. Vazio -> 0. Igual ao do score. */
function percentil(ordenados: readonly number[], p: number): number {
  const n = ordenados.length;
  if (n === 0) return 0;
  const pos = (n - 1) * p;
  const i = Math.floor(pos);
  const a = ordenados[i] ?? 0;
  const b = ordenados[Math.min(i + 1, n - 1)] ?? a;
  return a + (b - a) * (pos - i);
}
const asc = (v: number[]): number[] => v.sort((x, y) => x - y);

const PESO_EQUIP = 0.4;
const PESO_AREA_PROD = 0.35;
const PESO_AREA_TOTAL = 0.25;

export interface ContextoPorte {
  /** p95 de `nEquipamentos` no conjunto; saturação do termo de equipamentos. */
  p95Equip: number;
  /** p95 de `areaProducaoHa` no conjunto. */
  p95AreaProd: number;
  /** p95 de `areaTotalHa` no conjunto. */
  p95AreaTotal: number;
}

/** p95 de cada variável de porte sobre o conjunto, calculado uma vez e passado a `indicePorte`. */
export function contextoPorte(upas: readonly Upa[]): ContextoPorte {
  return {
    p95Equip: percentil(asc(upas.map((u) => u.nEquipamentos)), 0.95),
    p95AreaProd: percentil(asc(upas.map((u) => u.areaProducaoHa)), 0.95),
    p95AreaTotal: percentil(asc(upas.map((u) => u.areaTotalHa)), 0.95),
  };
}

/** Índice de porte em [0,1] (§3.8): cada variável normalizada contra o p95 do cenário e somada pelos pesos. */
export function indicePorte(upa: Pick<Upa, "nEquipamentos" | "areaProducaoHa" | "areaTotalHa">, ctx: ContextoPorte): number {
  return (
    PESO_EQUIP * normLinear(upa.nEquipamentos, ctx.p95Equip) +
    PESO_AREA_PROD * normLinear(upa.areaProducaoHa, ctx.p95AreaProd) +
    PESO_AREA_TOTAL * normLinear(upa.areaTotalHa, ctx.p95AreaTotal)
  );
}

/** Cortes de §3.8/FR-072: `Grande` >= 0,70 · `Média` 0,35–0,69 · `Pequena` < 0,35. */
export function classePorte(porte: number): ClassePorte {
  if (porte >= 0.7) return "Grande";
  if (porte >= 0.35) return "Média";
  return "Pequena";
}

// --- DBSCAN ----------------------------------------------------------------------------------------------

/** Parâmetros padrão de §3.8; FR-077 permite ajustar na interface. */
export const EPS_PADRAO_M = 5000;
export const MIN_PTS_PADRAO = 8;

/** Uma cadeia é "predominante" enquanto o acumulado das mais frequentes não cobre metade do cluster. */
const FRACAO_PREDOMINANTE = 0.5;

/** Metros por grau de latitude e por grau de longitude na latitude `lat`, medidos com a MESMA `distanciaM` do DBSCAN. */
const metrosPorGrau = (lon: number, lat: number): { porLat: number; porLon: number } => ({
  porLat: distanciaM([lon, lat], [lon, lat + 1]),
  porLon: distanciaM([lon, lat], [lon + 1, lat]),
});

/**
 * DBSCAN sobre os centroides, com índice em grade para não ser O(n²) nas ~10.000 UPAs. A célula é grande o bastante
 * para que todo vizinho a até `epsM` caia no bloco 3×3 (tamanho = eps no eixo que tem menos metros por grau — a
 * longitude na maior latitude do conjunto), então o bloco 3×3 + filtro por `distanciaM` não perde nenhum vizinho.
 * Determinístico e independente da ordem de entrada: as UPAs são ordenadas por id antes de rotular.
 */
export function agrupar(upas: readonly Upa[], epsM: number, minPts: number, tipo: Cluster["tipo"]): Cluster[] {
  const pts = [...upas].sort((a, b) => (a.id < b.id ? -1 : 1));
  const n = pts.length;
  if (n === 0) return [];

  // Célula da grade (em graus), a partir do eixo com menos metros por grau na latitude extrema do conjunto.
  const latExtrema = pts.reduce((m, p) => (Math.abs(p.centroide[1]) > Math.abs(m) ? p.centroide[1] : m), pts[0]!.centroide[1]);
  const { porLat, porLon } = metrosPorGrau(pts[0]!.centroide[0], latExtrema);
  const metrosPorGrauMin = Math.min(porLat, porLon);
  const celulaGraus = metrosPorGrauMin > 0 ? epsM / metrosPorGrauMin : Number.POSITIVE_INFINITY;

  const chave = (p: Ponto): string => `${Math.floor(p[0] / celulaGraus)},${Math.floor(p[1] / celulaGraus)}`;
  const grade = new Map<string, number[]>();
  pts.forEach((p, i) => {
    const k = chave(p.centroide);
    (grade.get(k) ?? grade.set(k, []).get(k)!).push(i);
  });

  /** Índices (em `pts`, em ordem crescente) a até `epsM` do ponto `i`, inclusive ele mesmo. */
  const vizinhos = (i: number): number[] => {
    const [lon, lat] = pts[i]!.centroide;
    const ix = Math.floor(lon / celulaGraus);
    const iy = Math.floor(lat / celulaGraus);
    const r: number[] = [];
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++)
        for (const j of grade.get(`${ix + dx},${iy + dy}`) ?? []) if (distanciaM(pts[i]!.centroide, pts[j]!.centroide) <= epsM) r.push(j);
    return r.sort((a, b) => a - b);
  };

  const NAO_VISTO = -2;
  const RUIDO = -1;
  const rotulo = new Array<number>(n).fill(NAO_VISTO);
  let c = -1;
  for (let i = 0; i < n; i++) {
    if (rotulo[i] !== NAO_VISTO) continue;
    const viz = vizinhos(i);
    if (viz.length < minPts) {
      rotulo[i] = RUIDO;
      continue;
    }
    c++;
    rotulo[i] = c;
    const fila = viz.filter((j) => j !== i);
    const naFila = new Set(fila);
    for (let q = 0; q < fila.length; q++) {
      const j = fila[q]!;
      if (rotulo[j] === RUIDO) rotulo[j] = c; // borda que antes era ruído passa a pertencer ao cluster
      if (rotulo[j] !== NAO_VISTO) continue;
      rotulo[j] = c;
      const vj = vizinhos(j);
      if (vj.length >= minPts) for (const k of vj) if (!naFila.has(k)) (naFila.add(k), fila.push(k));
    }
  }

  const porCluster = new Map<number, number[]>();
  rotulo.forEach((r, i) => {
    if (r < 0) return;
    (porCluster.get(r) ?? porCluster.set(r, []).get(r)!).push(i);
  });

  return [...porCluster.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([idc, idxs]) => montarCluster(idxs.map((i) => pts[i]!), tipo, idc + 1));
}

/** Agrega um cluster: id estável, somas, centroide médio e cadeias predominantes. */
function montarCluster(membros: Upa[], tipo: Cluster["tipo"], seq: number): Cluster {
  let somaLon = 0;
  let somaLat = 0;
  let areaTotalHa = 0;
  let areaProducaoHa = 0;
  let nEquipamentos = 0;
  const contagem = new Map<Cadeia, number>();
  for (const u of membros) {
    somaLon += u.centroide[0];
    somaLat += u.centroide[1];
    areaTotalHa += u.areaTotalHa;
    areaProducaoHa += u.areaProducaoHa;
    nEquipamentos += u.nEquipamentos;
    contagem.set(u.cadeia, (contagem.get(u.cadeia) ?? 0) + 1);
  }
  const nUpas = membros.length;
  // Predominantes: frequência decrescente (empate pelo nome), o menor prefixo que cobre metade do cluster.
  const ordenadas = [...contagem.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  const cadeiasPredominantes: Cadeia[] = [];
  let acumulado = 0;
  for (const [cadeia, qtd] of ordenadas) {
    if (acumulado >= nUpas * FRACAO_PREDOMINANTE) break;
    cadeiasPredominantes.push(cadeia);
    acumulado += qtd;
  }
  return {
    id: `CLU-${tipo}-${String(seq).padStart(2, "0")}`,
    tipo,
    upaIds: membros.map((u) => u.id).sort(),
    centroide: [somaLon / nUpas, somaLat / nUpas],
    nUpas,
    areaTotalHa,
    areaProducaoHa,
    nEquipamentos,
    cadeiasPredominantes,
  };
}

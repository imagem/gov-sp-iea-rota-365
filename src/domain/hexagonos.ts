// Grade hexagonal do Panorama. O SDK só agrega em geohash (retângulos), então os hexágonos são nossos: puros, em
// quilômetros sobre um plano local (equiretangular em torno de `ref`), com coordenadas axiais de hexágono "pointy-top".
// Em ~100 km de lado a distorção do plano local é desprezível para um raio de 3 km.

import type { Ponto } from "./types";

export const RAIO_HEX_KM = 3;

const KM_POR_GRAU_LAT = 110.57;
const KM_POR_GRAU_LON_EQUADOR = 111.32;
const RAIZ3 = Math.sqrt(3);

const paraKm = ([lon, lat]: Ponto, ref: Ponto): [number, number] => [
  (lon - ref[0]) * Math.cos((ref[1] * Math.PI) / 180) * KM_POR_GRAU_LON_EQUADOR,
  (lat - ref[1]) * KM_POR_GRAU_LAT,
];
const paraGraus = ([x, y]: [number, number], ref: Ponto): Ponto => [
  ref[0] + x / (Math.cos((ref[1] * Math.PI) / 180) * KM_POR_GRAU_LON_EQUADOR),
  ref[1] + y / KM_POR_GRAU_LAT,
];

export interface CoordHex {
  readonly q: number;
  readonly r: number;
}

/** O hexágono que contém `p`: conversão do plano para axial e arredondamento cúbico. */
export function hexDoPonto(p: Ponto, ref: Ponto, raioKm: number = RAIO_HEX_KM): CoordHex {
  const [x, y] = paraKm(p, ref);
  const qf = ((RAIZ3 / 3) * x - y / 3) / raioKm;
  const rf = ((2 / 3) * y) / raioKm;
  const sf = -qf - rf;
  let q = Math.round(qf);
  let r = Math.round(rf);
  const s = Math.round(sf);
  const dq = Math.abs(q - qf);
  const dr = Math.abs(r - rf);
  const ds = Math.abs(s - sf);
  if (dq > dr && dq > ds) q = -r - s;
  else if (dr > ds) r = -q - s;
  return { q, r };
}

/** Anel fechado (sete vértices, o último repete o primeiro) do hexágono `(q, r)`, em graus. */
export function anelDoHex({ q, r }: CoordHex, ref: Ponto, raioKm: number = RAIO_HEX_KM): Ponto[] {
  const cx = raioKm * RAIZ3 * (q + r / 2);
  const cy = raioKm * 1.5 * r;
  const anel: Ponto[] = [];
  for (let i = 0; i <= 6; i += 1) {
    const ang = (Math.PI / 180) * (60 * (i % 6) - 30);
    anel.push(paraGraus([cx + raioKm * Math.cos(ang), cy + raioKm * Math.sin(ang)], ref));
  }
  return anel;
}

export interface AgregadoHex extends CoordHex {
  /** Propriedades que passaram no filtro. */
  readonly n: number;
  /** Média do valor anual de produção das que passaram (0 quando nenhuma). */
  readonly media: number;
  /** Todas as propriedades do hexágono, passando ou não no filtro. */
  readonly nTotal: number;
}

/**
 * Agrega as propriedades em hexágonos. `incluir` é o filtro da seleção: o hexágono que tem propriedades mas nenhuma
 * passou continua na saída (com `n` = 0), porque o mapa o desenha esmaecido — a geografia da regional não some.
 */
export function agregarPorHex<T extends { centroide: Ponto; valorProducaoRS: number }>(
  itens: readonly T[],
  ref: Ponto,
  incluir: (t: T) => boolean = () => true,
  raioKm: number = RAIO_HEX_KM,
): AgregadoHex[] {
  const por = new Map<string, { q: number; r: number; n: number; soma: number; nTotal: number }>();
  for (const t of itens) {
    const { q, r } = hexDoPonto(t.centroide, ref, raioKm);
    const chave = `${q},${r}`;
    const c = por.get(chave) ?? { q, r, n: 0, soma: 0, nTotal: 0 };
    c.nTotal += 1;
    if (incluir(t)) {
      c.n += 1;
      c.soma += t.valorProducaoRS;
    }
    por.set(chave, c);
  }
  return [...por.values()]
    .map((c) => ({ q: c.q, r: c.r, n: c.n, media: c.n > 0 ? c.soma / c.n : 0, nTotal: c.nTotal }))
    .sort((a, b) => a.r - b.r || a.q - b.q);
}

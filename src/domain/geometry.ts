import type { Ponto } from "./types";

const RAIO_TERRA_M = 6_371_000;
const RAD = Math.PI / 180;

/** Distância haversine em metros entre dois pontos `[lon, lat]`. */
export function distanciaM(a: Ponto, b: Ponto): number {
  const dLat = (b[1] - a[1]) * RAD;
  const dLon = (b[0] - a[0]) * RAD;
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * RAD) * Math.cos(b[1] * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * RAIO_TERRA_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Projeção equirretangular local (metros) em torno de `origem`. */
function projetar(p: Ponto, origem: Ponto): [number, number] {
  return [
    (p[0] - origem[0]) * RAD * RAIO_TERRA_M * Math.cos(origem[1] * RAD),
    (p[1] - origem[1]) * RAD * RAIO_TERRA_M,
  ];
}

/** Somas do shoelace (área x2 com sinal, momentos em x e y), em coordenadas locais. */
function shoelace(anel: Ponto[], origem: Ponto): { area2: number; cx: number; cy: number } {
  let area2 = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < anel.length; i++) {
    const [x1, y1] = projetar(anel[i]!, origem);
    const [x2, y2] = projetar(anel[(i + 1) % anel.length]!, origem);
    const cruz = x1 * y2 - x2 * y1;
    area2 += cruz;
    cx += (x1 + x2) * cruz;
    cy += (y1 + y2) * cruz;
  }
  return { area2, cx, cy };
}

/** Área do anel em hectares, pelo shoelace em coordenadas projetadas localmente. */
export function areaHa(anel: Ponto[]): number {
  if (anel.length < 3) return 0;
  const { area2 } = shoelace(anel, anel[0]!);
  return Math.abs(area2) / 2 / 10_000;
}

/** Centroide ponderado pela área; cai para a média dos vértices se o anel for degenerado. */
export function centroide(anel: Ponto[]): Ponto {
  if (anel.length === 0) return [0, 0];
  const origem = anel[0]!;
  const { area2, cx, cy } = shoelace(anel, origem);
  if (Math.abs(area2) < 1e-9) {
    const n = anel.length;
    return [anel.reduce((s, p) => s + p[0], 0) / n, anel.reduce((s, p) => s + p[1], 0) / n];
  }
  const x = cx / (3 * area2);
  const y = cy / (3 * area2);
  return [
    origem[0] + x / (RAD * RAIO_TERRA_M * Math.cos(origem[1] * RAD)),
    origem[1] + y / (RAD * RAIO_TERRA_M),
  ];
}

/** Teste ponto-em-polígono por lançamento de raio. */
export function dentroDoPoligono(p: Ponto, anel: Ponto[]): boolean {
  let dentro = false;
  for (let i = 0, j = anel.length - 1; i < anel.length; j = i++) {
    const [xi, yi] = anel[i]!;
    const [xj, yj] = anel[j]!;
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) {
      dentro = !dentro;
    }
  }
  return dentro;
}

/** Distância em metros do ponto `p` ao segmento `a`–`b`. */
export function distanciaPontoSegmentoM(p: Ponto, a: Ponto, b: Ponto): number {
  const [ax, ay] = projetar(a, p);
  const [bx, by] = projetar(b, p);
  const dx = bx - ax;
  const dy = by - ay;
  const comp2 = dx * dx + dy * dy;
  // Com `p` na origem, o ponto do segmento mais próximo é a + t*(b-a), com t limitado a [0,1].
  const t = comp2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / comp2));
  return Math.hypot(ax + t * dx, ay + t * dy);
}

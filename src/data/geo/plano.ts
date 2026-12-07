import type { Ponto } from "../../domain/types";
import { ENVELOPE } from "./gerarMalha";

/** Quilômetros por grau de latitude. */
export const KM_POR_GRAU = 111.195;

/** Latitude central do envelope e seu cosseno: 1° de longitude vale `COS_REF` de 1° de latitude. */
export const LAT_REF = (ENVELOPE.latMin + ENVELOPE.latMax) / 2;
export const COS_REF = Math.cos((LAT_REF * Math.PI) / 180);

/** Dimensões do envelope da regional no plano local, em km. */
export const LARGURA_KM = (ENVELOPE.lonMax - ENVELOPE.lonMin) * KM_POR_GRAU * COS_REF;
export const ALTURA_KM = (ENVELOPE.latMax - ENVELOPE.latMin) * KM_POR_GRAU;

/** Plano local em km, com origem no canto sudoeste do envelope. */
export const paraKm = (p: Ponto): [number, number] => [
  (p[0] - ENVELOPE.lonMin) * KM_POR_GRAU * COS_REF,
  (p[1] - ENVELOPE.latMin) * KM_POR_GRAU,
];

// `deKm`, o inverso de `paraKm`, foi removido junto com o traçado sintético de `gerarRotas`, seu
// único consumidor: a rede viária real já chega em graus e nada mais volta do plano local.

/** Gaussiana 2D no plano local em km; `raioKm` é o desvio-padrão. */
export interface Gaussiana {
  x: number;
  y: number;
  amplitude: number;
  raioKm: number;
}

/** Valor da gaussiana em (x, y), em km. */
export const valorDaGaussiana = (g: Gaussiana, x: number, y: number): number =>
  g.amplitude * Math.exp(-((x - g.x) ** 2 + (y - g.y) ** 2) / (2 * g.raioKm ** 2));

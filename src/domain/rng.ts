import { SEED_PADRAO } from "../config/app.config";

// Única fonte de aleatoriedade do projeto (C-5): mesma seed, mesmo cenário.
export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Rng {
  /** Uniforme em [0,1). */
  proximo(): number;
  /** Uniforme em [a,b). */
  entre(a: number, b: number): number;
  /** Inteiro uniforme em [a,b], inclusivo nas duas pontas. */
  inteiro(a: number, b: number): number;
  escolher<T>(itens: readonly T[]): T;
  /** Normal por Box-Muller. */
  normal(media: number, desvio: number): number;
  /** `exp(normal(mu, sigma))`. */
  logNormal(mu: number, sigma: number): number;
}

export function criarRng(seed: number): Rng {
  const proximo = mulberry32(seed);
  const entre = (a: number, b: number) => a + (b - a) * proximo();
  const normal = (media: number, desvio: number) => {
    const u1 = 1 - proximo(); // em (0,1], evita log(0)
    const u2 = proximo();
    return media + desvio * Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  };
  return {
    proximo,
    entre,
    inteiro: (a, b) => Math.floor(entre(a, b + 1)),
    escolher: (itens) => {
      if (itens.length === 0) throw new RangeError("escolher exige ao menos um item");
      return itens[Math.floor(proximo() * itens.length)]!;
    },
    normal,
    logNormal: (mu, sigma) => Math.exp(normal(mu, sigma)),
  };
}

/**
 * Lê `?seed=` da URL. Aceita apenas inteiro positivo finito e seguro; qualquer outra
 * coisa (ausente, vazio, texto, negativo, decimal, infinito) devolve `SEED_PADRAO`.
 */
export function lerSeedDaUrl(search: string): number {
  const bruto = new URLSearchParams(search).get("seed");
  if (bruto === null || bruto.trim() === "") return SEED_PADRAO;
  const n = Number(bruto);
  return Number.isSafeInteger(n) && n > 0 ? n : SEED_PADRAO;
}

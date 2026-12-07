// Bloco H (§3.9): aptidão por cultura (faixa altimétrica + declividade) e índice de risco de erosão e carreamento de
// fertilizantes (FR-085). Domínio puro — sem ArcGIS, sem sorteio. O painel (Task 29) filtra por faixa e desenha a matriz.
//
// Rulings desta task (brief incompleto/incoerente com os tipos):
//   R-RISCO    `riscoAmbiental` NÃO devolve `ScoreDetalhado`: aquele tipo carrega `classe: ClassePrioridade`
//              (vocabulário de prioridade de ROTA), que seria category error aplicado a risco. Devolve
//              `RiscoDetalhado { score, contribuicoes }` — a MESMA forma decomponível (reusa `Contribuicao` e o
//              fechamento exato `alocarPorMaiorResto`), sem a classe de rota. A banda de risco (3 níveis) é separada.
//   R-RISCO-CTX Os 4 fatores são absolutos (saturações fixas: 20% de declividade, 500 m de curso d'água, ordinal de
//              uso do solo, razão de área), não relativos ao cenário. Logo `riscoAmbiental(upa)` dispensa o `ctx` do
//              brief — não há p95 a passar.
//   R-USO-SOLO Mapa cadeia -> classe de uso (anual > perene > pastagem > confinado), §3.9. Avicultura (`ovos`) é
//              confinada, exposição de solo mínima: entra no piso (0), junto de "mata".

import { alocarPorMaiorResto } from "./scoring";
import type { Cadeia, Contribuicao, Cultura, Upa } from "./types";

export type Aptidao = "Apta" | "Marginal" | "Inapta";
export type BandaRisco = "Baixo" | "Médio" | "Alto";

export interface FaixaCultura {
  altMin: number;
  altMax: number;
  declMax: number;
}

/** Faixas de referência indicativas de §3.9 (editáveis na interface, FR-083). Não são norma técnica. */
export const FAIXAS_REFERENCIA: Record<Cultura, FaixaCultura> = {
  cafe: { altMin: 600, altMax: 1000, declMax: 20 },
  uva: { altMin: 500, altMax: 900, declMax: 15 },
  hortalicas: { altMin: 350, altMax: 800, declMax: 12 },
  citros: { altMin: 400, altMax: 800, declMax: 15 },
  cana: { altMin: 350, altMax: 700, declMax: 12 },
  graos: { altMin: 350, altMax: 750, declMax: 10 },
};

const CADEIA_PARA_CULTURA: Record<Cadeia, Cultura | null> = {
  cafe: "cafe",
  citros: "citros",
  cana: "cana",
  graos: "graos",
  hortalicas: "hortalicas",
  leite: null, // pecuária: sem faixa altimétrica (§3.9)
  ovos: null,
  corte: null,
};

/** Cultura com faixa de aptidão para a cadeia, ou `null` quando a cadeia não tem faixa (pecuária). */
export function culturaDaCadeia(c: Cadeia): Cultura | null {
  return CADEIA_PARA_CULTURA[c];
}

/** "Em até 20% do limite": tolerância que separa Marginal de Inapta. */
const TOLERANCIA = 0.2;

/**
 * Apta: altitude e declividade dentro da faixa. Marginal: UM dos dois fora, mas em até 20% do limite ultrapassado
 * (o outro dentro). Inapta: o resto (um fora por mais de 20%, ou os dois fora).
 */
export function classificarAptidao(
  upa: Pick<Upa, "altitudeMediaM" | "declividadeMediaPct">,
  cultura: Cultura,
  faixas: Record<Cultura, FaixaCultura> = FAIXAS_REFERENCIA,
): Aptidao {
  const f = faixas[cultura];
  const alt = upa.altitudeMediaM;
  const decl = upa.declividadeMediaPct;
  const altOk = alt >= f.altMin && alt <= f.altMax;
  const declOk = decl <= f.declMax;
  if (altOk && declOk) return "Apta";
  const altMarginal = (alt >= f.altMin * (1 - TOLERANCIA) && alt < f.altMin) || (alt > f.altMax && alt <= f.altMax * (1 + TOLERANCIA));
  const declMarginal = decl > f.declMax && decl <= f.declMax * (1 + TOLERANCIA);
  if (altOk && !declOk) return declMarginal ? "Marginal" : "Inapta";
  if (!altOk && declOk) return altMarginal ? "Marginal" : "Inapta";
  return "Inapta"; // os dois fora
}

// --- Risco ambiental -------------------------------------------------------------------------------------

export interface RiscoDetalhado {
  /** 0 a 100. */
  score: number;
  /** Uma parcela por fator; `pontos` inteiros que somam exatamente `score` (C-4). */
  contribuicoes: Contribuicao[];
}

const clamp01 = (x: number): number => (Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0);

const DECL_SATURA_PCT = 20;
const AGUA_SATURA_M = 500;

/** Uso do solo (§3.9): anual > perene > pastagem > mata/confinado. Normalizado em [0,1]. */
const RISCO_USO_SOLO: Record<Cadeia, number> = {
  cana: 1,
  graos: 1,
  hortalicas: 1,
  cafe: 2 / 3,
  citros: 2 / 3,
  leite: 1 / 3,
  corte: 1 / 3,
  ovos: 0, // avicultura confinada: exposição mínima de solo
};

/** Fatores de risco de §3.9, na ordem de contribuição. Pesos somam 27. */
const FATORES_RISCO = [
  { id: "declividade", peso: 10 },
  { id: "agua", peso: 7 },
  { id: "uso", peso: 6 },
  { id: "area", peso: 4 },
] as const;
const SOMA_PESOS_RISCO = FATORES_RISCO.reduce((a, f) => a + f.peso, 0);

/** Índice de risco (0–100) decomponível, com os quatro fatores de §3.9. Fatores absolutos: sem contexto de cenário. */
export function riscoAmbiental(upa: Pick<Upa, "declividadeMediaPct" | "distCursoDaguaM" | "cadeia" | "areaProducaoHa" | "areaTotalHa">): RiscoDetalhado {
  const razaoArea = upa.areaTotalHa > 0 ? upa.areaProducaoHa / upa.areaTotalHa : 0;
  const brutos = [upa.declividadeMediaPct, upa.distCursoDaguaM, RISCO_USO_SOLO[upa.cadeia], razaoArea];
  const norms = [
    clamp01(upa.declividadeMediaPct / DECL_SATURA_PCT),
    clamp01((AGUA_SATURA_M - upa.distCursoDaguaM) / AGUA_SATURA_M), // inverso da distância: perto = mais risco
    RISCO_USO_SOLO[upa.cadeia],
    clamp01(razaoArea),
  ];
  const escala = 100 / SOMA_PESOS_RISCO;
  const exatos = FATORES_RISCO.map((f, i) => escala * f.peso * norms[i]!);
  const score = Math.min(100, Math.max(0, Math.round(exatos.reduce((a, x) => a + x, 0))));
  const pontos = alocarPorMaiorResto(exatos, score);
  const contribuicoes: Contribuicao[] = FATORES_RISCO.map((f, i) => ({ id: f.id, bruto: brutos[i]!, norm: norms[i]!, peso: f.peso, pontos: pontos[i]! }));
  return { score, contribuicoes };
}

/** Banda de risco em três níveis (terços de 0–100), para a matriz de aptidão × risco. */
export function bandaRisco(score: number): BandaRisco {
  if (score < 100 / 3) return "Baixo";
  if (score < 200 / 3) return "Médio";
  return "Alto";
}

const APTIDOES: readonly Aptidao[] = ["Apta", "Marginal", "Inapta"];
const BANDAS: readonly BandaRisco[] = ["Baixo", "Médio", "Alto"];

/** Matriz 3×3: linhas = aptidão (Apta/Marginal/Inapta), colunas = banda de risco (Baixo/Médio/Alto). Células = contagem. */
export function matrizAptidaoRisco(
  upas: readonly Upa[],
  cultura: Cultura,
  faixas: Record<Cultura, FaixaCultura> = FAIXAS_REFERENCIA,
): number[][] {
  const m = APTIDOES.map(() => BANDAS.map(() => 0));
  for (const u of upas) {
    const i = APTIDOES.indexOf(classificarAptidao(u, cultura, faixas));
    const j = BANDAS.indexOf(bandaRisco(riscoAmbiental(u).score));
    if (i >= 0 && j >= 0) m[i]![j]!++;
  }
  return m;
}

/** Por que as propriedades não são Aptas: quantas caem fora da altitude, quantas da declividade (podem ser as duas). */
export interface DiagnosticoAptidao {
  total: number;
  aptas: number;
  foraDaAltitude: number;
  foraDaDeclividade: number;
  /** Altitude média da propriedade mais baixa e da mais alta; `null` sem propriedades. */
  altitudeMin: number | null;
  altitudeMax: number | null;
}

/**
 * A matriz diz quantas propriedades ficam fora da faixa; o diagnóstico diz por quê. É o que deixa o painel explicar
 * um "Apta: 0" (o café pede 600 m, e a regional inteira está abaixo disso) em vez de só mostrá-lo.
 * Mesmos limites de `classificarAptidao`: as bordas da faixa contam como dentro.
 */
export function diagnosticarAptidao(
  upas: readonly Pick<Upa, "altitudeMediaM" | "declividadeMediaPct">[],
  cultura: Cultura,
  faixas: Record<Cultura, FaixaCultura> = FAIXAS_REFERENCIA,
): DiagnosticoAptidao {
  const f = faixas[cultura];
  let aptas = 0;
  let foraDaAltitude = 0;
  let foraDaDeclividade = 0;
  let altitudeMin: number | null = null;
  let altitudeMax: number | null = null;
  for (const u of upas) {
    const altOk = u.altitudeMediaM >= f.altMin && u.altitudeMediaM <= f.altMax;
    const declOk = u.declividadeMediaPct <= f.declMax;
    if (altOk && declOk) aptas++;
    if (!altOk) foraDaAltitude++;
    if (!declOk) foraDaDeclividade++;
    if (altitudeMin === null || u.altitudeMediaM < altitudeMin) altitudeMin = u.altitudeMediaM;
    if (altitudeMax === null || u.altitudeMediaM > altitudeMax) altitudeMax = u.altitudeMediaM;
  }
  return { total: upas.length, aptas, foraDaAltitude, foraDaDeclividade, altitudeMin, altitudeMax };
}

import { describe, expect, it } from "vitest";
import { SEED_PADRAO } from "../../src/config/app.config";
import { criarRng } from "../../src/domain/rng";
import type { Ponto } from "../../src/domain/types";
import { ENVELOPE } from "../../src/data/geo/gerarMalha";
import { cabecalhoRelevo } from "../../src/data/geo/base";
import { criarCampoRelevo } from "../../src/data/generators/relevo";

const rngAmostra = criarRng(SEED_PADRAO);
const amostraDe1000Pontos: Ponto[] = Array.from({ length: 1000 }, () => [
  rngAmostra.entre(ENVELOPE.lonMin, ENVELOPE.lonMax),
  rngAmostra.entre(ENVELOPE.latMin, ENVELOPE.latMax),
]);

describe("criarCampoRelevo (Copernicus DEM)", () => {
  const campo = criarCampoRelevo();

  it("reproduz a faixa altimétrica real da regional", () => {
    const alts = [...Array(400)].map((_, i) =>
      campo.altitudeM([-50 + (i % 20) * 0.05, -21.4 + Math.floor(i / 20) * 0.06]),
    );
    expect(Math.min(...alts)).toBeGreaterThan(300);
    expect(Math.max(...alts)).toBeLessThan(800);
  });

  it("nunca devolve NaN dentro do envelope, bordas inclusive", () => {
    for (let i = 0; i <= 40; i++)
      for (let j = 0; j <= 40; j++)
        expect(Number.isFinite(campo.altitudeM([-50 + i / 40, -21.4 + (j * 1.2) / 40]))).toBe(true);
  });

  it("limita à borda da grade fora do envelope, sem NaN", () => {
    expect(Number.isFinite(campo.altitudeM([-52, -23]))).toBe(true);
    expect(Number.isFinite(campo.declividadePct([-47, -19]))).toBe(true);
  });

  it("a declividade é não-negativa e finita", () => {
    for (const p of amostraDe1000Pontos) {
      const d = campo.declividadePct(p);
      expect(d).toBeGreaterThanOrEqual(0);
      expect(Number.isFinite(d)).toBe(true);
    }
  });

  it("declividade realista de planalto ondulado: mediana de poucos por cento, p95 abaixo de 20%", () => {
    const decl = amostraDe1000Pontos.map((p) => campo.declividadePct(p)).sort((a, b) => a - b);
    expect(decl[500]!).toBeGreaterThan(0.5);
    expect(decl[500]!).toBeLessThan(8);
    expect(decl[950]!).toBeLessThan(20);
  });

  it("é contínuo: pontos a ~30 m diferem pouco de altitude", () => {
    for (const p of amostraDe1000Pontos) {
      const q: Ponto = [p[0] + 0.0003, p[1]];
      expect(Math.abs(campo.altitudeM(p) - campo.altitudeM(q))).toBeLessThan(10);
    }
  });

  it("é determinístico: duas instâncias dão a mesma altitude", () => {
    const outro = criarCampoRelevo();
    for (const p of amostraDe1000Pontos.slice(0, 100)) expect(outro.altitudeM(p)).toBe(campo.altitudeM(p));
  });

  it("o cabeçalho de procedência traz a atribuição do Copernicus", () => {
    const c = cabecalhoRelevo();
    expect(c.atribuicao).toContain("Copernicus");
    expect(c.tiles.length).toBeGreaterThanOrEqual(2);
  });

  it("estatisticasDe respeita min <= média <= max e a faixa da regional", () => {
    const anel: Ponto[] = [[-49.6, -20.9], [-49.5, -20.9], [-49.5, -20.8], [-49.6, -20.8]];
    const e = campo.estatisticasDe(anel);
    expect(e.min).toBeLessThanOrEqual(e.media);
    expect(e.media).toBeLessThanOrEqual(e.max);
    expect(e.min).toBeGreaterThan(300);
    expect(e.max).toBeLessThan(800);
    expect(e.declividade).toBeGreaterThanOrEqual(0);
  });

  it("estatisticasDe de um anel minúsculo ainda devolve valores finitos", () => {
    const e = campo.estatisticasDe([[-49.5, -20.8], [-49.49999, -20.8], [-49.49999, -20.79999]]);
    expect(Number.isFinite(e.media)).toBe(true);
    expect(e.min).toBeLessThanOrEqual(e.max);
  });
});

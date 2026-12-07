import { beforeAll, describe, expect, it } from "vitest";
import { SEED_PADRAO } from "../../src/config/app.config";
import { gerarCenario } from "../../src/data/scenario";
import { buscar, compilarFiltros, filtrar, ordenar } from "../../src/domain/ranking";
import { computeScore, contextoDe } from "../../src/domain/scoring";
import type { SegmentoComScore } from "../../src/domain/types";
import { PERFIS } from "../../src/domain/weights";

let segs: SegmentoComScore[];
beforeAll(() => {
  const c = gerarCenario(SEED_PADRAO);
  const ctx = contextoDe(c.segmentos);
  segs = c.segmentos.map((s) => ({ ...s, ...computeScore(s, PERFIS.Equilibrado, ctx) }));
});

const ids = (l: readonly { id: string }[]) => l.map((s) => s.id);
const desc = (l: readonly number[]) => l.every((v, i) => i === 0 || l[i - 1]! >= v);

describe("ordenar (FR-041, FR-049)", () => {
  it("ordena por score decrescente por padrão, com empate pelo id", () => {
    const o = ordenar(segs, "score");
    expect(o.length).toBe(segs.length);
    expect(desc(o.map((s) => s.score))).toBe(true);
    for (let i = 1; i < o.length; i++) if (o[i - 1]!.score === o[i]!.score) expect(o[i - 1]!.id < o[i]!.id).toBe(true);
  });

  it.each([
    ["extensao", (s: SegmentoComScore) => s.extensaoKm],
    ["nUpas", (s: SegmentoComScore) => s.nUpas],
    ["producao", (s: SegmentoComScore) => s.producaoValorRS],
  ] as const)("ordena por %s decrescente, com desempate por score", (por, chave) => {
    const o = ordenar(segs, por);
    expect(desc(o.map(chave))).toBe(true);
    // O critério distingue do score: a ordem resultante não é a do ranking.
    expect(ids(o)).not.toEqual(ids(ordenar(segs, "score")));
    for (let i = 1; i < o.length; i++) if (chave(o[i - 1]!) === chave(o[i]!)) expect(o[i - 1]!.score).toBeGreaterThanOrEqual(o[i]!.score);
  });

  it("não altera a lista de entrada", () => {
    const antes = ids(segs);
    ordenar(segs, "extensao");
    expect(ids(segs)).toEqual(antes);
  });
});

describe("filtrar (FR-043)", () => {
  it("combina filtros com lógica E", () => {
    const r = filtrar(segs, { municipios: ["Tanabi"], classes: ["Crítica"] });
    expect(r.length).toBeGreaterThan(0); // sem isto o every abaixo passaria com lista vazia
    expect(r.every((s) => s.municipios.includes("Tanabi") && s.classe === "Crítica")).toBe(true);
    const soMun = filtrar(segs, { municipios: ["Tanabi"] });
    const soClasse = filtrar(segs, { classes: ["Crítica"] });
    expect(r.length).toBeLessThan(soMun.length);
    expect(r.length).toBeLessThan(soClasse.length);
  });

  it("dentro de uma categoria, os valores combinam por OU", () => {
    const a = filtrar(segs, { superficies: ["Terra"] });
    const b = filtrar(segs, { superficies: ["Cascalho"] });
    const ab = filtrar(segs, { superficies: ["Terra", "Cascalho"] });
    expect(a.length).toBeGreaterThan(0);
    expect(b.length).toBeGreaterThan(0);
    expect(ab.length).toBe(a.length + b.length);
  });

  it("filtro sem restrição devolve tudo", () => {
    expect(filtrar(segs, {}).length).toBe(segs.length);
  });

  it("filtro sem resultado devolve lista vazia, não lança", () => {
    expect(filtrar(segs, { municipios: ["Inexistente"] })).toEqual([]);
  });

  it("o termo entra no filtro combinado, e o predicado compilado concorda com filtrar", () => {
    const f = { classes: ["Alta" as const], termo: "guapiacu" };
    const r = filtrar(segs, f);
    expect(r.length).toBeGreaterThan(0);
    expect(r.every((s) => s.classe === "Alta" && s.municipios.includes("Guapiaçu"))).toBe(true);
    expect(ids(segs.filter(compilarFiltros(f)))).toEqual(ids(r));
  });
});

describe("buscar (FR-044)", () => {
  it("ignora acento e caixa", () => {
    const a = buscar(segs, "guapiacu");
    expect(a.length).toBeGreaterThan(0);
    expect(ids(a)).toEqual(ids(buscar(segs, "Guapiaçu")));
    expect(ids(a)).toEqual(ids(buscar(segs, "GUAPIAÇU")));
  });

  it("acha pelo id do trecho", () => {
    const alvo = segs[10]!;
    expect(ids(buscar(segs, alvo.id.toLowerCase()))).toContain(alvo.id);
  });

  it("termo vazio ou só espaços não restringe; termo sem correspondência devolve []", () => {
    expect(buscar(segs, "  ").length).toBe(segs.length);
    expect(buscar(segs, "zzz-nada")).toEqual([]);
  });
});

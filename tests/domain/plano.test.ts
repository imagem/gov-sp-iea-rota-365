import { beforeAll, describe, expect, it } from "vitest";
import { SEED_PADRAO } from "../../src/config/app.config";
import { gerarCenario } from "../../src/data/scenario";
import { paraCsv, resumoDoPlano } from "../../src/domain/plano";
import { computeScore, contextoDe } from "../../src/domain/scoring";
import type { SegmentoComScore, Upa } from "../../src/domain/types";
import { PERFIS } from "../../src/domain/weights";

let segs: SegmentoComScore[];
let upas: Upa[];
beforeAll(() => {
  const c = gerarCenario(SEED_PADRAO);
  upas = c.upas;
  const ctx = contextoDe(c.segmentos);
  segs = c.segmentos.map((s) => ({ ...s, ...computeScore(s, PERFIS.Equilibrado, ctx) }));
});

const uniaoDeUpas = (...ss: SegmentoComScore[]) => new Set(ss.flatMap((s) => s.upasAtendidas));

/** Dois segmentos que atendem alguma UPA em comum (o caso que a soma ingênua infla). */
function parQueCompartilha(): [SegmentoComScore, SegmentoComScore] {
  const porUpa = new Map<string, SegmentoComScore[]>();
  for (const s of segs) for (const u of s.upasAtendidas) (porUpa.get(u) ?? porUpa.set(u, []).get(u)!).push(s);
  for (const l of porUpa.values()) if (l.length >= 2) return [l[0]!, l[1]!];
  throw new Error("cenário sem UPA compartilhada");
}

describe("resumoDoPlano (FR-038)", () => {
  it("soma a extensão dos segmentos do plano", () => {
    const [a, b] = parQueCompartilha();
    expect(resumoDoPlano([a, b], upas).km).toBeCloseTo(a.extensaoKm + b.extensaoKm, 9);
  });

  it("não conta a mesma UPA duas vezes quando ela depende de dois segmentos do plano", () => {
    const [a, b] = parQueCompartilha();
    const uniao = uniaoDeUpas(a, b);
    // Pré-condição: o cenário de fato tem sobreposição, senão o teste não distingue soma de união.
    expect(a.nUpas + b.nUpas).toBeGreaterThan(uniao.size);
    const r = resumoDoPlano([a, b], upas);
    expect(r.nUpas).toBe(uniao.size);
    expect(r.nUpas).toBeLessThan(a.nUpas + b.nUpas);
  });

  it("o valor de produção também é a união: cada propriedade entra uma vez", () => {
    const [a, b] = parQueCompartilha();
    const uniao = uniaoDeUpas(a, b);
    const esperado = upas.filter((u) => uniao.has(u.id)).reduce((t, u) => t + u.valorProducaoRS, 0);
    const r = resumoDoPlano([a, b], upas);
    expect(r.producaoValorRS).toBeCloseTo(esperado, 4);
    expect(r.producaoValorRS).toBeLessThan(a.producaoValorRS + b.producaoValorRS);
  });

  it("o mesmo segmento repetido no plano conta uma vez (km inclusive)", () => {
    const [a] = parQueCompartilha();
    expect(resumoDoPlano([a, a], upas)).toEqual(resumoDoPlano([a], upas));
  });

  it("plano vazio devolve zeros, não NaN", () => {
    expect(resumoDoPlano([], upas)).toEqual({ km: 0, nUpas: 0, producaoValorRS: 0 });
  });

  it("plano com trecho sem UPA atendida: km conta, propriedades e valor ficam em zero", () => {
    const vazio = segs.find((s) => s.upasAtendidas.length === 0)!;
    expect(vazio).toBeDefined();
    expect(resumoDoPlano([vazio], upas)).toEqual({ km: vazio.extensaoKm, nUpas: 0, producaoValorRS: 0 });
  });
});

describe("paraCsv (FR-039)", () => {
  const linhas = (csv: string) => csv.split("\r\n");

  it("cabeçalho vem das chaves e cada linha vira uma linha, com separador ponto e vírgula", () => {
    const csv = paraCsv([
      { a: 1, b: "x" },
      { a: 2, b: "y" },
    ]);
    expect(linhas(csv)).toEqual(["a;b", "1;x", "2;y"]);
  });

  it("escapa separador, aspas e quebra de linha nos valores", () => {
    const csv = paraCsv([{ nome: "a;b", obs: 'diz "oi"', txt: "l1\nl2" }]);
    expect(csv).toBe('nome;obs;txt\r\n"a;b";"diz ""oi""";"l1\nl2"');
  });

  it("não deixa uma célula de texto virar fórmula na planilha", () => {
    const csv = paraCsv([{ v: "=1+1", w: "@x", n: -3 }]);
    expect(csv).toBe("v;w;n\r\n'=1+1;'@x;-3");
  });

  it("valores ausentes viram célula vazia, nunca 'undefined' ou 'null'", () => {
    const csv = paraCsv([{ a: undefined, b: null, c: 0 }]);
    expect(csv).toBe("a;b;c\r\n;;0");
  });

  it("sem linhas devolve string vazia", () => {
    expect(paraCsv([])).toBe("");
  });
});

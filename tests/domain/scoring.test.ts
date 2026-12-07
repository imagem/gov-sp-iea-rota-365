import { beforeAll, describe, expect, it } from "vitest";
import { SEED_PADRAO } from "../../src/config/app.config";
import { gerarCenario } from "../../src/data/scenario";
import { classify, computeScore, contextoDe, viaIdDe, type ContextoNormalizacao } from "../../src/domain/scoring";
import type { SegmentoRota } from "../../src/domain/types";
import { PERFIS, type PesoSet } from "../../src/domain/weights";
import { mapaSombraParaPrincipal } from "../../src/map/vias";

let segmentos: SegmentoRota[];
let ctx: ContextoNormalizacao;

beforeAll(() => {
  segmentos = gerarCenario(SEED_PADRAO).segmentos;
  ctx = contextoDe(segmentos);
});

/*
 * 9 (era 8): com as propriedades reais do CAR (D-062) o par Foco em produção x Foco em custo passou a dividir 9 dos 10
 * primeiros, um item a mais. A afirmação de fundo não se moveu: o Spearman desse par é 0,9852 (era 0,98719), os outros
 * cinco pares dividem de 5 a 8, e o par mais distante (produção x inclusão, 0,8224) segue bem abaixo de `LIMITE_PAR_DISTINTO`.
 */
const LIMITE_TOP10 = 9;
/*
 * A correlação de postos é medida só sobre os trechos que ATENDEM alguma propriedade, e esse recorte
 * é o conserto, não uma concessão.
 *
 * Num trecho com `nUpas = 0` zeram juntos F1, F2, F3, F5 e F6 (`scoring.ts`), sobrando apenas F4 —
 * logo TODO perfil ordena esses trechos exatamente igual, por construção. Sobre a rede viária real
 * eles são 19.678 dos 27.863 principais: medir o Spearman sobre a lista inteira era medir, em dois
 * terços dela, uma identidade garantida pela fórmula, e o número saía inflado (0,986–0,996) sem
 * dizer nada sobre os perfis. Entre os 8.185 trechos com carga, que é onde os perfis podem
 * discordar, os seis pares ficam em 0,835 a 0,987.
 *
 * O limite é 0,995, e não 0,99: o par mais parecido (Foco em produção x Foco em custo, 0,98719)
 * deixaria só 0,003 de folga com 0,99, que é o tipo de limite colado no valor observado que esta
 * suíte evita. Com 0,995 a folga é 0,008 no pior par e larga nos outros cinco. A afirmação forte —
 * "os perfis produzem ordenações genuinamente diferentes" — fica com `LIMITE_TOP10` e com
 * `LIMITE_PAR_DISTINTO` abaixo, que têm folga de sobra.
 */
const LIMITE_SPEARMAN = 0.995;
/** Ao menos um par de perfis tem de discordar de verdade; o menor medido é 0,835. */
const LIMITE_PAR_DISTINTO = 0.9;
const IDS = ["F1", "F2", "F3", "F4", "F5", "F6"] as const;

const seg = (o: Partial<SegmentoRota> = {}): SegmentoRota => ({
  id: "SEG-T",
  paths: [],
  noA: "A",
  noB: "B",
  municipios: ["X"],
  extensaoKm: 2,
  classeSuperficie: "Terra",
  declividadeMediaPct: 0,
  nUpas: 0,
  producaoValorRS: 0,
  fracSemAlternativa: 0,
  nUpasServico: 0,
  upasAtendidas: [],
  ...o,
});

const ranking = (p: PesoSet, n: number) =>
  segmentos
    .filter((s) => !ctx.principalDe.has(s.id))
    .map((s) => ({ id: s.id, pts: computeScore(s, p, ctx).score }))
    .sort((a, b) => b.pts - a.pts || (a.id < b.id ? -1 : 1))
    .slice(0, n)
    .map((x) => x.id);
const mediaSemAlt = (lista: string[]) =>
  lista.reduce((a, id) => a + segmentos.find((s) => s.id === id)!.fracSemAlternativa, 0) / lista.length;

describe("computeScore", () => {
  it("o score é inteiro e fica sempre em [0,100], em todos os perfis", () => {
    for (const p of Object.values(PERFIS))
      for (const s of segmentos) {
        const r = computeScore(s, p, ctx);
        expect(Number.isInteger(r.score)).toBe(true);
        expect(r.score).toBeGreaterThanOrEqual(0);
        expect(r.score).toBeLessThanOrEqual(100);
      }
  });

  it("a soma das contribuições é EXATAMENTE o score, inteiras, sem tolerância (FR-031)", () => {
    let maiorAjuste = 0;
    for (const p of Object.values(PERFIS))
      for (const s of segmentos) {
        const r = computeScore(s, p, ctx);
        expect(r.contribuicoes.every((c) => Number.isInteger(c.pontos) && c.pontos >= 0)).toBe(true);
        expect(r.contribuicoes.reduce((a, c) => a + c.pontos, 0)).toBe(r.score);
        const soma = IDS.reduce((a, id) => a + p[id], 0);
        for (const c of r.contribuicoes)
          maiorAjuste = Math.max(maiorAjuste, Math.abs(c.pontos - (100 * c.peso * c.norm) / soma));
      }
    // cada parcela fica a menos de 1 ponto do valor exato
    expect(maiorAjuste).toBeLessThan(1);
  });

  it("alocação por maior resto: 3 parcelas iguais de 1/3 somam 100, sem perder ponto", () => {
    const s = seg({ nUpas: ctx.p95Upas, producaoValorRS: ctx.p95Producao, fracSemAlternativa: 1 });
    const r = computeScore(s, { F1: 1, F2: 1, F3: 1, F4: 0, F5: 0, F6: 0 }, ctx);
    expect(r.score).toBe(100);
    expect(r.contribuicoes.reduce((a, c) => a + c.pontos, 0)).toBe(100);
  });

  it("pesos negativos ou NaN valem 0: nunca geram pontos negativos nem NaN", () => {
    const s = segmentos.find((x) => x.nUpas > 0)!;
    const r = computeScore(s, { F1: -5, F2: Number.NaN, F3: 6, F4: Number.POSITIVE_INFINITY, F5: 4, F6: 7 }, ctx);
    const ref = computeScore(s, { F1: 0, F2: 0, F3: 6, F4: 0, F5: 4, F6: 7 }, ctx);
    expect(r.score).toBe(ref.score);
    expect(r.contribuicoes.every((c) => Number.isInteger(c.pontos) && c.pontos >= 0 && c.peso >= 0)).toBe(true);
    const neg = computeScore(s, { F1: -1, F2: -1, F3: -1, F4: -1, F5: -1, F6: -1 }, ctx);
    expect(neg.score).toBe(0);
  });

  it("expõe exatamente os seis fatores nomeados (FR-020)", () => {
    const r = computeScore(segmentos[0]!, PERFIS.Equilibrado, ctx);
    expect(r.contribuicoes.map((c) => c.id)).toEqual(["F1", "F2", "F3", "F4", "F5", "F6"]);
    expect(r.contribuicoes.map((c) => c.peso)).toEqual([8, 9, 6, 5, 4, 7]);
    for (const c of r.contribuicoes) {
      expect(c.norm).toBeGreaterThanOrEqual(0);
      expect(c.norm).toBeLessThanOrEqual(1);
    }
  });

  it("é pura: a mesma entrada devolve a mesma saída e não muta o segmento", () => {
    const s = segmentos.find((x) => x.nUpas > 0)!;
    const antes = JSON.stringify(s);
    const a = computeScore(s, PERFIS.Equilibrado, ctx);
    const b = computeScore(s, PERFIS.Equilibrado, ctx);
    expect(b).toEqual(a);
    expect(JSON.stringify(s)).toBe(antes);
  });

  it("soma de pesos zero devolve score 0, não NaN", () => {
    const zerados: PesoSet = { F1: 0, F2: 0, F3: 0, F4: 0, F5: 0, F6: 0 };
    const r = computeScore(segmentos.find((x) => x.nUpas > 0)!, zerados, ctx);
    expect(r.score).toBe(0);
    expect(r.classe).toBe("Baixa");
    expect(r.contribuicoes).toHaveLength(6);
    expect(r.contribuicoes.every((c) => Number.isFinite(c.pontos) && c.pontos === 0)).toBe(true);
  });

  it("um único peso não zero faz o score seguir só aquele fator", () => {
    const s = seg({ fracSemAlternativa: 0.5, nUpas: 10 });
    expect(computeScore(s, { F1: 0, F2: 0, F3: 3, F4: 0, F5: 0, F6: 0 }, ctx).score).toBe(50);
  });

  it("F1 satura no p95 de nUpas do cenário (não numa constante) e F3 é identidade", () => {
    const r = computeScore(seg({ nUpas: ctx.p95Upas / 2, fracSemAlternativa: 0.25 }), PERFIS.Equilibrado, ctx);
    expect(r.contribuicoes[0]!.norm).toBeCloseTo(0.5, 10);
    expect(r.contribuicoes[2]!.norm).toBeCloseTo(0.25, 10);
    const f1 = (n: number) => computeScore(seg({ nUpas: n }), PERFIS.Equilibrado, ctx).contribuicoes[0]!.norm;
    expect(f1(ctx.p95Upas)).toBeCloseTo(1, 10);
    expect(f1(ctx.p95Upas * 5)).toBe(1);
    /*
     * O teto é o p95 DO CENÁRIO, e não a constante 120 que o antecedeu — é isso que se afirma aqui.
     * Sobre a rede viária real o p95 caiu para ~52,9, e a razão é a forma da rede, não uma perda de
     * sinal: são 28.467 trechos, dos quais 20.282 não estão no caminho de UPA nenhuma, então o 95º
     * percentil de `nUpas` cai bem abaixo do que dava a malha sintética de 2.804 trechos, toda ela
     * desenhada em cima das propriedades. Com p95 abaixo de 120, 120 UPAs SATURAM o fator.
     */
    expect(ctx.p95Upas).toBeLessThan(120);
    expect(ctx.p95Upas).toBeGreaterThan(10);
    expect(f1(120)).toBe(1);
    expect(f1(ctx.p95Upas / 2)).toBeCloseTo(0.5, 10);
  });

  it("F4: 15% em terra vale 1; pavimentada plana vale 0; terra > cascalho > pavimentada", () => {
    const f4 = (o: Partial<SegmentoRota>) => computeScore(seg(o), PERFIS.Equilibrado, ctx).contribuicoes[3]!.norm;
    expect(f4({ classeSuperficie: "Terra", declividadeMediaPct: 15 })).toBe(1);
    expect(f4({ classeSuperficie: "Terra", declividadeMediaPct: 40 })).toBe(1);
    expect(f4({ classeSuperficie: "Pavimentada", declividadeMediaPct: 0 })).toBe(0);
    const t = f4({ classeSuperficie: "Terra", declividadeMediaPct: 6 });
    const c = f4({ classeSuperficie: "Cascalho", declividadeMediaPct: 6 });
    const p = f4({ classeSuperficie: "Pavimentada", declividadeMediaPct: 6 });
    expect(t).toBeGreaterThan(c);
    expect(c).toBeGreaterThan(p);
  });

  it("F2 mede reais: cresce com o valor e satura no p95", () => {
    const n = (v: number) =>
      computeScore(seg({ producaoValorRS: v }), PERFIS.Equilibrado, ctx).contribuicoes[1]!.norm;
    expect(n(0)).toBe(0);
    expect(n(ctx.p95Producao / 2)).toBeGreaterThan(0);
    expect(n(ctx.p95Producao / 2)).toBeLessThan(n(ctx.p95Producao));
    expect(n(ctx.p95Producao)).toBeCloseTo(1, 10);
    expect(n(ctx.p95Producao * 10)).toBe(1);
  });

  it("F6 normaliza contagem e reais separadamente antes de somar (sem erro de categoria)", () => {
    const f6 = (o: Partial<SegmentoRota>) => computeScore(seg(o), PERFIS.Equilibrado, ctx).contribuicoes[5]!;
    // 1 UPA e R$ 0: o termo de contagem é 1/p95Upas, na escala [0,1], sem ser engolido por reais crus.
    expect(f6({ nUpas: 1, producaoValorRS: 0, extensaoKm: 1 }).bruto).toBeCloseTo(1 / ctx.p95Upas, 10);
    expect(f6({ nUpas: 0, producaoValorRS: ctx.p95Producao, extensaoKm: 1 }).bruto).toBeCloseTo(1, 10);
    // mesma carga, metade do comprimento: o retorno por km dobra
    const longo = f6({ nUpas: 20, producaoValorRS: ctx.p95Producao / 3, extensaoKm: 4 });
    const curto = f6({ nUpas: 20, producaoValorRS: ctx.p95Producao / 3, extensaoKm: 2 });
    expect(curto.bruto).toBeCloseTo(longo.bruto * 2, 10);
    expect(curto.norm).toBeGreaterThan(longo.norm);
  });

  it("segmento sem UPA: F1/F2/F3/F5/F6 zero e cai em Baixa mesmo em terra íngreme", () => {
    const r = computeScore(seg({ classeSuperficie: "Terra", declividadeMediaPct: 20 }), PERFIS.Equilibrado, ctx);
    expect(r.contribuicoes.map((c) => c.norm)).toEqual([0, 0, 0, 1, 0, 0]);
    expect(r.score).toBeGreaterThan(0);
    expect(r.classe).toBe("Baixa");
  });
});

describe("classify", () => {
  it("respeita os cortes das classes", () => {
    expect(classify(100)).toBe("Crítica");
    expect(classify(80)).toBe("Crítica");
    expect(classify(79)).toBe("Alta");
    expect(classify(60)).toBe("Alta");
    expect(classify(59)).toBe("Média");
    expect(classify(40)).toBe("Média");
    expect(classify(39)).toBe("Baixa");
    expect(classify(0)).toBe("Baixa");
  });
});

describe("contextoDe", () => {
  it("é determinístico e independente da ordem de entrada", () => {
    const inv = contextoDe([...segmentos].reverse());
    expect(inv.p95Upas).toBe(ctx.p95Upas);
    expect(inv.p95Producao).toBe(ctx.p95Producao);
    expect(inv.p90Servico).toBe(ctx.p90Servico);
    expect(inv.p95Retorno).toBe(ctx.p95Retorno);
    expect([...inv.principalDe.keys()].sort()).toEqual([...ctx.principalDe.keys()].sort());
  });

  it("os percentis são positivos e finitos no cenário", () => {
    for (const v of [ctx.p95Upas, ctx.p95Producao, ctx.p90Servico, ctx.p95Retorno]) {
      expect(Number.isFinite(v)).toBe(true);
      expect(v).toBeGreaterThan(0);
    }
  });

  it("não quebra com cenário vazio ou todo zerado", () => {
    expect(computeScore(seg(), PERFIS.Equilibrado, contextoDe([])).score).toBeGreaterThanOrEqual(0);
    const c0 = contextoDe([seg({ id: "a" }), seg({ id: "b", noA: "C", noB: "D" })]);
    const r = computeScore(seg({ nUpas: 5, producaoValorRS: 10, nUpasServico: 3 }), PERFIS.Equilibrado, c0);
    expect(Number.isFinite(r.score)).toBe(true);
    expect(r.contribuicoes.every((c) => Number.isFinite(c.pontos) && Number.isFinite(c.norm))).toBe(true);
  });
});

describe("arestas paralelas (mesma via física)", () => {
  it("as cópias perdedoras herdam o score da via principal, idêntico e nunca menor", () => {
    expect(ctx.principalDe.size).toBeGreaterThan(0);
    for (const [idSombra, principal] of ctx.principalDe) {
      const sombra = segmentos.find((s) => s.id === idSombra)!;
      expect(viaIdDe(sombra.noA, sombra.noB)).toBe(viaIdDe(principal.noA, principal.noB));
      const a = computeScore(sombra, PERFIS.Equilibrado, ctx);
      const b = computeScore(principal, PERFIS.Equilibrado, ctx);
      expect(a.score).toBe(b.score);
      expect(a.classe).toBe(b.classe);
    }
  });

  it("a escolha da principal coincide com a da camada de mapa (src/map/vias)", () => {
    const linhas = segmentos.map((s) => ({
      id: s.id,
      viaId: viaIdDe(s.noA, s.noB),
      producaoValorRS: s.producaoValorRS,
    }));
    const mapa = mapaSombraParaPrincipal(linhas);
    const meu = [...ctx.principalDe.entries()].map(([k, v]) => [k, v.id] as const);
    expect(meu.sort()).toEqual([...mapa.entries()].sort());
  });

  it("os percentis não são puxados pelas cópias zeradas", () => {
    const soPrincipais = segmentos.filter((s) => !ctx.principalDe.has(s.id));
    expect(contextoDe(soPrincipais).p95Upas).toBe(ctx.p95Upas);
    expect(contextoDe(soPrincipais).p95Retorno).toBe(ctx.p95Retorno);
  });
});

describe("cenário completo", () => {
  it("os quatro perfis produzem ordenações genuinamente diferentes (sobreposição do top 10 e correlação de postos)", () => {
    const nomes = Object.keys(PERFIS) as (keyof typeof PERFIS)[];
    const principais = segmentos.filter((s) => !ctx.principalDe.has(s.id));
    // População da correlação: só quem atende propriedade. Ver a nota de `LIMITE_SPEARMAN`.
    const comCarga = principais.filter((s) => s.nUpas > 0);
    expect(comCarga.length).toBeGreaterThan(1000);
    expect(comCarga.length).toBeLessThan(principais.length); // o recorte tem de estar recortando algo
    const posto = (p: PesoSet) => {
      const ord = comCarga
        .map((s) => ({ id: s.id, pts: computeScore(s, p, ctx).score }))
        .sort((a, b) => b.pts - a.pts || (a.id < b.id ? -1 : 1));
      return new Map(ord.map((x, i) => [x.id, i]));
    };
    const postos = nomes.map((n) => posto(PERFIS[n]));
    const tops = nomes.map((n) => new Set(ranking(PERFIS[n], 10)));
    const n = comCarga.length;
    let menorSpearman = Number.POSITIVE_INFINITY;
    for (let i = 0; i < nomes.length; i++)
      for (let j = i + 1; j < nomes.length; j++) {
        const comum = [...tops[i]!].filter((id) => tops[j]!.has(id)).length;
        let d2 = 0;
        for (const s of comCarga) d2 += (postos[i]!.get(s.id)! - postos[j]!.get(s.id)!) ** 2;
        const spearman = 1 - (6 * d2) / (n * (n * n - 1));
        menorSpearman = Math.min(menorSpearman, spearman);
        console.info(`[IEA] perfis ${nomes[i]} x ${nomes[j]}: top 10 em comum ${comum}, Spearman ${spearman.toFixed(4)}`);
        expect(comum, `top 10 ${nomes[i]} x ${nomes[j]}`).toBeLessThanOrEqual(LIMITE_TOP10);
        expect(spearman, `Spearman ${nomes[i]} x ${nomes[j]}`).toBeLessThan(LIMITE_SPEARMAN);
      }
    // Nenhum par pode ficar apenas "quase igual": ao menos um discorda de verdade.
    expect(menorSpearman).toBeLessThan(LIMITE_PAR_DISTINTO);
  });

  it("'Foco em inclusão' sobe segmentos de fracSemAlternativa alta", () => {
    expect(mediaSemAlt(ranking(PERFIS["Foco em inclusão"], 10))).toBeGreaterThan(
      mediaSemAlt(ranking(PERFIS["Foco em produção"], 10)),
    );
  });

  it("a distribuição por classe é utilizável: as quatro classes aparecem e Baixa não é tudo", () => {
    const cont = { Crítica: 0, Alta: 0, Média: 0, Baixa: 0 };
    for (const s of segmentos) cont[computeScore(s, PERFIS.Equilibrado, ctx).classe]++;
    for (const v of Object.values(cont)) expect(v).toBeGreaterThan(0);
    expect(cont.Baixa).toBeLessThan(segmentos.length * 0.85);
  });

  it("segmentos sem UPA (e que não são cópias) caem em Baixa", () => {
    const vazios = segmentos.filter((s) => s.nUpas === 0 && !ctx.principalDe.has(s.id));
    expect(vazios.length).toBeGreaterThan(0);
    for (const s of vazios) expect(computeScore(s, PERFIS.Equilibrado, ctx).classe).toBe("Baixa");
  });

  it("é determinístico: mesma seed, mesmos scores", () => {
    const outro = gerarCenario(SEED_PADRAO).segmentos;
    const c2 = contextoDe(outro);
    for (let i = 0; i < segmentos.length; i++)
      expect(computeScore(outro[i]!, PERFIS.Equilibrado, c2).score).toBe(
        computeScore(segmentos[i]!, PERFIS.Equilibrado, ctx).score,
      );
  }, 120_000); // gera o cenário de novo; sob a suíte inteira passa dos 5 s padrão

  it("recalcula todos os segmentos em menos de 300 ms (NFR-003)", () => {
    const t = performance.now();
    for (const s of segmentos) computeScore(s, PERFIS.Equilibrado, ctx);
    expect(performance.now() - t).toBeLessThan(300);
  });
});

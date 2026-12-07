import { describe, expect, it } from "vitest";
import type { Cadeia, Ponto, Upa } from "../../src/domain/types";
import {
  FAIXAS_REFERENCIA,
  bandaRisco,
  classificarAptidao,
  culturaDaCadeia,
  diagnosticarAptidao,
  matrizAptidaoRisco,
  riscoAmbiental,
} from "../../src/domain/aptidao";

let n = 0;
function fazerUpa(over: Partial<Upa> = {}): Upa {
  const centroide: Ponto = over.centroide ?? [-49.5, -20.8];
  const base: Upa = {
    id: `UPA-${String(++n).padStart(5, "0")}`,
    codCar: "SP-0000000-TESTE",
    moduloFiscal: 2,
    classeFundiaria: "Pequena propriedade",
    situacaoCar: "Analisado, em conformidade com a Lei n 12.651/2012",
    sobreposicaoPct: 0,
    centroide,
    municipio: "Tanabi",
    areaTotalHa: 50,
    areaProducaoHa: 30,
    cadeia: "cana",
    producaoTAno: 100,
    valorProducaoRS: 100_000,
    nEquipamentos: 2,
    altitudeMediaM: 500,
    altitudeMinM: 480,
    altitudeMaxM: 520,
    declividadeMediaPct: 5,
    distCursoDaguaM: 300,
    vintageProducao: "LUPA 2016/17",
    distRotaM: 100,
    noAcessoId: "NO-1",
    tempoSedeMin: 20,
  };
  return { ...base, ...over };
}

describe("cultura por cadeia (§3.9)", () => {
  it("mapeia cadeia para cultura, e devolve null onde não há faixa de aptidão", () => {
    expect(culturaDaCadeia("cafe")).toBe("cafe");
    expect(culturaDaCadeia("citros")).toBe("citros");
    expect(culturaDaCadeia("cana")).toBe("cana");
    expect(culturaDaCadeia("graos")).toBe("graos");
    expect(culturaDaCadeia("hortalicas")).toBe("hortalicas");
    expect(culturaDaCadeia("leite")).toBeNull(); // pecuária não tem faixa altimétrica
    expect(culturaDaCadeia("ovos")).toBeNull();
    expect(culturaDaCadeia("corte")).toBeNull();
  });

  it("a tabela de referência traz as 6 culturas com os valores de §3.9", () => {
    expect(FAIXAS_REFERENCIA.cafe).toEqual({ altMin: 600, altMax: 1000, declMax: 20 });
    expect(FAIXAS_REFERENCIA.uva).toEqual({ altMin: 500, altMax: 900, declMax: 15 });
    expect(FAIXAS_REFERENCIA.hortalicas).toEqual({ altMin: 350, altMax: 800, declMax: 12 });
    expect(FAIXAS_REFERENCIA.citros).toEqual({ altMin: 400, altMax: 800, declMax: 15 });
    expect(FAIXAS_REFERENCIA.cana).toEqual({ altMin: 350, altMax: 700, declMax: 12 });
    expect(FAIXAS_REFERENCIA.graos).toEqual({ altMin: 350, altMax: 750, declMax: 10 });
  });
});

describe("classificação de aptidão", () => {
  const ap = (alt: number, decl: number) => classificarAptidao({ altitudeMediaM: alt, declividadeMediaPct: decl }, "cafe");

  it("classifica nos limites exatos da faixa (café: 600–1.000 m, ≤ 20%)", () => {
    expect(ap(600, 20)).toBe("Apta");
    expect(ap(1000, 0)).toBe("Apta");
    expect(ap(599, 10)).toBe("Marginal"); // 1 m abaixo do mínimo, dentro de 20%
    expect(ap(400, 10)).toBe("Inapta"); // 400 < 480 (600 − 20%)
  });

  it("Marginal é UM dos dois critérios fora, em até 20% do limite", () => {
    expect(ap(700, 22)).toBe("Marginal"); // altitude ok, declividade 22 ≤ 24 (20 + 20%)
    expect(ap(700, 25)).toBe("Inapta"); // declividade 25 > 24
    expect(ap(1200, 10)).toBe("Marginal"); // 1200 ≤ 1200 (1000 + 20%)
    expect(ap(1201, 10)).toBe("Inapta");
    expect(ap(599, 22)).toBe("Inapta"); // OS DOIS fora, não "um"
  });

  it("usa a faixa da cultura pedida", () => {
    // grãos: 350–750, ≤ 10 — uma declividade de 12 reprova o que o café aceitaria
    expect(classificarAptidao({ altitudeMediaM: 500, declividadeMediaPct: 12 }, "graos")).toBe("Marginal");
    expect(classificarAptidao({ altitudeMediaM: 500, declividadeMediaPct: 9 }, "graos")).toBe("Apta");
  });
});

describe("índice de risco ambiental (§3.9)", () => {
  it("fica em [0,100] e a soma das contribuições bate com o score (C-4)", () => {
    const upa = fazerUpa({ declividadeMediaPct: 12, distCursoDaguaM: 120, cadeia: "cana", areaProducaoHa: 40, areaTotalHa: 50 });
    const r = riscoAmbiental(upa);
    expect(r.score).toBeGreaterThanOrEqual(0);
    expect(r.score).toBeLessThanOrEqual(100);
    expect(r.contribuicoes).toHaveLength(4);
    expect(r.contribuicoes.reduce((a, c) => a + c.pontos, 0)).toBe(r.score);
  });

  it("satura nos extremos: tudo no máximo dá 100, tudo no mínimo dá 0", () => {
    const max = riscoAmbiental(fazerUpa({ declividadeMediaPct: 20, distCursoDaguaM: 0, cadeia: "cana", areaProducaoHa: 50, areaTotalHa: 50 }));
    expect(max.score).toBe(100);
    const min = riscoAmbiental(fazerUpa({ declividadeMediaPct: 0, distCursoDaguaM: 600, cadeia: "ovos", areaProducaoHa: 0, areaTotalHa: 50 }));
    expect(min.score).toBe(0);
  });

  it("cresce com a declividade e com a proximidade de curso d'água", () => {
    const suave = riscoAmbiental(fazerUpa({ declividadeMediaPct: 2 })).score;
    const ingreme = riscoAmbiental(fazerUpa({ declividadeMediaPct: 18 })).score;
    expect(ingreme).toBeGreaterThan(suave);
    const longe = riscoAmbiental(fazerUpa({ distCursoDaguaM: 480 })).score;
    const perto = riscoAmbiental(fazerUpa({ distCursoDaguaM: 20 })).score;
    expect(perto).toBeGreaterThan(longe);
  });

  it("uso do solo ordena anual > perene > pastagem > confinado, mantendo o resto igual", () => {
    const base = { declividadeMediaPct: 8, distCursoDaguaM: 250, areaProducaoHa: 25, areaTotalHa: 50 };
    const anual = riscoAmbiental(fazerUpa({ ...base, cadeia: "cana" })).score;
    const perene = riscoAmbiental(fazerUpa({ ...base, cadeia: "cafe" })).score;
    const pastagem = riscoAmbiental(fazerUpa({ ...base, cadeia: "corte" })).score;
    const confinado = riscoAmbiental(fazerUpa({ ...base, cadeia: "ovos" })).score;
    expect(anual).toBeGreaterThan(perene);
    expect(perene).toBeGreaterThan(pastagem);
    expect(pastagem).toBeGreaterThan(confinado);
  });

  it("bandaRisco classifica em três faixas", () => {
    expect(bandaRisco(10)).toBe("Baixo");
    expect(bandaRisco(50)).toBe("Médio");
    expect(bandaRisco(90)).toBe("Alto");
  });
});

describe("matriz aptidão × risco (3×3)", () => {
  const upas = [
    fazerUpa({ altitudeMediaM: 700, declividadeMediaPct: 3, cadeia: "cafe", distCursoDaguaM: 400 }),
    fazerUpa({ altitudeMediaM: 300, declividadeMediaPct: 25, cadeia: "cana", distCursoDaguaM: 10 }),
    fazerUpa({ altitudeMediaM: 590, declividadeMediaPct: 12, cadeia: "corte", distCursoDaguaM: 200 }),
    fazerUpa({ altitudeMediaM: 650, declividadeMediaPct: 8, cadeia: "cafe", distCursoDaguaM: 50 }),
  ];

  it("é 3×3 e as células somam o total de UPAs", () => {
    const m = matrizAptidaoRisco(upas, "cafe", FAIXAS_REFERENCIA);
    expect(m).toHaveLength(3);
    expect(m.every((linha) => linha.length === 3)).toBe(true);
    const soma = m.flat().reduce((a, x) => a + x, 0);
    expect(soma).toBe(upas.length);
  });
});

describe("diagnóstico da aptidão: por que as propriedades não são Aptas", () => {
  // A matriz diz QUANTAS ficam fora; o diagnóstico diz POR QUÊ. Sem ele o gestor vê "Apta: 0" no café e não sabe
  // se é o relevo da regional ou a faixa de referência que ele mesmo pode editar.
  const faixa = { ...FAIXAS_REFERENCIA, cana: { altMin: 400, altMax: 600, declMax: 10 } };

  it("conta aptas, fora da altitude e fora da declividade, e a altitude mínima e máxima das propriedades", () => {
    const upas = [
      fazerUpa({ altitudeMediaM: 450, declividadeMediaPct: 5 }), // apta
      fazerUpa({ altitudeMediaM: 380, declividadeMediaPct: 5 }), // abaixo da faixa
      fazerUpa({ altitudeMediaM: 650, declividadeMediaPct: 12 }), // acima da faixa E íngreme
      fazerUpa({ altitudeMediaM: 500, declividadeMediaPct: 11 }), // íngreme
    ];
    expect(diagnosticarAptidao(upas, "cana", faixa)).toEqual({
      total: 4,
      aptas: 1,
      foraDaAltitude: 2,
      foraDaDeclividade: 2,
      altitudeMin: 380,
      altitudeMax: 650,
    });
  });

  it("sem propriedades, não inventa altitude", () => {
    expect(diagnosticarAptidao([], "cana", faixa)).toEqual({ total: 0, aptas: 0, foraDaAltitude: 0, foraDaDeclividade: 0, altitudeMin: null, altitudeMax: null });
  });

  it("os limites da faixa contam como dentro, como em classificarAptidao", () => {
    const upas = [fazerUpa({ altitudeMediaM: 400, declividadeMediaPct: 10 }), fazerUpa({ altitudeMediaM: 600, declividadeMediaPct: 0 })];
    const d = diagnosticarAptidao(upas, "cana", faixa);
    expect(d.aptas).toBe(2);
    expect(upas.every((u) => classificarAptidao(u, "cana", faixa) === "Apta")).toBe(true);
  });
});

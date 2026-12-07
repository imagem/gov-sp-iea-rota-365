import { describe, expect, it } from "vitest";
import { CRITERIO_DA_SUGESTAO, custoDeTempoBR, fraseDaBusca, fraseDoCompromisso, fraseDoPercurso, fraseSintese } from "../../src/domain/narrative";
import type { SegmentoComScore } from "../../src/domain/types";

const base: SegmentoComScore = {
  id: "SEG-0001",
  paths: [],
  noA: "N1",
  noB: "N2",
  municipios: ["Mirassol"],
  extensaoKm: 3,
  classeSuperficie: "Terra",
  declividadeMediaPct: 8,
  nUpas: 0,
  producaoValorRS: 0,
  fracSemAlternativa: 0,
  nUpasServico: 0,
  upasAtendidas: [],
  score: 0,
  classe: "Baixa",
  contribuicoes: [],
};
const seg = (p: Partial<SegmentoComScore>): SegmentoComScore => ({ ...base, ...p });

const segCritico = seg({ classe: "Crítica", score: 87, nUpas: 87, producaoValorRS: 12_400_000, fracSemAlternativa: 61 / 87 });
const segVazio = seg({});

describe("fraseSintese (FR-034)", () => {
  it("nomeia a classe, as UPAs, o valor escoado em reais e as sem alternativa", () => {
    expect(fraseSintese(segCritico)).toBe(
      "Prioridade Crítica: 87 UPAs dependem deste trecho, escoando R$ 12,4 mi/ano; 61 delas não têm rota alternativa.",
    );
  });

  it("nunca soma toneladas entre cadeias: o texto fala em reais", () => {
    expect(fraseSintese(segCritico)).not.toMatch(/\bt\/ano\b/);
  });

  it("trata segmento sem UPA atendida sem frase quebrada", () => {
    expect(fraseSintese(segVazio)).toBe("Prioridade Baixa: nenhuma UPA depende deste trecho.");
  });

  it("concorda em número: uma UPA", () => {
    expect(fraseSintese(seg({ classe: "Média", nUpas: 1, producaoValorRS: 350_000, fracSemAlternativa: 1 }))).toBe(
      "Prioridade Média: 1 UPA depende deste trecho, escoando R$ 350 mil/ano; ela não tem rota alternativa.",
    );
    expect(fraseSintese(seg({ classe: "Média", nUpas: 1, producaoValorRS: 350_000, fracSemAlternativa: 0 }))).toBe(
      "Prioridade Média: 1 UPA depende deste trecho, escoando R$ 350 mil/ano; ela tem rota alternativa.",
    );
  });

  it("cobre todas com e nenhuma com alternativa", () => {
    expect(fraseSintese(seg({ classe: "Alta", nUpas: 4, producaoValorRS: 2_000_000, fracSemAlternativa: 0 }))).toContain(
      "todas têm rota alternativa.",
    );
    expect(fraseSintese(seg({ classe: "Alta", nUpas: 4, producaoValorRS: 2_000_000, fracSemAlternativa: 1 }))).toContain(
      "nenhuma tem rota alternativa.",
    );
  });

  it("é determinística e nunca produz 'undefined', 'NaN' ou 'null'", () => {
    const amostra = [
      segCritico,
      segVazio,
      seg({ nUpas: 3, producaoValorRS: Number.NaN, fracSemAlternativa: Number.NaN }),
      seg({ nUpas: 3, producaoValorRS: Number.POSITIVE_INFINITY, fracSemAlternativa: 0.5 }),
      seg({ nUpas: 2, producaoValorRS: 0, fracSemAlternativa: 0.5 }),
    ];
    for (const s of amostra) {
      const f = fraseSintese(s);
      expect(f).not.toMatch(/undefined|NaN|null|Infinity/);
      expect(fraseSintese(s)).toBe(f);
    }
  });
});

describe("dado ausente não vira afirmação", () => {
  it("nUpas não finito devolve frase neutra, sem 'nenhuma UPA'", () => {
    const f = fraseSintese(seg({ classe: "Alta", nUpas: Number.NaN }));
    expect(f).toBe("Prioridade Alta: número de UPAs atendidas indisponível para este trecho.");
  });
});

// --- Rota A→B (W-007) ---------------------------------------------------------------------------
// A lei destas frases é uma só: pt-BR determinístico, e NUNCA `undefined` ou `NaN` na tela. O teste
// as alimenta com os casos degenerados de propósito — percurso vazio, tempo infinito, principal de
// custo zero —, porque é neles que um template descuidado vaza.

describe("as frases da rota A→B", () => {
  const p = (tempoMin: number, extensaoKm: number, nCriticos: number, kmNaoPavimentada: number) => ({
    tempoMin,
    extensaoKm,
    nCriticos,
    kmNaoPavimentada,
  });
  const limpa = (s: string): void => {
    expect(s).not.toMatch(/undefined|NaN|null/);
    expect(s.trim().length).toBeGreaterThan(0);
  };

  it("a linha do percurso diz tempo, extensão e trechos críticos", () => {
    const s = fraseDoPercurso(p(32, 18.4, 6, 4.2));
    expect(s).toContain("32 min");
    expect(s).toContain("18,4 km");
    expect(s).toContain("6 trechos em prioridade Crítica ou Alta");
    expect(s).toContain("4,2 km sem pavimento");
    limpa(s);
  });

  it("singular e plural, e o trecho sem pavimento some quando é zero", () => {
    expect(fraseDoPercurso(p(5, 1, 1, 0))).toContain("1 trecho em prioridade Crítica ou Alta");
    expect(fraseDoPercurso(p(5, 1, 1, 0))).not.toContain("sem pavimento");
  });

  it("número não-finito vira travessão, nunca NaN", () => {
    const s = fraseDoPercurso(p(Number.POSITIVE_INFINITY, Number.NaN, 0, Number.NaN));
    limpa(s);
    expect(s).toContain("—");
  });

  it("o compromisso nomeia o trecho, diz o preço em tempo e o que se ganha", () => {
    const s = fraseDoCompromisso(p(40, 0, 7, 0), { rotulo: "Alternativa 1", tempoMin: 52, nCriticos: 4 }, { id: "SEG-0042", classe: "Crítica" });
    expect(s).toContain("SEG-0042");
    expect(s).toContain("prioridade Crítica");
    expect(s).toContain("12 min a mais");
    expect(s).toContain("30%");
    expect(s).toContain("3 trechos");
    limpa(s);
  });

  it("sem alternativa que evite o gargalo, a frase DIZ isso em vez de calar", () => {
    const s = fraseDoCompromisso(p(40, 0, 7, 0), null, { id: "SEG-0042", classe: "Alta" });
    expect(s).toMatch(/Nenhuma das alternativas/);
    expect(s).toContain("SEG-0042");
    limpa(s);
  });

  it("sem percurso, a frase não finge que há compromisso", () => {
    limpa(fraseDoCompromisso(p(0, 0, 0, 0), null, null));
    expect(fraseDoCompromisso(p(0, 0, 0, 0), null, null)).toMatch(/não há compromisso/);
  });

  it("principal de custo zero não produz divisão por zero no percentual", () => {
    const s = fraseDoCompromisso(p(0, 0, 0, 0), { rotulo: "Alternativa 1", tempoMin: 0, nCriticos: 0 }, { id: "S", classe: "Baixa" });
    limpa(s);
    expect(s).toContain("sem custo de tempo mensurável");
  });

  it("alternativa que não muda a contagem de críticos diz exatamente isso", () => {
    const s = fraseDoCompromisso(p(40, 0, 3, 0), { rotulo: "Alternativa 2", tempoMin: 45, nCriticos: 3 }, { id: "S", classe: "Alta" });
    expect(s).toContain("sem mudar quantos trechos");
    limpa(s);
  });

  it("o critério da sugestão é explícito e nega a otimização automática (D-040)", () => {
    expect(CRITERIO_DA_SUGESTAO).toContain("mais rápida");
    expect(CRITERIO_DA_SUGESTAO).toMatch(/não escolhe por você/);
    limpa(CRITERIO_DA_SUGESTAO);
  });

  it("a frase da busca declara que é heurística, e conta os dois números", () => {
    const s = fraseDaBusca(12, 3);
    expect(s).toContain("12 trechos");
    expect(s).toContain("3 alternativas distintas");
    expect(s).toMatch(/não otimização/);
    limpa(s);
    limpa(fraseDaBusca(12, 0));
    expect(fraseDaBusca(12, 0)).toMatch(/caminho é único/);
    limpa(fraseDaBusca(0, 0));
  });
});

describe("custoDeTempoBR: a unidade acompanha o tamanho da diferença", () => {
  /*
   * Medido na tela: na malha real o desvio custa SEGUNDOS. Arredondando para minutos, a página dizia
   * "mesmo tempo" enquanto o gráfico desenhava os pontos claramente separados — mentira numa das duas
   * pontas. Estes casos travam as três faixas da função.
   */
  it("abaixo de um segundo é ruído, e a frase diz isso", () => {
    expect(custoDeTempoBR(0)).toBe("sem custo de tempo mensurável");
    expect(custoDeTempoBR(1 / 120)).toBe("sem custo de tempo mensurável");
  });

  it("até um minuto fala em SEGUNDOS, com singular e plural", () => {
    expect(custoDeTempoBR(1 / 60)).toBe("1 segundo");
    expect(custoDeTempoBR(0.5)).toBe("30 segundos");
    expect(custoDeTempoBR(0.9)).toBe("54 segundos");
  });

  it("de um minuto para cima fala em minutos, com uma casa", () => {
    expect(custoDeTempoBR(1)).toBe("1 min");
    expect(custoDeTempoBR(12.34)).toBe("12,3 min");
  });

  it("não-finito vira travessão, nunca NaN", () => {
    expect(custoDeTempoBR(Number.NaN)).toBe("—");
    expect(custoDeTempoBR(Number.POSITIVE_INFINITY)).toBe("—");
  });

  it("o compromisso usa a mesma régua: segundos quando é segundos", () => {
    const s = fraseDoCompromisso(
      { tempoMin: 91, nCriticos: 122 },
      { rotulo: "Alternativa 1", tempoMin: 91.03, nCriticos: 96 },
      { id: "SEG-10065", classe: "Alta" },
    );
    expect(s).toContain("2 segundos a mais");
    expect(s, "percentual de uma diferença de segundos não informa nada").not.toContain("%");
    expect(s).toContain("26 trechos");
    expect(s).not.toMatch(/undefined|NaN/);
  });
});

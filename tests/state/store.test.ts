import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { SEED_PADRAO } from "../../src/config/app.config";
import { gerarCenario } from "../../src/data/scenario";
import { computeScore, contextoDe, ehCopiaParalela } from "../../src/domain/scoring";
import type { SegmentoRota } from "../../src/domain/types";
import { PERFIS } from "../../src/domain/weights";
import { contagemDeCalculos, segmentosPontuados, segmentosVisiveis } from "../../src/state/selectors";
import { CHAVE_PESOS, assinar, atualizar, carregarPesos, definirCenario, reiniciarStore, salvarPesos, store } from "../../src/state/store";
import { estadoInicialDaUrl } from "../../src/state/urlState";

let segmentos: SegmentoRota[];
beforeAll(() => {
  segmentos = gerarCenario(SEED_PADRAO).segmentos;
});

beforeEach(() => {
  localStorage.clear();
  reiniciarStore();
  definirCenario(segmentos);
});
afterEach(() => vi.restoreAllMocks());

const ids = (l: { id: string }[]) => l.map((s) => s.id);

/** Roda `fn` com o `localStorage` lançando em qualquer acesso (modo privado, armazenamento bloqueado). */
function comLocalStorageQueLanca(fn: () => void): void {
  const original = Object.getOwnPropertyDescriptor(window, "localStorage");
  Object.defineProperty(window, "localStorage", {
    configurable: true,
    get() {
      throw new DOMException("bloqueado", "SecurityError");
    },
  });
  try {
    fn();
  } finally {
    if (original) Object.defineProperty(window, "localStorage", original);
  }
}

describe("segmentosVisiveis", () => {
  it("vem ordenado por score decrescente, desempate por id", () => {
    const v = segmentosVisiveis();
    expect(v.length).toBeGreaterThan(100);
    for (let i = 1; i < v.length; i++) {
      const a = v[i - 1]!;
      const b = v[i]!;
      expect(a.score > b.score || (a.score === b.score && a.id < b.id)).toBe(true);
    }
  });

  it("alterar um peso invalida o memo e reordena", () => {
    const antes = ids(segmentosVisiveis().slice(0, 30));
    atualizar({ pesos: { ...PERFIS["Foco em inclusão"] } });
    const depois = ids(segmentosVisiveis().slice(0, 30));
    expect(depois).not.toEqual(antes);
    // e é o mesmo resultado que o motor puro daria
    const ctx = contextoDe(segmentos);
    const primeiro = segmentosVisiveis()[0]!;
    expect(primeiro.score).toBe(computeScore(segmentos.find((s) => s.id === primeiro.id)!, PERFIS["Foco em inclusão"], ctx).score);
  });

  it("o memo não recalcula quando nada relevante mudou", () => {
    segmentosVisiveis();
    const base = contagemDeCalculos();
    const primeira = segmentosVisiveis();
    atualizar({ selecionado: "SEG-0001", plano: ["SEG-0001"], tema: "claro", limiarDistM: 500 });
    expect(segmentosVisiveis()).toBe(primeira); // mesma referência
    expect(contagemDeCalculos()).toEqual(base);
  });

  it("pesos com o mesmo conteúdo, em objeto novo, não invalidam o memo", () => {
    const primeira = segmentosVisiveis();
    atualizar({ pesos: { ...store.pesos } });
    expect(segmentosVisiveis()).toBe(primeira);
  });

  it("mudar só o filtro refaz o filtro, mas não a pontuação", () => {
    segmentosVisiveis();
    const base = contagemDeCalculos();
    atualizar({ filtros: { classes: ["Crítica"] } });
    const v = segmentosVisiveis();
    expect(v.length).toBeGreaterThan(0);
    expect(v.every((s) => s.classe === "Crítica")).toBe(true);
    const depois = contagemDeCalculos();
    expect(depois.pontuacao).toBe(base.pontuacao);
    expect(depois.filtro).toBe(base.filtro + 1);
  });

  it("filtra por município, superfície e termo, combinados por E", () => {
    const todos = segmentosVisiveis();
    const alvo = todos[0]!;
    const municipio = alvo.municipios[0]!;
    atualizar({ filtros: { municipios: [municipio], superficies: [alvo.classeSuperficie] } });
    const v = segmentosVisiveis();
    expect(v.length).toBeGreaterThan(0);
    expect(v.every((s) => s.municipios.includes(municipio) && s.classeSuperficie === alvo.classeSuperficie)).toBe(true);
    atualizar({ filtros: { termo: alvo.id.toLowerCase() } });
    expect(ids(segmentosVisiveis())).toContain(alvo.id);
    expect(segmentosVisiveis().length).toBeLessThan(5);
    atualizar({ filtros: { termo: "zzz-não-existe" } });
    expect(segmentosVisiveis()).toEqual([]);
  });

  it("seguir mapa restringe a lista à janela; sem seguir, a janela é ignorada", () => {
    const todos = segmentosVisiveis().length;
    const p = segmentos[0]!.paths[0]![0]!;
    atualizar({ janelaMapa: [p[0] - 0.01, p[1] - 0.01, p[0] + 0.01, p[1] + 0.01] });
    expect(segmentosVisiveis().length).toBe(todos);
    atualizar({ seguirMapa: true });
    const dentro = segmentosVisiveis();
    expect(dentro.length).toBeGreaterThan(0);
    expect(dentro.length).toBeLessThan(todos);
    atualizar({ seguirMapa: false });
    expect(segmentosVisiveis().length).toBe(todos);
  });
});

describe("cópias paralelas (mesma via física)", () => {
  it("nenhuma cópia perdedora aparece na lista, mas todas estão em segmentosPontuados", () => {
    const ctx = contextoDe(segmentos);
    expect(ctx.principalDe.size).toBeGreaterThan(0); // o cenário padrão tem arestas paralelas
    const visiveis = segmentosVisiveis();
    expect(visiveis.some((s) => ehCopiaParalela(s, ctx))).toBe(false);
    expect(visiveis.length).toBe(segmentos.length - ctx.principalDe.size);
    expect(segmentosPontuados().length).toBe(segmentos.length);
  });

  it("a via física aparece uma vez só: somas da lista não contam a cópia duas vezes", () => {
    const ctx = contextoDe(segmentos);
    const somaLista = segmentosVisiveis().reduce((a, s) => a + s.producaoValorRS, 0);
    const somaPrincipais = segmentos.filter((s) => !ctx.principalDe.has(s.id)).reduce((a, s) => a + s.producaoValorRS, 0);
    // A cópia é pontuada como a principal (score cheio): somar os scores de todas as arestas contaria a via duas vezes.
    const scoreTodas = segmentosPontuados().reduce((a, s) => a + s.score, 0);
    const scoreLista = segmentosVisiveis().reduce((a, s) => a + s.score, 0);
    expect(scoreTodas).toBeGreaterThan(scoreLista);
  });
});

describe("assinar", () => {
  it("notifica na mudança, para de notificar ao cancelar, e não notifica mudança nula", () => {
    const fn = vi.fn();
    const cancelar = assinar(fn);
    atualizar({ selecionado: "SEG-0002" });
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn.mock.calls[0]![0].selecionado).toBe("SEG-0002");
    atualizar({ selecionado: "SEG-0002" });
    expect(fn).toHaveBeenCalledTimes(1);
    cancelar();
    atualizar({ selecionado: "SEG-0003" });
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("um assinante que lança não impede os seguintes", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const fn = vi.fn();
    assinar(() => {
      throw new Error("falha do assinante");
    });
    assinar(fn);
    atualizar({ selecionado: "SEG-0009" });
    expect(fn).toHaveBeenCalledTimes(1);
  });
});

describe("estado inicial e URL", () => {
  it("a seed vem de ?seed= pela leitura já existente", () => {
    expect(estadoInicialDaUrl("?seed=77").seed).toBe(77);
    expect(estadoInicialDaUrl("?seed=abc").seed).toBe(SEED_PADRAO);
    expect(estadoInicialDaUrl("").seed).toBe(SEED_PADRAO);
  });

  it("sem nada salvo, os pesos iniciais são os do Equilibrado", () => {
    expect(store.pesos).toEqual(PERFIS.Equilibrado);
  });
});

// Review Focus 5
describe("persistência resiliente dos pesos", () => {
  it("salva e recarrega uma calibração válida", () => {
    const p = { ...PERFIS["Foco em custo"] };
    expect(salvarPesos(p)).toBe(true);
    expect(carregarPesos()).toEqual(p);
  });

  it("alterar os pesos na store persiste sozinho", () => {
    atualizar({ pesos: { ...PERFIS["Foco em inclusão"] } });
    expect(carregarPesos()).toEqual(PERFIS["Foco em inclusão"]);
  });

  it("localStorage indisponível não quebra a carga", () => {
    comLocalStorageQueLanca(() => {
      expect(() => carregarPesos()).not.toThrow();
      expect(carregarPesos()).toEqual(PERFIS.Equilibrado);
    });
  });

  it("localStorage indisponível não quebra a gravação, e a store segue funcionando", () => {
    comLocalStorageQueLanca(() => {
      expect(() => salvarPesos(PERFIS["Foco em custo"])).not.toThrow();
      expect(salvarPesos(PERFIS["Foco em custo"])).toBe(false);
      expect(() => atualizar({ pesos: { ...PERFIS["Foco em custo"] } })).not.toThrow();
      expect(store.pesos).toEqual(PERFIS["Foco em custo"]);
    });
  });

  it("getItem/setItem que lançam (cota estourada, política do navegador) também caem no padrão", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("cota", "QuotaExceededError");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("cota", "QuotaExceededError");
    });
    expect(carregarPesos()).toEqual(PERFIS.Equilibrado);
    expect(salvarPesos(PERFIS["Foco em custo"])).toBe(false);
  });

  it("JSON corrompido cai no padrão", () => {
    localStorage.setItem(CHAVE_PESOS, "{nao é json");
    expect(carregarPesos()).toEqual(PERFIS.Equilibrado);
  });

  it("pesos com chaves faltando ou fora de 0–10 caem no padrão", () => {
    localStorage.setItem(CHAVE_PESOS, JSON.stringify({ F1: 99 }));
    expect(carregarPesos()).toEqual(PERFIS.Equilibrado);
    localStorage.setItem(CHAVE_PESOS, JSON.stringify({ ...PERFIS.Equilibrado, F3: 11 }));
    expect(carregarPesos()).toEqual(PERFIS.Equilibrado);
    localStorage.setItem(CHAVE_PESOS, JSON.stringify({ ...PERFIS.Equilibrado, F3: -1 }));
    expect(carregarPesos()).toEqual(PERFIS.Equilibrado);
  });

  it("payloads de outro formato caem no padrão (null, lista, texto, tipos errados, todos zero)", () => {
    const brutos = [
      "null",
      "[]",
      '"texto"',
      "42",
      JSON.stringify({ ...PERFIS.Equilibrado, F1: "8" }),
      JSON.stringify({ ...PERFIS.Equilibrado, F1: null }),
      JSON.stringify({ F1: 0, F2: 0, F3: 0, F4: 0, F5: 0, F6: 0 }),
    ];
    for (const bruto of brutos) {
      localStorage.setItem(CHAVE_PESOS, bruto);
      expect(carregarPesos()).toEqual(PERFIS.Equilibrado);
    }
  });

  it("chaves a mais são ignoradas, sem vazar para os pesos", () => {
    localStorage.setItem(CHAVE_PESOS, JSON.stringify({ ...PERFIS["Foco em custo"], F7: 5 }));
    const p = carregarPesos();
    expect(p).toEqual(PERFIS["Foco em custo"]);
    expect(Object.keys(p)).toHaveLength(6);
  });

  it("a carga devolve cópia: alterar o resultado não corrompe PERFIS", () => {
    const p = carregarPesos();
    p.F1 = 0;
    expect(PERFIS.Equilibrado.F1).toBe(8);
  });

  it("reiniciarStore relê o que estava salvo (recarregar a página preserva a calibração)", () => {
    salvarPesos(PERFIS["Foco em custo"]);
    reiniciarStore();
    expect(store.pesos).toEqual(PERFIS["Foco em custo"]);
  });
});

describe("a store não confia no chamador", () => {
  beforeEach(() => {
    localStorage.clear();
    reiniciarStore();
    definirCenario(segmentos);
  });

  it("pesos com NaN, fora de 0–10 ou todos zerados são recusados e nada é persistido", () => {
    const antes = store.pesos;
    for (const ruim of [{ ...PERFIS.Equilibrado, F3: NaN }, { ...PERFIS.Equilibrado, F1: 11 }, { ...PERFIS.Equilibrado, F2: -1 }, { F1: 0, F2: 0, F3: 0, F4: 0, F5: 0, F6: 0 }]) {
      const aviso = vi.spyOn(console, "warn").mockImplementation(() => undefined);
      atualizar({ pesos: ruim });
      aviso.mockRestore();
      expect(store.pesos).toBe(antes);
    }
    expect(localStorage.getItem(CHAVE_PESOS)).toBeNull();
  });

  it("o contexto de normalização não pode ser trocado por fora: ele vem do cenário", () => {
    const ctx = store.contexto;
    atualizar({ contexto: null });
    expect(store.contexto).toBe(ctx);
  });
});

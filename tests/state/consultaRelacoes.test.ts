import { afterEach, describe, expect, it } from "vitest";
import {
  MAX_PASSOS,
  avancar,
  consultaDaUrl,
  consultaParaUrl,
  faixaCurta,
  faixaCurtaDaChave,
  voltar,
  voltarPara,
} from "../../src/state/consultaRelacoes";
import { CAMPOS_DO_INSTANTANEO, PAGINAS, atualizar, reiniciarStore, store } from "../../src/state/store";
import { perfilDeCamadas } from "../../src/state/contextoDaPagina";

// O caminho da consulta na página Relações (D-061): cada clique num nó é um passo; a trilha volta a qualquer passo; a
// URL guarda o caminho para o link reabrir o mesmo estado. Ids da URL são validados antes de qualquer consulta.

afterEach(() => reiniciarStore());

describe("pilha de passos", () => {
  it("avançar acrescenta; clicar num nó que já está no caminho volta até ele", () => {
    expect(avancar(["REG"], "CAD-leite")).toEqual(["REG", "CAD-leite"]);
    expect(avancar(["REG", "CAD-leite", "COR-1"], "CAD-leite")).toEqual(["REG", "CAD-leite"]);
    expect(avancar(["REG", "CAD-leite"], "CAD-leite")).toEqual(["REG", "CAD-leite"]);
  });

  it("voltar tira o último e nunca esvazia", () => {
    expect(voltar(["REG", "CAD-leite"])).toEqual(["REG"]);
    expect(voltar(["REG"])).toEqual(["REG"]);
    expect(voltar([])).toEqual(["REG"]);
  });

  it("voltarPara corta no índice", () => {
    expect(voltarPara(["REG", "CAD-leite", "COR-1", "UPA-1"], 1)).toEqual(["REG", "CAD-leite"]);
    expect(voltarPara(["REG", "CAD-leite"], 5)).toEqual(["REG", "CAD-leite"]);
    expect(voltarPara(["REG", "CAD-leite"], -1)).toEqual(["REG"]);
  });

  it("o caminho não passa de MAX_PASSOS", () => {
    let p = ["REG"];
    for (let i = 0; i < 40; i++) p = avancar(p, `UPA-${i}`);
    expect(p).toHaveLength(MAX_PASSOS);
    expect(p[0]).toBe("REG");
    expect(p.at(-1)).toBe("UPA-39");
  });
});

describe("URL", () => {
  it("ida e volta", () => {
    const filtro = { porte: "Grande" as const, faixa: "30-60" as const };
    const q = consultaParaUrl(["REG", "CAD-leite"], filtro);
    expect(q).toBe("rel=REG,CAD-leite&relf=Grande:30-60");
    expect(consultaDaUrl(`?${q}`)).toEqual({ pilha: ["REG", "CAD-leite"], filtro });
    expect(consultaParaUrl(["REG"], null)).toBe("rel=REG");
  });

  it("sem 'rel' não há consulta", () => {
    expect(consultaDaUrl("?seed=1")).toBeNull();
    expect(consultaDaUrl("")).toBeNull();
  });

  it("descarta ids que não casam com o padrão (nada de aspas na consulta)", () => {
    expect(consultaDaUrl("?rel=REG,x'%20OR%201=1")?.pilha).toEqual(["REG"]);
  });

  it("prefixa a Regional se faltar e corta em MAX_PASSOS", () => {
    expect(consultaDaUrl("?rel=CAD-leite")?.pilha).toEqual(["REG", "CAD-leite"]);
    const muitos = Array.from({ length: 30 }, (_, i) => `UPA-${i}`).join(",");
    expect(consultaDaUrl(`?rel=REG,${muitos}`)?.pilha).toHaveLength(MAX_PASSOS);
  });

  it("filtro malformado é ignorado", () => {
    expect(consultaDaUrl("?rel=REG&relf=Enorme:30-60")?.filtro).toBeNull();
    expect(consultaDaUrl("?rel=REG&relf=Grande")?.filtro).toBeNull();
  });
});

describe("faixaCurta (matriz porte × tempo)", () => {
  it("três faixas; sem tempo cai em 'mais de 60'", () => {
    expect(faixaCurta(10)).toBe("ate-30");
    expect(faixaCurta(30)).toBe("30-60");
    expect(faixaCurta(59.9)).toBe("30-60");
    expect(faixaCurta(60)).toBe("mais-60");
    expect(faixaCurta(null)).toBe("mais-60");
    expect(faixaCurta(Infinity)).toBe("mais-60");
  });

  it("a partir da chave do nó", () => {
    expect(["0-15", "15-30", "30-60", "60-mais", "inalcancavel", null].map(faixaCurtaDaChave)).toEqual(["ate-30", "ate-30", "30-60", "mais-60", "mais-60", "mais-60"]);
  });
});

describe("store", () => {
  it("'relacoes' entra no fim de PAGINAS, com perfil de camadas", () => {
    expect(PAGINAS.at(-1)).toBe("relacoes");
    expect(perfilDeCamadas("relacoes")).toEqual({ rotas: true, lupa: false, upas: true });
  });

  it("a consulta nasce na Regional, sem filtro, e fica fora do instantâneo da lente", () => {
    expect(store.consultaRelacoes).toEqual(["REG"]);
    expect(store.filtroRelacoes).toBeNull();
    expect(CAMPOS_DO_INSTANTANEO as readonly string[]).not.toContain("consultaRelacoes");
    expect(CAMPOS_DO_INSTANTANEO as readonly string[]).not.toContain("filtroRelacoes");
  });

  it("escrever a mesma consulta (outra referência) não conta como mudança", () => {
    atualizar({ consultaRelacoes: ["REG", "CAD-leite"] });
    const antes = store.consultaRelacoes;
    atualizar({ consultaRelacoes: ["REG", "CAD-leite"], filtroRelacoes: null });
    expect(store.consultaRelacoes).toBe(antes);
  });
});

import { describe, expect, it } from "vitest";
import { ID_VALIDO, configDeRelacoes, estadoDaLinhaDeRelacoes, relacoesLiberadas, type ConfigRelacoes } from "../../src/config/relacoes";

// De onde a página Relações lê e quem a vê (D-061). Sem as duas URLs de tabela não há página; com elas, só com sessão.
// O modo local existe só no `vite dev`, para construir e testar a tela sem o Enterprise.

const NOS = "https://saopaulo.exemplo/server/rest/services/Hosted/iea_relacoes_nos/FeatureServer/0";
const ARESTAS = "https://saopaulo.exemplo/server/rest/services/Hosted/iea_relacoes_arestas/FeatureServer/0";
const ENTERPRISE: ConfigRelacoes = { modo: "enterprise", nosUrl: NOS, arestasUrl: ARESTAS };

describe("configDeRelacoes", () => {
  it("as duas URLs HTTPS dão o modo enterprise", () => {
    expect(configDeRelacoes({ VITE_RELACOES_NOS_URL: NOS, VITE_RELACOES_ARESTAS_URL: ARESTAS }, false)).toEqual(ENTERPRISE);
  });

  it("uma URL só, ou uma URL http:, não configura nada", () => {
    expect(configDeRelacoes({ VITE_RELACOES_NOS_URL: NOS }, false)).toEqual({ modo: "nenhum" });
    expect(configDeRelacoes({ VITE_RELACOES_NOS_URL: NOS.replace("https", "http"), VITE_RELACOES_ARESTAS_URL: ARESTAS }, false)).toEqual({ modo: "nenhum" });
  });

  it("o modo local só existe em desenvolvimento", () => {
    expect(configDeRelacoes({ VITE_RELACOES_FONTE: "local" }, true)).toEqual({ modo: "local" });
    expect(configDeRelacoes({ VITE_RELACOES_FONTE: "local" }, false)).toEqual({ modo: "nenhum" });
  });

  it("sem variável nenhuma, nada", () => {
    expect(configDeRelacoes({}, true)).toEqual({ modo: "nenhum" });
  });
});

describe("relacoesLiberadas", () => {
  it("enterprise só com sessão", () => {
    expect(relacoesLiberadas(false, ENTERPRISE)).toBe(false);
    expect(relacoesLiberadas(true, ENTERPRISE)).toBe(true);
  });
  it("local sempre (só existe em dev); nenhum nunca", () => {
    expect(relacoesLiberadas(false, { modo: "local" })).toBe(true);
    expect(relacoesLiberadas(true, { modo: "nenhum" })).toBe(false);
  });
});

describe("estadoDaLinhaDeRelacoes (botão Camadas)", () => {
  it("disponível quando liberada", () => {
    expect(estadoDaLinhaDeRelacoes(true, ENTERPRISE, true)).toBe("disponivel");
    expect(estadoDaLinhaDeRelacoes(false, { modo: "local" }, false)).toBe("disponivel");
  });
  it("indisponível para quem pode entrar e não entrou", () => {
    expect(estadoDaLinhaDeRelacoes(false, ENTERPRISE, true)).toBe("indisponivel");
  });
  it("oculta quando o login não destravaria nada", () => {
    expect(estadoDaLinhaDeRelacoes(false, ENTERPRISE, false)).toBe("oculta");
    expect(estadoDaLinhaDeRelacoes(false, { modo: "nenhum" }, true)).toBe("oculta");
    expect(estadoDaLinhaDeRelacoes(true, { modo: "nenhum" }, true)).toBe("oculta");
  });
});

describe("ID_VALIDO", () => {
  it("aceita os ids do grafo e recusa aspas e espaços", () => {
    for (const id of ["REG", "CAD-leite", "COR-00012", "TMP-3549805-0-15", "CLU-grande-11"]) expect(ID_VALIDO.test(id), id).toBe(true);
    for (const id of ["x' OR 1=1", "a b", "", "CAD-leite;DROP"]) expect(ID_VALIDO.test(id), id).toBe(false);
  });
});

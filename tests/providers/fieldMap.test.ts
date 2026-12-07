import { describe, expect, it } from "vitest";
import { CAMPOS_OBRIGATORIOS, ESQUEMA_CAMPOS, traduzirCampos, validarCampos } from "../../src/providers/fieldMap";
import { CHAVES_DE_CAMADA } from "../../src/providers/types";

describe("contrato de campos das camadas", () => {
  it("recusa camada externa sem os campos obrigatórios (FR-133)", () => {
    expect(validarCampos("upas", ["id", "municipio"])).toEqual({
      ok: false,
      faltando: expect.arrayContaining(["areaTotalHa", "cadeia"]),
    });
  });

  it("aceita quando todos os obrigatórios estão presentes, mesmo com campos extras", () => {
    const campos = [...CAMPOS_OBRIGATORIOS.rotas, "campoQualquerDoCliente"];
    expect(validarCampos("rotas", campos)).toEqual({ ok: true, faltando: [] });
  });

  it("toda camada declara ao menos um campo obrigatório (contrato não vazio)", () => {
    for (const key of CHAVES_DE_CAMADA) expect(CAMPOS_OBRIGATORIOS[key].length).toBeGreaterThan(0);
  });

  it("cada campo obrigatório existe no esquema da camada, sem duplicatas", () => {
    for (const key of CHAVES_DE_CAMADA) {
      const nomes = ESQUEMA_CAMPOS[key].map((c) => c.nome);
      expect(new Set(nomes).size).toBe(nomes.length);
      for (const obrigatorio of CAMPOS_OBRIGATORIOS[key]) expect(nomes).toContain(obrigatorio);
    }
  });

  it("R-NOME: rota carrega valor em reais (producaoValorRS) e nunca toneladas (producaoTAno)", () => {
    const nomesRota = ESQUEMA_CAMPOS.rotas.map((c) => c.nome);
    expect(nomesRota).toContain("producaoValorRS");
    expect(nomesRota).not.toContain("producaoTAno");
    expect(ESQUEMA_CAMPOS.rotas.find((c) => c.nome === "producaoValorRS")?.alias).toMatch(/R\$/);
  });

  it("R-NOME: UPA exige as duas grandezas, toneladas e reais, como campos distintos", () => {
    expect(CAMPOS_OBRIGATORIOS.upas).toEqual(expect.arrayContaining(["producaoTAno", "valorProducaoRS"]));
    expect(ESQUEMA_CAMPOS.upas.find((c) => c.nome === "producaoTAno")?.alias).toMatch(/\bt\b|tonelada/i);
    expect(ESQUEMA_CAMPOS.upas.find((c) => c.nome === "valorProducaoRS")?.alias).toMatch(/R\$/);
  });

  it("validarCampos valida depois de traduzir o mapeamento declarativo (FR-132)", () => {
    const externos = ["cod", "nm", "area_km2"];
    const mapa = { cod: "codIbge", nm: "nome", area_km2: "areaKm2" };
    expect(traduzirCampos(externos, mapa)).toEqual(["codIbge", "nome", "areaKm2"]);
    expect(validarCampos("municipios", traduzirCampos(externos, mapa)).ok).toBe(true);
    expect(validarCampos("municipios", externos).ok).toBe(false);
  });
});

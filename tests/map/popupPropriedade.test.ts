// O pop-up da propriedade (D-061, item 2 da revisão de interface): todos os atributos, e a ação "Ver relações" só com a
// página Relações liberada. E os rótulos dos municípios, que crescem conforme o zoom (item 5).
import { describe, expect, it } from "vitest";
import { ACAO_VER_RELACOES, consultaDaPropriedade, templateDaPropriedade } from "../../src/map/popupPropriedade";
import { rotulosDosMunicipios } from "../../src/map/layers/index";
import { ESQUEMA_CAMPOS } from "../../src/providers/fieldMap";

describe("templateDaPropriedade", () => {
  it("título com o id e um campo para cada atributo da camada, com o rótulo em português", () => {
    const t = templateDaPropriedade(false);
    expect(t.title).toBe("Propriedade {id}");
    const infos = t.content.flatMap((b) => b.fieldInfos);
    const campos = infos.map((f) => f.fieldName);
    for (const c of ESQUEMA_CAMPOS.upas.filter((x) => x.nome !== "id" && x.nome !== "noAcessoId")) expect(campos, c.nome).toContain(c.nome);
    expect(new Set(campos).size, "nenhum campo em dois blocos").toBe(campos.length);
    expect(infos.find((f) => f.fieldName === "valorProducaoRS")!.label).toBe("Valor da produção (R$/ano)");
  });

  it("separa pela procedência (D-062): cadastro real do CAR, terreno e acesso calculados, produção simulada", () => {
    const t = templateDaPropriedade(false);
    expect(t.content.map((b) => b.title)).toEqual([
      "Cadastro Ambiental Rural (dado real, autodeclarado)",
      "Terreno e acesso (calculados sobre dados reais)",
      "Produção (simulada)",
    ]);
    const bloco = (n: number) => t.content[n]!.fieldInfos.map((f) => f.fieldName);
    expect(bloco(0)).toEqual(expect.arrayContaining(["codCar", "classeFundiaria", "moduloFiscal", "situacaoCar", "sobreposicaoPct"]));
    expect(bloco(1)).toEqual(expect.arrayContaining(["altitudeMediaM", "distRotaM", "tempoSedeMin"]));
    expect(bloco(2)).toEqual(expect.arrayContaining(["cadeia", "producaoTAno", "valorProducaoRS"]));
    expect(bloco(0)).not.toContain("valorProducaoRS");
  });

  it("sem liberação, nenhuma ação; com liberação, 'Ver relações'", () => {
    expect(templateDaPropriedade(false).actions).toEqual([]);
    const acoes = templateDaPropriedade(true).actions;
    expect(acoes).toHaveLength(1);
    expect(acoes[0]!.id).toBe(ACAO_VER_RELACOES);
    expect(acoes[0]!.title).toBe("Ver relações");
  });
});

describe("consultaDaPropriedade", () => {
  it("Regional › município › propriedade", () => {
    expect(consultaDaPropriedade("UPA-00042", "Tanabi", [{ nome: "Tanabi", codIbge: "3553302" }])).toEqual(["REG", "MUN-3553302", "UPA-00042"]);
  });
  it("município desconhecido: Regional › propriedade", () => {
    expect(consultaDaPropriedade("UPA-00042", "Nenhum", [])).toEqual(["REG", "UPA-00042"]);
  });
});

describe("rótulos dos municípios por escala", () => {
  it("três classes: 9 px de longe, 12 px no meio, 14 px de perto", () => {
    const r = rotulosDosMunicipios();
    expect(r).toHaveLength(3);
    expect(r.map((c) => c.symbol.font.size)).toEqual([9, 12, 14]);
    expect(r[0]!.minScale, "o corte de hoje: além de 1:900.000 não há rótulo").toBe(900_000);
    expect(r[0]!.maxScale).toBe(500_000);
    expect([r[1]!.minScale, r[1]!.maxScale]).toEqual([500_000, 150_000]);
    expect([r[2]!.minScale, r[2]!.maxScale]).toEqual([150_000, 0]);
  });
});

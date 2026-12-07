import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { atualizar, reiniciarStore, store, PAGINAS } from "../../src/state/store";
import { ligarContextoDaPagina, perfilDeCamadas } from "../../src/state/contextoDaPagina";

// 2026-11-23: "responder primeiro, detalhar depois". Cada página abre com a base que a pergunta dela pede; o resto
// segue em Camadas. A STORE continua sendo o único dono da visibilidade (D-026): isto só escreve nela.
describe("perfil de camadas por página", () => {
  it("toda página tem perfil, e nenhuma esconde limites nem sedes (o chão de leitura)", () => {
    for (const p of PAGINAS) {
      const perfil = perfilDeCamadas(p) as Record<string, boolean>;
      expect(perfil["municipios"], p).toBeUndefined();
      expect(perfil["sedes"], p).toBeUndefined();
    }
  });
  it("páginas de estrada mantêm as rotas; as de propriedade as tiram", () => {
    expect(perfilDeCamadas("obras").rotas).toBe(true);
    expect(perfilDeCamadas("interdicao").rotas).toBe(true);
    expect(perfilDeCamadas("acesso").rotas).toBe(false);
    expect(perfilDeCamadas("clusters").rotas).toBe(false);
    expect(perfilDeCamadas("aptidao").rotas).toBe(false);
  });
  it("nenhuma página de resposta mantém a mancha de propriedades (lupa) por baixo", () => {
    for (const p of PAGINAS) expect(perfilDeCamadas(p).lupa, p).toBe(false);
  });
  it("o Panorama deixa só os hexágonos: sem rotas, sem a mancha em geohash e sem os limites das propriedades", () => {
    expect(perfilDeCamadas("panorama")).toEqual({ rotas: false, lupa: false, upas: false });
  });
});

describe("ligarContextoDaPagina", () => {
  let desligar: () => void;
  beforeEach(() => {
    reiniciarStore();
    atualizar({ pagina: "obras" });
    desligar = ligarContextoDaPagina();
  });
  afterEach(() => desligar());

  it("aplica o perfil da página já aberta e o da próxima a cada troca", () => {
    expect(store.camadasVisiveis.lupa).toBe(false);
    expect(store.camadasVisiveis.rotas).toBe(true);
    atualizar({ pagina: "acesso" });
    expect(store.camadasVisiveis.rotas).toBe(false);
    atualizar({ pagina: "obras" });
    expect(store.camadasVisiveis.rotas).toBe(true);
  });
  it("não toca no que não é base: altimetria, limites, sedes e talhões seguem como estavam", () => {
    atualizar({ camadasVisiveis: { ...store.camadasVisiveis, altimetria: true, upas: false } });
    atualizar({ pagina: "clusters" });
    expect(store.camadasVisiveis.altimetria).toBe(true);
    expect(store.camadasVisiveis.upas).toBe(false);
    expect(store.camadasVisiveis.municipios).toBe(true);
    expect(store.camadasVisiveis.sedes).toBe(true);
  });
  it("o que a pessoa liga à mão dentro da página vale até a próxima troca", () => {
    atualizar({ pagina: "acesso" });
    atualizar({ camadasVisiveis: { ...store.camadasVisiveis, rotas: true } });
    expect(store.camadasVisiveis.rotas).toBe(true);
    atualizar({ camadasVisiveis: { ...store.camadasVisiveis, lupa: true } });
    expect(store.camadasVisiveis.lupa).toBe(true);
  });
  it("ao sair do Panorama, os limites das propriedades voltam ao que a pessoa tinha", () => {
    atualizar({ camadasVisiveis: { ...store.camadasVisiveis, upas: true } });
    atualizar({ pagina: "panorama" });
    expect(store.camadasVisiveis.upas).toBe(false);
    expect(store.camadasVisiveis.rotas).toBe(false);
    atualizar({ pagina: "obras" });
    expect(store.camadasVisiveis.upas).toBe(true);
    atualizar({ camadasVisiveis: { ...store.camadasVisiveis, upas: false } });
    atualizar({ pagina: "panorama" });
    atualizar({ pagina: "clusters" });
    expect(store.camadasVisiveis.upas).toBe(false);
  });
  it("desligar para de ouvir", () => {
    desligar();
    atualizar({ pagina: "acesso" });
    expect(store.camadasVisiveis.rotas).toBe(true);
  });
});

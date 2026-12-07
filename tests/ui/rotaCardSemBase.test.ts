import type MapView from "@arcgis/core/views/MapView.js";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { SEED_PADRAO } from "../../src/config/app.config";
import { desserializarCenario, serializarCenario } from "../../src/data/artefato";
import { gerarCenario } from "../../src/data/scenario";
import type { CenarioServido } from "../../src/domain/types";
import { definirCenario, reiniciarStore } from "../../src/state/store";
import { segmentosPontuados } from "../../src/state/selectors";
import { montarRotaCard, resolverVia } from "../../src/ui/panels/RotaCard";

// Em PRODUCAO, com a seed padrao, o cenario vem do artefato e `prepararBase()` nunca roda (R-14): `carregarViaria()` lanca.
// `tests/setup.ts` prepara a base globalmente e MASCARA isso. Aqui, depois de gerar o cenario, os acessores da base passam a lancar
// exatamente como na producao, e o cartao tem de funcionar so com o que o cenario carrega.
const { bloqueada } = vi.hoisted(() => ({ bloqueada: { valor: false } }));
vi.mock("../../src/data/geo/base", async (original) => {
  const real = await original<typeof import("../../src/data/geo/base")>();
  const trava =
    <A extends unknown[], R>(f: (...a: A) => R) =>
    (...a: A): R => {
      if (bloqueada.valor) throw new Error("Base viária não carregada: chame `await prepararBase()` antes de gerar o cenário.");
      return f(...a);
    };
  return { ...real, carregarViaria: trava(real.carregarViaria), cabecalhoViaria: trava(real.cabecalhoViaria) };
});

let cenario: CenarioServido;
beforeAll(() => {
  cenario = gerarCenario(SEED_PADRAO);
});

const vista = { width: 1280, height: 800, extent: {}, toScreen: () => ({ x: 400, y: 300 }) } as unknown as MapView;

describe("cartão sem a base viária carregada (caminho do artefato, como na produção)", () => {
  it("o teste enxerga o bloqueio: com a trava ligada, a base lança", async () => {
    const { carregarViaria } = await import("../../src/data/geo/base");
    bloqueada.valor = true;
    expect(() => carregarViaria()).toThrow(/Base viária não carregada/);
    bloqueada.valor = false;
  });

  it("a marca de observado/inferido sobrevive ao artefato (serializar e ler de volta)", async () => {
    const { cenario: lido } = await desserializarCenario(await serializarCenario(cenario));
    expect(lido.segmentos.map((s) => s.origemSuperficie)).toEqual(cenario.segmentos.map((s) => s.origemSuperficie));
    const inferidas = lido.segmentos.filter((s) => s.origemSuperficie === "inferida").length;
    expect(inferidas).toBeGreaterThan(0);
    expect(inferidas).toBeLessThan(lido.segmentos.length);
  }, 120_000);

  it("clicar num trecho não lança, e o cartão declara a origem lida do próprio segmento", () => {
    reiniciarStore();
    definirCenario(cenario.segmentos);
    document.body.innerHTML = "";
    const host = document.createElement("div");
    document.body.append(host);
    bloqueada.valor = true;
    try {
      const inferido = segmentosPontuados().find((s) => s.origemSuperficie === "inferida")!;
      const observado = segmentosPontuados().find((s) => s.origemSuperficie === "observada")!;
      const card = montarRotaCard(vista, host, { upas: cenario.upas });
      card.mostrar(resolverVia(inferido.id)!.principal);
      expect(host.textContent).toMatch(/inferido/);
      card.mostrar(resolverVia(observado.id)!.principal);
      expect(host.textContent).toMatch(/registrado no OpenStreetMap/);
      expect(host.textContent).not.toMatch(/inferid/);
    } finally {
      bloqueada.valor = false;
    }
  });
});

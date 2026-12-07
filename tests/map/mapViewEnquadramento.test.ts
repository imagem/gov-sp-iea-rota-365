import { describe, expect, it, vi } from "vitest";

// O ENQUADRAMENTO É REAPLICADO DEPOIS DE `when()`.
//
// A `extent` passada ao construtor é ajustada contra o tamanho que o contêiner tinha no instante em que a view
// nasceu — que não é o tamanho final — e o MapView NÃO reenquadra sozinho depois: a escala do boot fica para
// sempre. Com a faixa de trabalho aberta no boot, o contêiner nascia numa tira de ~215 px de altura, a
// regional era ajustada por essa altura, e continuava nessa escala mesmo depois de a faixa recolher e o mapa
// ficar com o dobro do espaço — a regional aparecia num quadrado no meio de uma tela vazia.
//
// Este teste não desenha mapa nenhum: ele afirma a ORDEM (`when()` antes de reenquadrar) e o VALOR (a mesma
// extent regional, não outra). É o que o jsdom consegue medir, e é exatamente onde o defeito morava.

const chamadas: string[] = [];
let extentConstrutor: unknown;
let extentAtribuida: unknown;

vi.mock("@arcgis/core/views/MapView.js", () => ({
  default: class {
    ui = { add: vi.fn(), components: [] as string[] };
    map: unknown;
    constructor(props: Record<string, unknown>) {
      extentConstrutor = props["extent"];
      this.map = props["map"];
      chamadas.push("construtor");
    }
    set extent(v: unknown) {
      extentAtribuida = v;
      chamadas.push("extent=");
    }
    get extent(): unknown {
      return extentAtribuida ?? extentConstrutor;
    }
    when(): Promise<void> {
      chamadas.push("when");
      return Promise.resolve();
    }
  },
}));
vi.mock("@arcgis/core/widgets/Attribution.js", () => ({ default: class {} }));
vi.mock("../../src/map/chrome", () => ({ montarChrome: vi.fn() }));
vi.mock("../../src/map/basemap", () => ({
  basemapDoTema: () => "escuro",
  paraMapa: (b: string) => b,
  vincularBasemap: vi.fn(),
}));

const { criarMapView, obterExtentRegional } = await import("../../src/map/mapView");

describe("enquadramento inicial do mapa (FR-001)", () => {
  it("reaplica a extent regional DEPOIS de `when()`, contra o contêiner já dimensionado", async () => {
    const container = document.createElement("div");
    await criarMapView(container, null);

    // A ordem é o contrato: reenquadrar antes de `when()` mediria o contêiner errado de novo.
    expect(chamadas.indexOf("extent=")).toBeGreaterThan(chamadas.indexOf("when"));

    // E o valor é a MESMA extent regional do construtor: reenquadrar não pode inventar outro recorte.
    const esperada = obterExtentRegional();
    const aplicada = extentAtribuida as { xmin: number; ymin: number; xmax: number; ymax: number };
    expect(aplicada.xmin).toBeCloseTo(esperada.xmin, 10);
    expect(aplicada.ymin).toBeCloseTo(esperada.ymin, 10);
    expect(aplicada.xmax).toBeCloseTo(esperada.xmax, 10);
    expect(aplicada.ymax).toBeCloseTo(esperada.ymax, 10);
  });
});

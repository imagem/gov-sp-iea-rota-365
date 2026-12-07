import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { LIMITE_LINHAS_TABELA, NOTA_RELACOES, montarRelacoesPanel, type DadosDoMapaRelacoes } from "../../src/ui/panels/RelacoesPanel";
import type { FonteDeRelacoes, Resultado } from "../../src/providers/relacoesProvider";
import type { ArestaRelacao, NoRelacao, TipoNo } from "../../src/domain/grafoRelacoes";
import type { Vizinhanca } from "../../src/domain/vizinhanca";
import { atualizar, reiniciarStore, store } from "../../src/state/store";

// A página Relações (D-061): trilha da consulta, grafo, atributos, matriz porte × tempo e a tabela das propriedades.
// A fonte aqui é falsa e em memória; a de verdade é testada em tests/providers/relacoesProvider.test.ts.

const no = (id: string, tipo: TipoNo, extra: Partial<NoRelacao> = {}): NoRelacao => ({
  id,
  tipo,
  rotulo: id,
  nPropriedades: 1,
  valorRS: 0,
  lon: null,
  lat: null,
  municipio: null,
  cadeia: null,
  classePorte: null,
  faixaTempo: null,
  altitudeM: null,
  nEquipamentos: null,
  areaTotalHa: null,
  areaProducaoHa: null,
  extensaoKm: null,
  trechos: null,
  ...extra,
});

const upa = (i: number, porte: "Grande" | "Média" | "Pequena", faixa: string): NoRelacao =>
  no(`UPA-${String(i).padStart(5, "0")}`, "Propriedade", { valorRS: 1000 + i, lon: -49.5, lat: -20.5, municipio: "Tanabi", cadeia: "leite", classePorte: porte, faixaTempo: faixa, nEquipamentos: 2 });

/** Grafo pequeno: REG → CAD-leite → {COR-1, 3 propriedades}; COR-1 → as mesmas propriedades. */
function grafoBase(): { nos: NoRelacao[]; arestas: ArestaRelacao[] } {
  const props = [upa(1, "Grande", "0-15"), upa(2, "Pequena", "30-60"), upa(3, "Grande", "60-mais")];
  const nos = [
    no("REG", "Regional", { rotulo: "Regional CATI-SJRP" }),
    no("CAD-leite", "Cadeia", { rotulo: "Leite" }),
    no("COR-1", "Corredor", { rotulo: "Tanabi · 3,0 km", trechos: "SEG-1;SEG-2" }),
    ...props,
  ];
  const arestas: ArestaRelacao[] = [
    { origem: "REG", destino: "CAD-leite", tipo: "CONTEM", peso: 1 },
    { origem: "CAD-leite", destino: "COR-1", tipo: "ESCOA_POR", peso: 3 },
    ...props.map((p) => ({ origem: "CAD-leite", destino: p.id, tipo: "PRODUZIDA_POR" as const, peso: p.valorRS })),
    ...props.map((p) => ({ origem: "COR-1", destino: p.id, tipo: "ATENDE" as const, peso: p.valorRS })),
  ];
  return { nos, arestas };
}

function fonteDe(g: { nos: NoRelacao[]; arestas: ArestaRelacao[] }): FonteDeRelacoes {
  const porId = new Map(g.nos.map((n) => [n.id, n]));
  return {
    origem: "local",
    async vizinhanca(id): Promise<Resultado<Vizinhanca>> {
      const centro = porId.get(id);
      if (!centro) return { ok: false, motivo: "nó não encontrado" };
      const arestas = g.arestas.filter((a) => a.origem === id || a.destino === id);
      const nos = new Map<string, NoRelacao>([[id, centro]]);
      for (const a of arestas) for (const x of [a.origem, a.destino]) nos.set(x, porId.get(x)!);
      return { ok: true, valor: { centro, arestas, nos, truncada: false } };
    },
  };
}

let painel: HTMLElement;
let zonas: { resultados: HTMLElement; tabela: HTMLElement };
let desmontar: (() => void) | null = null;
let mapa: (DadosDoMapaRelacoes | null)[] = [];
const espera = () => new Promise((r) => setTimeout(r, 0));

function montar(fonte: FonteDeRelacoes): void {
  painel = document.createElement("div");
  zonas = { resultados: document.createElement("div"), tabela: document.createElement("div") };
  document.body.append(painel, zonas.resultados, zonas.tabela);
  mapa = [];
  desmontar = montarRelacoesPanel(painel, { fonte, zonas, aoAtualizarMapa: (d) => mapa.push(d) });
}

beforeEach(() => {
  reiniciarStore();
  history.replaceState(null, "", "/");
  atualizar({ pagina: "relacoes" });
});
afterEach(() => {
  desmontar?.();
  desmontar = null;
  document.body.replaceChildren();
  reiniciarStore();
});

const trilha = () => [...painel.querySelectorAll<HTMLButtonElement>(".iea-relacoes__trilha button[data-passo]")];
const status = () => painel.querySelector<HTMLElement>("[role=status]")!.textContent ?? "";
const clicarNo = (id: string) => painel.querySelector<SVGGElement>(`g[data-no="${id}"]`)!.dispatchEvent(new MouseEvent("click", { bubbles: true }));

describe("abertura", () => {
  it("abre na Regional, com Voltar desabilitado e a nota exata", async () => {
    montar(fonteDe(grafoBase()));
    await espera();
    expect(trilha().map((b) => b.textContent)).toEqual(["Regional CATI-SJRP"]);
    expect(painel.querySelector<HTMLButtonElement>("[data-acao=voltar]")!.disabled).toBe(true);
    expect(painel.querySelector(".iea-relacoes__nota")!.textContent).toBe(NOTA_RELACOES);
    expect(painel.textContent).not.toMatch(/Knowledge/);
  });
});

describe("navegação", () => {
  it("clicar um nó acrescenta um passo e grava a URL", async () => {
    montar(fonteDe(grafoBase()));
    await espera();
    clicarNo("CAD-leite");
    await espera();
    expect(store.consultaRelacoes).toEqual(["REG", "CAD-leite"]);
    expect(trilha().map((b) => b.textContent)).toEqual(["Regional CATI-SJRP", "Leite"]);
    expect(trilha().at(-1)!.getAttribute("aria-current")).toBe("step");
    expect(location.search).toContain("rel=REG,CAD-leite");
  });

  it("clicar no primeiro passo da trilha volta", async () => {
    montar(fonteDe(grafoBase()));
    await espera();
    clicarNo("CAD-leite");
    await espera();
    trilha()[0]!.click();
    await espera();
    expect(store.consultaRelacoes).toEqual(["REG"]);
  });

  it("resposta atrasada de um nó antigo não sobrescreve a atual", async () => {
    const base = fonteDe(grafoBase());
    let liberarLento: (() => void) | null = null;
    const fonte: FonteDeRelacoes = {
      origem: "local",
      async vizinhanca(id) {
        if (id === "CAD-leite") await new Promise<void>((ok) => (liberarLento = ok));
        return base.vizinhanca(id);
      },
    };
    montar(fonte);
    await espera();
    atualizar({ consultaRelacoes: ["REG", "CAD-leite"] });
    await espera();
    atualizar({ consultaRelacoes: ["REG", "CAD-leite", "COR-1"] });
    await espera();
    liberarLento!();
    await espera();
    expect(painel.querySelector('g[data-no][data-foco]')!.getAttribute("data-no")).toBe("COR-1");
  });

  it("falha da fonte aparece no status e não lança", async () => {
    montar({ origem: "enterprise", vizinhanca: async () => ({ ok: false, motivo: "Token expirado" }) });
    await espera();
    expect(status()).toMatch(/Token expirado/);
  });

  it("passo que não existe mais é retirado, com aviso", async () => {
    atualizar({ consultaRelacoes: ["REG", "CAD-leite", "COR-sumiu"] });
    montar(fonteDe(grafoBase()));
    await espera();
    await espera();
    expect(store.consultaRelacoes).toEqual(["REG", "CAD-leite"]);
    expect(status()).toMatch(/não existe mais e foi retirado/);
  });
});

describe("zonas", () => {
  it("a matriz porte × tempo conta as propriedades e filtra a tabela e o grafo", async () => {
    atualizar({ consultaRelacoes: ["REG", "CAD-leite"] });
    montar(fonteDe(grafoBase()));
    await espera();
    const celula = zonas.resultados.querySelector<HTMLButtonElement>('button[data-porte="Grande"][data-faixa="ate-30"]')!;
    expect(celula.textContent).toContain("1");
    expect(zonas.tabela.querySelectorAll("tbody tr")).toHaveLength(3);
    celula.click();
    await espera();
    expect(store.filtroRelacoes).toEqual({ porte: "Grande", faixa: "ate-30" });
    expect(zonas.tabela.querySelectorAll("tbody tr")).toHaveLength(1);
    expect(painel.querySelectorAll('g[data-tipo="Propriedade"]')).toHaveLength(1);
    zonas.resultados.querySelector<HTMLButtonElement>('button[data-porte="Grande"][data-faixa="ate-30"]')!.click();
    await espera();
    expect(store.filtroRelacoes).toBeNull();
  });

  it("a tabela mostra até LIMITE_LINHAS_TABELA e diz 'N de M'", async () => {
    const g = grafoBase();
    for (let i = 10; i < 1210; i++) {
      const p = upa(i, "Pequena", "15-30");
      g.nos.push(p);
      g.arestas.push({ origem: "CAD-leite", destino: p.id, tipo: "PRODUZIDA_POR", peso: p.valorRS });
    }
    atualizar({ consultaRelacoes: ["REG", "CAD-leite"] });
    montar(fonteDe(g));
    await espera();
    expect(zonas.tabela.querySelectorAll("tbody tr")).toHaveLength(LIMITE_LINHAS_TABELA);
    expect(zonas.tabela.textContent).toContain(`${LIMITE_LINHAS_TABELA} de 1.203`);
  });

  it("o mapa recebe o foco e os trechos do corredor", async () => {
    atualizar({ consultaRelacoes: ["REG", "CAD-leite", "COR-1"] });
    montar(fonteDe(grafoBase()));
    await espera();
    const ultimo = mapa.at(-1)!;
    expect(ultimo).not.toBeNull();
    expect(ultimo.trechos).toEqual(["SEG-1", "SEG-2"]);
    expect(ultimo.pontos.length).toBe(3);
  });
});

describe("amostragens com escala de cores (pedido do usuário, 2026-11-27)", () => {
  it("as células da matriz levam a intensidade (0 a 1) da contagem, para a escala de cores", async () => {
    atualizar({ consultaRelacoes: ["REG", "CAD-leite"] });
    montar(fonteDe(grafoBase()));
    await espera();
    const cheia = zonas.resultados.querySelector<HTMLButtonElement>('button[data-porte="Grande"][data-faixa="ate-30"]')!;
    const vazia = zonas.resultados.querySelector<HTMLButtonElement>('button[data-porte="Média"][data-faixa="mais-60"]')!;
    expect(Number(cheia.style.getPropertyValue("--intensidade"))).toBe(1);
    expect(Number(vazia.style.getPropertyValue("--intensidade"))).toBe(0);
  });

  it("'Propriedades por cadeia': uma barra clicável por cadeia, com valor e escala de cor; clicar navega até a cadeia", async () => {
    atualizar({ consultaRelacoes: ["REG", "CAD-leite", "COR-1"] });
    montar(fonteDe(grafoBase()));
    await espera();
    const b = zonas.resultados.querySelector<HTMLButtonElement>('.iea-relacoes__cadeias button[data-cadeia="leite"]')!;
    expect(b.textContent).toContain("Leite");
    expect(b.textContent).toContain("3");
    expect(b.style.getPropertyValue("--intensidade")).not.toBe("");
    b.click();
    await espera();
    expect(store.consultaRelacoes.at(-1)).toBe("CAD-leite");
  });
});

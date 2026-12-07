import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { SEED_PADRAO } from "../../src/config/app.config";
import { gerarCenario } from "../../src/data/scenario";
import type { SegmentoComScore, SegmentoRota, Upa } from "../../src/domain/types";
import { PERFIS } from "../../src/domain/weights";
import { segmentosPontuados } from "../../src/state/selectors";
import { atualizar, definirCenario, reiniciarStore, store } from "../../src/state/store";
import { baixarCsv, nomeDoArquivoDoPlano } from "../../src/ui/common/exportarCsv";
import { montarPlanoPanel, propriedadesCompartilhadas, trechosDoPlano } from "../../src/ui/panels/PlanoPanel";

// Nada de Calcite aqui: o painel do plano usa só elementos nativos.
// `cenarioAtual` GERA o cenário no navegador quando nada foi carregado: o painel não pode chamá-lo antes da hora.
vi.mock("../../src/data/repository", async (original) => ({ ...(await original<typeof import("../../src/data/repository")>()), cenarioAtual: vi.fn(() => { throw new Error("cenarioAtual chamado"); }) }));

let segmentos: SegmentoRota[];
let upas: Upa[];
let copiaId: string;
beforeAll(() => {
  const c = gerarCenario(SEED_PADRAO);
  upas = c.upas;
  const melhor = [...c.segmentos].sort((a, b) => b.producaoValorRS - a.producaoValorRS)[0]!;
  copiaId = "SEG-COPIA";
  const copia: SegmentoRota = { ...melhor, id: copiaId, nUpas: 0, producaoValorRS: 0, fracSemAlternativa: 0, nUpasServico: 0, upasAtendidas: [] };
  segmentos = [...c.segmentos, copia];
});

let raiz: HTMLElement;
beforeEach(() => {
  localStorage.clear();
  reiniciarStore();
  definirCenario(segmentos);
  document.body.innerHTML = "";
  raiz = document.createElement("div");
  document.body.append(raiz);
});
const urlOriginal = { criar: URL.createObjectURL, revogar: URL.revokeObjectURL };
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  // `espiarDownload` troca estes dois métodos globais: sem devolvê-los, o vazamento chega aos outros arquivos.
  URL.createObjectURL = urlOriginal.criar as typeof URL.createObjectURL;
  URL.revokeObjectURL = urlOriginal.revogar as typeof URL.revokeObjectURL;
});

const reaisPontuados = (): SegmentoComScore[] => segmentosPontuados().filter((s) => !store.contexto!.principalDe.has(s.id));
const par = (): [SegmentoComScore, SegmentoComScore] => {
  const porUpa = new Map<string, SegmentoComScore[]>();
  for (const s of reaisPontuados()) for (const u of s.upasAtendidas) (porUpa.get(u) ?? porUpa.set(u, []).get(u)!).push(s);
  const l = [...porUpa.values()].find((x) => x.length >= 2)!;
  return [l[0]!, l[1]!];
};
const campo = (c: string) => raiz.querySelector(`[data-campo="${c}"]`)?.textContent;
const br = (n: number) => n.toLocaleString("pt-BR");

describe("plano vazio", () => {
  it("montar sem cenário carregado e sem UPAs injetadas não consulta o cenário (nem o gera)", async () => {
    const { cenarioAtual } = await import("../../src/data/repository");
    reiniciarStore(); // sem cenário: `store.contexto` é null, como no boot
    expect(() => montarPlanoPanel(raiz)).not.toThrow();
    expect(cenarioAtual).not.toHaveBeenCalled();
    atualizar({ plano: ["SEG-0001"] }); // plano com cenário ausente: ainda vazio, ainda sem consulta
    expect(raiz.textContent).toContain("Nenhum trecho no plano");
    expect(cenarioAtual).not.toHaveBeenCalled();
  });

  it("diz como adicionar um trecho e não mostra totais nem exportação", () => {
    montarPlanoPanel(raiz, { upas });
    expect(raiz.textContent).toContain("Nenhum trecho no plano");
    expect(raiz.querySelector('[data-acao="exportar"]')).toBeNull();
    expect(raiz.querySelector('[data-campo="km"]')).toBeNull();
    expect(raiz.textContent).not.toMatch(/NaN|undefined/);
  });
});

describe("totais (FR-038)", () => {
  it("propriedades beneficiadas é a união: o compartilhado entre dois trechos conta uma vez", () => {
    const [a, b] = par();
    const uniao = new Set([...a.upasAtendidas, ...b.upasAtendidas]);
    const soma = a.nUpas + b.nUpas;
    expect(uniao.size).toBeLessThan(soma); // pré-condição: a soma ingênua daria outro número
    atualizar({ plano: [a.id, b.id] });
    montarPlanoPanel(raiz, { upas });
    expect(campo("upas")).toBe(br(uniao.size));
    expect(campo("upas")).not.toBe(br(soma));
    expect(campo("trechos")).toBe("2");
  });

  it("a extensão soma os trechos e a produção é o valor da união de propriedades, em R$", () => {
    const [a, b] = par();
    atualizar({ plano: [a.id, b.id] });
    montarPlanoPanel(raiz, { upas });
    expect(campo("km")).toBe(`${(a.extensaoKm + b.extensaoKm).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km`);
    expect(campo("valor")).toMatch(/^R\$ [\d.,]+( mil| mi)?\/ano$/);
    expect(campo("valor")).not.toMatch(/\bt\b|tonelada/i);
  });

  it("a nota diz quantas propriedades dependem de mais de um trecho, e o número confere", () => {
    const [a, b] = par();
    atualizar({ plano: [a.id, b.id] });
    montarPlanoPanel(raiz, { upas });
    const compartilhadas = a.upasAtendidas.filter((u) => b.upasAtendidas.includes(u)).length;
    expect(compartilhadas).toBeGreaterThan(0);
    expect(propriedadesCompartilhadas([a, b])).toBe(compartilhadas);
    expect(campo("nota")).toContain(br(compartilhadas));
    expect(campo("nota")).toContain("contada uma vez");
  });

  it("carrega o chip de vintage junto do valor de produção (C-2)", () => {
    const [a] = par();
    atualizar({ plano: [a.id] });
    montarPlanoPanel(raiz, { upas });
    expect(raiz.querySelector("iea-vintage-chip")).not.toBeNull();
  });

  it("cópia paralela no plano vira o principal: o mesmo trecho não entra duas vezes nem dobra os km", () => {
    const principal = reaisPontuados().sort((a, b) => b.producaoValorRS - a.producaoValorRS)[0]!;
    atualizar({ plano: [principal.id, copiaId] });
    expect(trechosDoPlano().map((s) => s.id)).toEqual([principal.id]);
    montarPlanoPanel(raiz, { upas });
    expect(campo("trechos")).toBe("1");
    expect(campo("km")).toBe(`${principal.extensaoKm.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km`);
  });

  it("id desconhecido no plano é ignorado, sem quebrar a tela", () => {
    const [a] = par();
    atualizar({ plano: ["SEG-NAO-EXISTE", a.id] });
    montarPlanoPanel(raiz, { upas });
    expect(campo("trechos")).toBe("1");
    expect(raiz.textContent).not.toMatch(/NaN|undefined/);
  });

  it("os números acompanham a store: adicionar depois de montado atualiza os totais, e trocar pesos repinta o score", () => {
    const [a, b] = par();
    atualizar({ plano: [a.id] });
    montarPlanoPanel(raiz, { upas });
    expect(campo("trechos")).toBe("1");
    atualizar({ plano: [a.id, b.id] });
    expect(campo("trechos")).toBe("2");
    const scoreAntes = reaisPontuados().find((s) => s.id === a.id)!.score;
    atualizar({ pesos: PERFIS["Foco em produção"] });
    const novoScore = reaisPontuados().find((s) => s.id === a.id)!.score;
    expect(novoScore).not.toBe(scoreAntes); // pré-condição: o perfil de fato mudou o score deste trecho
    expect(raiz.querySelector(`[data-id="${a.id}"] [data-col="nota"]`)!.textContent).toBe(String(novoScore));
  });
});

describe("edição do plano", () => {
  it("remover tira só aquele trecho, avisa em região aria-live e leva o foco para o vizinho", () => {
    const [a, b] = par();
    atualizar({ plano: [a.id, b.id] });
    montarPlanoPanel(raiz, { upas });
    const remover = raiz.querySelector<HTMLButtonElement>(`[data-id="${a.id}"] [data-acao="remover"]`)!;
    expect(remover.getAttribute("aria-label")).toContain(a.id);
    remover.click();
    expect(store.plano).toEqual([b.id]);
    expect(raiz.querySelector('[role="status"]')!.textContent).toContain(a.id);
    expect(raiz.querySelector('[role="status"]')!.getAttribute("aria-live")).toBe("polite");
    expect(document.activeElement).toBe(raiz.querySelector(`[data-id="${b.id}"] [data-acao="remover"]`));
  });

  it("a região de aviso sobrevive ao repintar (um aria-live recriado não anuncia)", () => {
    const [a, b] = par();
    atualizar({ plano: [a.id, b.id] });
    montarPlanoPanel(raiz, { upas });
    const regiao = raiz.querySelector('[role="status"]');
    atualizar({ plano: [a.id] });
    expect(raiz.querySelector('[role="status"]')).toBe(regiao);
  });

  it("remover o último trecho mostra o plano vazio e leva o foco à mensagem", () => {
    const [a] = par();
    atualizar({ plano: [a.id] });
    montarPlanoPanel(raiz, { upas });
    raiz.querySelector<HTMLButtonElement>('[data-acao="remover"]')!.click();
    expect(store.plano).toEqual([]);
    expect(document.activeElement).toBe(raiz.querySelector(".iea-plano__vazio"));
  });

  it("limpar plano esvazia a store", () => {
    const [a, b] = par();
    atualizar({ plano: [a.id, b.id] });
    montarPlanoPanel(raiz, { upas });
    raiz.querySelector<HTMLButtonElement>('[data-acao="limpar"]')!.click();
    expect(store.plano).toEqual([]);
  });

  it("'Ver' pede a seleção do trecho", () => {
    const [a] = par();
    atualizar({ plano: [a.id] });
    const aoSelecionar = vi.fn();
    montarPlanoPanel(raiz, { upas, aoSelecionar });
    raiz.querySelector<HTMLButtonElement>('[data-acao="ver"]')!.click();
    expect(aoSelecionar).toHaveBeenCalledExactlyOnceWith(a.id);
  });
});

describe("exportação (FR-039)", () => {
  /** Guarda o blob entregue ao navegador, sem download real. */
  function espiarDownload() {
    let blob: Blob | undefined;
    URL.createObjectURL = vi.fn((b: Blob) => {
      blob = b;
      return "blob:teste";
    });
    URL.revokeObjectURL = vi.fn();
    const cliques: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      cliques.push(this.download);
    });
    const rede = [vi.spyOn(globalThis, "fetch"), vi.spyOn(XMLHttpRequest.prototype, "open")];
    return { blob: () => blob, cliques, rede };
  }
  const ler = (b: Blob): Promise<string> =>
    new Promise((ok, erro) => {
      const r = new FileReader();
      r.onload = () => ok(String(r.result));
      r.onerror = () => erro(r.error);
      r.readAsText(b);
    });

  it("gera o CSV no cliente: arquivo com o total sem dupla contagem, base LUPA e nenhuma chamada de rede", async () => {
    const [a, b] = par();
    atualizar({ plano: [a.id, b.id] });
    montarPlanoPanel(raiz, { upas });
    const d = espiarDownload();
    raiz.querySelector<HTMLButtonElement>('[data-acao="exportar"]')!.click();
    await vi.waitFor(() => expect(d.cliques.length).toBe(1));

    expect(d.cliques[0]).toMatch(/^plano-de-perenizacao-\d{4}-\d{2}-\d{2}\.csv$/);
    expect(d.blob()!.type).toContain("text/csv");
    const texto = await ler(d.blob()!);
    const linhas = texto.replace(/^﻿/, "").split("\r\n");
    expect(linhas.length).toBe(1 + 2 + 1); // cabeçalho, dois trechos, total
    expect(linhas[0]).toContain("Trecho;");
    expect(linhas[1]).toContain(a.id);
    expect(linhas[2]).toContain(b.id);
    const uniao = new Set([...a.upasAtendidas, ...b.upasAtendidas]).size;
    const total = linhas[3]!.split(";");
    expect(total).toContain(String(uniao)); // propriedades da união
    expect(total).not.toContain(String(a.nUpas + b.nUpas));
    expect(linhas.slice(1).every((l) => l.endsWith("LUPA 2016/17"))).toBe(true);
    for (const espia of d.rede) expect(espia).not.toHaveBeenCalled();
    expect(raiz.querySelector('[role="status"]')!.textContent).toContain(d.cliques[0]!);
  });

  it("o módulo de exportação sai do bundle principal: o painel o carrega por import() dinâmico", async () => {
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const fonte = readFileSync(join(process.cwd(), "src/ui/panels/PlanoPanel.ts"), "utf8");
    expect(fonte).toMatch(/await import\("\.\.\/common\/exportarCsv"\)/);
    expect(fonte).not.toMatch(/^import .* from "\.\.\/common\/exportarCsv"/m);
  });

  it("baixarCsv coloca BOM UTF-8 para o Excel e libera a URL depois; nome do arquivo tem a data local", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const d = espiarDownload();
    baixarCsv("x.csv", "a;b");
    const bytes = await new Promise<Uint8Array>((ok) => {
      const r = new FileReader();
      r.onload = () => ok(new Uint8Array(r.result as ArrayBuffer));
      r.readAsArrayBuffer(d.blob()!);
    });
    // O leitor de texto descarta o BOM ao decodificar: os bytes é que provam que ele foi gravado.
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(new TextDecoder().decode(bytes.slice(3))).toBe("a;b");
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    vi.advanceTimersByTime(10_001);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:teste");
    vi.useRealTimers();
    expect(nomeDoArquivoDoPlano(new Date(2026, 8, 5))).toBe("plano-de-perenizacao-2026-09-05.csv");
  });
});

describe("o plano como tabela, e o caminho para montá-lo", () => {
  it("a lista é uma tabela: cabeçalhos de coluna, o trecho como cabeçalho de linha e números à direita", () => {
    const [a, b] = par();
    atualizar({ plano: [a.id, b.id] });
    montarPlanoPanel(raiz, { upas });
    const t = raiz.querySelector('table[data-campo="plano"]')!;
    expect([...t.querySelectorAll("thead th")].map((th) => th.textContent)).toEqual(["Nº", "Trecho", "Município(s)", "Extensão (km)", "Nota", "Classe", "Propriedades", "Ação"]);
    expect(t.querySelector('tbody th[scope="row"] [data-acao="ver"]')!.textContent).toBe(a.id);
    expect(t.querySelector("td.iea-grade__num")).not.toBeNull();
    expect(t.querySelectorAll("tbody tr")).toHaveLength(2);
  });

  it("o CSV fica na barra da tabela, com a contagem", () => {
    const [a] = par();
    atualizar({ plano: [a.id] });
    montarPlanoPanel(raiz, { upas });
    const barra = raiz.querySelector(".iea-grade__ferramentas")!;
    expect(barra.querySelector('[data-acao="exportar"]')).not.toBeNull();
    expect(barra.querySelector('[data-campo="contagem"]')!.textContent).toMatch(/1 trecho/);
  });

  it("plano vazio oferece montar pelas Obras de perenização, que escolhem por orçamento", () => {
    montarPlanoPanel(raiz, { upas });
    raiz.querySelector<HTMLButtonElement>('[data-acao="ir-obras"]')!.click();
    expect(store.pagina).toBe("obras");
  });
});

describe("as três zonas: ações à esquerda, totais à direita, trechos embaixo", () => {
  let resultados: HTMLElement;
  let tabela: HTMLElement;
  beforeEach(() => {
    resultados = document.createElement("div");
    tabela = document.createElement("div");
    document.body.append(resultados, tabela);
  });

  it("cada parte vai para a sua zona", () => {
    const [a, b] = par();
    atualizar({ plano: [a.id, b.id] });
    montarPlanoPanel(raiz, { upas, zonas: { resultados, tabela } });
    expect(raiz.querySelector('[data-acao="limpar"]')).not.toBeNull();
    expect(raiz.querySelector('[data-acao="ir-obras"]')).not.toBeNull();
    expect(raiz.querySelector('[role="status"]')).not.toBeNull();
    expect(raiz.querySelector('[data-campo="km"]')).toBeNull();
    expect(resultados.querySelector('[data-campo="km"]')).not.toBeNull();
    expect(resultados.querySelector("iea-vintage-chip")).not.toBeNull();
    expect(tabela.querySelector('table[data-campo="plano"]')).not.toBeNull();
    expect(tabela.querySelector('[data-acao="exportar"]')).not.toBeNull();
  });

  it("remover pela tabela de baixo leva o foco ao vizinho, também nas zonas", () => {
    const [a, b] = par();
    atualizar({ plano: [a.id, b.id] });
    montarPlanoPanel(raiz, { upas, zonas: { resultados, tabela } });
    tabela.querySelector<HTMLButtonElement>(`[data-id="${a.id}"] [data-acao="remover"]`)!.click();
    expect(store.plano).toEqual([b.id]);
    expect(document.activeElement).toBe(tabela.querySelector(`[data-id="${b.id}"] [data-acao="remover"]`));
  });
});

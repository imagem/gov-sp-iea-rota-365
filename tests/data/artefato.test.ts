import { afterEach, describe, expect, it, vi } from "vitest";
import { SEED_PADRAO } from "../../src/config/app.config";
import { desserializarCenario, digestDoArtefato, serializarCenario } from "../../src/data/artefato";
import { gerarCenario } from "../../src/data/scenario";
import type { Cenario } from "../../src/domain/types";

const LIMITE_MS = 120_000;

/**
 * Cenário auxiliar da seed 7, gerado UMA vez. Sobre a rede viária real cada geração custa ~12 s, e os
 * testes abaixo só precisam de um cenário bem formado para estragar um campo de propósito — por isso
 * cada caso clona a UPA que vai sujar, em vez de regenerar o cenário inteiro.
 */
let sete: Cenario | undefined;
const comUpaSuja = (campo: "areaTotalHa" | "tempoSedeMin", valor: number): Cenario => {
  sete ??= gerarCenario(7);
  const upas = [{ ...sete.upas[0]!, [campo]: valor }, ...sete.upas.slice(1)] as Cenario["upas"];
  return { ...sete, upas };
};

/** Esvazia o cenário de campos pesados: o serializador só vê as coleções. */
const minimo = (seed: number): Cenario =>
  ({ seed, municipios: [], upas: [], segmentos: [], nos: [], campoRelevo: {}, geradoEm: "x" }) as unknown as Cenario;

describe("artefato do cenário", () => {
  it("ida e volta da seed PADRÃO é idêntica campo a campo; os únicos Infinity estão em tempoSedeMin", async () => {
    const c = gerarCenario(SEED_PADRAO);
    const { cenario: volta } = await desserializarCenario(await serializarCenario(c));
    const { campoRelevo: _omitido, ...esperado } = c;
    expect(volta).toEqual(esperado);
    expect("campoRelevo" in volta).toBe(false);
    const infinitos = JSON.stringify(volta, (k, v) => (v === Infinity ? `INF@${k}` : v)).match(/"INF@[^"]*"/g) ?? [];
    expect(new Set(infinitos)).toEqual(infinitos.length === 0 ? new Set() : new Set(['"INF@tempoSedeMin"']));
  }, LIMITE_MS);

  it("UPA inalcançável (Infinity) volta como Infinity", async () => {
    const c = comUpaSuja("tempoSedeMin", Number.POSITIVE_INFINITY);
    const { cenario: volta } = await desserializarCenario(await serializarCenario(c));
    expect(volta.upas[0]!.tempoSedeMin).toBe(Infinity);
  }, LIMITE_MS);

  it("lança em NaN, -Infinity e Infinity fora de tempoSedeMin", async () => {
    for (const ruim of [NaN, -Infinity, Infinity]) {
      await expect(serializarCenario(comUpaSuja("areaTotalHa", ruim))).rejects.toThrow(/não finito/);
    }
    await expect(serializarCenario(comUpaSuja("tempoSedeMin", NaN))).rejects.toThrow(/tempoSedeMin/);
  }, LIMITE_MS);

  it("recusa formato, digest, contagens e versão de build que não conferem", async () => {
    const bom = await serializarCenario(minimo(1));
    await expect(desserializarCenario(bom)).resolves.toBeDefined();
    await expect(desserializarCenario("null")).rejects.toThrow();
    await expect(desserializarCenario(bom.replace('"versao":3', '"versao":99'))).rejects.toThrow(/formato/);
    await expect(desserializarCenario(bom.slice(0, -3))).rejects.toThrow(/digest/);
    await expect(desserializarCenario(bom.replace('"geradoEm":"x"', '"geradoEm":"y"'))).rejects.toThrow(/digest/);
    await expect(desserializarCenario(bom, "outro-digest")).rejects.toThrow(/outra versão/);
    await expect(desserializarCenario(bom, digestDoArtefato(bom))).resolves.toBeDefined();
    await expect(desserializarCenario(bom)).resolves.toMatchObject({ verificacao: "completa" });
    const contagem = bom.replace('"upas":0', '"upas":3');
    await expect(desserializarCenario(contagem)).rejects.toThrow(/contagens|digest/);
  });
});

describe("sem crypto.subtle (contexto inseguro)", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("não lança: pula só o hash do corpo, mantém digest do build e contagens, e declara o modo", async () => {
    const bom = await serializarCenario(minimo(1));
    vi.stubGlobal("crypto", {});
    const r = await desserializarCenario(bom, digestDoArtefato(bom));
    expect(r.verificacao).toBe("sem-hash-de-corpo");
    // Staleness continua pega: digest de outro build e contagens divergentes.
    await expect(desserializarCenario(bom, "outro-digest")).rejects.toThrow(/outra versão/);
    await expect(desserializarCenario(bom.replace('"upas":0', '"upas":3'))).rejects.toThrow(/contagens/);
  });
});

describe("carregarCenarioParaTela (fallback ruidoso)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.doUnmock("../../src/data/scenario");
    vi.resetModules();
  });

  /** Módulo novo por teste (o repositório memoiza por seed); a geração é trocada por um cenário mínimo. */
  async function repositorio() {
    vi.resetModules();
    vi.doMock("../../src/data/scenario", () => ({ gerarCenario: (seed: number) => minimo(seed) }));
    return import("../../src/data/repository");
  }

  const resposta = (texto: string, init?: ResponseInit) => async (_url?: string) => new Response(texto, init);

  it("sucesso: uma requisição GET same-origin e estática, sem gerar (C-3)", async () => {
    const { carregarCenarioParaTela } = await repositorio();
    const texto = await serializarCenario(minimo(SEED_PADRAO));
    const buscar = vi.fn(resposta(texto));
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const r = await carregarCenarioParaTela(SEED_PADRAO, buscar as unknown as typeof fetch, "/", digestDoArtefato(texto));
    expect(r.origem).toBe("artefato-de-build");
    expect(r.verificacao).toBe("completa");
    expect(aviso).not.toHaveBeenCalled();
    expect(String(buscar.mock.calls[0]![0])).toContain(`?v=${digestDoArtefato(texto)}`);
    expect(buscar).toHaveBeenCalledTimes(1);
    const url = String(buscar.mock.calls[0]![0]);
    expect(url).toMatch(/^\/data\/cenario-padrao\.json/);
    expect(new URL(url, "http://localhost").origin).toBe("http://localhost");
    expect(buscar.mock.calls[0]).toHaveLength(1); // sem opções: nada de credenciais, cabeçalhos ou método
  });

  const falhas: [string, (u?: string) => Promise<Response>][] = [
    ["HTTP 404", resposta("nada", { status: 404 })],
    ["rejeição do fetch", async () => Promise.reject(new TypeError("rede"))],
    ["JSON inválido", resposta("isto não é json\n{{")],
  ];
  for (const [nome, buscarFalho] of falhas) {
    it(`${nome}: cai para o navegador, com aviso`, async () => {
      const { carregarCenarioParaTela } = await repositorio();
      const aviso = vi.spyOn(console, "warn").mockImplementation(() => undefined);
      const r = await carregarCenarioParaTela(SEED_PADRAO, buscarFalho as unknown as typeof fetch, "/", "id-do-build");
      expect(r.origem).toBe("gerado-no-navegador");
      expect(r.cenario.seed).toBe(SEED_PADRAO);
      expect(aviso).toHaveBeenCalledTimes(1);
      expect(String(aviso.mock.calls[0]![0])).toContain("[IEA]");
    });
  }

  it("seed errada no artefato: cai para o navegador, com aviso", async () => {
    const { carregarCenarioParaTela } = await repositorio();
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const texto = await serializarCenario(minimo(SEED_PADRAO + 1));
    const r = await carregarCenarioParaTela(SEED_PADRAO, resposta(texto) as unknown as typeof fetch, "/", digestDoArtefato(texto));
    expect(r.origem).toBe("gerado-no-navegador");
    expect(aviso).toHaveBeenCalledTimes(1);
  });

  it("build sem digest injetado: avisa que o artefato está sem verificação de build, mas o usa", async () => {
    const { carregarCenarioParaTela } = await repositorio();
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const texto = await serializarCenario(minimo(SEED_PADRAO));
    const r = await carregarCenarioParaTela(SEED_PADRAO, resposta(texto) as unknown as typeof fetch, "/", "");
    expect(r.origem).toBe("artefato-de-build");
    expect(aviso).toHaveBeenCalledTimes(1);
    expect(String(aviso.mock.calls[0]![0])).toContain("SEM verificação de build");
  });

  it("seed alternativa não faz requisição alguma", async () => {
    const { carregarCenarioParaTela } = await repositorio();
    const buscar = vi.fn();
    const r = await carregarCenarioParaTela(11, buscar as unknown as typeof fetch, "/");
    expect(buscar).not.toHaveBeenCalled();
    expect(r.origem).toBe("gerado-no-navegador");
  });
});

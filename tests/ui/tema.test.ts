import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { aplicarTema, temaEfetivo } from "../../src/ui/common/Tema";

function comPreferencia(esquema: "dark" | "light", fn: () => void): void {
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes(`: ${esquema}`) }));
  try {
    fn();
  } finally {
    vi.unstubAllGlobals();
  }
}

/** Corpo do primeiro `@supports not (...) { ... }`, com chaves aninhadas. */
function blocoDeFallback(css: string): string {
  const i = css.search(/@supports\s+not\s*\(/);
  if (i < 0) return "";
  const ini = css.indexOf("{", i);
  let nivel = 0;
  for (let k = ini; k < css.length; k++) {
    if (css[k] === "{") nivel++;
    else if (css[k] === "}" && --nivel === 0) return css.slice(ini, k + 1);
  }
  return "";
}

/** Todas as durações (em ms) declaradas em animation/transition. */
function duracoesDeAnimacao(css: string): number[] {
  const out: number[] = [];
  for (const m of css.matchAll(/(?:animation|transition)\s*:([^;]+);/g)) {
    for (const d of (m[1] ?? "").matchAll(/(?<![\w.-])(\d+(?:\.\d+)?)(ms|s)\b/g)) {
      out.push(Number(d[1]) * (d[2] === "s" ? 1000 : 1));
    }
  }
  return out;
}

afterEach(() => vi.unstubAllGlobals());

describe("tema", () => {
  it("resolve o tema do sistema contra prefers-color-scheme", () => {
    comPreferencia("dark", () => expect(temaEfetivo("sistema")).toBe("escuro"));
    comPreferencia("light", () => expect(temaEfetivo("sistema")).toBe("claro"));
  });

  it("tema explícito ignora a preferência do sistema", () => {
    comPreferencia("light", () => expect(temaEfetivo("escuro")).toBe("escuro"));
    comPreferencia("dark", () => expect(temaEfetivo("claro")).toBe("claro"));
  });

  it("aplicarTema escreve o data-tema efetivo na raiz", () => {
    const raiz = { setAttribute: vi.fn() } as unknown as HTMLElement;
    comPreferencia("light", () => aplicarTema("sistema", raiz));
    expect(raiz.setAttribute).toHaveBeenCalledWith("data-tema", "claro");
  });

  // Review Focus 2
  it("há fallback @supports opaco para navegador sem backdrop-filter", () => {
    const css = readFileSync("src/styles/glass.css", "utf8");
    expect(css).toMatch(/@supports\s+not\s*\(/);
    // o fallback torna o fundo opaco: sem ele o texto fica ilegível sobre o mapa
    expect(blocoDeFallback(css)).toMatch(/background:\s*var\(--vidro-fallback\)/);
    const tokens = readFileSync("src/styles/tokens.css", "utf8");
    const valores = [...tokens.matchAll(/--vidro-fallback:\s*([^;]+);/g)].map((m) => (m[1] ?? "").trim());
    expect(valores).toHaveLength(2); // escuro e claro
    for (const v of valores) {
      const alfa = v.match(/rgba\([^)]*,\s*([\d.]+)\s*\)/);
      expect(alfa ? Number(alfa[1]) : 1).toBe(1);
      expect(v).toMatch(/^(#[0-9a-f]{6}|rgba?\()/i);
    }
  });

  it(".selo-demo usa o par opaco verificado --iea-selo-* (C-1), sem translucidez", () => {
    const glass = readFileSync("src/styles/glass.css", "utf8");
    const tokens = readFileSync("src/styles/tokens.css", "utf8");
    const regra = glass.match(/\.selo-demo\s*\{[^}]*\}/)?.[0] ?? "";
    expect(regra).toMatch(/background:\s*var\(--iea-selo-fundo\)/);
    expect(regra).toMatch(/color:\s*var\(--iea-selo-texto\)/);
    expect(regra).toMatch(/border:[^;]*var\(--iea-selo-borda\)/);
    expect(tokens).not.toMatch(/--selo-(fundo|borda|texto):/);
    expect(tokens).toMatch(/--iea-selo-fundo:\s*#7a4300/);
    expect(tokens).toMatch(/--iea-selo-texto:\s*#ffffff/);
  });

  it("o azul institucional é o do IEA, não o herdado da demo irmã", () => {
    const css = readFileSync("src/styles/tokens.css", "utf8");
    expect(css).toMatch(/--cor-institucional:/);
    expect(css).not.toMatch(/--cor-institucional:\s*#(1351b4|5aa6ff)\b/i); // os azuis da Defesa Civil
    expect(css).toMatch(/--cor-institucional:\s*#0c5da4/i); // amostrado do símbolo do IEA
  });

  it("preserva os pares verificados do selo (C-1) e do chip de vintage", () => {
    const css = readFileSync("src/styles/tokens.css", "utf8");
    expect(css).toMatch(/--iea-selo-fundo:\s*#7a4300/);
    expect(css).toMatch(/--iea-selo-texto:\s*#ffffff/);
    expect(css).toMatch(/--iea-chip-texto:\s*#1a237e/);
  });

  it("as animações são contidas e respeitam prefers-reduced-motion (§6.4, C-9)", () => {
    const css = readFileSync("src/styles/glass.css", "utf8");
    // entrada de painel, transição de filtro e pulso na seleção — nada que distraia do dado
    const ds = duracoesDeAnimacao(css);
    expect(ds.length).toBeGreaterThanOrEqual(4);
    for (const d of ds) expect(d).toBeLessThanOrEqual(300);
    const i = css.search(/@media\s*\(prefers-reduced-motion:\s*reduce\)/);
    expect(i).toBeGreaterThanOrEqual(0);
    const ini = css.indexOf("{", i);
    let nivel = 0;
    let fim = ini;
    for (; fim < css.length; fim++) {
      if (css[fim] === "{") nivel++;
      else if (css[fim] === "}" && --nivel === 0) break;
    }
    const bloco = css.slice(ini, fim + 1);
    for (const c of [".entrada-painel", ".transicao-filtro", ".pulsando"]) expect(bloco).toContain(c);
    expect(bloco).toMatch(/animation:\s*none/);
  });
});

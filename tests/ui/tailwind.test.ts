import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import config from "../../tailwind.config";

// C-16: o tema do Tailwind deriva de tokens.css. Os testes leem o OBJETO de configuração (não o texto do arquivo),
// então um hex literal falha por ser valor, esteja onde estiver — e não por uma regex acertar ou errar o trecho.
const tokens = readFileSync("src/styles/tokens.css", "utf8");
const app = readFileSync("src/styles/app.css", "utf8");
const tema = config.theme as Record<string, unknown>;

const folhas = (v: unknown, caminho: string): Array<[string, string]> =>
  typeof v === "string"
    ? [[caminho, v]]
    : Array.isArray(v)
      ? v.flatMap((x, i) => folhas(x, `${caminho}[${i}]`))
      : v && typeof v === "object"
        ? Object.entries(v).flatMap(([k, x]) => folhas(x, `${caminho}.${k}`))
        : [];

// Únicos literais admitidos, cada um amarrado ao caminho onde é legítimo: um "0" ou "9999px" em outra chave reprova.
const LITERAIS_OK: Record<string, string[]> = {
  "theme.colors.transparent": ["transparent"],
  "theme.colors.current": ["currentColor"],
  "theme.spacing.0": ["0"],
  "theme.borderRadius.none": ["0"],
  "theme.borderRadius.full": ["9999px"],
  "theme.fontSize.heroi[1].fontWeight": ["700"],
};
const todas = folhas(tema, "theme");
const tokensDefinidos = new Set([...tokens.matchAll(/^\s*(--[a-z0-9-]+):/gm)].map((m) => m[1]!));

describe("tema do Tailwind sobre os tokens (C-16)", () => {
  it("o teste enxerga o tema (guarda contra conjunto vazio)", () => {
    expect(todas.length).toBeGreaterThan(40);
  });

  it("todo valor do tema é var(--token) ou um literal sem valor de design: nenhuma cor própria", () => {
    for (const [onde, v] of todas) {
      if (LITERAIS_OK[onde]?.includes(v)) continue;
      // lineHeight e afins também entram aqui: tudo o que não é palavra-chave tem de ser var(--*)
      expect(v, `${onde} = ${v}`).toMatch(/^var\(--[a-z0-9-]+\)$/);
    }
    const cores = todas.filter(([, v]) => /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(|oklch\(|oklab\(/i.test(v));
    expect(cores, "cor literal no tema").toEqual([]);
  });

  it("todo var(--token) do tema existe em tokens.css (um erro de digitação não vira cor transparente em silêncio)", () => {
    const usados = todas.map(([, v]) => /^var\((--[a-z0-9-]+)\)$/.exec(v)?.[1]).filter((x): x is string => !!x);
    expect(usados.length).toBeGreaterThan(30);
    for (const t of usados) expect(tokensDefinidos.has(t), `${t} não está em tokens.css`).toBe(true);
  });

  it("cores, espaçamentos e vidro aparecem no tema (C-16)", () => {
    const cores = JSON.stringify(tema["colors"]);
    expect(cores).toMatch(/var\(--cor-/);
    expect(cores).toMatch(/var\(--vidro-/);
    expect(JSON.stringify(tema["spacing"])).toMatch(/var\(--espaco-/);
  });

  it("o z-index do tema mapeia TODA a escala --z-* de tokens.css, e só ela", () => {
    const daEscala = [...tokens.matchAll(/^\s*(--z-[a-z-]+):\s*\d+/gm)].map((m) => m[1]!).sort();
    const doTema = Object.values(tema["zIndex"] as Record<string, string>)
      .map((v) => /^var\((--z-[a-z-]+)\)$/.exec(v)?.[1])
      .sort();
    expect(daEscala.length).toBeGreaterThanOrEqual(9);
    expect(doTema).toEqual(daEscala);
  });

  it("cada literal admitido existe, no caminho certo (a lista não apodrece)", () => {
    const caminhos = new Map(todas);
    for (const [onde, vs] of Object.entries(LITERAIS_OK)) expect(vs, onde).toContain(caminhos.get(onde));
  });

  it("a paleta e as escalas padrão do Tailwind não vazam: o tema substitui, não estende", () => {
    expect(tema["extend"]).toBeUndefined();
    for (const k of ["colors", "spacing", "zIndex", "fontSize"]) expect(tema[k], k).toBeDefined();
  });
});

describe("escala tipográfica (§6.5)", () => {
  const degraus = Object.keys(tema["fontSize"] as object);

  it("tem exatamente quatro degraus: rótulo, corpo, destaque, número-herói", () => {
    expect(degraus).toEqual(["rotulo", "corpo", "destaque", "heroi"]);
  });

  it("os quatro degraus crescem, em px, nos tokens", () => {
    const px = degraus.map((d) => Number(new RegExp(`--texto-${d}:\\s*(\\d+)px`).exec(tokens)?.[1]));
    expect(px.every((n) => n > 0)).toBe(true);
    expect([...px].sort((a, b) => a - b)).toEqual(px);
    expect(new Set(px).size).toBe(4);
  });

  it("uma família só, sem serifa, vinda de --fonte", () => {
    expect((tema["fontFamily"] as Record<string, string>)["sans"]).toBe("var(--fonte)");
    expect(/--fonte:[^;]*sans-serif/.test(tokens)).toBe(true);
    expect(/--fonte:[^;]*\bserif\b(?!-)/.test(tokens.replace(/sans-serif/g, ""))).toBe(false);
  });

  it("números tabulares aplicados de fato (regra no CSS, não só menção)", () => {
    const regra = /(?:^|\n)([^{}\n]+)\{[^}]*font-variant-numeric:\s*tabular-nums/.exec(app.replace(/\/\*[\s\S]*?\*\//g, ""));
    expect(regra, "nenhuma regra de tabular-nums em app.css").not.toBeNull();
    expect(app).toMatch(/table,\s*\.num\s*\{[^}]*tabular-nums/);
  });
});

describe("barras de rolagem (§6.6)", () => {
  it("têm estilo próprio para WebKit e Firefox, com cores vindas de tokens", () => {
    expect(app).toMatch(/::-webkit-scrollbar-thumb/);
    expect(app).toMatch(/scrollbar-color:\s*var\(--rolagem-polegar\)/);
    expect(app).toMatch(/scrollbar-width:\s*thin/);
    expect(tokens).toMatch(/--rolagem-polegar:/);
    expect(tokens).toMatch(/--rolagem-polegar-hover:/);
  });

  it("a regra é universal: cobre todo overflow sem depender de lista de seletores", () => {
    expect(app).toMatch(/(?:^|\n)\*\s*\{[^}]*scrollbar-color/);
    expect(app).toMatch(/\*::-webkit-scrollbar\s*\{/);
    // o bloco webkit só vale onde scrollbar-color não existe: a promessa do comentário é a que o CSS cumpre
    expect(app).toMatch(/@supports not \(scrollbar-color: auto\)\s*\{\s*\*::-webkit-scrollbar/);
  });
});

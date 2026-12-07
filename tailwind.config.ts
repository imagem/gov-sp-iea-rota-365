import type { Config } from "tailwindcss";

/**
 * O tema do Tailwind DERIVA de src/styles/tokens.css (C-16): aqui só há referências `var(--...)`, nenhum valor próprio.
 * Cor, espaçamento, vidro, z-index e os degraus de texto têm uma única fonte de verdade — os tokens, onde o contraste
 * está medido nos dois temas. Se faltar um valor, o lugar de criá-lo é tokens.css, não este arquivo.
 *
 * `theme` (e não `theme.extend`) substitui a paleta e as escalas padrão do Tailwind, o que cobre cores, espaçamento e
 * os degraus de texto. NÃO cobre z-index numérico: em v4 o utilitário de valor solto existe independentemente do tema.
 * Quem guarda a escala nomeada é tests/ui/zindex.test.ts, que varre src/ atrás desse uso.
 * As fontes lidas pelo Tailwind são definidas em src/styles/tailwind.css (v4 ignora `content` aqui).
 */
export default {
  theme: {
    colors: {
      transparent: "transparent",
      current: "currentColor",
      fundo: "var(--cor-fundo)",
      "fundo-alt": "var(--cor-fundo-alt)",
      texto: "var(--cor-texto)",
      "texto-fraco": "var(--cor-texto-fraco)",
      borda: "var(--cor-borda)",
      acento: "var(--cor-acento)",
      ok: "var(--cor-ok)",
      atencao: "var(--cor-atencao)",
      alta: "var(--cor-alta)",
      critica: "var(--cor-critica)",
      institucional: "var(--cor-institucional)",
      "institucional-fraca": "var(--cor-institucional-fraca)",
      vidro: "var(--vidro-fundo-1)",
      "vidro-2": "var(--vidro-fundo-2)",
      "vidro-forte": "var(--vidro-forte-fundo-1)",
      "vidro-forte-2": "var(--vidro-forte-fundo-2)",
      "vidro-realce": "var(--vidro-realce)",
      "vidro-fallback": "var(--vidro-fallback)",
      "superficie-fraca": "var(--superficie-fraca)",
      "superficie-media": "var(--superficie-media)",
      "superficie-forte": "var(--superficie-forte)",
      "superficie-opaca": "var(--superficie-opaca)",
      "superficie-opaca-hover": "var(--superficie-opaca-hover)",
      selo: "var(--iea-selo-fundo)",
      "selo-texto": "var(--iea-selo-texto)",
    },
    spacing: {
      0: "0",
      1: "var(--espaco-1)",
      2: "var(--espaco-2)",
      3: "var(--espaco-3)",
      4: "var(--espaco-4)",
      5: "var(--espaco-5)",
    },
    borderRadius: { none: "0", DEFAULT: "var(--raio)", full: "9999px" },
    zIndex: {
      lateral: "var(--z-lateral)",
      "mapa-controles": "var(--z-mapa-controles)",
      "mapa-cartao": "var(--z-mapa-cartao)",
      "mapa-popover": "var(--z-mapa-popover)",
      janelas: "var(--z-janelas)",
      barra: "var(--z-barra)",
      "popover-barra": "var(--z-popover-barra)",
      modal: "var(--z-modal)",
      dica: "var(--z-dica)",
    },
    fontFamily: {
      sans: "var(--fonte)",
      mono: "var(--fonte-mono)",
    },
    // §6.5: quatro degraus, nem um a mais. Tamanho e entrelinha vêm de tokens.css.
    fontSize: {
      rotulo: ["var(--texto-rotulo)", { lineHeight: "var(--texto-rotulo-linha)" }],
      corpo: ["var(--texto-corpo)", { lineHeight: "var(--texto-corpo-linha)" }],
      destaque: ["var(--texto-destaque)", { lineHeight: "var(--texto-destaque-linha)" }],
      heroi: ["var(--texto-heroi)", { lineHeight: "var(--texto-heroi-linha)", fontWeight: "700" }],
    },
  },
} satisfies Config;

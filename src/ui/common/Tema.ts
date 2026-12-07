import type { Tema } from "../../state/store";

export type TemaEfetivo = "claro" | "escuro";

/** Resolve "sistema" por prefers-color-scheme; tema explícito ignora a preferência. */
export function temaEfetivo(t: Tema): TemaEfetivo {
  if (t === "claro" || t === "escuro") return t;
  const claro = typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: light)").matches;
  return claro ? "claro" : "escuro";
}

/** Escreve o tema efetivo em `data-tema` da raiz; os tokens de tokens.css respondem a esse atributo. */
export function aplicarTema(t: Tema, raiz: HTMLElement = document.documentElement): void {
  raiz.setAttribute("data-tema", temaEfetivo(t));
}

const ouvintes = new Set<(t: TemaEfetivo) => void>();

/** Registra quem precisa seguir o tema efetivo (o basemap). Devolve a função que cancela. */
export function aoSincronizarTema(fn: (t: TemaEfetivo) => void): () => void {
  ouvintes.add(fn);
  return () => {
    ouvintes.delete(fn);
  };
}

/** Chamado por `sincronizarTema`, o ponto único: avisa os ouvintes do tema efetivo já resolvido. */
export function notificarTema(t: TemaEfetivo): void {
  for (const fn of [...ouvintes]) fn(t);
}

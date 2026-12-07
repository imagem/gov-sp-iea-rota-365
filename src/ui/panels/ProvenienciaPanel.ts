// Ficha de proveniência (FR-110): acessível de qualquer tela, pelo rodapé e pela barra de ações. Este módulo
// guarda o estado de entrada (cenário, camadas, altimetria), monta o DOM a partir de `montarFicha` (conteúdo puro)
// e o mostra no painel direito do shell. Tabelas nativas: navegáveis por teclado e por leitor de tela (C-9).

import { SEED_PADRAO } from "../../config/app.config";
import { BUILD_COM_DIGEST } from "../../data/repository";
import { aoMudarAltimetria, estadoAltimetria } from "../../map/layers/altimetriaLayer";
import { INTRODUCAO, montarFicha, type EntradaProveniencia, type Vintage } from "./provenienciaFicha";
import { TAG_VINTAGE_CHIP, definirVintageChip } from "../common/VintageChip";

export const TITULO_PROVENIENCIA = "Proveniência dos dados";
const COLUNA_PRODUCAO = "O que faria isso em produção";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, texto?: string, classe?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (texto !== undefined) e.textContent = texto;
  if (classe !== undefined) e.className = classe;
  return e;
};

function tabela(legenda: string, colunas: string[], linhas: (HTMLElement | string)[][]): HTMLElement {
  const rolagem = el("div", undefined, "iea-tabela-rolagem");
  // Região rolável precisa de foco para ser alcançada por teclado.
  rolagem.tabIndex = 0;
  rolagem.setAttribute("role", "region");
  rolagem.setAttribute("aria-label", legenda);
  const t = el("table", undefined, "iea-tabela");
  t.append(el("caption", legenda));
  const cab = el("tr");
  for (const c of colunas) {
    const th = el("th", c);
    th.scope = "col";
    cab.append(th);
  }
  const cabeca = el("thead");
  cabeca.append(cab);
  t.append(cabeca);
  const corpo = el("tbody");
  for (const l of linhas) {
    const tr = el("tr");
    l.forEach((celula, i) => {
      const c = i === 0 ? el("th") : el("td");
      if (c instanceof HTMLTableCellElement && i === 0) c.scope = "row";
      c.append(celula);
      tr.append(c);
    });
    corpo.append(tr);
  }
  t.append(corpo);
  rolagem.append(t);
  return rolagem;
}

const celulaVintage = (v: Vintage): HTMLElement | string => (v.tipo === "lupa" ? document.createElement(TAG_VINTAGE_CHIP) : v.texto);

/** Monta o DOM da ficha para a entrada dada. */
export function renderizarFicha(e: EntradaProveniencia): HTMLElement {
  definirVintageChip();
  const f = montarFicha(e);
  const raiz = el("div", undefined, "iea-ficha");
  raiz.append(el("p", INTRODUCAO));

  raiz.append(
    tabela(
      "Proveniência por camada",
      ["Camada", "Origem", "Geometria", "Vintage", COLUNA_PRODUCAO],
      f.camadas.map((c) => {
        const origem = el("div");
        origem.append(el("span", c.origem));
        if (c.aviso !== undefined) origem.append(el("p", `Aviso: ${c.aviso}`, "iea-aviso"));
        return [c.nome, origem, c.geometria, celulaVintage(c.vintage), c.producao];
      }),
    ),
    tabela(
      "O que faria cada análise em produção",
      ["Análise", "Nesta demonstração", COLUNA_PRODUCAO],
      f.analises.map((a) => [a.analise, a.nestaDemo, a.producao]),
    ),
  );

  for (const s of f.secoes) {
    const sec = el("section", undefined, "iea-ficha-secao");
    sec.setAttribute("aria-labelledby", `iea-ficha-${s.id}`);
    const h = el("h3", s.titulo);
    h.id = `iea-ficha-${s.id}`;
    const ul = el("ul");
    for (const item of s.itens) ul.append(el("li", item));
    sec.append(h, ul);
    raiz.append(sec);
  }
  return raiz;
}

let entrada: EntradaProveniencia = {
  seed: SEED_PADRAO,
  buildComDigest: BUILD_COM_DIGEST,
  altimetria: estadoAltimetria(),
  camadas: {},
  hoje: new Date(),
};

interface Alvo {
  conteudo: HTMLElement;
  expandir: () => void;
  /** O painel está expandido? Só então vale repintar: fechado, ninguém vê e o boot não paga 4-5 repinturas. */
  aberto: () => boolean;
}
let alvo: Alvo | undefined;
let ultimaChave = "";

const chaveDe = (e: EntradaProveniencia): string => JSON.stringify({ ...e, hoje: e.hoje.getUTCFullYear() });

/**
 * Repinta preservando o lugar de quem lê: sem mudança de conteúdo não toca o DOM; com mudança, devolve o foco ao
 * elemento focável de mesmo índice e a rolagem horizontal das tabelas.
 */
function pintar(forcar = false): void {
  if (alvo === undefined || !alvo.aberto()) return;
  const e = { ...entrada, hoje: new Date() };
  const chave = chaveDe(e);
  if (!forcar && chave === ultimaChave && alvo.conteudo.childElementCount > 0) return;
  ultimaChave = chave;
  const focaveis = [...alvo.conteudo.querySelectorAll("[tabindex]")];
  const indiceFoco = focaveis.findIndex((f) => f === document.activeElement);
  const rolagens = [...alvo.conteudo.querySelectorAll(".iea-tabela-rolagem")].map((r) => r.scrollLeft);
  alvo.conteudo.replaceChildren(renderizarFicha(e));
  alvo.conteudo.querySelectorAll(".iea-tabela-rolagem").forEach((r, i) => {
    r.scrollLeft = rolagens[i] ?? 0;
  });
  if (indiceFoco >= 0) (alvo.conteudo.querySelectorAll("[tabindex]")[indiceFoco] as HTMLElement | undefined)?.focus();
}

/** Atualiza o que a ficha sabe; se ela já está ligada a um painel, repinta. Chamada pelo boot a cada etapa. */
export function atualizarProveniencia(parcial: Partial<Omit<EntradaProveniencia, "hoje">>): void {
  entrada = { ...entrada, ...parcial };
  pintar();
}

aoMudarAltimetria((altimetria) => atualizarProveniencia({ altimetria }));

/** Liga a ficha ao painel do shell (chamado por `montarShell`). */
export function vincularProveniencia(a: Alvo): void {
  alvo = a;
  ultimaChave = "";
  pintar();
}

/** Abre a ficha no painel direito. Sem painel vinculado (shell não montado) não faz nada. */
export function abrirProveniencia(): void {
  if (alvo === undefined) return;
  alvo.expandir();
  pintar(true);
}

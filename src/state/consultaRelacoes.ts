// O caminho da consulta na página Relações (D-061): cada clique num nó vira um passo, a trilha volta a qualquer passo, e
// a URL guarda o caminho (`?rel=REG,CAD-leite,COR-00012`) para um link reabrir o mesmo estado. Puro: quem escreve na
// store e na barra de endereço é a página.
//
// Tudo o que vem da URL passa por `ID_VALIDO` antes de virar consulta: um link forjado não põe aspas num `where`.

import { ID_VALIDO } from "../config/relacoes";
import type { ClassePorte } from "../domain/types";

export type FaixaCurta = "ate-30" | "30-60" | "mais-60";

/** A célula da matriz porte × tempo que filtra a vizinhança das propriedades. */
export interface FiltroDaMatriz {
  porte: ClassePorte;
  faixa: FaixaCurta;
}

export const ID_INICIAL = "REG";
export const MAX_PASSOS = 20;
const PORTES: readonly ClassePorte[] = ["Grande", "Média", "Pequena"];
const FAIXAS: readonly FaixaCurta[] = ["ate-30", "30-60", "mais-60"];

/** Mantém a Regional no começo e os passos mais recentes, até `MAX_PASSOS`. */
function limitar(pilha: string[]): string[] {
  const corpo = pilha[0] === ID_INICIAL ? pilha.slice(1) : pilha;
  return [ID_INICIAL, ...corpo.slice(Math.max(0, corpo.length - (MAX_PASSOS - 1)))];
}

/** Um passo novo. Se o nó já está no caminho, o caminho volta até ele (clicar num ancestral é voltar). */
export function avancar(pilha: readonly string[], id: string): string[] {
  const i = pilha.indexOf(id);
  if (i >= 0) return limitar(pilha.slice(0, i + 1));
  return limitar([...pilha, id]);
}

export function voltar(pilha: readonly string[]): string[] {
  return pilha.length <= 1 ? [ID_INICIAL] : limitar(pilha.slice(0, -1));
}

export function voltarPara(pilha: readonly string[], indice: number): string[] {
  if (indice < 0 || pilha.length === 0) return [ID_INICIAL];
  return limitar(pilha.slice(0, indice + 1));
}

/** Os parâmetros da URL, sem o "?": `rel=REG,CAD-leite&relf=Grande:30-60`. */
export function consultaParaUrl(pilha: readonly string[], filtro: FiltroDaMatriz | null): string {
  const p = new URLSearchParams();
  p.set("rel", pilha.join(","));
  if (filtro !== null) p.set("relf", `${filtro.porte}:${filtro.faixa}`);
  // URLSearchParams escapa "," e ":"; o link fica legível sem isso, e nenhum dos dois é ambíguo aqui.
  return p.toString().replace(/%2C/gi, ",").replace(/%3A/gi, ":");
}

/** `null` quando a URL não traz `rel`. Ids inválidos saem; a Regional entra se faltar; corta em `MAX_PASSOS`. */
export function consultaDaUrl(search: string): { pilha: string[]; filtro: FiltroDaMatriz | null } | null {
  const p = new URLSearchParams(search);
  const rel = p.get("rel");
  if (rel === null) return null;
  const ids = rel.split(",").filter((id) => ID_VALIDO.test(id));
  const pilha = limitar(ids[0] === ID_INICIAL ? ids : [ID_INICIAL, ...ids]);
  return { pilha, filtro: filtroDeTexto(p.get("relf")) };
}

function filtroDeTexto(t: string | null): FiltroDaMatriz | null {
  if (t === null) return null;
  const [porte, faixa] = t.split(":");
  if (!PORTES.includes(porte as ClassePorte) || !FAIXAS.includes(faixa as FaixaCurta)) return null;
  return { porte: porte as ClassePorte, faixa: faixa as FaixaCurta };
}

/** A mesma faixa a partir da chave que o nó traz (`NoRelacao.faixaTempo`: "0-15", "15-30", "30-60", "60-mais", "inalcancavel"). */
export function faixaCurtaDaChave(chave: string | null): FaixaCurta {
  if (chave === "0-15" || chave === "15-30") return "ate-30";
  if (chave === "30-60") return "30-60";
  return "mais-60";
}

/** Faixa da matriz: até 30 min, 30 a 60, mais de 60 (o inalcançável conta como "mais de 60"). */
export function faixaCurta(tempoSedeMin: number | null): FaixaCurta {
  if (tempoSedeMin === null || !Number.isFinite(tempoSedeMin) || tempoSedeMin >= 60) return "mais-60";
  return tempoSedeMin < 30 ? "ate-30" : "30-60";
}

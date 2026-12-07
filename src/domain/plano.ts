// Resumo do plano de perenização (FR-038) e CSV (FR-039). Camada pura.
//
// A ARMADILHA: uma propriedade costuma depender de mais de um trecho (cada trecho do caminho até a sede a
// "atende"). Somar `nUpas` ou `producaoValorRS` por segmento contaria a mesma propriedade uma vez por trecho
// do plano e inflaria o benefício que o gestor vai defender. Aqui as propriedades são a UNIÃO dos ids em
// `upasAtendidas`, e o valor é somado sobre essa união. O quilômetro, ao contrário, soma: trechos distintos
// são estrada distinta (mas o mesmo trecho listado duas vezes conta uma vez).

import type { SegmentoComScore, Upa } from "./types";
import { VINTAGE_LUPA } from "./vintage";

export interface ResumoPlano {
  /** Extensão total dos trechos do plano. */
  km: number;
  /** Propriedades distintas atendidas por algum trecho do plano. */
  nUpas: number;
  /**
   * Valor anual, em R$, da produção das propriedades distintas atendidas (R-VALOR). Não é tonelagem: tonelada de
   * cana e de boi não se somam. Base LUPA (C-2): quem exibe o valor exibe o chip de vintage.
   */
  producaoValorRS: number;
}

export function resumoDoPlano(segs: readonly SegmentoComScore[], upas: readonly Upa[]): ResumoPlano {
  const vistos = new Set<string>();
  const propriedades = new Set<string>();
  let km = 0;
  for (const s of segs) {
    if (vistos.has(s.id)) continue;
    vistos.add(s.id);
    km += s.extensaoKm;
    for (const id of s.upasAtendidas) propriedades.add(id);
  }
  let producaoValorRS = 0;
  if (propriedades.size > 0) for (const u of upas) if (propriedades.has(u.id)) producaoValorRS += u.valorProducaoRS;
  return { km, nUpas: propriedades.size, producaoValorRS };
}

const SEPARADOR = ";";
const QUEBRA = "\r\n";

function celula(v: unknown): string {
  if (v === undefined || v === null) return "";
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "";
  let t = String(v);
  // Célula de texto que começa como fórmula seria executada pela planilha: o apóstrofo a mantém texto.
  if (typeof v === "string" && /^[=+\-@\t\r]/.test(t)) t = `'${t}`;
  return /[;"\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
}

/**
 * CSV com `;` (o separador que o Excel em pt-BR abre em colunas), CRLF entre linhas e RFC 4180 nas aspas.
 * As colunas são as chaves da primeira linha, na ordem em que aparecem; chaves só de linhas posteriores entram no fim.
 */
export function paraCsv(linhas: readonly object[]): string {
  if (linhas.length === 0) return "";
  const colunas: string[] = [];
  for (const l of linhas) for (const k of Object.keys(l)) if (!colunas.includes(k)) colunas.push(k);
  const corpo = linhas.map((l) => colunas.map((c) => celula((l as Record<string, unknown>)[c])).join(SEPARADOR));
  return [colunas.map(celula).join(SEPARADOR), ...corpo].join(QUEBRA);
}

const num = (n: number, casas: number): string => n.toLocaleString("pt-BR", { useGrouping: false, minimumFractionDigits: casas, maximumFractionDigits: casas });

/**
 * Linhas do CSV do plano: uma por trecho e, no fim, o total. O total NÃO é a soma da coluna: propriedades e valor
 * saem da união (sem dupla contagem), e o rótulo da linha diz isso. Números em pt-BR (vírgula decimal, sem
 * separador de milhar), que o Excel em português lê como número. A base do LUPA acompanha cada linha (C-2).
 */
export function linhasDoPlano(segs: readonly SegmentoComScore[], upas: readonly Upa[]): Record<string, string>[] {
  const unicos: SegmentoComScore[] = [];
  const vistos = new Set<string>();
  for (const s of segs) {
    if (vistos.has(s.id)) continue;
    vistos.add(s.id);
    unicos.push(s);
  }
  const linhas: Record<string, string>[] = unicos.map((s, i) => ({
    "Posição no plano": String(i + 1),
    Trecho: s.id,
    "Município(s)": s.municipios.join(", "),
    Classe: s.classe,
    Score: String(s.score),
    Superfície: s.classeSuperficie,
    "Extensão (km)": num(s.extensaoKm, 2),
    "Propriedades atendidas": String(s.nUpas),
    "Valor da produção atendida (R$/ano)": num(s.producaoValorRS, 2),
    "Base da produção": VINTAGE_LUPA,
  }));
  const r = resumoDoPlano(unicos, upas);
  linhas.push({
    "Posição no plano": "",
    Trecho: "TOTAL DO PLANO (propriedades e valor sem dupla contagem)",
    "Município(s)": "",
    Classe: "",
    Score: "",
    Superfície: "",
    "Extensão (km)": num(r.km, 2),
    "Propriedades atendidas": String(r.nUpas),
    "Valor da produção atendida (R$/ano)": num(r.producaoValorRS, 2),
    "Base da produção": VINTAGE_LUPA,
  });
  return linhas;
}

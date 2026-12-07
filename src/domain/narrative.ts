// Frase-síntese da ficha da rota (FR-034): determinística, em pt-BR, sem `undefined`/`NaN` mesmo com dado ausente.
// O valor escoado é dito em reais: somar toneladas de cadeias diferentes seria erro de categoria (ver `producaoValorRS`).

import { reais } from "../config/fatores";
import type { Percurso } from "./rota";
import type { SegmentoComScore } from "./types";

/** Trecho sobre dependência exclusiva; `null` quando a fração não é um número (nada a afirmar). */
function trechoAlternativa(n: number, frac: number): string | null {
  if (!Number.isFinite(frac)) return null;
  const k = Math.min(n, Math.max(0, Math.round(frac * n)));
  if (n === 1) return k === 1 ? "ela não tem rota alternativa" : "ela tem rota alternativa";
  if (k === 0) return "todas têm rota alternativa";
  if (k === n) return "nenhuma tem rota alternativa";
  return `${k.toLocaleString("pt-BR")} delas não ${k === 1 ? "tem" : "têm"} rota alternativa`;
}

/**
 * Resume a via em uma frase. Recebe o segmento que representa a via física: para uma cópia paralela, o chamador
 * passa o principal (os fatores da cópia são zero).
 */
export function fraseSintese(seg: SegmentoComScore): string {
  const prefixo = `Prioridade ${seg.classe}:`;
  // Dado ausente não vira "nenhuma UPA": a ficha mostraria "—" na tabela e a frase afirmaria um zero.
  if (!Number.isFinite(seg.nUpas)) return `${prefixo} número de UPAs atendidas indisponível para este trecho.`;
  const n = Math.max(0, Math.round(seg.nUpas));
  if (n === 0) return `${prefixo} nenhuma UPA depende deste trecho.`;
  const sujeito = n === 1 ? "1 UPA depende" : `${n.toLocaleString("pt-BR")} UPAs dependem`;
  const escoando = Number.isFinite(seg.producaoValorRS) ? `, escoando ${reais(seg.producaoValorRS)}/ano` : "";
  const alternativa = trechoAlternativa(n, seg.fracSemAlternativa);
  return `${prefixo} ${sujeito} deste trecho${escoando}${alternativa === null ? "" : `; ${alternativa}`}.`;
}

// --- Rota A→B (Bloco W, W-007) -----------------------------------------------------------------
// As frases comparativas da página `rota`. Mesma lei da frase-síntese acima: pt-BR, determinísticas,
// e NUNCA um `undefined` ou um `NaN` na tela, mesmo com percurso vazio ou tempo não-finito. Elas vivem
// aqui, e não no painel, porque é aqui que o teste de template as alcança sem montar DOM.

const nMin = (v: number): string => (Number.isFinite(v) ? Math.round(v).toLocaleString("pt-BR") : "—");
const nKm = (v: number): string => (Number.isFinite(v) ? v.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) : "—");

/** Uma linha com o que o percurso custa e o que ele atravessa. */
export function fraseDoPercurso(p: Pick<Percurso, "tempoMin" | "extensaoKm" | "nCriticos" | "kmNaoPavimentada">): string {
  const partes = [`${nMin(p.tempoMin)} min`, `${nKm(p.extensaoKm)} km`];
  partes.push(p.nCriticos === 1 ? "1 trecho em prioridade Crítica ou Alta" : `${nMin(p.nCriticos)} trechos em prioridade Crítica ou Alta`);
  if (Number.isFinite(p.kmNaoPavimentada) && p.kmNaoPavimentada > 0) partes.push(`${nKm(p.kmNaoPavimentada)} km sem pavimento`);
  return `${partes.join(" · ")}.`;
}

/**
 * O COMPROMISSO (W-006/D-040), dito em uma frase: quanto custa desviar do trecho que manda no percurso.
 * O sistema enuncia o preço; quem decide é o operador. A frase nunca recomenda — ela informa e para.
 */
export function fraseDoCompromisso(
  principal: Pick<Percurso, "tempoMin" | "nCriticos">,
  sugerida: Pick<Percurso, "rotulo" | "tempoMin" | "nCriticos"> | null,
  gargalo: { id: string; classe: string } | null,
): string {
  if (gargalo === null) return "Sem percurso traçado: não há compromisso a enunciar.";
  const alvo = `o trecho ${gargalo.id} (prioridade ${gargalo.classe})`;
  if (sugerida === null) {
    return `Nenhuma das alternativas testadas evita ${alvo}. Todo caminho entre estes extremos passa por ele — e é isso que o torna um gargalo.`;
  }
  const delta = sugerida.tempoMin - principal.tempoMin;
  const pct = principal.tempoMin > 0 ? (delta / principal.tempoMin) * 100 : 0;
  const medida = custoDeTempoBR(delta);
  const custo =
    medida === "sem custo de tempo mensurável" || medida === "—"
      ? "sem custo de tempo mensurável"
      : delta > 0
        ? `custa ${medida} a mais${Math.abs(delta) >= 1 ? ` (${nMin(pct)}%)` : ""}`
        : `economiza ${medida}`;
  const menos = principal.nCriticos - sugerida.nCriticos;
  const trechos =
    menos > 0
      ? `, e tira ${nMin(menos)} ${menos === 1 ? "trecho" : "trechos"} de prioridade alta do caminho`
      : menos < 0
        ? `, mas acrescenta ${nMin(-menos)} ${menos === -1 ? "trecho" : "trechos"} de prioridade alta`
        : ", sem mudar quantos trechos de prioridade alta o caminho atravessa";
  return `Desviar de ${alvo} pela ${sugerida.rotulo} ${custo}${trechos}.`;
}

/** O critério da sugestão, dito por extenso. Nunca fica implícito: D-040 exige o critério VISÍVEL. */
export const CRITERIO_DA_SUGESTAO =
  "Sugerida: entre as alternativas testadas, a mais rápida que não passa pelo trecho mais crítico do percurso principal. O sistema não escolhe por você.";

/** Como as alternativas foram obtidas. Vai à tela porque é heurística, não um ótimo. */
export function fraseDaBusca(candidatosTestados: number, nAlternativas: number): string {
  if (candidatosTestados === 0) return "Nenhum trecho testado: não há percurso entre os extremos escolhidos.";
  const testados = `${nMin(candidatosTestados)} ${candidatosTestados === 1 ? "trecho" : "trechos"}`;
  if (nAlternativas === 0) return `Testados os ${testados} mais críticos do percurso: nenhum deles tem desvio, o caminho é único.`;
  const achadas = nAlternativas === 1 ? "1 alternativa distinta" : `${nMin(nAlternativas)} alternativas distintas`;
  return `Testados os ${testados} mais críticos do percurso, um de cada vez; ${achadas}. É busca por exclusão de trecho, não otimização.`;
}

/**
 * O ACRÉSCIMO DE TEMPO, na unidade que ele merece. Medido na tela e corrigido por isso: na malha real,
 * desviar de um trecho crítico custa SEGUNDOS, não minutos — as três alternativas de Adolfo até a sede
 * de São José do Rio Preto custavam frações de minuto sobre um percurso de 91 min. Arredondado para
 * minutos, tudo virava "mesmo tempo" e o eixo do gráfico imprimia "0,0" quatro vezes, enquanto os
 * pontos ficavam visivelmente espalhados. Dizer "mesmo tempo" e desenhar diferença é mentir numa das
 * duas pontas.
 *
 * Abaixo de um segundo a diferença é ruído de ponto flutuante e a frase diz isso; até um minuto, fala
 * em segundos; acima, em minutos.
 */
export function custoDeTempoBR(deltaMin: number): string {
  if (!Number.isFinite(deltaMin)) return "—";
  const abs = Math.abs(deltaMin);
  if (abs < 1 / 60) return "sem custo de tempo mensurável";
  if (abs < 1) {
    const s = Math.round(abs * 60);
    return `${s.toLocaleString("pt-BR")} ${s === 1 ? "segundo" : "segundos"}`;
  }
  return `${abs.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} min`;
}

import type { Ponto } from "../domain/types";

export interface Envelope {
  xmin: number;
  ymin: number;
  xmax: number;
  ymax: number;
}

/**
 * Alarga o envelope para o OESTE, de modo que o conteúdo original fique na parte DIREITA da vista, livre do
 * painel lateral que cobre a esquerda do mapa.
 *
 * O PROBLEMA. O painel de análise flutua sobre ~1/3 da largura do mapa, mas `goTo` centra o alvo na vista
 * INTEIRA: uma obra enquadrada assim aparece com metade escondida atrás do painel em que a pessoa acabou de
 * clicar. A correção é pedir à vista um alvo mais largo no lado do painel — o centro dele cai no meio da área
 * livre, e o conteúdo com ele.
 *
 * `fracao` é a parte da largura da vista coberta pelo painel (0 = nenhuma). O conteúdo passa a ocupar os
 * `1 − fracao` restantes, então o lado oeste cresce `fracao / (1 − fracao)` da largura original. Limitada a
 * 0,85: acima disso o envelope explodiria, e um painel que cobre quase tudo não tem "área livre" a respeitar.
 * Sem efeito em latitude: o painel não cobre nem topo nem base.
 */
export function reservarAEsquerda(e: Envelope, fracao: number): Envelope {
  return reservarCobertura(e, { esquerda: fracao });
}

/** Quanto da vista cada peça cobre, em fração da largura (esquerda, direita) ou da altura (baixo). */
export interface Cobertura {
  esquerda?: number;
  direita?: number;
  baixo?: number;
}

const TETO_DA_COBERTURA = 0.85;
const fracaoValida = (f: number | undefined): number => (f !== undefined && Number.isFinite(f) && f > 0 ? f : 0);

/**
 * A mesma conta de `reservarAEsquerda`, para o layout em três zonas: o painel cobre a esquerda, os resultados a
 * direita e a tabela a base. O conteúdo passa a ocupar a faixa livre do meio. Na horizontal, os dois lados dividem
 * o mesmo teto de 0,85: se somarem mais, encolhem juntos, na proporção de cada um.
 */
export function reservarCobertura(e: Envelope, c: Cobertura): Envelope {
  let esq = fracaoValida(c.esquerda);
  let dir = fracaoValida(c.direita);
  if (esq + dir > TETO_DA_COBERTURA) {
    const k = TETO_DA_COBERTURA / (esq + dir);
    esq *= k;
    dir *= k;
  }
  const baixo = Math.min(fracaoValida(c.baixo), TETO_DA_COBERTURA);
  const largura = (e.xmax - e.xmin) / (1 - esq - dir);
  const altura = (e.ymax - e.ymin) / (1 - baixo);
  return {
    xmin: esq === 0 ? e.xmin : e.xmin - largura * esq,
    xmax: dir === 0 ? e.xmax : e.xmax + largura * dir,
    ymin: baixo === 0 ? e.ymin : e.ymin - altura * baixo,
    ymax: e.ymax,
  };
}

/** Envelope dos pontos com `margem` (fração de cada dimensão) acrescida em cada lado. */
export function calcularEnvelope(pontos: readonly Ponto[], margem: number): Envelope {
  if (pontos.length === 0) throw new Error("calcularEnvelope: nenhum ponto informado");
  let xmin = Infinity;
  let ymin = Infinity;
  let xmax = -Infinity;
  let ymax = -Infinity;
  for (const [x, y] of pontos) {
    if (x < xmin) xmin = x;
    if (x > xmax) xmax = x;
    if (y < ymin) ymin = y;
    if (y > ymax) ymax = y;
  }
  const dx = (xmax - xmin) * margem;
  const dy = (ymax - ymin) * margem;
  return { xmin: xmin - dx, ymin: ymin - dy, xmax: xmax + dx, ymax: ymax + dy };
}

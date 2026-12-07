// Posicionamento do cartão da rota ao lado do trecho selecionado (§6.5). Função PURA de propósito: toda a lógica de
// borda mora aqui e se testa sem navegador.
//
// Duas exigências que se contradizem junto às bordas:
//   (1) o cartão não sai da área útil da viewport;
//   (2) o cartão não cobre o trecho que a pessoa acabou de clicar.
// Quando as duas cabem, o resultado cumpre ambas. Quando NÃO cabem (trecho enorme, viewport minúscula), a regra (1)
// vence: um cartão fora da tela é inutilizável (e esconderia o botão de fechar e a decomposição, C-4), ao passo que
// um cartão parcialmente sobre o trecho ainda é lido e fechado. Nesse caso escolhe-se a posição de MENOR sobreposição.

export interface RetanguloAlvo {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export type Lado = "esq" | "dir" | "cima" | "baixo";

/** Faixas da viewport que o cartão não deve ocupar (painel lateral aberto, piso mínimo reservado na base). */
export interface Reservas {
  esq?: number;
  dir?: number;
  cima?: number;
  baixo?: number;
}

/** Folga mínima entre o cartão e a borda da área útil. */
export const MARGEM_CARTAO_PX = 12;
/** Vão entre o cartão e o trecho. */
export const VAO_CARTAO_PX = 12;
/** Piso mínimo da base, historicamente dimensionado para o selo de dado simulado que ficava sobre o mapa (removido —
 * o selo mora só no rodapé agora); mantido como folga conservadora mínima na base do cartão. */
export const RESERVA_SELO_PX = 64;

/** Uma barra de cromo da tela (a trilha, a faixa, o rodapé, o painel de detalhe) e o lado da área que ela ocupa. */
export interface BarraDeCromo {
  lado: Lado;
  rect: RetanguloAlvo;
}

/**
 * Quanto cada barra de cromo come da área do cartão, medido em pixels de PROFUNDIDADE a partir da borda daquele lado.
 *
 * O lado é DECLARADO, não adivinhado: um painel que flutua no meio do mapa com 12 px de folga em três bordas (é o caso
 * do `.iea-lateral--dir`) não tem um lado óbvio, e qualquer heurística de "a borda mais próxima" empata entre três.
 *
 * A grade da Task 4 (D-024) põe a trilha numa COLUNA e a faixa numa LINHA da grade, fora da célula do mapa: para elas
 * esta conta dá zero. Esse zero é o ponto — é uma MEDIÇÃO do arranjo atual, não um seletor que não acha nada (era o
 * que o cartão tinha: procurava `.iea-lateral--esq`, extinta na Task 4, e recebia zero por engano). Se a faixa voltar
 * a flutuar sobre o mapa, ou a trilha passar a cobri-lo, a reserva aparece sozinha.
 *
 * Uma barra que não cruza a área no outro eixo não reserva nada: não é por estar à esquerda da tela que o rodapé come
 * largura do mapa.
 */
export function reservasDoCromo(area: RetanguloAlvo, barras: readonly BarraDeCromo[]): Required<Reservas> {
  const r: Required<Reservas> = { esq: 0, dir: 0, cima: 0, baixo: 0 };
  const largura = area.right - area.left;
  const altura = area.bottom - area.top;
  if (!(largura > 0) || !(altura > 0)) return r;
  for (const { lado, rect } of barras) {
    const cruzaX = rect.right > area.left && rect.left < area.right;
    const cruzaY = rect.bottom > area.top && rect.top < area.bottom;
    const horizontal = lado === "esq" || lado === "dir";
    if (horizontal ? !cruzaY : !cruzaX) continue;
    const bruto =
      lado === "esq" ? rect.right - area.left : lado === "dir" ? area.right - rect.left : lado === "cima" ? rect.bottom - area.top : area.bottom - rect.top;
    const teto = horizontal ? largura : altura;
    r[lado] = Math.max(r[lado], Math.min(Math.max(bruto, 0), teto));
  }
  return r;
}

/** Ordem de preferência: à direita do trecho, depois à esquerda, abaixo e acima. */
const LADOS: readonly Lado[] = ["dir", "esq", "baixo", "cima"];

const limitar = (v: number, min: number, max: number): number => (max < min ? min : Math.min(Math.max(v, min), max));

function sobreposicao(x: number, y: number, c: { w: number; h: number }, a: RetanguloAlvo): number {
  const l = Math.min(x + c.w, a.right) - Math.max(x, a.left);
  const t = Math.min(y + c.h, a.bottom) - Math.max(y, a.top);
  return l > 0 && t > 0 ? l * t : 0;
}

/**
 * `alvo`: retângulo do trecho em coordenadas da viewport. `cartao`: tamanho do cartão. `viewport`: tamanho da área do mapa.
 * `reservas` (opcional) tira faixas da área útil; uma reserva que deixaria o cartão sem espaço no eixo é ignorada nesse eixo.
 *
 * Devolve o canto superior esquerdo do cartão e o lado, em relação ao trecho, em que ele ficou. Um cartão maior que a
 * área útil é encostado ao canto superior esquerdo; quem chama deve limitar o tamanho (max-height) antes.
 */
export function posicionarCartao(
  alvo: RetanguloAlvo,
  cartao: { w: number; h: number },
  viewport: { w: number; h: number },
  reservas: Reservas = {},
): { x: number; y: number; lado: Lado } {
  const m = MARGEM_CARTAO_PX;
  let xMin = (reservas.esq ?? 0) + m;
  let xMax = viewport.w - (reservas.dir ?? 0) - m;
  let yMin = (reservas.cima ?? 0) + m;
  let yMax = viewport.h - (reservas.baixo ?? 0) - m;
  if (xMax - xMin < cartao.w) {
    xMin = m;
    xMax = viewport.w - m;
  }
  if (yMax - yMin < cartao.h) {
    yMin = m;
    yMax = viewport.h - m;
  }
  const maxX = xMax - cartao.w;
  const maxY = yMax - cartao.h;

  // A parte do trecho fora da tela não ocupa espaço: recortar evita contar como "sem lugar" um lado que está livre.
  const a: RetanguloAlvo = {
    left: Math.max(alvo.left, 0),
    top: Math.max(alvo.top, 0),
    right: Math.min(alvo.right, viewport.w),
    bottom: Math.min(alvo.bottom, viewport.h),
  };
  const cx = (a.left + a.right) / 2;
  const cy = (a.top + a.bottom) / 2;

  const candidatos = LADOS.map((lado) => {
    let x: number;
    let y: number;
    let folgaIntacta: boolean;
    if (lado === "dir" || lado === "esq") {
      const ideal = lado === "dir" ? a.right + VAO_CARTAO_PX : a.left - VAO_CARTAO_PX - cartao.w;
      x = limitar(ideal, xMin, maxX);
      y = limitar(cy - cartao.h / 2, yMin, maxY);
      folgaIntacta = x === ideal;
    } else {
      const ideal = lado === "baixo" ? a.bottom + VAO_CARTAO_PX : a.top - VAO_CARTAO_PX - cartao.h;
      y = limitar(ideal, yMin, maxY);
      x = limitar(cx - cartao.w / 2, xMin, maxX);
      folgaIntacta = y === ideal;
    }
    return { lado, x, y, folgaIntacta, cobre: sobreposicao(x, y, cartao, a) };
  });

  // 1) lado com o vão inteiro e sem tocar o trecho; 2) qualquer posição que não toque o trecho; 3) a que menos o cobre.
  const escolhido =
    candidatos.find((c) => c.folgaIntacta && c.cobre === 0) ??
    candidatos.find((c) => c.cobre === 0) ??
    candidatos.reduce((melhor, c) => (c.cobre < melhor.cobre ? c : melhor));
  return { x: escolhido.x, y: escolhido.y, lado: escolhido.lado };
}

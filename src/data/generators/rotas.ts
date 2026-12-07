import { distanciaM, distanciaPontoSegmentoM } from "../../domain/geometry";
import type { NoGrafo, SegmentoRotaBase, UpaBase, UpaDerivada } from "../../domain/types";
import { paraKm } from "../geo/plano";

/*
 * Acesso da UPA à malha viária (camada L5).
 *
 * O que sobrou deste módulo. Até a Task 6 ele também GERAVA a malha: células de demanda, troncais
 * por árvore geradora mínima entre as sedes, capilares, arestas de reconexão, planarização e uma
 * hierarquia de superfície imposta por proporção. Tudo isso era andaime enquanto não havia rede
 * real; a rede agora é o grafo do OpenStreetMap congelado em `geo/base/viaria.json`, montado por
 * `montarRedeViaria` em `scenario.ts`, e o traçado sintético foi removido inteiro.
 *
 * `atribuirAcesso` ficou porque nunca dependeu de como a malha nasceu: ela opera sobre quaisquer
 * nós e segmentos.
 */

/** UPA com os campos de acesso à malha; `tempoSedeMin` vem de `atribuirUpasASegmentos`. */
export type UpaComAcesso = UpaBase & Pick<UpaDerivada, "noAcessoId" | "distRotaM">;

/** Lado da célula do índice espacial de segmentos, em km do plano local. */
const LADO_CELULA_KM = 2;

/**
 * Preenche o acesso de cada UPA à malha (camada L5). Acha o segmento mais próximo do centroide e
 * grava a distância perpendicular a ele em `distRotaM`; `noAcessoId` é o extremo mais próximo desse
 * mesmo segmento, para o mapa e o escoamento falarem da mesma estrada. Devolve novas UPAs; não altera as de entrada.
 *
 * A busca é indexada numa grade uniforme, e não por varredura de todos os segmentos. O motivo é a
 * escala: com a malha sintética eram ~2.800 segmentos, e a varredura com descarte por caixa
 * envolvente custava frações de segundo; com a rede REAL do OpenStreetMap são 28.467, e o mesmo
 * laço passou a custar ~8,7 s das ~20 s da geração inteira — sozinho, mais que o orçamento permite.
 *
 * O resultado é IDÊNTICO ao da varredura, não aproximado, e é isso que mantém os golden válidos.
 * A grade cresce em anéis até que `melhorM` caiba dentro da margem já coberta: um segmento fora do
 * bloco de células visitado tem a caixa a pelo menos `raio × LADO_CELULA_KM` do ponto, logo sua
 * distância real é maior que `melhorM` e ele não poderia vencer. Dentro do bloco, os candidatos são
 * percorridos em ordem CRESCENTE de índice, com a mesma comparação estrita `d < melhorM` — o mesmo
 * critério de desempate (menor índice vence) da varredura linear.
 */
export function atribuirAcesso(upas: UpaBase[], nos: NoGrafo[], segmentos: SegmentoRotaBase[]): UpaComAcesso[] {
  /*
   * Rede vazia é erro de quem chama, não caso a tolerar: sem trecho nenhum não há extremos de grade,
   * e o laço de anéis não teria onde parar. Falhar aqui, com o motivo, é melhor do que travar.
   */
  if (segmentos.length === 0 && upas.length > 0) {
    throw new Error("atribuirAcesso foi chamada sem segmento nenhum: não há rede viária a que ligar as UPAs.");
  }
  const coordDoNo = new Map(nos.map((n) => [n.id, n.coord]));
  // Caixa envolvente de cada segmento no plano em km, para descartar os distantes sem medir.
  const caixas = segmentos.map((s) => {
    const pts = s.paths[0]!.map(paraKm);
    return {
      x0: Math.min(...pts.map((p) => p[0])),
      x1: Math.max(...pts.map((p) => p[0])),
      y0: Math.min(...pts.map((p) => p[1])),
      y1: Math.max(...pts.map((p) => p[1])),
    };
  });

  const celula = (km: number) => Math.floor(km / LADO_CELULA_KM);
  const baldes = new Map<string, number[]>();
  caixas.forEach((c, i) => {
    for (let cx = celula(c.x0); cx <= celula(c.x1); cx++) {
      for (let cy = celula(c.y0); cy <= celula(c.y1); cy++) {
        const chave = `${cx},${cy}`;
        const balde = baldes.get(chave);
        if (balde) balde.push(i);
        else baldes.set(chave, [i]);
      }
    }
  });
  /*
   * Extremos OCUPADOS da grade, por redução. Duas correções sobre a primeira versão, e as duas
   * importam:
   *   - o raio de parada tem de ser medido A PARTIR DA CÉLULA CONSULTADA, e não do zero da grade:
   *     uma UPA longe do canto precisa de mais anéis para varrer tudo do que a distância do canto
   *     à origem sugeria, e parar antes devolveria resposta errada em silêncio;
   *   - `Math.max(...lista)` espalha um argumento por trecho na pilha de chamada, e estoura com
   *     `RangeError` quando a base cresce (hoje são 28.467; o limite do V8 fica na casa das dezenas
   *     de milhares). Reduzir não tem esse teto.
   */
  let cxMin = Infinity;
  let cxMax = -Infinity;
  let cyMin = Infinity;
  let cyMax = -Infinity;
  for (const c of caixas) {
    const x0 = celula(c.x0);
    const x1 = celula(c.x1);
    const y0 = celula(c.y0);
    const y1 = celula(c.y1);
    if (x0 < cxMin) cxMin = x0;
    if (x1 > cxMax) cxMax = x1;
    if (y0 < cyMin) cyMin = y0;
    if (y1 > cyMax) cyMax = y1;
  }

  return upas.map((u) => {
    const p = paraKm(u.centroide);
    const cx0 = celula(p[0]);
    const cy0 = celula(p[1]);
    /** Raio em que o bloco centrado na célula da UPA já contém TODAS as células ocupadas. */
    const raioMaximo = Math.max(1, cx0 - cxMin, cxMax - cx0, cy0 - cyMin, cyMax - cy0);
    let melhorM = Infinity;
    let melhorSeg = 0;
    for (let raio = 1; ; raio++) {
      const candidatos: number[] = [];
      for (let cx = cx0 - raio; cx <= cx0 + raio; cx++) {
        for (let cy = cy0 - raio; cy <= cy0 + raio; cy++) {
          const balde = baldes.get(`${cx},${cy}`);
          if (balde) for (const i of balde) candidatos.push(i);
        }
      }
      // O mesmo segmento aparece em várias células; a ordenação e o `pulo` o visitam uma vez só.
      candidatos.sort((a, b) => a - b);
      melhorM = Infinity;
      melhorSeg = 0;
      let anterior = -1;
      for (const i of candidatos) {
        if (i === anterior) continue;
        anterior = i;
        const c = caixas[i]!;
        const gapX = Math.max(c.x0 - p[0], 0, p[0] - c.x1);
        const gapY = Math.max(c.y0 - p[1], 0, p[1] - c.y1);
        if (Math.hypot(gapX, gapY) * 1000 >= melhorM * 1.01) continue;
        const trajeto = segmentos[i]!.paths[0]!;
        for (let k = 1; k < trajeto.length; k++) {
          const d = distanciaPontoSegmentoM(u.centroide, trajeto[k - 1]!, trajeto[k]!);
          if (d < melhorM) {
            melhorM = d;
            melhorSeg = i;
          }
        }
      }
      // Coberto: nada fora do bloco está a menos de `raio × LADO_CELULA_KM` do ponto. A folga de 1%
      // é a mesma do descarte por caixa acima — o plano local em km usa o cosseno da latitude
      // central, e não o do ponto, então a "distância" da caixa não é exatamente a métrica real.
      if (melhorM * 1.01 <= raio * LADO_CELULA_KM * 1000) break;
      if (raio >= raioMaximo) break;
    }
    /*
     * Varreu a grade inteira e não achou trecho nenhum. Não acontece com a base atual, e é
     * exatamente por isso que tem de LANÇAR: a saída silenciosa seria `distRotaM = Infinity` e o
     * `noAcessoId` de `SEG-0001` — uma propriedade ligada ao trecho mais a oeste do recorte, por
     * acidente de ordenação, sem nada na tela dizendo que o acesso foi inventado.
     */
    if (!Number.isFinite(melhorM)) {
      throw new Error(`Nenhum trecho viário alcançável a partir de ${u.id}: a base viária está vazia ou fora do recorte das UPAs.`);
    }
    const seg = segmentos[melhorSeg]!;
    const dA = distanciaM(u.centroide, coordDoNo.get(seg.noA)!);
    const dB = distanciaM(u.centroide, coordDoNo.get(seg.noB)!);
    return { ...u, noAcessoId: dA <= dB ? seg.noA : seg.noB, distRotaM: melhorM };
  });
}

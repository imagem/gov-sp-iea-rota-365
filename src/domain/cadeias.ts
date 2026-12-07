// Agregação por cadeia produtiva (FR-051 a FR-058). Camada pura: sem SDK, sem DOM.
//
// TONELAGEM (R-VALOR): tonelada de cana e de boi não se somam (razão de ~267x entre rendimentos por hectare).
// Dentro de UMA cadeia a tonelada é a unidade natural e comparável, então `producaoTAno` existe aqui, mas só quando
// há cadeia: sem ela vale `null`, e nenhuma função deste módulo soma toneladas entre cadeias. Comparação entre
// cadeias usa `valorProducaoRS`.
//
// SET-UNION: uma propriedade fica no caminho até a sede de vários trechos (`upasAtendidas` de cada um a lista).
// O número de produtores de UM trecho é legítimo; a soma desses números por vários trechos conta a mesma
// propriedade mais de uma vez. Quem precisa de "quantos produtores estas rotas alcançam" faz a união dos ids
// (`sequenciaDeColeta` a faz por construção: só conta o que ainda não foi coberto).

import type { Cadeia, CenarioServido, SegmentoRota, Upa } from "./types";

/** Segmento reagregado para uma cadeia. */
export interface SegmentoPorCadeia extends SegmentoRota {
  /** A cadeia da reagregação; `null` = todas. */
  cadeia: Cadeia | null;
  /** Toneladas/ano das UPAs atendidas da cadeia. `null` sem cadeia: cruzar cadeias somaria unidades incomparáveis. */
  producaoTAno: number | null;
}

export interface LinhaResumo {
  municipio: string;
  cadeia: Cadeia;
  total: number;
  naoAtendidas: number;
  /** Percentual [0, 100] de UPAs não atendidas; `null` quando o município não tem UPA da cadeia (nunca `NaN`). */
  pct: number | null;
}

/** As 8 cadeias, na ordem de exibição. */
export const CADEIAS_ORDEM: readonly Cadeia[] = ["leite", "ovos", "hortalicas", "cafe", "cana", "citros", "graos", "corte"];

type BaseDoCenario = Pick<CenarioServido, "upas" | "segmentos">;

const indices = new WeakMap<readonly Upa[], Map<string, Upa>>();
function indiceDe(upas: readonly Upa[]): Map<string, Upa> {
  let m = indices.get(upas);
  if (m === undefined) {
    m = new Map(upas.map((u) => [u.id, u] as const));
    indices.set(upas, m);
  }
  return m;
}

/** Nova distância estrita: "atendida" é `distRotaM <= limiar`, "não atendida" é `> limiar` (FR-054). */
const alemDoLimiar = (u: Upa, limiarM: number): boolean => u.distRotaM > limiarM;

/**
 * Cópias dos segmentos com `nUpas`, `producaoValorRS`, `producaoTAno` e `upasAtendidas` restritos à cadeia. Com
 * `limiarM`, as UPAs além dele também saem: uma propriedade que a rota não alcança (FR-054) não é "atendida" por ela.
 *
 * `fracSemAlternativa` (F3) e `nUpasServico` (F5) NÃO são recalculados, e isso é decisão, não lacuna: F3 é "não tem rota
 * alternativa" e F5 é conectividade a serviços, propriedades da ESTRADA e não da cadeia produtiva. Recalculá-las por
 * cadeia seria errado, não incompleto: não "conserte". Mantêm o valor do cenário completo. Não alimente o resultado em `computeScore` esperando um score da cadeia; rankeie por `nUpas` e valor.
 * As cópias paralelas perdedoras já vêm sem UPAs; quem lista deve tirá-las (`ehCopiaParalela`) para não repetir a via.
 */
export function reagregarPorCadeia(cenario: BaseDoCenario, cadeia: Cadeia | null, limiarM?: number): SegmentoPorCadeia[] {
  const porId = indiceDe(cenario.upas);
  return cenario.segmentos.map((s) => {
    if (cadeia === null && limiarM === undefined) return { ...s, upasAtendidas: [...s.upasAtendidas], cadeia, producaoTAno: null };
    const ids: string[] = [];
    let valor = 0;
    let toneladas = 0;
    for (const id of s.upasAtendidas) {
      const u = porId.get(id);
      if (u === undefined) continue;
      if (cadeia !== null && u.cadeia !== cadeia) continue;
      if (limiarM !== undefined && alemDoLimiar(u, limiarM)) continue;
      ids.push(id);
      valor += u.valorProducaoRS;
      toneladas += u.producaoTAno;
    }
    return { ...s, nUpas: ids.length, producaoValorRS: valor, upasAtendidas: ids, cadeia, producaoTAno: cadeia === null ? null : toneladas };
  });
}

/** UPAs a mais de `limiarM` da rota reconhecida mais próxima (camada L5), da cadeia pedida ou de todas. */
export function naoAtendidas(upas: readonly Upa[], limiarM: number, cadeia?: Cadeia): Upa[] {
  return upas.filter((u) => (cadeia === undefined || u.cadeia === cadeia) && alemDoLimiar(u, limiarM));
}

/** Uma linha por município do cenário e por cadeia, inclusive as sem UPA (`total` 0, `pct` `null`). */
export function resumoPorMunicipioECadeia(cenario: Pick<CenarioServido, "upas" | "municipios">, limiarM: number): LinhaResumo[] {
  const contagem = new Map<string, { total: number; fora: number }>();
  for (const u of cenario.upas) {
    const k = `${u.municipio}|${u.cadeia}`;
    const c = contagem.get(k) ?? { total: 0, fora: 0 };
    c.total++;
    if (alemDoLimiar(u, limiarM)) c.fora++;
    contagem.set(k, c);
  }
  const linhas: LinhaResumo[] = [];
  for (const m of cenario.municipios)
    for (const cadeia of CADEIAS_ORDEM) {
      const { total, fora } = contagem.get(`${m.nome}|${cadeia}`) ?? { total: 0, fora: 0 };
      linhas.push({ municipio: m.nome, cadeia, total, naoAtendidas: fora, pct: total === 0 ? null : (100 * fora) / total });
    }
  return linhas;
}

/**
 * Ordem de coleta gulosa (FR-057): a cada passo, o trecho com mais produtores AINDA NÃO COBERTOS por km. É uma
 * heurística de densidade, não roteirização (FR-058, C-7: roteirização real exige o Network Analyst do ArcGIS).
 * O ganho é a diferença de conjuntos, então uma propriedade que está no caminho de vários trechos é contada no
 * primeiro que a cobre e não infla os seguintes. Trecho sem ganho não entra. Empate: maior ganho, depois menor id.
 * `max` corta a ordem nos primeiros passos (o guloso é o mesmo; só para de gastar tempo). Recebe segmentos já reagregados para `cadeia`; outra cadeia lança (densidades de cadeias diferentes não se misturam).
 */
export function sequenciaDeColeta(segs: readonly SegmentoPorCadeia[], cadeia: Cadeia, max: number = Number.POSITIVE_INFINITY): string[] {
  for (const s of segs) if (s.cadeia !== cadeia) throw new Error(`sequenciaDeColeta: segmento ${s.id} reagregado para ${String(s.cadeia)}, não para ${cadeia}`);
  const restantes = segs.filter((s) => s.upasAtendidas.length > 0 && s.extensaoKm > 0);
  const cobertas = new Set<string>();
  const ordem: string[] = [];
  while (restantes.length > 0 && ordem.length < max) {
    let melhor = -1;
    let melhorGanho = 0;
    let melhorDensidade = 0;
    for (let i = 0; i < restantes.length; i++) {
      const s = restantes[i]!;
      let ganho = 0;
      for (const id of s.upasAtendidas) if (!cobertas.has(id)) ganho++;
      if (ganho === 0) continue;
      const d = ganho / s.extensaoKm;
      const ganhou =
        melhor < 0 ||
        d > melhorDensidade ||
        (d === melhorDensidade && (ganho > melhorGanho || (ganho === melhorGanho && s.id < restantes[melhor]!.id)));
      if (ganhou) {
        melhor = i;
        melhorGanho = ganho;
        melhorDensidade = d;
      }
    }
    if (melhor < 0) break;
    const escolhido = restantes.splice(melhor, 1)[0]!;
    ordem.push(escolhido.id);
    for (const id of escolhido.upasAtendidas) cobertas.add(id);
  }
  return ordem;
}

/**
 * O nome de exibição de cada cadeia, em pt-BR. Vive aqui, e não na interface, porque o assistente
 * (`src/state/assistente.ts`) também precisa falar o nome da cadeia e o estado não importa da UI.
 *
 * `NOME_CADEIA`, em `src/ui/panels/RotaCard.ts`, é a mesma lista e continua onde está: ela já é usada
 * por meia dúzia de painéis e mover uma exportação pública para ganhar uma linha não paga o risco.
 * `tests/domain/cadeias.test.ts` trava as duas uma contra a outra — divergir reprova.
 */
export const NOME_DA_CADEIA: Readonly<Record<Cadeia, string>> = {
  leite: "Leite",
  ovos: "Ovos",
  hortalicas: "Hortaliças",
  cafe: "Café",
  cana: "Cana",
  citros: "Citros",
  graos: "Grãos",
  corte: "Corte",
};

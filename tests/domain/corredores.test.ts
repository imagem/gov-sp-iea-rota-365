import { beforeAll, describe, expect, it } from "vitest";
import { SEED_PADRAO } from "../../src/config/app.config";
import { gerarCenario } from "../../src/data/scenario";
import {
  DEFLEXAO_MAX_GRAUS,
  MARGEM_BIFURCACAO_GRAUS,
  agruparEmCorredores,
  deflexaoGraus,
  resumoDoCorredor,
  type Corredor,
} from "../../src/domain/corredores";
import { construirGrafo } from "../../src/domain/graph";
import { computeScore, contextoDe } from "../../src/domain/scoring";
import type { Cenario, NoGrafo, Ponto, SegmentoComScore, SegmentoRota, Upa } from "../../src/domain/types";
import { PERFIS } from "../../src/domain/weights";

/*
 * Medições da seed padrão, fixadas de propósito como o golden do cenário (ver DECISIONS.md, D-022). Se a
 * regra do corredor mudar, estes números se movem e a suíte reprova — que é como se distingue uma mudança
 * deliberada de um acidente. Atualizá-los para a suíte passar, sem mudar a regra de propósito, é o erro que
 * eles impedem.
 */
const NUMERO_DE_CORREDORES = 12_931;
const MEDIANA_KM = 0.490392;
const P95_KM = 4.537322;
const MAXIMO_KM = 48.210004;
const ABAIXO_DE_MEIO_KM = 6526;
/** Mediana da extensão do CORREDOR dos 50 primeiros colocados do ranking — o número que motivou a task. */
const MEDIANA_DO_TOPO_KM = 5.539909; // D-062: era 3,21377 com as propriedades sorteadas; o topo passou a cair em corredores mais longos

/*
 * Fixtures em COORDENADAS DE VERDADE: a regra do corredor é geométrica (deflexão entre trechos no nó), então
 * um fixture com `coord: [0,0]` em tudo — como o de `graph.test.ts`, onde a geometria não entra na conta —
 * não exercitaria regra nenhuma. Aqui os pontos são deslocamentos em metros a partir de um ponto da regional.
 */
const BASE: Ponto = [-49.5, -20.9];
const COS = Math.cos(BASE[1] * (Math.PI / 180));
const pt = (xm: number, ym: number): Ponto => [BASE[0] + xm / (111_320 * COS), BASE[1] + ym / 111_320];

function seg(id: string, noA: string, noB: string, pontos: readonly Ponto[], extra: Partial<SegmentoRota> = {}): SegmentoRota {
  return {
    id,
    paths: [pontos.map((p) => [...p] as Ponto)],
    noA,
    noB,
    municipios: ["Mirassol"],
    extensaoKm: 0.4,
    classeSuperficie: "Terra",
    declividadeMediaPct: 0,
    nUpas: 0,
    producaoValorRS: 0,
    fracSemAlternativa: 0,
    nUpasServico: 0,
    upasAtendidas: [],
    ...extra,
  };
}

/** Nós deduzidos dos próprios trechos, nas coordenadas das pontas das polilinhas. */
function nosDe(segs: readonly SegmentoRota[]): NoGrafo[] {
  const m = new Map<string, NoGrafo>();
  for (const s of segs) {
    const pts = s.paths[0]!;
    m.set(s.noA, { id: s.noA, coord: pts[0]! });
    m.set(s.noB, { id: s.noB, coord: pts[pts.length - 1]! });
  }
  return [...m.values()];
}
const agrupar = (segs: readonly SegmentoRota[]): Corredor[] => agruparEmCorredores(segs, construirGrafo([...segs], nosDe(segs)));
const idsDosCorredores = (cs: readonly Corredor[]): string[][] => cs.map((c) => [...c.segIds]);

describe("deflexaoGraus", () => {
  it("seguir reto é sair do nó em direções opostas: deflexão zero", () => {
    expect(deflexaoGraus(0, Math.PI)).toBeCloseTo(0, 9);
  });
  it("voltar por cima de si mesmo é 180°", () => {
    expect(deflexaoGraus(0, 0)).toBeCloseTo(180, 9);
  });
  it("esquina de 90° é deflexão de 90°", () => {
    expect(deflexaoGraus(0, Math.PI / 2)).toBeCloseTo(90, 9);
  });
});

describe("agruparEmCorredores — contiguidade", () => {
  it("agrupa trechos contíguos de mesmo revestimento num corredor só", () => {
    // A—B—C—D—E em linha reta, quatro trechos de 0,4 km: um corredor de 1,6 km.
    const segs = [
      seg("SEG-0001", "A", "B", [pt(0, 0), pt(400, 0)]),
      seg("SEG-0002", "B", "C", [pt(400, 0), pt(800, 0)]),
      seg("SEG-0003", "C", "D", [pt(800, 0), pt(1200, 0)]),
      seg("SEG-0004", "D", "E", [pt(1200, 0), pt(1600, 0)]),
    ];
    const cs = agrupar(segs);
    expect(cs).toHaveLength(1);
    expect(cs[0]!.segIds).toEqual(["SEG-0001", "SEG-0002", "SEG-0003", "SEG-0004"]);
    // 1,6 km em vez de 0,4: a diferença entre um toco e uma obra.
    expect(cs[0]!.extensaoKm).toBeCloseTo(1.6, 9);
  });

  it("atravessa a junção de grau 3 em que a estrada segue reto (o que no grafo seria destrutivo, R-9)", () => {
    // T: tronco reto A—J—B e servidão lateral J—C a 90°. O corredor é o tronco; a servidão fica de fora.
    const segs = [
      seg("SEG-0001", "A", "J", [pt(-400, 0), pt(0, 0)]),
      seg("SEG-0002", "J", "B", [pt(0, 0), pt(400, 0)]),
      seg("SEG-0003", "J", "C", [pt(0, 0), pt(0, 400)]),
    ];
    expect(idsDosCorredores(agrupar(segs))).toEqual([["SEG-0001", "SEG-0002"], ["SEG-0003"]]);
  });

  it("quebra o corredor onde a estrada se bifurca de verdade (Y simétrico de grau 3)", () => {
    // Tronco A—J e dois ramos abrindo ±35°: nenhum dos dois é A continuação, os dois são. Sem continuação
    // óbvia o corredor para. Sem a margem de ambiguidade, o desempate escolheria um dos ramos ao acaso.
    const segs = [
      seg("SEG-0001", "A", "J", [pt(-400, 0), pt(0, 0)]),
      seg("SEG-0002", "J", "B", [pt(0, 0), pt(400, 280)]),
      seg("SEG-0003", "J", "C", [pt(0, 0), pt(400, -280)]),
    ];
    // PRÉ-CONDIÇÃO: os dois ramos estão DENTRO da deflexão máxima e empatados entre si. Sem conferir isto o
    // teste passaria por outro motivo (deflexão alta) e não guardaria a regra da bifurcação.
    // O tronco sai do nó rumo a oeste (π); cada ramo sai a ±atan2(280,400) ≈ ±35°.
    const rumoRamo = Math.atan2(280, 400);
    expect(deflexaoGraus(Math.PI, rumoRamo)).toBeLessThan(DEFLEXAO_MAX_GRAUS);
    expect(deflexaoGraus(Math.PI, -rumoRamo)).toBeCloseTo(deflexaoGraus(Math.PI, rumoRamo), 9);
    expect(MARGEM_BIFURCACAO_GRAUS).toBeGreaterThan(0);

    expect(idsDosCorredores(agrupar(segs))).toEqual([["SEG-0001"], ["SEG-0002"], ["SEG-0003"]]);
  });

  it("quebra onde o revestimento muda: perenizar terra e pavimentada não é a mesma obra", () => {
    const segs = [
      seg("SEG-0001", "A", "B", [pt(0, 0), pt(400, 0)]),
      seg("SEG-0002", "B", "C", [pt(400, 0), pt(800, 0)], { classeSuperficie: "Pavimentada" }),
      seg("SEG-0003", "C", "D", [pt(800, 0), pt(1200, 0)]),
    ];
    // Perfeitamente retos e em nós de grau 2: só o revestimento os separa.
    expect(idsDosCorredores(agrupar(segs))).toEqual([["SEG-0001"], ["SEG-0002"], ["SEG-0003"]]);
  });

  it("quebra na conversão fechada, ainda que o nó seja de grau 2", () => {
    const segs = [
      seg("SEG-0001", "A", "B", [pt(-400, 0), pt(0, 0)]),
      seg("SEG-0002", "B", "C", [pt(0, 0), pt(0, 400)]),
    ];
    expect(90).toBeGreaterThan(DEFLEXAO_MAX_GRAUS); // pré-condição: a esquina está fora do limite
    expect(idsDosCorredores(agrupar(segs))).toEqual([["SEG-0001"], ["SEG-0002"]]);
  });

  it("segue pela curva suave: contiguidade não exige reta", () => {
    const segs = [
      seg("SEG-0001", "A", "B", [pt(-400, 0), pt(0, 0)]),
      seg("SEG-0002", "B", "C", [pt(0, 0), pt(380, 120)]), // ≈17,5°, dentro do limite
    ];
    expect(idsDosCorredores(agrupar(segs))).toEqual([["SEG-0001", "SEG-0002"]]);
  });

  /*
   * Tronco reto A—J—B e um ramo J—C a ≈40°. Para C o tronco é a melhor (e única) continuação; para o tronco a
   * melhor continuação é o outro lado do tronco. O que impede C de entrar é SÓ a falta de reciprocidade.
   *
   * A geometria é 40° de propósito, longe dos DOIS limiares — 20° de folga acima da margem de bifurcação (20°)
   * e 20° abaixo da deflexão máxima (60°). Uma versão anterior usava 25°, com 5° de folga: ali, mexer na
   * margem também derrubava o teste, e a reciprocidade deixava de ser o único motivo da reprovação. Por isso
   * as asserções abaixo falam de graus literais onde a MARGEM é que está em jogo: o teste tem de continuar
   * verde quando a margem muda, e vermelho só quando a reciprocidade quebra. Provado por mutação.
   *
   * A deflexão máxima é o caso oposto, e por isso é afirmada CONTRA a constante. "A reciprocidade foi
   * consultada" pressupõe que o ramo chegou a ser candidato; se alguém baixar DEFLEXAO_MAX_GRAUS abaixo de
   * 40, o ramo passa a ser descartado pela deflexão, a reciprocidade nunca é consultada, e o teste ficaria
   * verde pelo motivo errado. Afirmando a pré-condição contra a constante, essa mudança derruba o teste como
   * pré-condição violada em vez de passar em silêncio.
   */
  it("o ramo lateral não se enxerta num corredor que não o escolheu (escolha mútua)", () => {
    const segs = [
      seg("SEG-0001", "A", "J", [pt(-400, 0), pt(0, 0)]),
      seg("SEG-0002", "J", "B", [pt(0, 0), pt(400, 0)]),
      seg("SEG-0003", "J", "C", [pt(0, 0), pt(306.4, 257.1)]), // ≈40°
    ];
    const dRamo = deflexaoGraus(Math.PI, Math.atan2(257.1, 306.4));
    // Pré-condição afirmada contra a constante: o ramo É candidato admissível do tronco, senão a
    // reciprocidade nem chegaria a ser consultada e o verde abaixo não significaria nada.
    expect(dRamo).toBeLessThan(DEFLEXAO_MAX_GRAUS);
    // Geometria do fixture, em graus literais para não reacoplar o teste à margem de bifurcação.
    expect(dRamo).toBeGreaterThan(38);
    expect(dRamo).toBeLessThan(42);
    // O outro lado do tronco está a ≈140° do ramo: fora de qualquer continuação, então C só pode escolher A.
    expect(deflexaoGraus(0, Math.atan2(257.1, 306.4))).toBeGreaterThan(130);

    expect(idsDosCorredores(agrupar(segs))).toEqual([["SEG-0001", "SEG-0002"], ["SEG-0003"]]);
  });

  it("trecho isolado vira corredor de um só, não some do ranking", () => {
    const isolado = seg("SEG-0001", "A", "B", [pt(0, 0), pt(400, 0)]);
    const cs = agrupar([isolado]);
    expect(cs).toHaveLength(1);
    expect(cs[0]!.segIds).toEqual([isolado.id]);
    expect(cs[0]!.extensaoKm).toBeCloseTo(isolado.extensaoKm, 9);
    expect(cs[0]!.municipios).toEqual(["Mirassol"]);
  });

  it("nenhum trecho fica de fora e nenhum entra em dois corredores (é partição)", () => {
    const segs = [
      seg("SEG-0001", "A", "J", [pt(-400, 0), pt(0, 0)]),
      seg("SEG-0002", "J", "B", [pt(0, 0), pt(400, 0)]),
      seg("SEG-0003", "J", "C", [pt(0, 0), pt(0, 400)]),
      seg("SEG-0004", "X", "Y", [pt(5000, 5000), pt(5400, 5000)]),
    ];
    const todos = agrupar(segs).flatMap((c) => c.segIds);
    expect([...todos].sort()).toEqual(segs.map((s) => s.id).sort());
    expect(new Set(todos).size).toBe(segs.length);
  });

  it("trecho que referencia nó inexistente é erro, não corredor silencioso", () => {
    const bom = seg("SEG-0001", "A", "B", [pt(0, 0), pt(400, 0)]);
    const g = construirGrafo([bom], nosDe([bom]));
    const mau = seg("SEG-0001", "A", "FANTASMA", [pt(0, 0), pt(400, 0)]);
    expect(() => agruparEmCorredores([mau], g)).toThrow(/FANTASMA/);
  });
});

/*
 * Corredor que atravessa divisa municipal. A dupla contagem só aparece quando uma propriedade é atendida por
 * MAIS DE UM trecho do corredor, que é o caso corriqueiro: cada trecho do caminho até a sede a atende.
 */
describe("resumoDoCorredor — delega a resumoDoPlano (D-015)", () => {
  const comScore = (s: SegmentoRota): SegmentoComScore => ({ ...s, score: 50, classe: "Média", contribuicoes: [] });
  const upa = (id: string, valor: number): Upa => ({ id, valorProducaoRS: valor }) as unknown as Upa;

  const a = seg("SEG-0001", "A", "B", [pt(0, 0), pt(400, 0)], {
    municipios: ["Mirassol"],
    upasAtendidas: ["UPA-1", "UPA-2"],
    nUpas: 2,
    producaoValorRS: 300,
  });
  const b = seg("SEG-0002", "B", "C", [pt(400, 0), pt(800, 0)], {
    municipios: ["Bady Bassitt"],
    upasAtendidas: ["UPA-2", "UPA-3"],
    nUpas: 2,
    producaoValorRS: 500,
  });
  const upas = [upa("UPA-1", 100), upa("UPA-2", 200), upa("UPA-3", 300)];
  const cenario = { segmentos: [a, b].map(comScore), upas };

  it("corredor que cruza divisa lista os dois municípios, sem duplicar propriedade", () => {
    const cs = agrupar([a, b]);
    // Pré-condição: os dois trechos de fato formaram UM corredor e COMPARTILHAM a UPA-2. Sem a partilha,
    // união e soma coincidiriam e a asserção de `nUpas` não distinguiria uma da outra.
    expect(cs).toHaveLength(1);
    expect(a.upasAtendidas.filter((u) => b.upasAtendidas.includes(u))).toEqual(["UPA-2"]);

    const r = resumoDoCorredor(cs[0]!, cenario);
    expect(r.municipios).toEqual(["Bady Bassitt", "Mirassol"]);
    expect(r.municipios).toHaveLength(2);
    expect(r.nUpas).toBe(new Set([...a.upasAtendidas, ...b.upasAtendidas]).size);
    expect(r.nUpas).toBe(3);
    expect(r.nUpas).toBeLessThan(a.nUpas + b.nUpas);
    expect(r.producaoValorRS).toBeCloseTo(600, 9); // 100+200+300 pela união, e não 300+500 por trecho
    expect(r.producaoValorRS).toBeLessThan(a.producaoValorRS + b.producaoValorRS);
    expect(r.km).toBeCloseTo(0.8, 9); // o quilômetro, ao contrário, soma: trecho distinto é estrada distinta
  });

  it("corredor de um trecho só resume aquele trecho", () => {
    const r = resumoDoCorredor({ id: "COR-00001", segIds: ["SEG-0001"], extensaoKm: 0.4, municipios: ["Mirassol"] }, cenario);
    expect(r.nUpas).toBe(2);
    expect(r.municipios).toEqual(["Mirassol"]);
    expect(r.producaoValorRS).toBeCloseTo(300, 9);
  });
});

describe("corredores sobre a rede real (28.467 trechos)", () => {
  let cenario: Cenario;
  let corredores: Corredor[];
  let antesNos: string;
  let antesSegmentos: string;
  beforeAll(() => {
    cenario = gerarCenario(SEED_PADRAO);
    antesNos = JSON.stringify(cenario.nos);
    antesSegmentos = JSON.stringify(cenario.segmentos);
    corredores = agruparEmCorredores(cenario.segmentos, construirGrafo(cenario.segmentos, cenario.nos));
  }, 180_000);

  /*
   * A asserção central do ramo: a agregação é de APRESENTAÇÃO. R-9 recusou contrair o grafo porque contrair
   * por junções de grau 3 e 4 apaga os nós por onde uma rota entra e sai da estrada. Aqui o cenário sai byte
   * a byte igual ao que entrou — os 21.090 nós e os 28.467 trechos continuam sendo o que roteia.
   */
  it("o grafo não é alterado: o cenário sai byte a byte igual ao que entrou", () => {
    expect(JSON.stringify(cenario.nos)).toBe(antesNos);
    expect(JSON.stringify(cenario.segmentos)).toBe(antesSegmentos);
    expect(cenario.nos).toHaveLength(21_090);
    expect(cenario.segmentos).toHaveLength(28_467);
  });

  it("particiona os 28.467 trechos: nenhum perdido, nenhum repetido, nenhum quilômetro inventado", () => {
    const todos = corredores.flatMap((c) => c.segIds);
    expect(todos).toHaveLength(28_467);
    expect(new Set(todos).size).toBe(28_467);
    expect(corredores.reduce((t, c) => t + c.extensaoKm, 0)).toBeCloseTo(
      cenario.segmentos.reduce((t, s) => t + s.extensaoKm, 0),
      6,
    );
  });

  it("é determinístico: mesma entrada, mesma saída (C-5)", () => {
    const outra = agruparEmCorredores(cenario.segmentos, construirGrafo(cenario.segmentos, cenario.nos));
    expect(outra.map((c) => `${c.id}:${c.segIds.join(",")}`)).toEqual(corredores.map((c) => `${c.id}:${c.segIds.join(",")}`));
  });

  /*
   * Prende TODOS os números derivados do artefato que a §9 da spec e D-022 citam. São ~15 valores que as
   * tarefas seguintes vão consultar como referência; um deles errado contamina o documento inteiro. O mais
   * exposto é a fração PONDERADA POR QUILÔMETRO (21,1% → 7,0%), que não aparecia em teste nenhum. Onde um
   * número do documento não bateu com o medido, foi o DOCUMENTO que mudou: a coluna "antes" dizia "p95
   * 1,34 km", mas 1,34 é o p90 dos trechos (está assim no comentário de `SegmentoRotaBase`); o p95 por trecho
   * é 2,01 km. Corrigido em D-022.
   */
  it("prende os números de D-022 e da §9 (os que o código produz)", () => {
    const q = (v: readonly number[], p: number): number => {
      const k = [...v].sort((x, y) => x - y);
      return k[Math.min(k.length - 1, Math.floor(p * k.length))]!;
    };
    const soma = (v: readonly number[]): number => v.reduce((t, x) => t + x, 0);

    // --- coluna "antes": por TRECHO
    const kmSeg = cenario.segmentos.map((s) => s.extensaoKm);
    expect(q(kmSeg, 0.5)).toBeCloseTo(0.265415, 6);
    expect(q(kmSeg, 0.9)).toBeCloseTo(1.338249, 6);
    expect(q(kmSeg, 0.95)).toBeCloseTo(2.013173, 6);
    expect(Math.max(...kmSeg)).toBeCloseTo(7.955788, 6);
    const segCurtos = kmSeg.filter((k) => k < 0.5);
    expect(segCurtos).toHaveLength(19_280);
    expect((100 * segCurtos.length) / kmSeg.length).toBeCloseTo(67.73, 2);
    expect((100 * soma(segCurtos)) / soma(kmSeg)).toBeCloseTo(21.08, 2);

    // --- coluna "agora": por CORREDOR
    const kmCor = corredores.map((c) => c.extensaoKm);
    expect(q(kmCor, 0.75)).toBeCloseTo(1.301421, 6);
    expect(q(kmCor, 0.99)).toBeCloseTo(10.666082, 6);
    const corCurtos = kmCor.filter((k) => k < 0.5);
    expect((100 * corCurtos.length) / kmCor.length).toBeCloseTo(50.47, 2);
    // O número mais exposto do documento, e o que faltava prender:
    expect(soma(corCurtos)).toBeCloseTo(1065.463933, 6);
    expect((100 * soma(corCurtos)) / soma(kmCor)).toBeCloseTo(7.05, 2);

    // --- recortes que explicam a mediana global
    const umSo = corredores.filter((c) => c.segIds.length === 1);
    const varios = corredores.filter((c) => c.segIds.length > 1);
    expect(umSo).toHaveLength(7472);
    expect(varios).toHaveLength(5459);
    expect(q(umSo.map((c) => c.extensaoKm), 0.5)).toBeCloseTo(0.227312, 6);
    expect(q(varios.map((c) => c.extensaoKm), 0.5)).toBeCloseTo(1.112636, 6);
    expect(soma(varios.map((c) => c.extensaoKm))).toBeCloseTo(11_252.334826, 4);

    // --- graus da rede, e as pontas mortas que explicam os corredores de um trecho só
    const grau = new Map<string, number>();
    for (const s of cenario.segmentos) {
      grau.set(s.noA, (grau.get(s.noA) ?? 0) + 1);
      grau.set(s.noB, (grau.get(s.noB) ?? 0) + 1);
    }
    const porGrau = (d: number): number => [...grau.values()].filter((x) => x === d).length;
    expect(porGrau(1)).toBe(4055);
    expect(porGrau(2)).toBe(98);
    expect(porGrau(3)).toBe(15_088);
    expect(porGrau(4)).toBe(1826);
    expect(porGrau(5)).toBe(23);
    const porId = new Map(cenario.segmentos.map((s) => [s.id, s]));
    const tocaPontaMorta = (c: Corredor): boolean =>
      c.segIds.some((id) => grau.get(porId.get(id)!.noA) === 1 || grau.get(porId.get(id)!.noB) === 1);
    expect(umSo.filter(tocaPontaMorta)).toHaveLength(2676);

    // --- os onze primeiros colocados por trecho, que são a queixa original (§9, já corrigida na spec)
    const ctx = contextoDe(cenario.segmentos);
    const pontuados = cenario.segmentos.map((s) => ({ ...s, ...computeScore(s, PERFIS.Equilibrado, ctx) }));
    pontuados.sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    console.info(`[IEA] onze primeiros por trecho: ${JSON.stringify(pontuados.slice(0, 11).map((s) => Number(s.extensaoKm.toFixed(2))))}`);
    expect(pontuados.slice(0, 11).map((s) => Number(s.extensaoKm.toFixed(2)))).toEqual([
      // Com as propriedades reais do CAR (D-062); eram 0,03 0,13 0,01 0,05 0,21 0,2 0,05 0,1 0,23 0,14 0,02 com as sorteadas.
      // A queixa continua de pé: os onze primeiros por trecho seguem todos abaixo de 0,25 km.
      0.13, 0.21, 0.2, 0.01, 0.05, 0.08, 0.15, 0.1, 0.14, 0.01, 0.12,
    ]);
  });

  /*
   * Propriedade estrutural levantada na revisão: como cada ponta escolhe no máximo um vizinho e a união
   * exige reciprocidade, a CADEIA DE EMPARELHAMENTOS de um corredor é um caminho ou um ciclo, nunca uma
   * estrela. Isso é verdade, e é o que garante que um corredor seja uma estrada e não um arbusto.
   *
   * MEDIDO, porém: a forma mais forte da afirmação — "nenhum nó tem três trechos do próprio corredor" — é
   * FALSA nesta rede, e por um motivo legítimo. Num cruzamento de grau 4 a regra pode formar DOIS pares
   * disjuntos; se os quatro trechos se reencontrarem adiante, o corredor volta a passar pelo mesmo nó. É um
   * traçado que cruza a si mesmo, não uma estrela: cada trecho continua emparelhado no máximo uma vez por
   * ponta. Acontece em 135 dos 12.931 corredores (1,0%), e os 90 LAÇOS da base (`noA === noB`) alimentam a
   * maior parte. Os números abaixo registram as duas coisas de uma vez.
   */
  it("um corredor é caminho ou ciclo, e 135 deles cruzam a si mesmos", () => {
    const porId = new Map(cenario.segmentos.map((s) => [s.id, s]));
    let caminho = 0;
    let caminhoQueNaoEraCaminho = 0;
    let fechadoOuComRepeticao = 0;
    let cruzado = 0;
    let comNoDeGrauAlto = 0;
    for (const c of corredores) {
      const g = new Map<string, number>();
      for (const id of c.segIds) {
        const s = porId.get(id)!;
        g.set(s.noA, (g.get(s.noA) ?? 0) + 1);
        g.set(s.noB, (g.get(s.noB) ?? 0) + 1);
      }
      const k = c.segIds.length;
      const temGrauAlto = [...g.values()].some((d) => d > 2);
      if (g.size === k + 1) {
        caminho++;
        // `g.size === k + 1` é necessário para ser caminho, mas NÃO suficiente: uma estrela de três raios
        // também tem k = 3 e 4 nós distintos. Sem esta linha o balde `caminho` pressupõe a forma forte em
        // vez de prová-la — e é justamente a forma forte que o comentário do fonte marca como falsa.
        if (temGrauAlto) caminhoQueNaoEraCaminho++;
      } else if (g.size === k) fechadoOuComRepeticao++;
      else cruzado++;
      if (temGrauAlto) comNoDeGrauAlto++;
    }
    // Nenhum dos 12.721 é estrela disfarçada: a contagem de nós basta porque o grau também fecha.
    expect(caminhoQueNaoEraCaminho).toBe(0);
    // 98,4% são caminho puro: k trechos sobre k+1 nós distintos, todos de grau ≤ 2.
    expect(caminho).toBe(12_721);
    expect(fechadoOuComRepeticao).toBe(205);
    expect(cruzado).toBe(5);
    expect(caminho + fechadoOuComRepeticao + cruzado).toBe(NUMERO_DE_CORREDORES);
    expect(comNoDeGrauAlto).toBe(135);
    expect(cenario.segmentos.filter((s) => s.noA === s.noB)).toHaveLength(90);
  });

  it("mede a distribuição de extensão dos corredores (§9)", () => {
    const kms = corredores.map((c) => c.extensaoKm).sort((x, y) => x - y);
    const q = (p: number): number => kms[Math.min(kms.length - 1, Math.floor(p * kms.length))]!;
    const curtos = kms.filter((k) => k < 0.5).length;
    console.info(
      `[IEA] corredores: ${corredores.length} · mediana ${q(0.5).toFixed(2)} km · p95 ${q(0.95).toFixed(2)} km · ` +
        `máx ${kms[kms.length - 1]!.toFixed(2)} km · abaixo de 0,5 km ${curtos} (${((100 * curtos) / kms.length).toFixed(1)}%)`,
    );
    expect(corredores).toHaveLength(NUMERO_DE_CORREDORES);
    expect(q(0.5)).toBeCloseTo(MEDIANA_KM, 6);
    expect(q(0.95)).toBeCloseTo(P95_KM, 6);
    expect(kms[kms.length - 1]!).toBeCloseTo(MAXIMO_KM, 6);
    expect(curtos).toBe(ABAIXO_DE_MEIO_KM);
  });

  /*
   * A queixa do parceiro, medida: no build de produção os ONZE primeiros colocados do ranking tinham todos
   * extensão ≤ 0,2 km, três deles 0,0 km. Este teste mede a mesma coisa sobre corredores.
   */
  it("o topo do ranking passa a recomendar obra plausível, e não toco", () => {
    const ctx = contextoDe(cenario.segmentos);
    const pontuados = cenario.segmentos.map((s) => ({ ...s, ...computeScore(s, PERFIS.Equilibrado, ctx) }));
    pontuados.sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const corredorDe = new Map<string, Corredor>();
    for (const c of corredores) for (const id of c.segIds) corredorDe.set(id, c);
    const topo = pontuados.slice(0, 50);

    // Pré-condição, que é a queixa: por TRECHO o topo é feito de tocos. Conferido com o perfil padrão
    // (Equilibrado): os onze primeiros ficam todos abaixo de 0,25 km e os três primeiros abaixo de 0,06 km.
    // (O brief dizia "≤ 0,2 km" para os onze; medido aqui, dois deles são 0,21 e 0,23 km. A substância é a
    // mesma: o entregável abria recomendando perenizar algumas dezenas de metros.)
    const kmTrecho = topo.map((s) => s.extensaoKm).sort((x, y) => x - y);
    expect(kmTrecho[25]!).toBeLessThan(0.5);
    expect(topo.slice(0, 11).every((s) => s.extensaoKm < 0.25)).toBe(true);
    // O primeiro colocado, por trecho, era um toco de 30 m com as propriedades sorteadas; com as reais (D-062) é de 126 m.
    // O que a queixa pede é "toco", e 126 m continua sendo: o teto passa de 50 m para 150 m.
    expect(topo[0]!.extensaoKm).toBeLessThan(0.15);

    const kmCorredor = topo.map((s) => corredorDe.get(s.id)!.extensaoKm).sort((x, y) => x - y);
    console.info(
      `[IEA] topo do ranking (50): mediana do trecho ${kmTrecho[25]!.toFixed(2)} km · ` +
        `mediana do corredor ${kmCorredor[25]!.toFixed(2)} km · abaixo de 0,5 km ${kmCorredor.filter((k) => k < 0.5).length}`,
    );
    expect(kmCorredor[25]!).toBeCloseTo(MEDIANA_DO_TOPO_KM, 4);
    // Resíduo conhecido e DECLARADO (D-022): dois dos cinquenta (eram quatro, antes das propriedades reais do CAR, D-062)
    // continuam abaixo de 0,5 km. São ligações curtas entre duas bifurcações de verdade e pontas mortas — não há com o que
    // agregá-las sem mentir.
    expect(kmCorredor.filter((k) => k < 0.5)).toHaveLength(2);
  });
});

// Obras de perenização: a pergunta H1 respondida como LISTA (2026-11-21).
//
// A hipótese H1 diz "priorizar obras de perenização de estradas rurais pelas rotas de maior nº de propriedades
// e volume de produção". Até aqui o app respondia isso por trecho, e o trecho da base real é curto demais para
// ser obra (mediana 0,27 km): o gestor tinha de clicar em pedaços de estrada, um a um, para montar um plano.
// `corredores.ts` já resolvia a metade difícil — agrupar trechos contíguos, de mesmo revestimento, na estrada
// que de fato se obra — mas só o usava para contar a barra de lentes. Este módulo faz a outra metade: pontua
// cada corredor como OBRA, ordena, e escolhe um conjunto dentro de um orçamento.
//
// UMA OBRA É UM CORREDOR NÃO PAVIMENTADO. Perenizar é tornar a estrada transitável o ano todo (drenagem,
// readequação do leito, revestimento primário); numa via pavimentada isso não é obra. Corredores nascem com
// revestimento homogêneo (regra 1 de `corredores.ts`), então "pavimentada ou não" é UMA pergunta por corredor,
// sem média de superfície.
//
// O ORÇAMENTO É EM QUILÔMETROS, NÃO EM REAIS, de propósito. Nenhum dado do cenário traz custo de obra, e um
// orçamento em reais obrigaria a inventar um custo por km — um número que a demonstração não tem e que um
// gestor leria como estimativa. Quilômetro é a restrição que o dado sustenta; quem tem o custo unitário o
// multiplica (a tela oferece o campo, vazio por padrão).
//
// UMA PROPRIEDADE CONTA UMA VEZ. É a armadilha que `plano.ts` documenta (D-015): uma propriedade costuma
// depender de vários trechos, e somar por obra a contaria uma vez por obra. Aqui isso é mais agudo, porque
// obras vizinhas compartilham propriedades — então a seleção por orçamento mede o GANHO MARGINAL (só as
// propriedades ainda não atendidas), e não o valor isolado de cada obra. Sem isso o conjunto escolhido
// pareceria entregar mais do que entrega.
//
// A CALIBRAÇÃO ENTRA PELA NOTA (2026-11-21). Cada obra tem a NOTA dos seus trechos (média ponderada pela extensão),
// e a nota vem dos pesos. Antes, a ordem das obras não dependia deles: o parceiro mexia na calibração olhando as obras
// e nada mudava. Agora o ranking pode ordenar pela nota, e a seleção por orçamento aceita um PESO por obra que
// multiplica o ganho por km na hora de escolher — o ganho informado continua sendo o R$ real das propriedades novas.
//
// Camada pura: sem SDK, sem DOM, sem store.

import type { Corredor } from "./corredores";
import { ehCopiaParalela, type ContextoNormalizacao } from "./scoring";
import type { ClasseSuperficie, ClassePrioridade, SegmentoComScore, Upa } from "./types";

/**
 * Critérios de ordenação da lista de obras. `nota` segue a calibração de pesos; `indice` é o que H1 pede ao pé da
 * letra (propriedades e produção), e não muda com os pesos.
 */
export type CriterioObra = "nota" | "indice" | "retorno" | "producao" | "propriedades";

/**
 * Piso de extensão no retorno por km. Um corredor de 50 m com R$ 2 mi de produção teria "retorno" de
 * R$ 40 mi/km — número verdadeiro e inútil, porque ninguém licita 50 m. Abaixo do piso o corredor é medido
 * como se tivesse o piso. 0,5 km é o menor trecho que a base chama de "uma obra" na prática do Melhor Caminho
 * (hipótese de trabalho, a validar com o IEA: é parâmetro, não lei do domínio).
 */
export const PISO_KM_RETORNO = 0.5;

/**
 * Extensão mínima para um corredor ser CANDIDATO a obra (2026-11-21). Medido no cenário real: sem este corte,
 * um orçamento de 25 km escolhia 39 "obras" de 0,64 km em média, e o topo do retorno por km era um corredor de
 * 80 m — o afunilamento de que `corredores.ts` fala ("perenizar cem metros não é uma obra"). O piso do retorno
 * (`PISO_KM_RETORNO`) só amortecia o ranking; o toco continuava elegível e dominava a seleção.
 *
 * Corredor menor que isto NÃO some da análise: o trecho segue com score, no ranking de trechos e na ficha da
 * rota. Só deixa de ser proposto como obra por conta própria. Mesmo valor do piso, e é de propósito: o piso
 * dizia "abaixo disso a medida é enganosa", este diz "abaixo disso não é obra". Hipótese de trabalho, a validar
 * com o IEA — é parâmetro, não lei do domínio.
 */
export const KM_MINIMO_DA_OBRA = 0.5;

/**
 * Declive médio (%) a partir do qual a obra ganha o aviso de erosão. Estrada não pavimentada acima de ~8%
 * escoa a água pela própria pista, e a drenagem passa a ser o grosso da obra. É limiar de TRABALHO para a
 * demonstração, não norma técnica: o valor vem do cenário (`declividadeMediaPct`) e o corte é aqui, visível.
 */
export const DECLIVE_ALTO_PCT = 8;

/** Quantas obras entram no pool da seleção por orçamento (as de maior retorno isolado). */
export const POOL_DA_SELECAO = 400;

export interface Obra {
  /** Id do corredor de origem (`COR-00012`): estável para o mesmo cenário. */
  id: string;
  /** Trechos FÍSICOS da obra (cópias paralelas de fora), em ordem crescente de id. */
  segIds: readonly string[];
  extensaoKm: number;
  municipios: readonly string[];
  /** Homogênea no corredor por construção; nunca "Pavimentada" numa obra. */
  superficie: Exclude<ClasseSuperficie, "Pavimentada">;
  /** Propriedades distintas atendidas pela obra (união, sem dupla contagem). */
  nUpas: number;
  /** Valor anual, R$, da produção das propriedades distintas atendidas. Base LUPA 2016/17. */
  producaoValorRS: number;
  /** R$/ano por km de obra, com o piso `PISO_KM_RETORNO`. */
  retornoPorKm: number;
  /** 0–100: média de propriedades e produção, cada uma saturada no p95 das obras. Independe dos pesos. */
  indice: number;
  /**
   * 0–100: média das notas dos trechos, ponderada pela extensão — a nota da calibração aplicada à estrada inteira.
   * Média, e não o máximo: a obra perenizaria a estrada toda, e um gargalo de 270 m não faz de 5 km uma obra crítica
   * (o gargalo continua em `scoreMax`).
   */
  nota: number;
  /** Maior score entre os trechos da obra — o gargalo mais crítico que ela contém. */
  scoreMax: number;
  classeMax: ClassePrioridade;
  /** Quantos trechos da obra são de classe Crítica. */
  nCriticos: number;
  /** Declive médio, %, ponderado pela extensão. */
  declivePct: number;
  /** As propriedades atendidas, para a seleção medir ganho marginal. Não serializar. */
  upaIds: ReadonlySet<string>;
}

const porId = <T extends { id: string }>(a: T, b: T): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Percentil por posto (sem interpolar), sobre lista ordenada crescente. Vazia dá 0. */
function percentil(ordenado: readonly number[], p: number): number {
  if (ordenado.length === 0) return 0;
  const i = Math.min(ordenado.length - 1, Math.max(0, Math.ceil(p * ordenado.length) - 1));
  return ordenado[i]!;
}

/**
 * Transforma os corredores em obras. Descarta o que não é obra: corredor pavimentado, corredor sem nenhum
 * trecho físico (só cópias paralelas), corredor que não atende propriedade nenhuma — uma estrada sem
 * produção atrás dela pode ser prioridade de outra política, mas não é prioridade H1 — e corredor abaixo de
 * `KM_MINIMO_DA_OBRA`, que é afunilamento, não obra.
 *
 * `pontuados` traz TODOS os segmentos, cópias paralelas incluídas; elas saem aqui pelo mesmo critério que
 * `selectors.ts` usa para listas e somas, senão a extensão de um corredor dobraria onde a via tem aresta paralela.
 */
export function construirObras(
  corredores: readonly Corredor[],
  pontuados: readonly SegmentoComScore[],
  upas: readonly Upa[],
  ctx: ContextoNormalizacao,
): Obra[] {
  const segPorId = new Map(pontuados.map((s) => [s.id, s]));
  const valorDaUpa = new Map(upas.map((u) => [u.id, u.valorProducaoRS]));

  const parcial: Omit<Obra, "indice">[] = [];
  for (const c of corredores) {
    const segs: SegmentoComScore[] = [];
    for (const id of c.segIds) {
      const s = segPorId.get(id);
      if (s !== undefined && !ehCopiaParalela(s, ctx)) segs.push(s);
    }
    const primeiro = segs[0];
    if (primeiro === undefined || primeiro.classeSuperficie === "Pavimentada") continue;

    const upaIds = new Set<string>();
    let km = 0;
    let declive = 0;
    let scoreMax = -1;
    let classeMax: ClassePrioridade = primeiro.classe;
    let nCriticos = 0;
    let notaKm = 0;
    for (const s of segs) {
      km += s.extensaoKm;
      notaKm += s.score * s.extensaoKm;
      declive += s.declividadeMediaPct * s.extensaoKm;
      for (const u of s.upasAtendidas) upaIds.add(u);
      if (s.score > scoreMax) {
        scoreMax = s.score;
        classeMax = s.classe;
      }
      if (s.classe === "Crítica") nCriticos++;
    }
    if (upaIds.size === 0 || km < KM_MINIMO_DA_OBRA) continue;
    let valor = 0;
    for (const u of upaIds) valor += valorDaUpa.get(u) ?? 0;

    parcial.push({
      id: c.id,
      segIds: segs.map((s) => s.id),
      extensaoKm: km,
      municipios: c.municipios,
      superficie: primeiro.classeSuperficie,
      nUpas: upaIds.size,
      producaoValorRS: valor,
      retornoPorKm: valor / Math.max(km, PISO_KM_RETORNO),
      nota: Math.round(km > 0 ? notaKm / km : segs.reduce((t, s) => t + s.score, 0) / segs.length),
      scoreMax,
      classeMax,
      nCriticos,
      // Corredor de extensão zero (trechos de 0,0 km existem na base): média simples, não divisão por zero.
      declivePct: km > 0 ? declive / km : segs.reduce((t, s) => t + s.declividadeMediaPct, 0) / segs.length,
      upaIds,
    });
  }

  const p95Upas = percentil(parcial.map((o) => o.nUpas).sort((a, b) => a - b), 0.95);
  const p95Valor = percentil(parcial.map((o) => o.producaoValorRS).sort((a, b) => a - b), 0.95);
  const satura = (x: number, p: number): number => (p > 0 ? Math.min(1, x / p) : 0);

  return parcial.map((o) => ({
    ...o,
    indice: Math.round(50 * (satura(o.nUpas, p95Upas) + satura(o.producaoValorRS, p95Valor))),
  }));
}

const CHAVES: Record<CriterioObra, (o: Obra) => number> = {
  nota: (o) => o.nota,
  indice: (o) => o.indice,
  retorno: (o) => o.retornoPorKm,
  producao: (o) => o.producaoValorRS,
  propriedades: (o) => o.nUpas,
};

/**
 * Nova lista, da maior para a menor pelo critério. O desempate é em CASCATA e termina no id, para a ordem ser
 * reproduzível (C-5): `indice` satura no p95, então dezenas de obras empatam em 100 e é o valor da produção
 * que as separa — sem isso a "primeira obra" dependeria da ordem de entrada.
 */
export function ordenarObras(obras: readonly Obra[], por: CriterioObra): Obra[] {
  const chave = CHAVES[por];
  return [...obras].sort((a, b) => chave(b) - chave(a) || b.producaoValorRS - a.producaoValorRS || b.nUpas - a.nUpas || porId(a, b));
}

/** Um passo da seleção: o que ESTA obra acrescentou ao que as anteriores já atendiam. */
export interface PassoDaSelecao {
  obra: Obra;
  /** Propriedades que só esta obra, entre as escolhidas até aqui, passou a atender. */
  novasUpas: number;
  /** Valor, R$/ano, dessas propriedades novas. É o que a tela chama de "ganho" da obra. */
  ganhoRS: number;
  /** Quilômetros somados até este passo, inclusive. */
  kmAcumulado: number;
  /** Propriedades distintas atendidas até este passo, inclusive. */
  upasAcumuladas: number;
  /** Valor distinto, R$/ano, até este passo, inclusive. */
  valorAcumuladoRS: number;
}

export interface SelecaoPorOrcamento {
  /** Na ordem em que foram escolhidas: a primeira é a de melhor ganho por km (ponderado pelo `peso`, se houver). */
  escolhidas: readonly Obra[];
  /** Os mesmos passos, com o ganho marginal e o acumulado de cada um. Mesma ordem de `escolhidas`. */
  passos: readonly PassoDaSelecao[];
  kmTotal: number;
  /** Propriedades distintas atendidas pelo conjunto. NÃO é a soma de `nUpas`. */
  nUpas: number;
  /** Valor distinto, R$/ano. NÃO é a soma de `producaoValorRS`. */
  producaoValorRS: number;
  /** Quilômetros do orçamento que nenhuma obra restante coube em usar. */
  sobraKm: number;
}

/**
 * Escolhe obras até esgotar `kmDisponivel`, sempre a de maior GANHO MARGINAL por km: o valor das propriedades
 * que o conjunto ainda não atende, dividido pela extensão (com o piso). Guloso, e não ótimo — o problema é uma
 * mochila de cobertura, NP-difícil —, mas o guloso é o que um planejador faria à mão e o que se consegue
 * explicar na tela; a garantia clássica (1 − 1/e) vale para a parte de cobertura.
 *
 * Só entram no pool as `POOL_DA_SELECAO` obras de maior retorno isolado: o ganho marginal só cai com o que já
 * foi escolhido, então uma obra fora do topo isolado não chega ao topo marginal.
 *
 * Uma obra maior que a sobra do orçamento é PULADA, não corta a seleção: cabe uma menor depois dela.
 *
 * `peso` multiplica o ganho por km NA ESCOLHA (o painel passa `nota / 100`, a calibração): entre ganhos parecidos,
 * passa à frente a obra que os pesos dizem importar mais. Não entra no que se informa — `ganhoRS` e os acumulados
 * seguem em R$ reais. Sem `peso`, todas valem 1 e a escolha é só pelo ganho. O pool segue a mesma régua.
 */
export function selecionarPorOrcamento(
  obras: readonly Obra[],
  kmDisponivel: number,
  valorDaUpa: ReadonlyMap<string, number>,
  peso: (o: Obra) => number = () => 1,
): SelecaoPorOrcamento {
  const pesoValido = (o: Obra): number => {
    const p = peso(o);
    return Number.isFinite(p) && p > 0 ? p : 0;
  };
  const pool = [...obras]
    .sort((a, b) => b.retornoPorKm * pesoValido(b) - a.retornoPorKm * pesoValido(a) || b.producaoValorRS - a.producaoValorRS || b.nUpas - a.nUpas || porId(a, b))
    .slice(0, POOL_DA_SELECAO);
  const atendidas = new Set<string>();
  const passos: PassoDaSelecao[] = [];
  const restantes = new Set(pool);
  let kmUsado = 0;
  let valor = 0;

  /** Valor e quantidade das propriedades que `o` acrescentaria ao que já está atendido. */
  const ganhoDe = (o: Obra): { valor: number; n: number } => {
    let v = 0;
    let n = 0;
    for (const u of o.upaIds)
      if (!atendidas.has(u)) {
        v += valorDaUpa.get(u) ?? 0;
        n++;
      }
    return { valor: v, n };
  };

  for (;;) {
    const sobra = kmDisponivel - kmUsado;
    let melhor: Obra | undefined;
    let melhorPorKm = 0;
    let melhorGanho = { valor: 0, n: 0 };
    for (const o of restantes) {
      if (o.extensaoKm > sobra) continue;
      const g = ganhoDe(o);
      if (g.valor <= 0) continue;
      const porKm = (g.valor * pesoValido(o)) / Math.max(o.extensaoKm, PISO_KM_RETORNO);
      if (porKm <= 0) continue;
      if (porKm > melhorPorKm || (porKm === melhorPorKm && melhor !== undefined && porId(o, melhor) < 0)) {
        melhor = o;
        melhorPorKm = porKm;
        melhorGanho = g;
      }
    }
    if (melhor === undefined) break;
    restantes.delete(melhor);
    kmUsado += melhor.extensaoKm;
    valor += melhorGanho.valor;
    for (const u of melhor.upaIds) atendidas.add(u);
    passos.push({
      obra: melhor,
      novasUpas: melhorGanho.n,
      ganhoRS: melhorGanho.valor,
      kmAcumulado: kmUsado,
      upasAcumuladas: atendidas.size,
      valorAcumuladoRS: valor,
    });
  }

  return {
    escolhidas: passos.map((p) => p.obra),
    passos,
    kmTotal: kmUsado,
    nUpas: atendidas.size,
    producaoValorRS: valor,
    sobraKm: Math.max(0, kmDisponivel - kmUsado),
  };
}

/** O que a obra costuma envolver, por revestimento, mais o aviso de erosão. Texto de apoio, não projeto. */
export function intervencaoSugerida(o: Pick<Obra, "superficie" | "declivePct">): string {
  const base = o.superficie === "Terra" ? "Revestimento primário e drenagem" : "Readequação do revestimento e drenagem";
  return o.declivePct >= DECLIVE_ALTO_PCT ? `${base} · atenção à erosão (declive alto)` : base;
}

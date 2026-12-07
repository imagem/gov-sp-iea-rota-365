// Interdição: "e se esta via for interditada?" (2026-11-21).
//
// O mapa mostrava onde a malha é crítica, mas não respondia a pergunta que o gestor faz no dia em que a chuva leva
// uma ponte: QUEM fica sem sair, e quem sai mais tarde? A resposta já cabia nos módulos existentes — o grafo
// (`graph.ts`) calcula caminho mínimo, e cada propriedade já tem o tempo até a sede do seu município. Este módulo só
// fecha vias nesse grafo e refaz a conta.
//
// O QUE É "AFETADA". Uma propriedade é afetada quando o tempo até a sede do seu município SOBE depois de fechar as vias,
// e tem três graus, na régua que o próprio F3 usa (`LIMITE_ALTERNATIVA`, duas vezes o tempo original):
//   · ISOLADA        — não há mais caminho nenhum. É a categoria que importa: a produção não sai.
//   · DESVIO LONGO   — chega, mas o tempo mais que dobra. Para leite e hortaliça isso é perda, não incômodo.
//   · DESVIO CURTO   — chega com acréscimo menor. Custa tempo e dinheiro de frete; não corta a cadeia.
// Isoladas NÃO entram na média de acréscimo: a média de um conjunto com infinito é infinito, e esconderia o quanto
// custa o desvio de quem ainda chega.
//
// QUEM JÁ NÃO TINHA ACESSO NÃO ENTRA. Propriedade sem caminho até a sede ANTES da interdição (as 112 ilhas da base) não
// foi isolada por ela, e contá-la inflaria o efeito. É contada à parte (`semAcessoAntes`) para a tela poder dizê-lo.
//
// A VIA FÍSICA, NÃO O ID. Trechos entre o mesmo par de nós são a mesma estrada (`Grafo.grupo`): fechar um fecha os
// paralelos, como `caminhoMinimo` já faz ao excluir.
//
// CUSTO. Só os municípios que têm propriedade com a via fechada no caminho mínimo são refeitos (um Dijkstra cada, ~7 ms na
// base real) — a lista vem de `upasAtendidas` dos trechos interditados. As árvores de partida (sem interdição) ficam em cache.
// O grafo NUNCA é alterado: o bloqueio vale por chamada, então simular A e depois B é o mesmo que simular B.
//
// Camada pura: sem SDK, sem DOM, sem store.

import { VELOCIDADE_ACESSO_KMH } from "../config/app.config";
import { LIMITE_ALTERNATIVA, caminhoMinimo, custosDesde, custosDesdeSem, type Grafo } from "./graph";
import type { Cadeia, SegmentoRota, Upa } from "./types";

export type EfeitoDaInterdicao = "isolada" | "desvio-longo" | "desvio-curto";

/** O que o simulador lê de uma propriedade. Estrutural de propósito: a fixture de teste satisfaz. */
export type UpaDaSimulacao = Pick<Upa, "id" | "municipio" | "cadeia" | "valorProducaoRS" | "noAcessoId" | "distRotaM"> & {
  tempoSedeMin?: number;
};

/** Trechos com a lista de propriedades que os usam no caminho mínimo (`SegmentoDerivado.upasAtendidas`). */
export type SegmentoComAtendidas = Pick<SegmentoRota, "id" | "upasAtendidas">;

/** Algo que se pode interditar: um corredor, uma obra, um trecho avulso. */
export interface CandidatoInterdicao {
  id: string;
  segIds: readonly string[];
}

export interface PropriedadeAfetada {
  upaId: string;
  municipio: string;
  cadeia: Cadeia;
  valorRS: number;
  /** Minutos até a sede, com a via aberta. */
  antesMin: number;
  /** Minutos até a sede com a via fechada; `Infinity` quando isolada. */
  depoisMin: number;
  /** `Infinity` quando isolada. */
  acrescimoMin: number;
  /** `Infinity` quando isolada. */
  acrescimoPct: number;
  efeito: EfeitoDaInterdicao;
}

export interface TotalPorMunicipio {
  municipio: string;
  nAtingidas: number;
  nIsoladas: number;
  valorRS: number;
}

export interface TotalPorCadeia {
  cadeia: Cadeia;
  nAtingidas: number;
  nIsoladas: number;
  valorRS: number;
}

export interface ResultadoInterdicao {
  /** Trechos FÍSICOS fechados, paralelos incluídos. 0 quando nenhum id existia. */
  trechosFisicos: number;
  /** Extensão dos trechos pedidos (sem somar os paralelos: é a mesma estrada). */
  extensaoKm: number;
  nAtingidas: number;
  nIsoladas: number;
  nDesvioLongo: number;
  nDesvioCurto: number;
  /** Valor anual, R$, da produção das propriedades isoladas. */
  valorIsoladoRS: number;
  /** Valor anual, R$, da produção das que chegam por desvio (longo ou curto). */
  valorEmDesvioRS: number;
  /** Média do acréscimo, em minutos, sobre quem ainda chega. 0 quando ninguém desvia. */
  acrescimoMedioMin: number;
  acrescimoMaxMin: number;
  /** Propriedades que já não chegavam à sede antes da interdição: fora de todas as contas acima. */
  semAcessoAntes: number;
  /** Isoladas primeiro (maior valor antes); depois desvios, do maior acréscimo para o menor. */
  afetadas: readonly PropriedadeAfetada[];
  porMunicipio: readonly TotalPorMunicipio[];
  porCadeia: readonly TotalPorCadeia[];
}

export interface Simulador {
  simular(segIds: readonly string[]): ResultadoInterdicao;
  /** O caminho da sede até a propriedade, antes e depois. `null` se a propriedade não existe ou já não tinha caminho. */
  caminhosDe(upaId: string, segIds: readonly string[]): { antes: string[]; depois: string[] | null } | null;
}

const EPSILON_MIN = 1e-9;

const porIdAsc = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Ordem de leitura: isoladas (maior valor antes), depois desvios do maior acréscimo para o menor; o id desempata (C-5). */
function compararAfetadas(a: PropriedadeAfetada, b: PropriedadeAfetada): number {
  const ia = a.efeito === "isolada";
  const ib = b.efeito === "isolada";
  if (ia !== ib) return ia ? -1 : 1;
  if (ia) return b.valorRS - a.valorRS || porIdAsc(a.upaId, b.upaId);
  return b.acrescimoMin - a.acrescimoMin || porIdAsc(a.upaId, b.upaId);
}

/**
 * Prepara a simulação sobre uma malha. `segmentos` é quem carrega `upasAtendidas`: o `g.segmentos` do grafo vem de
 * `construirGrafo` com esses campos zerados, então o chamador passa os segmentos do cenário (ou o `g.segmentos` de
 * depois de `atribuirUpasASegmentos`).
 */
export function criarSimulador(g: Grafo, upas: readonly UpaDaSimulacao[], segmentos: readonly SegmentoComAtendidas[]): Simulador {
  const upaPorId = new Map(upas.map((u) => [u.id, u]));
  const atendidasPorSeg = new Map(segmentos.map((s) => [s.id, s.upasAtendidas]));
  const sedePorMunicipio = new Map<string, string>();
  for (const n of g.nos) if (n.sedeDe !== undefined && !sedePorMunicipio.has(n.sedeDe)) sedePorMunicipio.set(n.sedeDe, n.id);

  // Trechos de cada via física. O grupo é o índice do primeiro trecho do par, então via de um trecho só é ele mesmo.
  const membros = new Map<number, number[]>();
  g.grupo.forEach((gr, i) => {
    const lista = membros.get(gr);
    if (lista) lista.push(i);
    else membros.set(gr, [i]);
  });
  const membrosDe = (grupo: number): readonly number[] => membros.get(grupo) ?? [grupo];

  const semAcessoAntes = upas.reduce((n, u) => n + (u.tempoSedeMin !== undefined && !Number.isFinite(u.tempoSedeMin) ? 1 : 0), 0);

  const base = new Map<string, Float64Array>();
  const arvoreBase = (municipio: string): Float64Array | null => {
    const feita = base.get(municipio);
    if (feita !== undefined) return feita;
    const sede = sedePorMunicipio.get(municipio);
    if (sede === undefined) return null;
    const d = custosDesde(g, sede);
    if (d !== null) base.set(municipio, d);
    return d;
  };

  const acessoMin = (u: UpaDaSimulacao): number => (u.distRotaM / 1000 / VELOCIDADE_ACESSO_KMH) * 60;

  function simular(segIds: readonly string[]): ResultadoInterdicao {
    const validos = [...new Set(segIds)].filter((id) => g.indiceSegmento.has(id));
    const grupos = new Set(validos.map((id) => g.grupo[g.indiceSegmento.get(id)!]!));
    let trechosFisicos = 0;
    for (const gr of grupos) trechosFisicos += membrosDe(gr).length;
    const extensaoKm = validos.reduce((t, id) => t + g.segmentos[g.indiceSegmento.get(id)!]!.extensaoKm, 0);

    // Candidatas: quem tem a via fechada no caminho mínimo. Todas as outras mantêm o caminho e, portanto, o tempo.
    const candidatas = new Set<string>();
    for (const gr of grupos)
      for (const i of membrosDe(gr)) for (const uid of atendidasPorSeg.get(g.segmentos[i]!.id) ?? []) candidatas.add(uid);

    const porMun = new Map<string, UpaDaSimulacao[]>();
    for (const uid of candidatas) {
      const u = upaPorId.get(uid);
      if (u === undefined) continue;
      const lista = porMun.get(u.municipio);
      if (lista) lista.push(u);
      else porMun.set(u.municipio, [u]);
    }

    const afetadas: PropriedadeAfetada[] = [];
    for (const [municipio, lista] of porMun) {
      const d0 = arvoreBase(municipio);
      const sede = sedePorMunicipio.get(municipio);
      if (d0 === null || sede === undefined) continue;
      const d1 = custosDesdeSem(g, sede, validos);
      if (d1 === null) continue;
      for (const u of lista) {
        const no = g.indiceNo.get(u.noAcessoId);
        if (no === undefined || !Number.isFinite(d0[no]!)) continue; // já sem acesso: não é efeito da interdição
        const acesso = acessoMin(u);
        const antesMin = d0[no]! + acesso;
        const depoisMin = d1[no]! + acesso;
        const isolada = !Number.isFinite(depoisMin);
        if (!isolada && depoisMin - antesMin <= EPSILON_MIN) continue;
        const acrescimoMin = depoisMin - antesMin;
        afetadas.push({
          upaId: u.id,
          municipio: u.municipio,
          cadeia: u.cadeia,
          valorRS: u.valorProducaoRS,
          antesMin,
          depoisMin,
          acrescimoMin,
          acrescimoPct: antesMin > 0 ? (acrescimoMin / antesMin) * 100 : Number.POSITIVE_INFINITY,
          efeito: isolada ? "isolada" : depoisMin > LIMITE_ALTERNATIVA * antesMin ? "desvio-longo" : "desvio-curto",
        });
      }
    }
    afetadas.sort(compararAfetadas);

    let nIsoladas = 0;
    let nDesvioLongo = 0;
    let nDesvioCurto = 0;
    let valorIsoladoRS = 0;
    let valorEmDesvioRS = 0;
    let somaAcrescimo = 0;
    let acrescimoMaxMin = 0;
    const mun = new Map<string, TotalPorMunicipio>();
    const cad = new Map<Cadeia, TotalPorCadeia>();
    for (const a of afetadas) {
      const isolada = a.efeito === "isolada";
      if (isolada) {
        nIsoladas++;
        valorIsoladoRS += a.valorRS;
      } else {
        if (a.efeito === "desvio-longo") nDesvioLongo++;
        else nDesvioCurto++;
        valorEmDesvioRS += a.valorRS;
        somaAcrescimo += a.acrescimoMin;
        if (a.acrescimoMin > acrescimoMaxMin) acrescimoMaxMin = a.acrescimoMin;
      }
      const m = mun.get(a.municipio) ?? { municipio: a.municipio, nAtingidas: 0, nIsoladas: 0, valorRS: 0 };
      m.nAtingidas++;
      m.valorRS += a.valorRS;
      if (isolada) m.nIsoladas++;
      mun.set(a.municipio, m);
      const c = cad.get(a.cadeia) ?? { cadeia: a.cadeia, nAtingidas: 0, nIsoladas: 0, valorRS: 0 };
      c.nAtingidas++;
      c.valorRS += a.valorRS;
      if (isolada) c.nIsoladas++;
      cad.set(a.cadeia, c);
    }
    const nDesvio = nDesvioLongo + nDesvioCurto;

    return {
      trechosFisicos,
      extensaoKm,
      nAtingidas: afetadas.length,
      nIsoladas,
      nDesvioLongo,
      nDesvioCurto,
      valorIsoladoRS,
      valorEmDesvioRS,
      acrescimoMedioMin: nDesvio > 0 ? somaAcrescimo / nDesvio : 0,
      acrescimoMaxMin,
      semAcessoAntes,
      afetadas,
      porMunicipio: [...mun.values()].sort(
        (a, b) => b.nIsoladas - a.nIsoladas || b.nAtingidas - a.nAtingidas || b.valorRS - a.valorRS || porIdAsc(a.municipio, b.municipio),
      ),
      porCadeia: [...cad.values()].sort((a, b) => b.valorRS - a.valorRS || porIdAsc(a.cadeia, b.cadeia)),
    };
  }

  function caminhosDe(upaId: string, segIds: readonly string[]): { antes: string[]; depois: string[] | null } | null {
    const u = upaPorId.get(upaId);
    if (u === undefined) return null;
    const sede = sedePorMunicipio.get(u.municipio);
    if (sede === undefined) return null;
    const antes = caminhoMinimo(g, sede, u.noAcessoId);
    if (antes === null) return null;
    const depois = caminhoMinimo(g, sede, u.noAcessoId, segIds);
    return { antes: antes.segIds, depois: depois === null ? null : depois.segIds };
  }

  return { simular, caminhosDe };
}

/**
 * Os `n` candidatos que mais propriedades distintas atendem. Só vale a pena simular o fechamento de via que alguém usa, e
 * simular as 12.931 do cenário real custaria ~20 s: o topo por propriedades atendidas é onde o efeito está. Empate pelo id.
 * É heurística, e a tela diz quantos candidatos foram examinados.
 */
export function candidatosCriticos<T extends CandidatoInterdicao>(
  candidatos: readonly T[],
  segmentos: readonly SegmentoComAtendidas[],
  n: number,
): T[] {
  const atendidasPorSeg = new Map(segmentos.map((s) => [s.id, s.upasAtendidas]));
  const pontuados = candidatos.map((c) => {
    const upas = new Set<string>();
    for (const sid of c.segIds) for (const uid of atendidasPorSeg.get(sid) ?? []) upas.add(uid);
    return { c, n: upas.size };
  });
  return pontuados
    .filter((p) => p.n > 0)
    .sort((a, b) => b.n - a.n || porIdAsc(a.c.id, b.c.id))
    .slice(0, Math.max(0, n))
    .map((p) => p.c);
}

export interface ItemDoRanking {
  id: string;
  segIds: readonly string[];
  resultado: ResultadoInterdicao;
}

/** Do pior para o menos pior: mais propriedades ISOLADAS, depois mais valor afetado (isolado ou em desvio), depois o id. */
export function compararItens(a: ItemDoRanking, b: ItemDoRanking): number {
  const ra = a.resultado;
  const rb = b.resultado;
  return (
    rb.nIsoladas - ra.nIsoladas ||
    rb.valorIsoladoRS + rb.valorEmDesvioRS - (ra.valorIsoladoRS + ra.valorEmDesvioRS) ||
    porIdAsc(a.id, b.id)
  );
}

/**
 * Simula cada candidato e ordena pelo critério de `compararItens`. O que não afeta ninguém sai da lista — não é ponto
 * crítico. A tela, que calcula aos poucos para não travar, usa `compararItens` diretamente.
 */
export function rankearInterdicoes(sim: Simulador, candidatos: readonly CandidatoInterdicao[]): ItemDoRanking[] {
  const itens: ItemDoRanking[] = [];
  for (const c of candidatos) {
    const resultado = sim.simular(c.segIds);
    if (resultado.nAtingidas > 0) itens.push({ id: c.id, segIds: c.segIds, resultado });
  }
  return itens.sort(compararItens);
}

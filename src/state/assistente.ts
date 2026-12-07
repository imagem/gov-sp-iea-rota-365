// Assistente determinístico (Bloco X, D-046). Traduz texto livre para uma intenção do despacho e
// despacha por `aplicarIntencao()` — o ponto ÚNICO de escrita de estado (X-001). Não há modelo, não há
// rede, não há geração de texto: há uma tabela de palavras, um reconhecedor de entidades conhecidas e
// um limiar. Q-001/FASE2 recusou o modelo conversacional por escrito, e a recusa continua de pé.
//
// AS TRÊS REGRAS QUE ESTE MÓDULO EXISTE PARA CUMPRIR:
//
// 1. O REPERTÓRIO É DERIVADO, NÃO ESCRITO À MÃO (X-003). As fichas saem de `TABELA_DE_DESPACHO`, e o
//    rótulo de cada uma vem de um `Record<IntencaoId, …>` — acrescentar uma intenção sem rótulo é erro
//    de COMPILAÇÃO, e a ficha aparece na tela sem ninguém editar a interface.
//
// 2. ABAIXO DO LIMIAR ELE DIZ QUE NÃO SABE (X-005, D-046). "Não sei responder isso. Sei responder: …"
//    com as TRÊS intenções mais próximas, clicáveis. Resposta genérica de preenchimento é proibida: um
//    assistente que responde qualquer coisa a qualquer coisa ensina a não confiar nele.
//
// 3. ELE NÃO FORMATA NÚMERO NENHUM (X-006, C-19). A resposta diz o que foi feito e manda olhar a
//    página; os números são da página, que é a fonte deles. Os únicos algarismos que aparecem na
//    resposta são os que a própria pessoa digitou, devolvidos como parâmetro.
//
// E uma regra herdada do despacho, que está escrita lá e cumprida aqui: quem monta o pedido consulta
// `paramsNaoConsumidos` ANTES de despachar. "Rotas de café em Tanabi" é um pedido razoável que não cabe
// no vocabulário — nenhuma entrada consome `cadeia` e `municipio` juntos —, e a resposta certa é dizer
// isso, não despachar e deixar o parâmetro ser engolido.

import { MUNICIPIOS } from "../config/municipios";
import { CADEIAS_ORDEM, NOME_DA_CADEIA } from "../domain/cadeias";
import type { Cadeia } from "../domain/types";
import {
  TABELA_DE_DESPACHO,
  aplicarIntencao,
  paramsNaoConsumidos,
  type IntencaoId,
  type ParamsDeIntencao,
} from "./despacho";

/** O selo do assistente (Q-002/FASE2, X-007). O texto é exigido literalmente; não reescreva. */
export const SELO_DO_ASSISTENTE =
  "camadas: reais quando publicadas (portal São Paulo); interpretação de linguagem natural: determinística local";

/** Quanto vale uma palavra-chave reconhecida que VÁRIAS intenções compartilham. */
export const PESO_PALAVRA = 2;
/**
 * Quanto vale uma palavra que pertence a UMA intenção só. Vale o dobro, e a razão é de evidência, não
 * de ajuste fino: "rota" e "trecho" aparecem em metade do repertório e não distinguem nada; "erosão",
 * "alternativa" e "perenização" apontam para um lugar só.
 *
 * Isto saiu de um teste que reprovou: "trechos sem rota alternativa" — o exemplo da própria ficha —
 * empatava com "as rotas mais prioritárias de um município", porque as duas tinham duas palavras
 * genéricas, e o desempate pela ordem da tabela entregava a pergunta à intenção errada. A saída fácil
 * seria mexer nas listas até o caso passar; pesar a exclusividade resolve a classe inteira.
 */
export const PESO_PALAVRA_EXCLUSIVA = 4;
/** Quanto vale uma entidade conhecida que a intenção consome. Vale mais: entidade é evidência forte. */
export const PESO_ENTIDADE = 3;
/** Abaixo disto o assistente não executa — ele diz que não sabe (X-004, X-005). */
export const LIMIAR = 4;
/** Quantas intenções vizinhas a resposta de "não sei" oferece. Três, por D-046. */
export const VIZINHAS = 3;

interface VerbeteDoRepertorio {
  /** O que a intenção responde, em uma linha, na voz da pergunta do gestor. */
  readonly rotulo: string;
  /** Uma frase que FUNCIONA se digitada. O teste executa todas elas. */
  readonly exemplo: string;
  /** Palavras que apontam para esta intenção, já normalizadas (sem acento, minúsculas). */
  readonly palavras: readonly string[];
}

/**
 * O vocabulário. É `Record<IntencaoId, …>` de propósito: uma intenção nova em `TABELA_DE_DESPACHO`
 * sem verbete aqui NÃO COMPILA. É assim que X-003 se sustenta sem ninguém lembrar de nada.
 */
export const REPERTORIO: Readonly<Record<IntencaoId, VerbeteDoRepertorio>> = {
  "top-rotas-por-municipio": {
    rotulo: "As rotas mais prioritárias de um município",
    exemplo: "rotas prioritárias de Tanabi",
    palavras: ["rota", "rotas", "trecho", "trechos", "prioritaria", "prioritarias", "prioridade", "ranking", "municipio"],
  },
  "rotas-por-cadeia": {
    rotulo: "As rotas que escoam uma cadeia produtiva",
    exemplo: "rotas do leite",
    palavras: ["rota", "rotas", "trecho", "trechos", "escoa", "escoam", "escoamento", "cadeia", "produtiva"],
  },
  "upas-fora-de-tempo": {
    rotulo: "As propriedades fora do limiar de tempo até a sede",
    exemplo: "propriedades a mais de 30 min da sede",
    palavras: ["tempo", "limiar", "minuto", "minutos", "min", "longe", "distante", "distantes", "sede", "fora", "acesso", "cobertura"],
  },
  "clusters-de-porte": {
    rotulo: "As concentrações de propriedades por porte",
    exemplo: "concentrações de porte",
    palavras: ["cluster", "clusters", "concentracao", "concentracoes", "porte", "aglomerado", "aglomerados"],
  },
  "upas-por-cultura-e-altitude": {
    rotulo: "As propriedades de uma cadeia numa faixa de altitude",
    exemplo: "café entre 400 e 600 m",
    palavras: ["altitude", "altura", "metro", "metros", "faixa", "aptidao", "cultura", "entre"],
  },
  "upas-nao-atendidas-por-cadeia": {
    rotulo: "As propriedades que ninguém consegue coletar numa cadeia",
    exemplo: "propriedades não atendidas de leite",
    // Sem o "nao" solto: ele aparece em meia pergunta da língua ("rotas que não têm desvio") e puxaria
    // esta intenção para perguntas que são de outra. "atendidas" e "coleta" é que são o assunto.
    palavras: ["atendida", "atendidas", "coleta", "coletar", "ninguem", "alcanca", "alcancadas"],
  },
  "corredores-criticos": {
    rotulo: "Os corredores em prioridade crítica",
    exemplo: "corredores críticos",
    palavras: ["corredor", "corredores", "critico", "criticos", "critica", "criticas"],
  },
  "trechos-sem-rota-alternativa": {
    rotulo: "Os trechos sem rota alternativa",
    exemplo: "trechos sem rota alternativa",
    // Sem o "sem" solto, pela mesma razão do "nao" acima: preposição não é assunto. Mas "rota" e
    // "trecho" SIM, porque a pergunta é sobre eles — e é a exclusiva "alternativa" que desempata
    // contra as outras intenções de trecho. Reivindicar só a palavra rara deixava o exemplo da ficha
    // empatado com "as rotas mais prioritárias de um município", e perdendo na ordem da tabela.
    palavras: ["alternativa", "alternativas", "desvio", "unica", "unico", "dependem", "dependencia", "rota", "rotas", "trecho", "trechos"],
  },
  "upas-em-risco-de-erosao": {
    rotulo: "As propriedades em risco de erosão",
    exemplo: "risco de erosão",
    palavras: ["erosao", "risco", "declividade", "solo", "ambiental"],
  },
  "plano-atual": {
    rotulo: "O plano de perenização como ele está",
    exemplo: "plano atual",
    palavras: ["plano", "perenizacao", "escolhidos", "selecionados", "atual"],
  },
};

export interface Ficha extends VerbeteDoRepertorio {
  readonly intencao: IntencaoId;
}

/**
 * As fichas do repertório, DERIVADAS da tabela de despacho — não de uma lista escrita na interface
 * (X-003). A ordem é a de `TABELA_DE_DESPACHO`, que é a ordem em que as intenções foram pensadas.
 */
export const FICHAS: readonly Ficha[] = (Object.keys(TABELA_DE_DESPACHO) as IntencaoId[]).map((intencao) => ({
  intencao,
  ...REPERTORIO[intencao],
}));

/** Minúsculas, sem acento, sem pontuação: a forma em que palavras e entidades são comparadas. */
export function normalizar(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export interface Entidades {
  /** Nome do município exatamente como `MUNICIPIOS` o grafa, ou `null`. */
  readonly municipio: string | null;
  readonly cadeia: Cadeia | null;
  /** A palavra que a pessoa usou para a cadeia, para a resposta devolver o termo DELA. */
  readonly termoDaCadeia: string | null;
  readonly minutos: number | null;
  readonly altMinM: number | null;
  readonly altMaxM: number | null;
}

const MUNICIPIOS_NORMALIZADOS = MUNICIPIOS.map((m) => ({ nome: m.nome, chave: normalizar(m.nome) }))
  // Do nome mais longo para o mais curto: "São José do Rio Preto" antes de "Rio Preto" hipotético, para
  // o reconhecedor não casar o pedaço quando o inteiro está lá.
  .sort((a, b) => b.chave.length - a.chave.length);

/**
 * Entidades conhecidas (X-004): os 24 municípios, as 8 cadeias e números COM UNIDADE.
 *
 * Número sem unidade é ignorado de propósito. "Tanabi 30" não diz se 30 é minuto, metro ou quilômetro,
 * e adivinhar é exatamente o tipo de preenchimento que D-046 proíbe — o assistente prefere não saber.
 */
export function extrairEntidades(texto: string): Entidades {
  const t = normalizar(texto);
  const municipio = MUNICIPIOS_NORMALIZADOS.find((m) => t.includes(m.chave))?.nome ?? null;
  const cadeia = CADEIAS_ORDEM.find((c) => t.includes(normalizar(c))) ?? null;
  const termoDaCadeia = cadeia === null ? null : normalizar(cadeia);
  const min = /(\d{1,3})\s*(?:min|minuto|minutos)\b/.exec(t);
  const minutos = min === null ? null : Number(min[1]);
  // Faixa de altitude: "entre 400 e 600 m". Um valor só não vira faixa — "acima de 600 m" precisaria de
  // um teto que ninguém disse, e inventá-lo seria preenchimento.
  const faixa = /entre\s+(\d{2,4})\s*(?:m|metro|metros)?\s+e\s+(\d{2,4})\s*(?:m|metro|metros)\b/.exec(t);
  const a = faixa === null ? null : Number(faixa[1]);
  const b = faixa === null ? null : Number(faixa[2]);
  return {
    municipio,
    cadeia,
    termoDaCadeia,
    minutos: Number.isFinite(minutos) ? minutos : null,
    altMinM: a !== null && b !== null ? Math.min(a, b) : null,
    altMaxM: a !== null && b !== null ? Math.max(a, b) : null,
  };
}

/** Os parâmetros que as entidades sugerem para uma intenção — só os que ELA consome. */
export function paramsPara(intencao: IntencaoId, e: Entidades): ParamsDeIntencao {
  const { consome } = TABELA_DE_DESPACHO[intencao];
  const p: ParamsDeIntencao = {};
  if (consome.includes("municipio") && e.municipio !== null) p.municipio = e.municipio;
  if (consome.includes("cadeia") && e.cadeia !== null) p.cadeia = e.cadeia;
  if (consome.includes("tempoLimiteMin") && e.minutos !== null) p.tempoLimiteMin = e.minutos;
  if (consome.includes("altMinM") && e.altMinM !== null) p.altMinM = e.altMinM;
  if (consome.includes("altMaxM") && e.altMaxM !== null) p.altMaxM = e.altMaxM;
  return p;
}

/**
 * Em quantas fichas cada palavra aparece. Calculado UMA vez, do próprio repertório: acrescentar uma
 * intenção recalcula os pesos sozinho, sem ninguém reclassificar palavra nenhuma à mão.
 */
const FICHAS_POR_PALAVRA: ReadonlyMap<string, number> = (() => {
  const conta = new Map<string, number>();
  for (const f of FICHAS) for (const p of new Set(f.palavras)) conta.set(p, (conta.get(p) ?? 0) + 1);
  return conta;
})();

/** Uma palavra é exclusiva quando só uma ficha a reivindica. */
export const ehExclusiva = (palavra: string): boolean => (FICHAS_POR_PALAVRA.get(palavra) ?? 0) === 1;

export interface Pontuacao {
  readonly intencao: IntencaoId;
  readonly pontos: number;
  readonly palavrasAchadas: readonly string[];
}

/**
 * Pontua cada intenção: palavras reconhecidas mais as entidades que ELA consome.
 *
 * A entidade só pontua para quem a consome. Sem isso, "leite" levantaria `top-rotas-por-municipio`
 * junto, e a disputa seria decidida por quem tem mais palavra na lista — que não é evidência de nada.
 */
export function pontuar(texto: string, e: Entidades = extrairEntidades(texto)): readonly Pontuacao[] {
  const t = ` ${normalizar(texto)} `;
  return FICHAS.map(({ intencao, palavras }) => {
    const achadas = palavras.filter((p) => t.includes(` ${p} `));
    const { consome } = TABELA_DE_DESPACHO[intencao];
    let bonus = 0;
    if (consome.includes("municipio") && e.municipio !== null) bonus += PESO_ENTIDADE;
    if (consome.includes("cadeia") && e.cadeia !== null) bonus += PESO_ENTIDADE;
    if (consome.includes("tempoLimiteMin") && e.minutos !== null) bonus += PESO_ENTIDADE;
    if (consome.includes("altMinM") && e.altMinM !== null) bonus += PESO_ENTIDADE;
    const daPalavra = achadas.reduce((a, p) => a + (ehExclusiva(p) ? PESO_PALAVRA_EXCLUSIVA : PESO_PALAVRA), 0);
    return { intencao, pontos: daPalavra + bonus, palavrasAchadas: achadas };
  })
    // Maior pontuação primeiro; empate pela ordem da tabela de despacho, que é fixa. Sem o desempate,
    // a mesma pergunta poderia abrir páginas diferentes entre execuções (C-5).
    .slice()
    .sort((x, y) => y.pontos - x.pontos);
}

export type MotivoDeRecusa = "abaixo-do-limiar" | "parametro-nao-cabe";

export interface Leitura {
  readonly texto: string;
  readonly entidades: Entidades;
  /** A intenção a despachar, ou `null` quando o assistente não sabe. */
  readonly intencao: IntencaoId | null;
  readonly params: ParamsDeIntencao;
  readonly pontos: number;
  readonly motivo: MotivoDeRecusa | null;
  /** O parâmetro que não coube, quando o motivo é esse. Vai para a resposta, nomeado. */
  readonly naoCoube: readonly string[];
  /** As três intenções mais próximas, para a pessoa clicar. Sempre três, mesmo sem nenhuma pontuação. */
  readonly vizinhas: readonly Ficha[];
}

const fichaDe = (id: IntencaoId): Ficha => FICHAS.find((f) => f.intencao === id)!;

/**
 * Lê o texto e decide. NÃO despacha — quem despacha é `executar`, e a separação existe para o teste
 * poder examinar a decisão sem mexer na store, e para a interface poder mostrar a recusa sem efeito.
 */
export function interpretar(texto: string): Leitura {
  const entidades = extrairEntidades(texto);
  const ranking = pontuar(texto, entidades);
  const melhor = ranking[0];
  const vizinhas = ranking.slice(0, VIZINHAS).map((r) => fichaDe(r.intencao));
  const base = { texto, entidades, params: {}, pontos: melhor?.pontos ?? 0, naoCoube: [] as readonly string[], vizinhas };
  if (melhor === undefined || melhor.pontos < LIMIAR) {
    return { ...base, intencao: null, motivo: "abaixo-do-limiar" };
  }
  const params = paramsPara(melhor.intencao, entidades);
  /*
   * A VERIFICAÇÃO QUE O DESPACHO PEDE POR ESCRITO. `aplicarIntencao` lança diante de um parâmetro que
   * ninguém vai ler, e o comentário dele diz de quem é o trabalho de evitar isso: de quem monta o
   * pedido. "Rotas de café em Tanabi" é razoável e não cabe — nenhuma entrada consome `cadeia` e
   * `municipio` juntos. Aqui a pessoa descobre isso numa frase, em vez de numa exceção.
   */
  const sobrando = paramsNaoConsumidos(melhor.intencao, params);
  if (sobrando.length > 0) {
    return { ...base, intencao: null, motivo: "parametro-nao-cabe", naoCoube: sobrando };
  }
  // Entidade reconhecida que a intenção vencedora não consome: o pedido tem mais do que ela sabe usar.
  const ignoradas: string[] = [];
  const { consome } = TABELA_DE_DESPACHO[melhor.intencao];
  if (entidades.municipio !== null && !consome.includes("municipio")) ignoradas.push("município");
  if (entidades.cadeia !== null && !consome.includes("cadeia")) ignoradas.push("cadeia");
  if (entidades.minutos !== null && !consome.includes("tempoLimiteMin")) ignoradas.push("limiar de tempo");
  if (entidades.altMinM !== null && !consome.includes("altMinM")) ignoradas.push("faixa de altitude");
  if (ignoradas.length > 0) {
    return { ...base, intencao: null, motivo: "parametro-nao-cabe", naoCoube: ignoradas };
  }
  return { ...base, intencao: melhor.intencao, params, motivo: null };
}

/**
 * O complemento da resposta: o que a pessoa pediu, devolvido com as palavras dela.
 *
 * X-006 / C-19: **os ÚNICOS algarismos que esta função pode produzir são os que a pessoa digitou**,
 * devolvidos como parâmetro. O assistente não conta, não soma e não formata número nenhum — quem tem
 * os números é a página que abriu, e ela é a fonte deles. `tests/state/assistente.test.ts` percorre a
 * resposta procurando dígito que não esteja na pergunta.
 */
export function complementoDe(params: ParamsDeIntencao): string {
  const partes: string[] = [];
  if (params.municipio != null) partes.push(`em ${params.municipio}`);
  if (params.cadeia != null) partes.push(`na cadeia ${NOME_DA_CADEIA[params.cadeia]}`);
  if (params.tempoLimiteMin !== undefined) partes.push(`com limiar de ${params.tempoLimiteMin} min`);
  if (params.altMinM !== undefined && params.altMaxM !== undefined)
    partes.push(`entre ${params.altMinM} e ${params.altMaxM} m`);
  return partes.length === 0 ? "" : ` ${partes.join(", ")}`;
}

/** Lista em pt-BR: "a, b ou c". Sem número, sem reticências. */
const ouEntre = (itens: readonly string[]): string =>
  itens.length <= 1 ? (itens[0] ?? "") : `${itens.slice(0, -1).join(", ")} ou ${itens[itens.length - 1]!}`;

/**
 * A resposta em texto. São três, e só três:
 *
 *  - executou: diz o que abriu e manda olhar a página, que é onde moram os números;
 *  - não sabe: a frase de D-046, literal, com as três vizinhas nomeadas;
 *  - não cabe: nomeia o que sobrou do pedido, porque "não entendi" seco não ensina nada.
 *
 * Não existe uma quarta. Resposta genérica de preenchimento é proibida: um assistente que responde
 * qualquer coisa a qualquer coisa ensina a não confiar nele.
 */
export function responder(leitura: Leitura): string {
  const nomes = leitura.vizinhas.map((f) => f.rotulo.toLowerCase());
  if (leitura.motivo === "parametro-nao-cabe") {
    return (
      `Entendi a pergunta, mas não sei combinar ${ouEntre(leitura.naoCoube)} nesta consulta. ` +
      `Sei responder: ${ouEntre(nomes)}.`
    );
  }
  if (leitura.intencao === null) {
    return `Não sei responder isso. Sei responder: ${ouEntre(nomes)}.`;
  }
  const ficha = fichaDe(leitura.intencao);
  return `Abri ${ficha.rotulo.toLowerCase()}${complementoDe(leitura.params)}. Os números estão na página que abriu.`;
}

export interface Resposta {
  readonly leitura: Leitura;
  readonly texto: string;
  /** `true` quando a intenção foi despachada. `false` nas duas recusas. */
  readonly executou: boolean;
}

/**
 * Interpreta e, se souber, DESPACHA — por `aplicarIntencao`, que é o ponto único de escrita (X-001) e
 * que acende sozinho a lente correspondente (X-002, `lenteQueCorresponde`). O assistente não escreve
 * na store, não acende lente e não mexe em camada: ele faz uma pergunta ao despacho.
 */
export function executar(texto: string): Resposta {
  const leitura = interpretar(texto);
  if (leitura.intencao !== null) aplicarIntencao(leitura.intencao, leitura.params);
  return { leitura, texto: responder(leitura), executou: leitura.intencao !== null };
}

/** Despacha uma ficha do repertório diretamente, sem texto: é o que o clique na ficha faz. */
export function executarFicha(intencao: IntencaoId): Resposta {
  return executar(REPERTORIO[intencao].exemplo);
}

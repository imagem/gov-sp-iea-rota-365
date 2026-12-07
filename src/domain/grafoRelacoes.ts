// O grafo de navegação da página Relações (D-061, 2026-11-26).
//
// PURO: recebe o cenário e devolve nós e arestas. Quem grava os CSV é `scripts/gerar-grafo-relacoes.ts`; quem os publica
// no Enterprise é `scripts/publicar-relacoes.ts`; o front só CONSULTA as tabelas publicadas. É uma analogia ao que um
// grafo de conhecimento faria no servidor: aqui as relações são montadas uma vez, com as MESMAS contas das páginas que já
// existem (Obras, Interdição, Clusters, Aptidão, Cobertura), para o grafo e a tela nunca discordarem.
//
// O desenho é de NAVEGAÇÃO: as arestas vão do agregado para o detalhe (Regional → cadeia → corredor → propriedade), e a
// página mostra os vizinhos nos dois sentidos. As classes de prioridade usam o perfil Equilibrado, fixo: a calibração da
// página Pesos não altera o grafo publicado (o mesmo vale para um grafo de verdade, que é um retrato do servidor).

import { classificarAptidao, culturaDaCadeia, type Aptidao } from "./aptidao";
import { CADEIAS_ORDEM, NOME_DA_CADEIA } from "./cadeias";
import { agrupar, classePorte, contextoPorte, indicePorte } from "./clusters";
import { agruparEmCorredores } from "./corredores";
import { PADRAO_DE_CLUSTER } from "./grafoKnowledge";
import { construirGrafo } from "./graph";
import { criarSimulador } from "./interdicao";
import { construirObras } from "./obras";
import { computeScore, contextoDe } from "./scoring";
import type { Cadeia, CenarioServido, ClassePorte, ClassePrioridade, SegmentoComScore, Upa } from "./types";
import { PERFIS } from "./weights";

export type TipoNo =
  | "Regional"
  | "Municipio"
  | "Sede"
  | "Cadeia"
  | "Corredor"
  | "Propriedade"
  | "Cluster"
  | "ClassePrioridade"
  | "ClasseDePorte"
  | "FaixaDeTempo"
  | "FaixaDeAltitude"
  | "ClasseDeAptidao";

export type TipoAresta =
  | "CONTEM"
  | "TEM_SEDE"
  | "TEM_PROPRIEDADE"
  | "PRODUZIDA_POR"
  | "NA_FAIXA_DE_TEMPO"
  | "DE_PRIORIDADE"
  | "ESCOA_POR"
  | "ATENDE"
  | "ISOLA"
  | "DE_PORTE"
  | "AGRUPA"
  | "NA_FAIXA_DE_ALTITUDE"
  | "CLASSIFICA";

export interface NoRelacao {
  id: string;
  tipo: TipoNo;
  rotulo: string;
  nPropriedades: number;
  valorRS: number;
  lon: number | null;
  lat: number | null;
  // Só Propriedade (null nos demais):
  municipio: string | null;
  cadeia: string | null;
  classePorte: ClassePorte | null;
  faixaTempo: string | null;
  altitudeM: number | null;
  nEquipamentos: number | null;
  areaTotalHa: number | null;
  areaProducaoHa: number | null;
  // Só Corredor:
  extensaoKm: number | null;
  /** Ids dos trechos do corredor, separados por ";". */
  trechos: string | null;
}

export interface ArestaRelacao {
  origem: string;
  destino: string;
  tipo: TipoAresta;
  peso: number;
}

export interface GrafoRelacoes {
  nos: NoRelacao[];
  arestas: ArestaRelacao[];
}

export interface OpcoesGrafoRelacoes {
  /** `ISOLA` simula o fechamento de cada corredor que alguém usa sem alternativa (segundos). Padrão: ligado. */
  incluirIsola?: boolean;
}

export const COLUNAS_NOS: readonly (keyof NoRelacao)[] = [
  "id",
  "tipo",
  "rotulo",
  "nPropriedades",
  "valorRS",
  "lon",
  "lat",
  "municipio",
  "cadeia",
  "classePorte",
  "faixaTempo",
  "altitudeM",
  "nEquipamentos",
  "areaTotalHa",
  "areaProducaoHa",
  "extensaoKm",
  "trechos",
];
export const COLUNAS_ARESTAS: readonly (keyof ArestaRelacao)[] = ["origem", "destino", "tipo", "peso"];

/**
 * Nomes das colunas no CSV PUBLICADO. As coordenadas saem como "leste" e "norte": medido em 2026-11-26, o `analyze` do
 * portal toma colunas chamadas lon/lat como campos de localização e, publicando como tabela (`locationType: none`), as
 * DESCARTA — a v1 das tabelas chegou ao servidor sem elas. Quem lê (`noDeLinha`) aceita os dois nomes.
 */
const NOME_NO_CSV: Partial<Record<keyof NoRelacao, string>> = { lon: "leste", lat: "norte" };
export const COLUNAS_CSV_NOS: readonly string[] = COLUNAS_NOS.map((c) => NOME_NO_CSV[c] ?? c);

/** O nó como linha do CSV publicado, com as colunas de `COLUNAS_CSV_NOS`. */
export function noParaLinhaCsv(n: NoRelacao): Record<string, string | number | null> {
  const linha: Record<string, string | number | null> = {};
  for (const c of COLUNAS_NOS) linha[NOME_NO_CSV[c] ?? c] = n[c];
  return linha;
}

export const ROTULO_ARESTA: Record<TipoAresta, string> = {
  CONTEM: "contém",
  TEM_SEDE: "tem sede",
  TEM_PROPRIEDADE: "tem propriedade",
  PRODUZIDA_POR: "produzida por",
  NA_FAIXA_DE_TEMPO: "a X min da sede",
  DE_PRIORIDADE: "classifica",
  ESCOA_POR: "escoa por",
  ATENDE: "atende",
  ISOLA: "isola se fechar",
  DE_PORTE: "de porte",
  AGRUPA: "agrupa",
  NA_FAIXA_DE_ALTITUDE: "na faixa de altitude",
  CLASSIFICA: "classifica",
};

export const ID_REGIONAL = "REG";
/** Quantas propriedades um corredor lista em `ATENDE` (as de maior produção). O total fica em `nPropriedades`. */
export const LIMITE_ATENDE_POR_CORREDOR = 500;

const FAIXAS_DE_TEMPO = [
  { chave: "0-15", rotulo: "até 15 min", max: 15 },
  { chave: "15-30", rotulo: "15 a 30 min", max: 30 },
  { chave: "30-60", rotulo: "30 a 60 min", max: 60 },
  { chave: "60-mais", rotulo: "mais de 60 min", max: Infinity },
] as const;
const FAIXA_INALCANCAVEL = { chave: "inalcancavel", rotulo: "inalcançável" } as const;

const FAIXAS_DE_ALTITUDE = [
  { chave: "ate-400", rotulo: "até 400 m", max: 400 },
  { chave: "400-500", rotulo: "400 a 500 m", max: 500 },
  { chave: "500-600", rotulo: "500 a 600 m", max: 600 },
  { chave: "600-mais", rotulo: "acima de 600 m", max: Infinity },
] as const;

const CLASSES_PRIORIDADE: readonly ClassePrioridade[] = ["Crítica", "Alta", "Média", "Baixa"];
const CLASSES_PORTE: readonly ClassePorte[] = ["Grande", "Média", "Pequena"];

/** "Crítica" → "critica": ids só com [A-Za-z0-9_-], para nunca precisarem de escape numa consulta. */
const chave = (s: string): string =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

/** Faixa de tempo até a sede; `inalcancavel` quando o tempo não é finito. */
export function faixaDeTempo(min: number): { chave: string; rotulo: string } {
  if (!Number.isFinite(min)) return FAIXA_INALCANCAVEL;
  return FAIXAS_DE_TEMPO.find((f) => min < f.max) ?? FAIXAS_DE_TEMPO[FAIXAS_DE_TEMPO.length - 1]!;
}

function faixaDeAltitude(m: number): { chave: string; rotulo: string } {
  return FAIXAS_DE_ALTITUDE.find((f) => m < f.max) ?? FAIXAS_DE_ALTITUDE[FAIXAS_DE_ALTITUDE.length - 1]!;
}

const arred = (n: number, casas: number): number => {
  const f = 10 ** casas;
  return Math.round(n * f) / f;
};

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function no(id: string, tipo: TipoNo, rotulo: string, extra: Partial<NoRelacao> = {}): NoRelacao {
  return {
    id,
    tipo,
    rotulo,
    nPropriedades: 0,
    valorRS: 0,
    lon: null,
    lat: null,
    municipio: null,
    cadeia: null,
    classePorte: null,
    faixaTempo: null,
    altitudeM: null,
    nEquipamentos: null,
    areaTotalHa: null,
    areaProducaoHa: null,
    extensaoKm: null,
    trechos: null,
    ...extra,
  };
}

const rotuloDoCorredor = (municipios: readonly string[], km: number): string =>
  `${municipios[0] ?? "Corredor"}${municipios.length > 1 ? ` +${municipios.length - 1}` : ""} · ${km.toFixed(1).replace(".", ",")} km`;

type CenarioDasRelacoes = Pick<CenarioServido, "municipios" | "upas" | "segmentos" | "nos">;

export function montarGrafoRelacoes(cenario: CenarioDasRelacoes, opcoes: OpcoesGrafoRelacoes = {}): GrafoRelacoes {
  const incluirIsola = opcoes.incluirIsola ?? true;
  const { municipios, upas, segmentos } = cenario;
  const nos = new Map<string, NoRelacao>();
  const arestas: ArestaRelacao[] = [];
  const ligar = (origem: string, destino: string, tipo: TipoAresta, peso: number): void => {
    arestas.push({ origem, destino, tipo, peso: arred(peso, 2) });
  };
  /** Soma a propriedade `u` ao agregado `id` (contagem e valor). */
  const somar = (id: string, u: Upa): void => {
    const n = nos.get(id)!;
    n.nPropriedades += 1;
    n.valorRS += u.valorProducaoRS;
  };

  nos.set(ID_REGIONAL, no(ID_REGIONAL, "Regional", "Regional CATI-SJRP"));
  const codPorNome = new Map(municipios.map((m) => [m.nome, m.codIbge]));

  // --- Municípios e sedes --------------------------------------------------------------------------
  for (const m of municipios) {
    const [lon, lat] = m.sedeCoord;
    nos.set(`MUN-${m.codIbge}`, no(`MUN-${m.codIbge}`, "Municipio", m.nome, { lon: arred(lon, 6), lat: arred(lat, 6) }));
    nos.set(`SEDE-${m.codIbge}`, no(`SEDE-${m.codIbge}`, "Sede", `Sede de ${m.nome}`, { lon: arred(lon, 6), lat: arred(lat, 6) }));
  }

  // --- Cadeias, classes de prioridade e de porte -------------------------------------------------
  for (const c of CADEIAS_ORDEM) nos.set(`CAD-${c}`, no(`CAD-${c}`, "Cadeia", NOME_DA_CADEIA[c]));
  for (const p of CLASSES_PRIORIDADE) nos.set(`PRI-${chave(p)}`, no(`PRI-${chave(p)}`, "ClassePrioridade", `Prioridade ${p.toLowerCase()}`));
  for (const p of CLASSES_PORTE) nos.set(`POR-${chave(p)}`, no(`POR-${chave(p)}`, "ClasseDePorte", `Porte ${p.toLowerCase()}`));

  // --- Propriedades: município, cadeia, porte, faixa de tempo, faixa de altitude e aptidão -------
  const ctxPorte = contextoPorte(upas);
  const portePorUpa = new Map<string, ClassePorte>();
  for (const u of upas) {
    const porte = classePorte(indicePorte(u, ctxPorte));
    portePorUpa.set(u.id, porte);
    const cod = codPorNome.get(u.municipio);
    const tempo = faixaDeTempo(u.tempoSedeMin);
    nos.set(
      u.id,
      no(u.id, "Propriedade", u.id, {
        nPropriedades: 1,
        valorRS: u.valorProducaoRS,
        lon: arred(u.centroide[0], 6),
        lat: arred(u.centroide[1], 6),
        municipio: u.municipio,
        cadeia: u.cadeia,
        classePorte: porte,
        faixaTempo: tempo.chave,
        altitudeM: arred(u.altitudeMediaM, 1),
        nEquipamentos: u.nEquipamentos,
        areaTotalHa: arred(u.areaTotalHa, 2),
        areaProducaoHa: arred(u.areaProducaoHa, 2),
      }),
    );
    if (cod !== undefined) {
      const mun = `MUN-${cod}`;
      somar(mun, u);
      ligar(mun, u.id, "TEM_PROPRIEDADE", u.valorProducaoRS);
      // Faixa de tempo POR MUNICÍPIO: a pergunta 3 é "a X minutos da sede do município Y".
      const tmp = `TMP-${cod}-${tempo.chave}`;
      if (!nos.has(tmp)) nos.set(tmp, no(tmp, "FaixaDeTempo", `${tempo.rotulo} (${u.municipio})`));
      somar(tmp, u);
      somar(`SEDE-${cod}`, u);
      ligar(tmp, u.id, "NA_FAIXA_DE_TEMPO", u.valorProducaoRS);
    }
    const cad = `CAD-${u.cadeia}`;
    somar(cad, u);
    ligar(cad, u.id, "PRODUZIDA_POR", u.valorProducaoRS);
    const por = `POR-${chave(porte)}`;
    somar(por, u);
    ligar(por, u.id, "DE_PORTE", u.valorProducaoRS);
    somar(ID_REGIONAL, u);

    const cultura = culturaDaCadeia(u.cadeia);
    if (cultura !== null) {
      const faixa = faixaDeAltitude(u.altitudeMediaM);
      const alt = `ALT-${u.cadeia}-${faixa.chave}`;
      if (!nos.has(alt)) nos.set(alt, no(alt, "FaixaDeAltitude", `${NOME_DA_CADEIA[u.cadeia]}: ${faixa.rotulo}`));
      somar(alt, u);
      const apt: Aptidao = classificarAptidao(u, cultura);
      const idApt = `APT-${u.cadeia}-${faixa.chave}-${chave(apt)}`;
      if (!nos.has(idApt)) nos.set(idApt, no(idApt, "ClasseDeAptidao", `${NOME_DA_CADEIA[u.cadeia]} ${faixa.rotulo}: ${apt.toLowerCase()}`));
      somar(idApt, u);
      ligar(idApt, u.id, "CLASSIFICA", u.valorProducaoRS);
    }
  }
  // Ligações dos agregados que só existem depois de somar as propriedades.
  for (const n of nos.values()) {
    if (n.tipo === "FaixaDeTempo") ligar(n.id.replace(/^TMP-(\d+)-.*$/, "SEDE-$1"), n.id, "NA_FAIXA_DE_TEMPO", n.valorRS);
    else if (n.tipo === "FaixaDeAltitude") ligar(n.id.replace(/^ALT-([a-z]+)-.*$/, "CAD-$1"), n.id, "NA_FAIXA_DE_ALTITUDE", n.valorRS);
    else if (n.tipo === "ClasseDeAptidao") ligar(n.id.replace(/^APT-(.*)-(apta|marginal|inapta)$/, "ALT-$1"), n.id, "CLASSIFICA", n.valorRS);
  }
  for (const m of municipios) ligar(`MUN-${m.codIbge}`, `SEDE-${m.codIbge}`, "TEM_SEDE", nos.get(`SEDE-${m.codIbge}`)!.valorRS);

  // --- Clusters de porte (os padrões da página Clusters) ------------------------------------------
  for (const tipo of ["grande", "pequena"] as const) {
    const classe: ClassePorte = tipo === "grande" ? "Grande" : "Pequena";
    const grupo = upas.filter((u) => portePorUpa.get(u.id) === classe);
    const { epsM, minPts } = PADRAO_DE_CLUSTER[tipo];
    for (const c of agrupar(grupo, epsM, minPts, tipo)) {
      const valor = c.upaIds.reduce((s, id) => s + (nos.get(id)?.valorRS ?? 0), 0);
      nos.set(
        c.id,
        no(c.id, "Cluster", `Aglomerado de ${tipo === "grande" ? "grandes" : "pequenas"} ${c.id.split("-").pop() ?? ""}`.trim(), {
          nPropriedades: c.nUpas,
          valorRS: valor,
          lon: arred(c.centroide[0], 6),
          lat: arred(c.centroide[1], 6),
          nEquipamentos: c.nEquipamentos,
          areaTotalHa: arred(c.areaTotalHa, 2),
          areaProducaoHa: arred(c.areaProducaoHa, 2),
        }),
      );
      ligar(`POR-${chave(classe)}`, c.id, "AGRUPA", valor);
      for (const id of c.upaIds) ligar(c.id, id, "AGRUPA", nos.get(id)?.valorRS ?? 0);
    }
  }

  // --- Corredores: as obras da página Obras, com o perfil Equilibrado ------------------------------
  const grafoViario = construirGrafo(segmentos, cenario.nos);
  const corredores = agruparEmCorredores(segmentos, grafoViario);
  const ctx = contextoDe(segmentos);
  const pontuados: SegmentoComScore[] = segmentos.map((s) => ({ ...s, ...computeScore(s, PERFIS.Equilibrado, ctx) }));
  const obras = construirObras(corredores, pontuados, upas, ctx);
  const upaPorId = new Map(upas.map((u) => [u.id, u]));
  for (const o of obras) {
    nos.set(
      o.id,
      no(o.id, "Corredor", rotuloDoCorredor(o.municipios, o.extensaoKm), {
        nPropriedades: o.nUpas,
        valorRS: o.producaoValorRS,
        extensaoKm: arred(o.extensaoKm, 3),
        trechos: o.segIds.join(";"),
      }),
    );
    const pri = nos.get(`PRI-${chave(o.classeMax)}`)!;
    pri.nPropriedades += o.nUpas;
    pri.valorRS += o.producaoValorRS;
    ligar(pri.id, o.id, "DE_PRIORIDADE", o.producaoValorRS);
    const atendidas = [...o.upaIds].map((id) => upaPorId.get(id)).filter((u): u is Upa => u !== undefined);
    const porCadeia = new Map<Cadeia, number>();
    for (const u of atendidas) porCadeia.set(u.cadeia, (porCadeia.get(u.cadeia) ?? 0) + 1);
    for (const [c, n] of porCadeia) ligar(`CAD-${c}`, o.id, "ESCOA_POR", n);
    atendidas.sort((a, b) => b.valorProducaoRS - a.valorProducaoRS || cmp(a.id, b.id));
    for (const u of atendidas.slice(0, LIMITE_ATENDE_POR_CORREDOR)) ligar(o.id, u.id, "ATENDE", u.valorProducaoRS);
  }

  // ISOLA: fecha o corredor INTEIRO (todos os trechos, como a página de Interdição) e anota quem fica isolado. Só vale
  // simular o corredor que tem algum trecho sem alternativa: nos outros, ninguém pode ficar isolado.
  if (incluirIsola) {
    const simulador = criarSimulador(grafoViario, upas, segmentos);
    const segPorId = new Map(segmentos.map((s) => [s.id, s]));
    const corredorPorId = new Map(corredores.map((c) => [c.id, c]));
    for (const o of obras) {
      const corredor = corredorPorId.get(o.id);
      if (corredor === undefined || !corredor.segIds.some((id) => (segPorId.get(id)?.fracSemAlternativa ?? 0) > 0)) continue;
      for (const a of simulador.simular(corredor.segIds).afetadas) if (a.efeito === "isolada") ligar(o.id, a.upaId, "ISOLA", a.valorRS);
    }
  }

  // A Regional contém os agregados de topo; o peso é o valor de cada um.
  for (const n of nos.values()) {
    if (n.tipo === "Municipio" || n.tipo === "Cadeia" || n.tipo === "ClassePrioridade" || n.tipo === "ClasseDePorte") {
      ligar(ID_REGIONAL, n.id, "CONTEM", n.valorRS);
    }
  }

  for (const n of nos.values()) n.valorRS = arred(n.valorRS, 2);
  const lista = [...nos.values()].sort((a, b) => cmp(a.id, b.id));
  arestas.sort((a, b) => cmp(a.origem, b.origem) || cmp(a.tipo, b.tipo) || cmp(a.destino, b.destino));
  return { nos: lista, arestas };
}

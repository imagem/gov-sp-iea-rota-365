// Cenário -> tabelas de entidades e de relações para um knowledge graph (etapa 2 do plano, 2026-11-24).
//
// PURO: recebe o cenário e devolve linhas. Quem grava arquivo é `scripts/gerar-grafo-knowledge.ts`. Nada daqui sabe de
// ArcGIS: o modelo é neutro, e a carga no Knowledge (ArcGIS Pro ou API Python) é a etapa seguinte.
//
// O QUE ENTRA (só dado SIMULADO, o mesmo que a demonstração mostra):
//  - Entidades: Municipio, Sede, Entroncamento, Trecho, Propriedade, Cadeia, Cluster.
//  - Relações: a propriedade está num município, produz uma cadeia, acessa a rede por um entroncamento, usa os trechos
//    do caminho mínimo até a sede (USA_TRECHO) e DEPENDE_SO_DE os trechos sem os quais fica isolada; o trecho começa e
//    termina em entroncamentos e passa por municípios; a propriedade é membro de um cluster de porte.
//  - Fora desta versão: Obra (depende da calibração de pesos) e Serviço (depende de uma base real, como o CNES).
//
// Os ids do cenário (UPA-00001, SEG-0001, NO-0001) viajam como chave: a mesma chave que a tela usa.

import { construirGrafo } from "./graph";
import { agrupar, classePorte, contextoPorte, indicePorte } from "./clusters";
import { criarSimulador } from "./interdicao";
import type { Cadeia, CenarioServido, Cluster, Ponto, Upa } from "./types";

export type TipoDePropriedade = "texto" | "inteiro" | "decimal" | "geometria";
interface Propriedade {
  nome: string;
  tipo: TipoDePropriedade;
}

export type TipoEntidade = "Municipio" | "Sede" | "Entroncamento" | "Trecho" | "Propriedade" | "Cadeia" | "Cluster";
export type TipoRelacao =
  | "EM_MUNICIPIO"
  | "PRODUZ"
  | "ACESSA_POR"
  | "COMECA_EM"
  | "TERMINA_EM"
  | "PASSA_POR"
  | "USA_TRECHO"
  | "DEPENDE_SO_DE"
  | "MEMBRO_DE"
  | "SERVE"
  | "NO_ENTRONCAMENTO";

const p = (nome: string, tipo: TipoDePropriedade): Propriedade => ({ nome, tipo });

/** O modelo de dados: tipos, propriedades (na ordem das colunas) e, para relação, origem e destino. */
export const MODELO = {
  entidades: {
    Municipio: { propriedades: [p("nome", "texto"), p("areaKm2", "decimal"), p("sedeLon", "decimal"), p("sedeLat", "decimal")] },
    Sede: { propriedades: [p("nome", "texto"), p("lon", "decimal"), p("lat", "decimal")] },
    Entroncamento: { propriedades: [p("lon", "decimal"), p("lat", "decimal"), p("sedeDe", "texto")] },
    Trecho: {
      propriedades: [
        p("extensaoKm", "decimal"),
        p("classeSuperficie", "texto"),
        p("origemSuperficie", "texto"),
        p("declividadeMediaPct", "decimal"),
        p("nUpas", "inteiro"),
        p("producaoValorRS", "decimal"),
        p("fracSemAlternativa", "decimal"),
        p("nUpasServico", "decimal"),
        p("wkt", "geometria"),
      ],
    },
    Propriedade: {
      propriedades: [
        p("municipio", "texto"),
        p("cadeia", "texto"),
        p("classePorte", "texto"),
        p("areaTotalHa", "decimal"),
        p("areaProducaoHa", "decimal"),
        p("valorProducaoRS", "decimal"),
        p("producaoTAno", "decimal"),
        p("nEquipamentos", "inteiro"),
        p("altitudeMediaM", "decimal"),
        p("declividadeMediaPct", "decimal"),
        p("distCursoDaguaM", "decimal"),
        p("distRotaM", "decimal"),
        p("tempoSedeMin", "decimal"),
        p("lon", "decimal"),
        p("lat", "decimal"),
      ],
    },
    Cadeia: { propriedades: [p("nome", "texto")] },
    Cluster: {
      propriedades: [
        p("tipo", "texto"),
        p("nUpas", "inteiro"),
        p("areaTotalHa", "decimal"),
        p("areaProducaoHa", "decimal"),
        p("nEquipamentos", "inteiro"),
        p("cadeiasPredominantes", "texto"),
        p("epsM", "inteiro"),
        p("minPts", "inteiro"),
        p("lon", "decimal"),
        p("lat", "decimal"),
      ],
    },
  },
  relacoes: {
    EM_MUNICIPIO: { origem: "Propriedade", destino: "Municipio", propriedades: [] },
    PRODUZ: { origem: "Propriedade", destino: "Cadeia", propriedades: [] },
    ACESSA_POR: { origem: "Propriedade", destino: "Entroncamento", propriedades: [p("distRotaM", "decimal")] },
    COMECA_EM: { origem: "Trecho", destino: "Entroncamento", propriedades: [] },
    TERMINA_EM: { origem: "Trecho", destino: "Entroncamento", propriedades: [] },
    PASSA_POR: { origem: "Trecho", destino: "Municipio", propriedades: [] },
    USA_TRECHO: { origem: "Propriedade", destino: "Trecho", propriedades: [] },
    DEPENDE_SO_DE: { origem: "Propriedade", destino: "Trecho", propriedades: [p("valorProducaoRS", "decimal")] },
    MEMBRO_DE: { origem: "Propriedade", destino: "Cluster", propriedades: [] },
    SERVE: { origem: "Sede", destino: "Municipio", propriedades: [] },
    NO_ENTRONCAMENTO: { origem: "Sede", destino: "Entroncamento", propriedades: [] },
  },
} as const satisfies {
  entidades: Record<TipoEntidade, { propriedades: readonly Propriedade[] }>;
  relacoes: Record<TipoRelacao, { origem: TipoEntidade; destino: TipoEntidade; propriedades: readonly Propriedade[] }>;
};

/**
 * Os mesmos padrões com que a página de Clusters abre (`PADRAO_POR_TIPO`, em `ui/panels/ClustersPanel.ts`). Copiados aqui
 * para o domínio não depender da interface; o teste confere que continuam iguais.
 */
export const PADRAO_DE_CLUSTER: Record<Cluster["tipo"], { epsM: number; minPts: number }> = {
  grande: { epsM: 2500, minPts: 5 },
  pequena: { epsM: 1000, minPts: 8 },
};

const NOME_DA_CADEIA: Record<Cadeia, string> = {
  leite: "Leite",
  ovos: "Ovos",
  hortalicas: "Hortaliças",
  cafe: "Café",
  cana: "Cana",
  citros: "Citros",
  graos: "Grãos",
  corte: "Corte",
};

export type Valor = string | number | null;
export type Linha = Record<string, Valor>;

export interface GrafoKnowledge {
  entidades: Record<TipoEntidade, Linha[]>;
  relacoes: Record<TipoRelacao, Linha[]>;
}

export interface OpcoesDoGrafo {
  /** `USA_TRECHO` tem ~300 mil linhas no cenário padrão; desligue para um grafo de teste enxuto. Padrão: ligado. */
  incluirUso?: boolean;
  /** `DEPENDE_SO_DE` simula o fechamento de ~2,6 mil trechos (~25 s no cenário padrão). Padrão: ligado. */
  incluirDependencia?: boolean;
}

type CenarioDoGrafo = Pick<CenarioServido, "municipios" | "upas" | "segmentos" | "nos">;

const arredondar = (n: number, casas: number): number => {
  const f = 10 ** casas;
  return Math.round(n * f) / f;
};
const finito = (n: number, casas = 4): number | null => (Number.isFinite(n) ? arredondar(n, casas) : null);
const porId = (a: Linha, b: Linha): number => (String(a["id"]) < String(b["id"]) ? -1 : String(a["id"]) > String(b["id"]) ? 1 : 0);

const wktDeLinhas = (paths: readonly (readonly Ponto[])[]): string =>
  `MULTILINESTRING (${paths.map((path) => `(${path.map(([x, y]) => `${arredondar(x, 6)} ${arredondar(y, 6)}`).join(", ")})`).join(", ")})`;

export function montarGrafoKnowledge(cenario: CenarioDoGrafo, opcoes: OpcoesDoGrafo = {}): GrafoKnowledge {
  const incluirUso = opcoes.incluirUso ?? true;
  const incluirDependencia = opcoes.incluirDependencia ?? true;
  const { municipios, upas, segmentos, nos } = cenario;
  const codPorNome = new Map(municipios.map((m) => [m.nome, m.codIbge]));
  const ctxPorte = contextoPorte(upas);
  const porteDe = new Map<string, string>(upas.map((u) => [u.id, classePorte(indicePorte(u, ctxPorte))]));

  const entidades: Record<TipoEntidade, Linha[]> = {
    Municipio: municipios.map((m) => ({ id: m.codIbge, nome: m.nome, areaKm2: finito(m.areaKm2, 3), sedeLon: arredondar(m.sedeCoord[0], 6), sedeLat: arredondar(m.sedeCoord[1], 6) })),
    Sede: [],
    Entroncamento: nos.map((n) => ({ id: n.id, lon: arredondar(n.coord[0], 7), lat: arredondar(n.coord[1], 7), sedeDe: n.sedeDe ?? null })),
    Trecho: segmentos.map((s) => ({
      id: s.id,
      extensaoKm: arredondar(s.extensaoKm, 4),
      classeSuperficie: s.classeSuperficie,
      origemSuperficie: s.origemSuperficie ?? null,
      declividadeMediaPct: arredondar(s.declividadeMediaPct, 3),
      nUpas: s.nUpas,
      producaoValorRS: arredondar(s.producaoValorRS, 2),
      fracSemAlternativa: arredondar(s.fracSemAlternativa, 4),
      nUpasServico: arredondar(s.nUpasServico, 4),
      wkt: wktDeLinhas(s.paths),
    })),
    Propriedade: upas.map((u) => ({
      id: u.id,
      municipio: u.municipio,
      cadeia: NOME_DA_CADEIA[u.cadeia],
      classePorte: porteDe.get(u.id) ?? null,
      areaTotalHa: arredondar(u.areaTotalHa, 2),
      areaProducaoHa: arredondar(u.areaProducaoHa, 2),
      valorProducaoRS: arredondar(u.valorProducaoRS, 2),
      producaoTAno: arredondar(u.producaoTAno, 2),
      nEquipamentos: u.nEquipamentos,
      altitudeMediaM: arredondar(u.altitudeMediaM, 1),
      declividadeMediaPct: arredondar(u.declividadeMediaPct, 3),
      distCursoDaguaM: arredondar(u.distCursoDaguaM, 1),
      distRotaM: arredondar(u.distRotaM, 1),
      tempoSedeMin: finito(u.tempoSedeMin, 2),
      lon: arredondar(u.centroide[0], 6),
      lat: arredondar(u.centroide[1], 6),
    })),
    Cadeia: (Object.keys(NOME_DA_CADEIA) as Cadeia[]).sort().map((c) => ({ id: c, nome: NOME_DA_CADEIA[c] })),
    Cluster: [],
  };

  const relacoes: Record<TipoRelacao, Linha[]> = {
    EM_MUNICIPIO: [],
    PRODUZ: [],
    ACESSA_POR: [],
    COMECA_EM: [],
    TERMINA_EM: [],
    PASSA_POR: [],
    USA_TRECHO: [],
    DEPENDE_SO_DE: [],
    MEMBRO_DE: [],
    SERVE: [],
    NO_ENTRONCAMENTO: [],
  };

  // Sede: o entroncamento marcado com `sedeDe`, uma por município.
  const noDaSede = new Map<string, string>();
  for (const n of nos) if (n.sedeDe !== undefined && !noDaSede.has(n.sedeDe)) noDaSede.set(n.sedeDe, n.id);
  for (const m of municipios) {
    const no = noDaSede.get(m.nome);
    if (no === undefined) continue;
    const id = `SEDE-${m.codIbge}`;
    entidades.Sede.push({ id, nome: m.nome, lon: arredondar(m.sedeCoord[0], 6), lat: arredondar(m.sedeCoord[1], 6) });
    relacoes.SERVE.push({ origem: id, destino: m.codIbge });
    relacoes.NO_ENTRONCAMENTO.push({ origem: id, destino: no });
  }

  for (const u of upas) {
    const cod = codPorNome.get(u.municipio);
    if (cod !== undefined) relacoes.EM_MUNICIPIO.push({ origem: u.id, destino: cod });
    relacoes.PRODUZ.push({ origem: u.id, destino: u.cadeia });
    relacoes.ACESSA_POR.push({ origem: u.id, destino: u.noAcessoId, distRotaM: arredondar(u.distRotaM, 1) });
  }
  for (const s of segmentos) {
    relacoes.COMECA_EM.push({ origem: s.id, destino: s.noA });
    relacoes.TERMINA_EM.push({ origem: s.id, destino: s.noB });
    for (const nome of s.municipios) {
      const cod = codPorNome.get(nome);
      if (cod !== undefined) relacoes.PASSA_POR.push({ origem: s.id, destino: cod });
    }
    if (incluirUso) for (const uid of s.upasAtendidas) relacoes.USA_TRECHO.push({ origem: uid, destino: s.id });
  }

  // DEPENDE_SO_DE: fecha cada trecho que alguém usa sem alternativa e anota quem fica isolado. É a mesma conta da página
  // de Interdição, então os dois sempre concordam.
  const grafo = construirGrafo(segmentos, nos);
  const simulador = criarSimulador(grafo, upas, segmentos);
  const candidatos = (incluirDependencia ? segmentos : []).filter((s) => s.fracSemAlternativa > 0).sort((a, b) => (a.id < b.id ? -1 : 1));
  for (const s of candidatos) {
    const r = simulador.simular([s.id]);
    for (const a of [...r.afetadas].filter((x) => x.efeito === "isolada").sort((x, y) => (x.upaId < y.upaId ? -1 : 1))) {
      relacoes.DEPENDE_SO_DE.push({ origem: a.upaId, destino: s.id, valorProducaoRS: arredondar(a.valorRS, 2) });
    }
  }

  // Clusters de porte, com os padrões de cada porte.
  const grupos: Record<Cluster["tipo"], Upa[]> = { grande: [], pequena: [] };
  for (const u of upas) {
    const classe = porteDe.get(u.id);
    if (classe === "Grande") grupos.grande.push(u);
    else if (classe === "Pequena") grupos.pequena.push(u);
  }
  for (const tipo of ["grande", "pequena"] as const) {
    const { epsM, minPts } = PADRAO_DE_CLUSTER[tipo];
    for (const c of agrupar(grupos[tipo], epsM, minPts, tipo)) {
      entidades.Cluster.push({
        id: c.id,
        tipo: c.tipo,
        nUpas: c.nUpas,
        areaTotalHa: arredondar(c.areaTotalHa, 2),
        areaProducaoHa: arredondar(c.areaProducaoHa, 2),
        nEquipamentos: c.nEquipamentos,
        cadeiasPredominantes: c.cadeiasPredominantes.map((x) => NOME_DA_CADEIA[x]).join("; "),
        epsM,
        minPts,
        lon: arredondar(c.centroide[0], 6),
        lat: arredondar(c.centroide[1], 6),
      });
      for (const uid of c.upaIds) relacoes.MEMBRO_DE.push({ origem: uid, destino: c.id });
    }
  }

  for (const lista of Object.values(entidades)) lista.sort(porId);
  return { entidades, relacoes };
}

const celula = (v: Valor | undefined): string => {
  if (v === null || v === undefined) return "";
  const t = String(v);
  return /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};

/** CSV (RFC 4180, UTF-8, separador vírgula, ponto decimal), com `\n` no fim de cada linha. */
export function csvDeLinhas(colunas: readonly string[], linhas: readonly Linha[]): string {
  const corpo = linhas.map((l) => colunas.map((c) => celula(l[c])).join(","));
  return `${[colunas.join(","), ...corpo].join("\n")}\n`;
}

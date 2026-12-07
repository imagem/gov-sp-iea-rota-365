// O grafo "quem fica isolado": função pura sobre o `ResultadoInterdicao` que o simulador já produz.
// Não consulta Knowledge, portal nem rede (D-033): é o mesmo desenho no modo público e no Enterprise.
//
// Forma: a via fechada no centro; num primeiro anel, os municípios atingidos; no anel de fora, as
// propriedades, cada uma ligada ao seu município, com o efeito (isolada, desvio longo, desvio curto) na
// aresta. O desenho é determinístico: o mesmo resultado dá as mesmas posições.

import type { EfeitoDaInterdicao, ResultadoInterdicao } from "./interdicao";
import type { CenaDoGrafo, FormaDoNo } from "./vizinhanca";

export interface NoIsolamento {
  readonly id: string;
  readonly tipo: "via" | "municipio" | "propriedade";
  readonly rotulo: string;
  readonly x: number;
  readonly y: number;
  /** Só nas propriedades. */
  readonly efeito?: EfeitoDaInterdicao;
  readonly valorRS?: number;
}

export interface ArestaIsolamento {
  readonly de: string;
  readonly para: string;
  readonly efeito: EfeitoDaInterdicao | "via";
}

export interface GrafoDeIsolamento {
  readonly nos: readonly NoIsolamento[];
  readonly arestas: readonly ArestaIsolamento[];
  /** Propriedades afetadas que ficaram de fora do desenho por causa do limite. */
  readonly omitidas: number;
}

export interface OpcoesGrafoIsolamento {
  readonly limitePropriedades?: number;
}

export const LIMITE_PROPRIEDADES_PADRAO = 60;
const RAIO_MUNICIPIO = 120;
const RAIO_PROPRIEDADE = 230;

const idDoMunicipio = (nome: string): string => `municipio:${nome}`;

export function montarGrafoDeIsolamento(r: ResultadoInterdicao, rotuloVia: string, opcoes: OpcoesGrafoIsolamento = {}): GrafoDeIsolamento {
  const limite = Math.max(0, opcoes.limitePropriedades ?? LIMITE_PROPRIEDADES_PADRAO);
  // `afetadas` já vem na ordem de leitura (isoladas primeiro, maior valor antes): cortar o início é guardar o que mais pesa.
  const mostradas = r.afetadas.slice(0, limite);
  const nos: NoIsolamento[] = [{ id: "via", tipo: "via", rotulo: rotuloVia, x: 0, y: 0 }];
  const arestas: ArestaIsolamento[] = [];

  const porMunicipio = new Map<string, typeof mostradas>();
  for (const a of mostradas) porMunicipio.set(a.municipio, [...(porMunicipio.get(a.municipio) ?? []), a]);
  const municipios = [...porMunicipio.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

  // Cada município ocupa uma fatia do círculo proporcional ao número de propriedades que ele mostra.
  let inicio = 0;
  for (const m of municipios) {
    const filhas = porMunicipio.get(m)!;
    const fatia = (filhas.length / mostradas.length) * Math.PI * 2;
    const centro = inicio + fatia / 2;
    const id = idDoMunicipio(m);
    nos.push({ id, tipo: "municipio", rotulo: m, x: Math.cos(centro) * RAIO_MUNICIPIO, y: Math.sin(centro) * RAIO_MUNICIPIO });
    arestas.push({ de: "via", para: id, efeito: "via" });
    filhas.forEach((a, i) => {
      const ang = inicio + fatia * ((i + 0.5) / filhas.length);
      nos.push({
        id: a.upaId,
        tipo: "propriedade",
        rotulo: a.upaId,
        x: Math.cos(ang) * RAIO_PROPRIEDADE,
        y: Math.sin(ang) * RAIO_PROPRIEDADE,
        efeito: a.efeito,
        valorRS: a.valorRS,
      });
      arestas.push({ de: id, para: a.upaId, efeito: a.efeito });
    });
    inicio += fatia;
  }
  return { nos, arestas, omitidas: r.afetadas.length - mostradas.length };
}

/**
 * O mesmo grafo como cena do componente interativo (D-061): ids e posições iguais, a via em foco, e uma FORMA por efeito
 * (C-9) — isolada é círculo, desvio longo é triângulo, desvio curto é triângulo invertido —, além da cor por variante.
 */
const FORMA_DO_EFEITO: Record<EfeitoDaInterdicao, FormaDoNo> = {
  isolada: "circulo",
  "desvio-longo": "triangulo",
  "desvio-curto": "triangulo-invertido",
};
const ROTULO_DO_EFEITO: Record<EfeitoDaInterdicao | "via", string> = {
  via: "atinge",
  isolada: "fica isolada",
  "desvio-longo": "desvio longo",
  "desvio-curto": "desvio curto",
};

export function cenaDoIsolamento(g: GrafoDeIsolamento): CenaDoGrafo {
  return {
    nos: g.nos.map((n) =>
      n.tipo === "via"
        ? { id: n.id, rotulo: n.rotulo, tipo: "Corredor" as const, forma: "losango" as const, x: n.x, y: n.y, foco: true }
        : n.tipo === "municipio"
          ? { id: n.id, rotulo: n.rotulo, tipo: "Municipio" as const, forma: "quadrado" as const, x: n.x, y: n.y, foco: false }
          : {
              id: n.id,
              rotulo: n.rotulo,
              tipo: "Propriedade" as const,
              forma: FORMA_DO_EFEITO[n.efeito ?? "isolada"],
              x: n.x,
              y: n.y,
              foco: false,
              variante: n.efeito ?? "isolada",
            },
    ),
    arestas: g.arestas.map((a) => ({ de: a.de, para: a.para, tipo: a.efeito === "isolada" ? ("ISOLA" as const) : ("ATENDE" as const), rotulo: ROTULO_DO_EFEITO[a.efeito] })),
  };
}

/** O aviso de quantas propriedades afetadas ficaram fora do desenho, ou `null` se nenhuma ficou. */
export function notaDasOmitidas(n: number): string | null {
  if (n <= 0) return null;
  return n === 1 ? "1 propriedade a mais fora do desenho" : `${n.toLocaleString("pt-BR")} propriedades a mais fora do desenho`;
}

// A vizinhança de um nó do grafo de relações, organizada para caber na tela (D-061).
//
// PURO e determinístico. O provedor (`providers/relacoesProvider.ts`) traz o nó e seus vizinhos; aqui eles viram grupos
// (por tipo de relação e sentido), os maiores primeiro, com "outras N" no lugar do excesso, e posições num anel em volta
// do centro. O componente (`ui/common/GrafoInterativo.ts`) só desenha a cena que sai daqui.
//
// FORMA E COR (C-9): cada tipo de nó tem forma própria, e os tipos que aparecem JUNTOS numa vizinhança nunca dividem
// forma (os testes travam as vizinhanças da propriedade e da Regional). Tipos que nunca se encontram podem repetir.

import { ROTULO_ARESTA, type ArestaRelacao, type NoRelacao, type TipoAresta, type TipoNo } from "./grafoRelacoes";

export type FormaDoNo =
  | "circulo"
  | "quadrado"
  | "losango"
  | "triangulo"
  | "triangulo-invertido"
  | "hexagono"
  | "pentagono"
  | "estrela"
  | "cruz"
  | "anel";

export const FORMA_POR_TIPO: Record<TipoNo, FormaDoNo> = {
  Regional: "estrela",
  Municipio: "quadrado",
  Sede: "triangulo",
  Cadeia: "hexagono",
  Corredor: "losango",
  Propriedade: "circulo",
  Cluster: "pentagono",
  ClassePrioridade: "pentagono",
  ClasseDePorte: "cruz",
  FaixaDeTempo: "triangulo-invertido",
  FaixaDeAltitude: "triangulo-invertido",
  ClasseDeAptidao: "triangulo",
};

export const NOME_DO_TIPO: Record<TipoNo, string> = {
  Regional: "Regional",
  Municipio: "Município",
  Sede: "Sede",
  Cadeia: "Cadeia",
  Corredor: "Corredor",
  Propriedade: "Propriedade",
  Cluster: "Aglomerado",
  ClassePrioridade: "Classe de prioridade",
  ClasseDePorte: "Classe de porte",
  FaixaDeTempo: "Faixa de tempo",
  FaixaDeAltitude: "Faixa de altitude",
  ClasseDeAptidao: "Classe de aptidão",
};

export const LIMITE_POR_GRUPO = 12;
export const LIMITE_NOS_NA_CENA = 60;
export const RAIO_ANEL = 170;

export interface Vizinhanca {
  centro: NoRelacao;
  arestas: readonly ArestaRelacao[];
  nos: ReadonlyMap<string, NoRelacao>;
  /** A consulta passou do limite de arestas e trouxe só parte delas. */
  truncada: boolean;
}

export interface GrupoDeVizinhos {
  chave: string;
  tipoAresta: TipoAresta;
  sentido: "sai" | "entra";
  rotulo: string;
  visiveis: NoRelacao[];
  omitidos: number;
  total: number;
}

export interface NoDaCena {
  id: string;
  rotulo: string;
  tipo: TipoNo | "Outras";
  forma: FormaDoNo;
  x: number;
  y: number;
  foco: boolean;
  omitidos?: number;
  /** Uma subclasse que muda a cor dentro do tipo (a Interdição usa o efeito: isolada, desvio longo, desvio curto). */
  variante?: string;
  grupo?: string;
}

export interface ArestaDaCena {
  de: string;
  para: string;
  tipo: TipoAresta;
  rotulo: string;
}

export interface CenaDoGrafo {
  nos: NoDaCena[];
  arestas: ArestaDaCena[];
}

const porValor = (a: NoRelacao, b: NoRelacao): number => b.valorRS - a.valorRS || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Agrupa os vizinhos do centro por (tipo de aresta, sentido). `filtro` vale antes de contar e cortar. */
export function agruparVizinhos(v: Vizinhanca, filtro?: (n: NoRelacao) => boolean): GrupoDeVizinhos[] {
  // Cada membro guarda o PESO da relação com o centro: é ele que ordena (ESCOA_POR pesa o nº de produtores da cadeia no
  // corredor; ATENDE e PRODUZIDA_POR, o valor da produção). O valor do nó só desempata.
  const grupos = new Map<string, { tipoAresta: TipoAresta; sentido: "sai" | "entra"; tipoVizinho: TipoNo; membros: Map<string, { no: NoRelacao; peso: number }> }>();
  for (const a of v.arestas) {
    const sai = a.origem === v.centro.id;
    if (!sai && a.destino !== v.centro.id) continue;
    const outro = v.nos.get(sai ? a.destino : a.origem);
    if (outro === undefined || (filtro !== undefined && !filtro(outro))) continue;
    const sentido = sai ? "sai" : "entra";
    // O tipo do vizinho entra na chave: "a Regional contém" municípios E cadeias, e cada um precisa do seu setor e do
    // seu "outras N" — num grupo só, os de maior valor esconderiam o tipo inteiro do outro.
    const chave = `${a.tipo}:${sentido}:${outro.tipo}`;
    let g = grupos.get(chave);
    if (g === undefined) {
      g = { tipoAresta: a.tipo, sentido, tipoVizinho: outro.tipo, membros: new Map() };
      grupos.set(chave, g);
    }
    const antes = g.membros.get(outro.id);
    g.membros.set(outro.id, { no: outro, peso: Math.max(antes?.peso ?? -Infinity, a.peso) });
  }
  return [...grupos.entries()]
    .map(([chave, g]) => {
      const todos = [...g.membros.values()].sort((x, y) => y.peso - x.peso || porValor(x.no, y.no)).map((m) => m.no);
      const visiveis = todos.slice(0, LIMITE_POR_GRUPO);
      return {
        chave,
        tipoAresta: g.tipoAresta,
        sentido: g.sentido,
        rotulo: `${g.sentido === "sai" ? ROTULO_ARESTA[g.tipoAresta] : `${ROTULO_ARESTA[g.tipoAresta]} (de)`} · ${NOME_DO_TIPO[g.tipoVizinho]}`,
        visiveis,
        omitidos: todos.length - visiveis.length,
        total: todos.length,
      };
    })
    .sort((a, b) => b.total - a.total || (a.chave < b.chave ? -1 : 1));
}

/**
 * Cena em anel: o centro em (0,0); cada grupo num setor angular proporcional aos seus nós; o "outras N" fecha o setor.
 * Corta os maiores grupos primeiro até caber em `LIMITE_NOS_NA_CENA`, sem nunca deixar um grupo vazio. Um vizinho que
 * aparece em dois grupos é desenhado uma vez (no primeiro), com uma aresta para cada relação.
 */
export function cenaDaVizinhanca(v: Vizinhanca, grupos: readonly GrupoDeVizinhos[]): CenaDoGrafo {
  // Cópia de trabalho: quantos de cada grupo ficam visíveis.
  const vis = grupos.map((g) => g.visiveis.length);
  const omit = grupos.map((g) => g.omitidos);
  const contar = (): number => 1 + vis.reduce((s, n, i) => s + n + (omit[i]! > 0 ? 1 : 0), 0);
  while (contar() > LIMITE_NOS_NA_CENA) {
    let maior = -1;
    for (let i = 0; i < vis.length; i++) if (vis[i]! > 1 && (maior < 0 || vis[i]! > vis[maior]!)) maior = i;
    if (maior < 0) break;
    vis[maior]! -= 1;
    omit[maior]! += 1;
  }

  const nos: NoDaCena[] = [{ id: v.centro.id, rotulo: v.centro.rotulo, tipo: v.centro.tipo, forma: FORMA_POR_TIPO[v.centro.tipo], x: 0, y: 0, foco: true }];
  const arestas: ArestaDaCena[] = [];
  const colocados = new Set<string>([v.centro.id]);
  const slots = grupos.map((_, i) => vis[i]! + (omit[i]! > 0 ? 1 : 0));
  const totalSlots = slots.reduce((s, n) => s + n, 0);
  if (totalSlots === 0) return { nos, arestas };
  const passo = (2 * Math.PI) / totalSlots;
  let k = 0;
  const posicao = (): { x: number; y: number } => {
    const ang = -Math.PI / 2 + (k + 0.5) * passo;
    k += 1;
    return { x: Math.cos(ang) * RAIO_ANEL, y: Math.sin(ang) * RAIO_ANEL };
  };

  grupos.forEach((g, i) => {
    const aresta = (outro: string): ArestaDaCena =>
      g.sentido === "sai"
        ? { de: v.centro.id, para: outro, tipo: g.tipoAresta, rotulo: g.rotulo }
        : { de: outro, para: v.centro.id, tipo: g.tipoAresta, rotulo: g.rotulo };
    for (const n of g.visiveis.slice(0, vis[i])) {
      arestas.push(aresta(n.id));
      if (colocados.has(n.id)) {
        k += 1; // o slot reservado fica vazio: o nó já está noutro setor
        continue;
      }
      colocados.add(n.id);
      nos.push({ id: n.id, rotulo: n.rotulo, tipo: n.tipo, forma: FORMA_POR_TIPO[n.tipo], ...posicao(), foco: false, grupo: g.chave });
    }
    if (omit[i]! > 0) {
      const id = `outras:${g.chave}`;
      nos.push({ id, rotulo: `+${omit[i]} outras`, tipo: "Outras", forma: "anel", ...posicao(), foco: false, omitidos: omit[i]!, grupo: g.chave });
      arestas.push(aresta(id));
    }
  });
  return { nos, arestas };
}

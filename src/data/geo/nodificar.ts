import { distanciaM, distanciaPontoSegmentoM } from "../../domain/geometry";
import type { ClasseSuperficie, NoGrafo, OrigemSuperficie, Ponto, SegmentoRotaBase } from "../../domain/types";

/*
 * Nodificação da malha viária do OpenStreetMap: transforma a sopa de `LineString` do recorte
 * (`dados-brutos/vias-sjrp.geojson`, 53,6 mil ways que se cruzam, se tocam e se repetem) num grafo
 * roteável de nós e segmentos.
 *
 * Módulo PURO (C-6): sem `node:fs`, sem SDK, sem relógio e sem aleatoriedade. Quem lê e grava é
 * `scripts/base/construirViaria.mjs`. A saída é estável byte a byte para a mesma entrada (C-5): toda
 * ordenação é por chave geométrica inteira, nunca por ordem de iteração de `Map`/`Set`.
 */

/**
 * Resolução da grade de coincidência: 1e-7° ≈ 1,1 cm. É a sétima casa decimal, que é a precisão em
 * que o OSM publica coordenadas — abaixo dela só há ruído de ponto flutuante do próprio formato.
 * (Não há convenção equivalente no resto de `src/data/geo`: a malha sintética nasce de um plano em
 * km e nunca precisou unir vértices coincidentes.)
 */
const ESCALA_CHAVE = 1e7;

/**
 * Tolerância de solda de T sem nó comum. O OSM compartilha o nó nos entroncamentos digitalizados
 * juntos, mas ways traçados em sessões diferentes encostam com alguns centímetros de folga; 1 m
 * separa isso de uma passagem em desnível real.
 */
const TOLERANCIA_SOLDA_M = 1;
/** A mesma tolerância em graus, com folga, só para o pré-filtro barato de caixa envolvente. */
const TOLERANCIA_SOLDA_GRAU = 1.2e-5;

/** Trecho abaixo disto é ruído de nodificação, não estrada. */
const EXTENSAO_MINIMA_KM = 0.001;

/**
 * Teto de `SegmentoRotaBase.extensaoKm`. Cadeia mais longa é repartida em pedaços iguais; não há
 * como impor um piso da mesma forma, porque um toco de 200 m entre dois entroncamentos reais é
 * 200 m de estrada, e esticá-lo seria inventar geometria. Ver a nota de distribuição em
 * `SegmentoRotaBase.extensaoKm`.
 */
const EXTENSAO_MAXIMA_KM = 8;

/** Componente conexa menor que isto é estilhaço de recorte, não rede (R-10). */
const COMPONENTE_MINIMA_NOS = 20;

/**
 * A poda de componentes é política de limpeza da rede inteira, não propriedade da geometria. Os
 * testes de unidade trabalham com três ou quatro linhas e precisam desligá-la; o padrão, que é o
 * que vale para o recorte real, continua sendo o da constante acima.
 */
export interface OpcoesNodificar {
  componenteMinimaNos?: number;
}

/** Lado da célula do índice espacial, em graus (~200 m). Ver `indexarArestas`. */
const LADO_CELULA_GRAU = 0.002;

/** Parâmetro adimensional abaixo do qual um corte coincide com a ponta da aresta. */
const EPS_PARAMETRO = 1e-9;

const RAD = Math.PI / 180;

/** De onde veio `classeSuperficie`: da tag `surface` do OSM, ou da recaída pela classe da via. */
export type { OrigemSuperficie };

/** Uma `LineString` do recorte do OSM, já com as tags que interessam. */
export interface LinhaBruta {
  paths: Ponto[];
  highway: string;
  surface?: string;
}

/**
 * Segmento como sai daqui. É o `SegmentoRotaBase` do domínio MAIS a procedência da superfície —
 * campo novo em tipo derivado, e não em `SegmentoRotaBase`, porque a malha sintética da Task 8 também
 * produz o tipo base e não tem procedência alguma a declarar.
 */
export type SegmentoViarioBase = SegmentoRotaBase & { origemSuperficie: OrigemSuperficie };

export interface BaseViaria {
  nos: NoGrafo[];
  segmentos: SegmentoViarioBase[];
}

/** Números da varredura, para o script conferir o que a nodificação fez. Não vai para o JSON. */
export interface DiagnosticoViaria {
  /** Linhas descartadas por não terem dois vértices distintos. */
  linhasDescartadas: number;
  /** Arestas (pares de vértices consecutivos) varridas. */
  arestas: number;
  /** Travessias próprias: duas vias que se cruzam sem nó comum no OSM. */
  travessias: number;
  /** Soldas: ponta a menos de 1 m do interior de outra via. */
  soldas: number;
  /** Pontas fundidas com outra ponta a menos de 1 m (R-10). */
  fusoesDePonta: number;
  /** Arcos abaixo de 1 m logo após a partição; a contração absorve os de grau 2. */
  arcosSubmetricos: number;
  /** Trechos abaixo de 1 m que SOBRARAM: ligam dois entroncamentos reais quase coincidentes. */
  trechosSubmetricos: number;
  /** Arcos antes da contração (um por par de nós). */
  arcos: number;
  /** Arcos absorvidos por uma cadeia maior (R-9). */
  arcosContraidos: number;
  /** Cortes feitos só para respeitar o teto de 8 km. */
  cortesPorTeto: number;
  /** Componentes conexas com menos de 20 nós, podadas, e quantos trechos foram com elas (R-10). */
  componentesPodadas: number;
  trechosPodados: number;
  /** Trechos que restaram abaixo do piso de 0,5 km (tocos reais entre entroncamentos). */
  abaixoDoPiso: number;
  /** Trechos acima do teto de 8 km: aresta única longa, sem vértice interno onde cortar. */
  acimaDoTeto: number;
}

/*
 * --- R-11: a rede de ANÁLISE é a rede rural.
 *
 * O recorte do OSM traz sete classes de `highway`. Duas delas — `residential` e `service` — são a
 * malha urbana: 62,4% dos ways e só 38,4% dos quilômetros, isto é, quadra curta e entroncamento a
 * cada esquina. Elas ficam de fora, e o argumento é de assunto, não de tamanho: a demo trata de
 * estrada rural e de perenização, e pavimentar rua do centro de Mirassol não é o que o "Melhor
 * Caminho" da CODASP faz nem o que o cliente perguntou.
 *
 * Efeito colateral conhecido e medido: sem a malha urbana, uma estrada rural que só alcançava a
 * vizinha atravessando a cidade fica desligada. O número está no relatório da tarefa.
 *
 * A lista é aplicada na ENTRADA (ver `ehViaRural`), e não na extração: `dados-brutos/` continua com
 * as sete classes, e refiltrar é rodar o script de novo — não rebaixar 860 MB de PBF.
 */
export const CLASSES_RURAIS: readonly string[] = ["primary", "secondary", "tertiary", "unclassified", "track"];

/**
 * Se a via entra na rede de análise. `*_link` é a alça de acesso da via de mesma classe: entra com
 * ela, senão o acesso à rodovia sumiria e o trevo viraria dois tocos soltos.
 */
export function ehViaRural(highway: string): boolean {
  return CLASSES_RURAIS.includes(highway.replace(/_link$/, ""));
}

/*
 * Vocabulário de `surface` do recorte (todos os 16 valores observados) mais os citados na R-8. Os
 * casos que a R-8 não nomeia foram decididos pela trafegabilidade o ano inteiro, que é o que
 * `classeSuperficie` significa para o custo de deslocamento e para o fator F4:
 *   - `paving_stones`, `sett`, `cobblestone`: revestimento rígido assentado — chove e continua
 *     trafegável, logo `Pavimentada`, como `concrete`.
 *   - `concrete:lanes`: faixas de rodagem de concreto (trilhas de concreto com miolo de terra);
 *     o que suporta o caminhão é o concreto, logo `Pavimentada`.
 *   - `wood`: estrado de madeira, sempre de travessia construída (ponte/pontilhão) — `Pavimentada`.
 *   - `pebblestone`: seixo solto, não assentado; comporta-se como cascalho, não como calçamento.
 *   - `grass` e `sand`: leito natural sem ligante — `Terra`.
 * Valor fora desta lista NÃO vira `Terra` por omissão: cai na recaída por classe e é marcado como
 * `inferida`, porque não saber não é o mesmo que saber que é de terra.
 */
const SUPERFICIE_POR_TAG: Readonly<Record<string, ClasseSuperficie>> = {
  asphalt: "Pavimentada",
  paved: "Pavimentada",
  concrete: "Pavimentada",
  "concrete:lanes": "Pavimentada",
  paving_stones: "Pavimentada",
  sett: "Pavimentada",
  cobblestone: "Pavimentada",
  wood: "Pavimentada",
  gravel: "Cascalho",
  compacted: "Cascalho",
  fine_gravel: "Cascalho",
  pebblestone: "Cascalho",
  ground: "Terra",
  dirt: "Terra",
  earth: "Terra",
  unpaved: "Terra",
  grass: "Terra",
  sand: "Terra",
};

/*
 * R-8: 30% dos ways do recorte não trazem `surface`. Rotular todos de `Terra` diria que as rodovias
 * primárias e secundárias da regional são estradas de terra — e `classeSuperficie` alimenta o
 * `custoMin` do grafo, o fator F4 do score e a narrativa inteira de perenização. A recaída é pela
 * classe funcional da via, que é o que um técnico usaria na ausência do dado, e fica registrada como
 * `inferida` para a ficha de procedência do app não apresentar estimativa como observação.
 */
const SUPERFICIE_POR_CLASSE: Readonly<Record<string, ClasseSuperficie>> = {
  motorway: "Pavimentada",
  trunk: "Pavimentada",
  primary: "Pavimentada",
  secondary: "Pavimentada",
  tertiary: "Pavimentada",
  residential: "Pavimentada",
  living_street: "Pavimentada",
  unclassified: "Cascalho",
  service: "Terra",
  track: "Terra",
};

/**
 * Recaída da recaída: o recorte só tem as sete classes de `SUPERFICIE_POR_CLASSE` acima de
 * `unclassified`, mas uma reextração pode trazer `path`, `road` ou outra classe não arterial. Terra
 * é o palpite conservador para elas — e, como toda recaída, sai marcada `inferida`.
 */
const SUPERFICIE_PADRAO: ClasseSuperficie = "Terra";

/** Classe de superfície da via e a procedência desse valor. */
function classificarSuperficie(linha: LinhaBruta): {
  classe: ClasseSuperficie;
  origem: OrigemSuperficie;
} {
  const observada = linha.surface === undefined ? undefined : SUPERFICIE_POR_TAG[linha.surface];
  if (observada !== undefined) return { classe: observada, origem: "observada" };
  // `_link` é a alça de acesso da via de mesma classe; o sufixo não muda o revestimento.
  const classeVia = linha.highway.replace(/_link$/, "");
  return { classe: SUPERFICIE_POR_CLASSE[classeVia] ?? SUPERFICIE_PADRAO, origem: "inferida" };
}

/** Interseção própria (interior de ambos) entre p1-p2 e p3-p4; devolve os parâmetros ao longo de cada um. */
function cruzamentoProprio(p1: Ponto, p2: Ponto, p3: Ponto, p4: Ponto): [number, number] | null {
  const rx = p2[0] - p1[0];
  const ry = p2[1] - p1[1];
  const sx = p4[0] - p3[0];
  const sy = p4[1] - p3[1];
  const d = rx * sy - ry * sx;
  if (Math.abs(d) < 1e-18) return null;
  const qx = p3[0] - p1[0];
  const qy = p3[1] - p1[1];
  const t = (qx * sy - qy * sx) / d;
  const u = (qx * ry - qy * rx) / d;
  const e = EPS_PARAMETRO;
  return t > e && t < 1 - e && u > e && u < 1 - e ? [t, u] : null;
}

/** Parâmetro [0,1] da projeção de `p` sobre a aresta `a`–`b`, num plano local isotrópico. */
function parametroProjetado(p: Ponto, a: Ponto, b: Ponto): number {
  const cos = Math.cos(a[1] * RAD);
  const dx = (b[0] - a[0]) * cos;
  const dy = b[1] - a[1];
  const comp2 = dx * dx + dy * dy;
  if (comp2 === 0) return 0;
  return ((p[0] - a[0]) * cos * dx + (p[1] - a[1]) * dy) / comp2;
}

interface Traco {
  vertices: number[];
  /** Classe funcional da via (`highway` do OSM). Decide onde a contração pode passar (R-9). */
  classeVia: string;
  classe: ClasseSuperficie;
  origem: OrigemSuperficie;
  /** Índice global da primeira aresta do traço, para achar seus cortes. */
  arestaBase: number;
}

interface Corte {
  t: number;
  v: number;
}

/**
 * Nós e segmentos a partir das linhas cruas do OSM.
 *
 * O algoritmo, porque a assinatura não o determina:
 *  1. cada vértice é internado numa grade de 1e-7°, o que funde extremidades coincidentes sem
 *     comparação ponto a ponto, e colapsa vértices consecutivos repetidos;
 *  2. as arestas vão para uma grade uniforme de ~200 m — a varredura de pares é O(n) na densidade,
 *     e não O(n²): são 509 mil arestas, e o laço ingênuo seria ~1,3×10¹¹ comparações;
 *  3. cada par candidato vira ou um vértice novo (travessia própria) ou uma solda (ponta a menos de
 *     1 m do interior da outra aresta);
 *  4. com a geometria já planar, o grau de cada vértice decide onde partir: vértice interior de grau
 *     2 é ponto de forma, qualquer outro é nó;
 *  5. trechos abaixo de 1 m são descartados, e a ordem final é a da chave geométrica do primeiro
 *     vértice — é dela que vem o determinismo da saída.
 *
 * `municipios` sai `[]` e `declividadeMediaPct` sai `0`: aqui não há limites nem relevo para
 * consultar, e preencher com palpite seria pior do que deixar explícito o vazio. Quem os completa é
 * `montarRedeViaria` (`src/data/scenario.ts`), cruzando esta base com os limites do IBGE e o
 * Copernicus DEM.
 */
export function nodificar(
  linhas: readonly LinhaBruta[],
  opcoes: OpcoesNodificar = {},
): BaseViaria & { diagnostico: DiagnosticoViaria } {
  const componenteMinima = opcoes.componenteMinimaNos ?? COMPONENTE_MINIMA_NOS;
  // --- 1. Internamento dos vértices na grade de 1e-7°.
  const kx: number[] = [];
  const ky: number[] = [];
  const idPorChave = new Map<string, number>();
  const internar = (x: number, y: number): number => {
    const ix = Math.round(x * ESCALA_CHAVE);
    const iy = Math.round(y * ESCALA_CHAVE);
    const chave = `${ix},${iy}`;
    const existente = idPorChave.get(chave);
    if (existente !== undefined) return existente;
    const id = kx.length;
    kx.push(ix);
    ky.push(iy);
    idPorChave.set(chave, id);
    return id;
  };
  // A coordenada canônica é a da grade, e não a do arquivo: assim `-49.699054200000006` e
  // `-49.6990542` não só caem no mesmo nó como são gravados com os mesmos dígitos.
  const coordDe = (v: number): Ponto => [kx[v]! / ESCALA_CHAVE, ky[v]! / ESCALA_CHAVE];

  const tracos: Traco[] = [];
  let linhasDescartadas = 0;
  for (const linha of linhas) {
    const vertices: number[] = [];
    for (const p of linha.paths) {
      const v = internar(p[0], p[1]);
      if (vertices[vertices.length - 1] !== v) vertices.push(v);
    }
    // Menos de dois vértices distintos não é linha: é o way raspando a borda do recorte, ou um
    // ponto duplicado. Descartar aqui evita um `extensaoKm` zero lá na frente.
    if (vertices.length < 2) {
      linhasDescartadas++;
      continue;
    }
    const { classe, origem } = classificarSuperficie(linha);
    tracos.push({ vertices, classeVia: linha.highway, classe, origem, arestaBase: 0 });
  }

  /*
   * --- 1b. Fusão de PONTA COM PONTA a menos de 1 m (R-10).
   *
   * A grade de 1e-7° só une extremidades EXATAMENTE coincidentes, e a solda do passo 3 só pega
   * ponta contra o INTERIOR de outra aresta — ela rejeita de propósito a projeção que cai em t≈0 ou
   * t≈1. Sobra justamente o caso mais comum de fratura do OSM: dois ways digitalizados em sessões
   * diferentes cujas pontas encostam com alguns decímetros de folga e nunca foram fundidas. Cada um
   * desses pares era um corte na rede.
   *
   * O representante do grupo é o vértice de menor chave de grade — critério posicional, não ordem de
   * iteração, para a saída não depender da ordem do arquivo (C-5).
   */
  const pontas: number[] = [];
  const ehPonta = new Uint8Array(kx.length);
  for (const traco of tracos) {
    for (const v of [traco.vertices[0]!, traco.vertices[traco.vertices.length - 1]!]) {
      if (ehPonta[v] === 0) {
        ehPonta[v] = 1;
        pontas.push(v);
      }
    }
  }
  pontas.sort((a, b) => kx[a]! - kx[b]! || ky[a]! - ky[b]!);
  const representante = new Int32Array(kx.length);
  for (let i = 0; i < representante.length; i++) representante[i] = i;
  const achar = (v: number): number => {
    let r = v;
    while (representante[r] !== r) r = representante[r]!;
    while (representante[v] !== r) {
      const prox = representante[v]!;
      representante[v] = r;
      v = prox;
    }
    return r;
  };
  // Grade de buscas do tamanho da tolerância: o vizinho a menos de 1 m está na própria célula ou
  // numa das oito ao redor, então a varredura é O(n) e não O(n²) nas 100 mil pontas.
  const baldePontas = new Map<string, number[]>();
  const celulaPonta = (v: number): [number, number] => [
    Math.floor(kx[v]! / ESCALA_CHAVE / TOLERANCIA_SOLDA_GRAU),
    Math.floor(ky[v]! / ESCALA_CHAVE / TOLERANCIA_SOLDA_GRAU),
  ];
  let fusoesDePonta = 0;
  for (const v of pontas) {
    const [cx, cy] = celulaPonta(v);
    const p = coordDe(v);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const w of baldePontas.get(`${cx + dx},${cy + dy}`) ?? []) {
          const rv = achar(v);
          const rw = achar(w);
          if (rv === rw) continue;
          if (distanciaM(p, coordDe(w)) > TOLERANCIA_SOLDA_M) continue;
          // União pela MENOR chave de grade, e não pela ordem de visita: o representante de um
          // grupo passa a ser uma propriedade da geometria, e a saída não depende da ordem do
          // arquivo nem da ordem de iteração dos baldes (C-5).
          const menor = (kx[rv]! - kx[rw]! || ky[rv]! - ky[rw]!) < 0 ? rv : rw;
          representante[menor === rv ? rw : rv] = menor;
          fusoesDePonta++;
        }
      }
    }
    const chave = `${cx},${cy}`;
    const balde = baldePontas.get(chave);
    if (balde) balde.push(v);
    else baldePontas.set(chave, [v]);
  }

  let totalArestas = 0;
  const sobreviventes: Traco[] = [];
  for (const traco of tracos) {
    if (fusoesDePonta > 0) {
      const refeito: number[] = [];
      for (const v of traco.vertices) {
        const r = achar(v);
        if (refeito[refeito.length - 1] !== r) refeito.push(r);
      }
      traco.vertices = refeito;
      // A fusão pode colapsar um way inteiro de meio metro num ponto só; aí ele some, como já somem
      // as linhas degeneradas da entrada.
      if (refeito.length < 2) {
        linhasDescartadas++;
        continue;
      }
    }
    traco.arestaBase = totalArestas;
    totalArestas += traco.vertices.length - 1;
    sobreviventes.push(traco);
  }
  tracos.length = 0;
  for (const t of sobreviventes) tracos.push(t);

  // --- 2. Lista plana de arestas e índice espacial.
  const arestaA = new Int32Array(totalArestas);
  const arestaB = new Int32Array(totalArestas);
  for (const traco of tracos) {
    for (let i = 0; i < traco.vertices.length - 1; i++) {
      arestaA[traco.arestaBase + i] = traco.vertices[i]!;
      arestaB[traco.arestaBase + i] = traco.vertices[i + 1]!;
    }
  }

  const celula = (grau: number): number => Math.floor(grau / LADO_CELULA_GRAU);
  const celX0 = new Int32Array(totalArestas);
  const celY0 = new Int32Array(totalArestas);
  const baldes = new Map<string, number[]>();
  for (let e = 0; e < totalArestas; e++) {
    const a = coordDe(arestaA[e]!);
    const b = coordDe(arestaB[e]!);
    // A caixa é inflada pela tolerância de solda: sem isso, duas arestas a 50 cm uma da outra em
    // células vizinhas nunca seriam comparadas, e o T ficaria aberto.
    const x0 = celula(Math.min(a[0], b[0]) - TOLERANCIA_SOLDA_GRAU);
    const y0 = celula(Math.min(a[1], b[1]) - TOLERANCIA_SOLDA_GRAU);
    const x1 = celula(Math.max(a[0], b[0]) + TOLERANCIA_SOLDA_GRAU);
    const y1 = celula(Math.max(a[1], b[1]) + TOLERANCIA_SOLDA_GRAU);
    celX0[e] = x0;
    celY0[e] = y0;
    for (let cx = x0; cx <= x1; cx++) {
      for (let cy = y0; cy <= y1; cy++) {
        const chave = `${cx},${cy}`;
        const balde = baldes.get(chave);
        if (balde) balde.push(e);
        else baldes.set(chave, [e]);
      }
    }
  }

  // --- 3. Travessias e soldas.
  const cortes = new Map<number, Corte[]>();
  const adicionarCorte = (e: number, t: number, v: number): void => {
    const lista = cortes.get(e);
    if (!lista) {
      cortes.set(e, [{ t, v }]);
      return;
    }
    // O mesmo vértice pode ser alcançado por vários pares (um cruzamento de quatro ramos aparece
    // em seis pares); gravar duas vezes criaria um trecho de comprimento zero.
    if (!lista.some((c) => c.v === v)) lista.push({ t, v });
  };

  const soldar = (e: number, v: number, p: Ponto, a: Ponto, b: Ponto): boolean => {
    if (arestaA[e] === v || arestaB[e] === v) return false;
    if (distanciaPontoSegmentoM(p, a, b) > TOLERANCIA_SOLDA_M) return false;
    const t = parametroProjetado(p, a, b);
    // Projeção na ponta significa duas extremidades a menos de 1 m que o OSM não fundiu; cortar ali
    // produziria trecho de comprimento zero, e mover a ponta seria reescrever geometria alheia.
    if (t <= EPS_PARAMETRO || t >= 1 - EPS_PARAMETRO) return false;
    // O corte usa o vértice JÁ EXISTENTE da outra linha, e não a projeção: é o que garante que as
    // duas linhas passem a compartilhar o mesmo nó. O desvio de traçado é de no máximo 1 m.
    adicionarCorte(e, t, v);
    return true;
  };

  let nTravessias = 0;
  let nSoldas = 0;
  for (const [chave, balde] of baldes) {
    if (balde.length < 2) continue;
    const virgula = chave.indexOf(",");
    const cx = Number(chave.slice(0, virgula));
    const cy = Number(chave.slice(virgula + 1));
    for (let i = 0; i < balde.length; i++) {
      const e1 = balde[i]!;
      for (let j = i + 1; j < balde.length; j++) {
        const e2 = balde[j]!;
        // Cada par é testado UMA vez, na primeira célula que as duas caixas compartilham. Sem esta
        // guarda, arestas longas que dividem dezenas de células seriam comparadas dezenas de vezes.
        if (cx !== Math.max(celX0[e1]!, celX0[e2]!) || cy !== Math.max(celY0[e1]!, celY0[e2]!)) continue;
        const a1 = arestaA[e1]!;
        const b1 = arestaB[e1]!;
        const a2 = arestaA[e2]!;
        const b2 = arestaB[e2]!;
        // Arestas que já compartilham vértice estão conectadas; nada a nodificar entre elas.
        if (a1 === a2 || a1 === b2 || b1 === a2 || b1 === b2) continue;
        const p1 = coordDe(a1);
        const p2 = coordDe(b1);
        const p3 = coordDe(a2);
        const p4 = coordDe(b2);
        const cruz = cruzamentoProprio(p1, p2, p3, p4);
        if (cruz) {
          const [t, u] = cruz;
          const v = internar(p1[0] + t * (p2[0] - p1[0]), p1[1] + t * (p2[1] - p1[1]));
          // A travessia só conta quando algum corte de fato entrou: se o ponto calculado cai na
          // chave de uma ponta das duas arestas, elas já se tocavam e nada foi nodificado.
          let cortou = false;
          if (v !== a1 && v !== b1) {
            adicionarCorte(e1, t, v);
            cortou = true;
          }
          if (v !== a2 && v !== b2) {
            adicionarCorte(e2, u, v);
            cortou = true;
          }
          if (cortou) nTravessias++;
          continue;
        }
        if (soldar(e1, a2, p3, p1, p2)) nSoldas++;
        if (soldar(e1, b2, p4, p1, p2)) nSoldas++;
        if (soldar(e2, a1, p1, p3, p4)) nSoldas++;
        if (soldar(e2, b1, p2, p3, p4)) nSoldas++;
      }
    }
  }

  // --- 4. Reconstrução dos traços com os vértices inseridos.
  for (const traco of tracos) {
    let temCorte = false;
    for (let i = 0; i < traco.vertices.length - 1 && !temCorte; i++) {
      temCorte = cortes.has(traco.arestaBase + i);
    }
    if (!temCorte) continue;
    const refeito: number[] = [];
    for (let i = 0; i < traco.vertices.length - 1; i++) {
      const inicio = traco.vertices[i]!;
      if (refeito[refeito.length - 1] !== inicio) refeito.push(inicio);
      const lista = cortes.get(traco.arestaBase + i);
      if (lista) {
        for (const c of [...lista].sort((x, y) => x.t - y.t)) {
          if (refeito[refeito.length - 1] !== c.v) refeito.push(c.v);
        }
      }
    }
    const fim = traco.vertices[traco.vertices.length - 1]!;
    if (refeito[refeito.length - 1] !== fim) refeito.push(fim);
    traco.vertices = refeito;
  }

  // --- 5. Grau dos vértices: é ele que decide onde a linha se parte.
  const grau = new Int32Array(kx.length);
  const extremidade = new Uint8Array(kx.length);
  for (const traco of tracos) {
    const vs = traco.vertices;
    for (let i = 0; i < vs.length - 1; i++) {
      const a = vs[i]!;
      const b = vs[i + 1]!;
      grau[a] = grau[a]! + 1;
      grau[b] = grau[b]! + 1;
    }
    extremidade[vs[0]!] = 1;
    extremidade[vs[vs.length - 1]!] = 1;
  }
  /*
   * Grau ≠ 2 é entroncamento ou ponta solta. Extremidade de traço TAMBÉM é nó mesmo com grau 2:
   * duas vias que se encontram topo a topo (mudança de classe, de nome ou só de way) continuam
   * sendo dois segmentos, e fundi-las num só apagaria a diferença de `classeSuperficie`.
   */
  const ehNo = (v: number): boolean => grau[v]! !== 2 || extremidade[v] === 1;

  const porChave = (va: number, vb: number): number => kx[va]! - kx[vb]! || ky[va]! - ky[vb]!;
  const metrosEntre = (a: number, b: number) => distanciaM(coordDe(a), coordDe(b));

  /*
   * --- 6. Partição em ARCOS (trecho entre dois nós), com o pedaço submétrico FUNDIDO ao vizinho.
   *
   * O descarte do pedaço submétrico era um defeito: `inicio` avançava mesmo assim, e o traço ficava
   * com um buraco topológico de 1 m. Aqui NADA é descartado — todo nó vira corte.
   *
   * Recusar o corte para "fundir no vizinho" só é seguro em nó de grau 2; num entroncamento de grau
   * 3 o terceiro ramo termina num vértice que não é ponta de segmento nenhum, e fica órfão — troca
   * de um buraco por outro. Os pedaços submétricos de grau 2 são absorvidos logo adiante pela
   * contração (6b), que é exatamente "fundir no vizinho" feito onde ele existe; os que sobram
   * ligam dois entroncamentos reais a menos de 1 m um do outro e são topologia legítima.
   */
  interface Arco {
    vertices: number[];
    /** Classe e procedência POR ARESTA: a contração junta pedaços de revestimento diferente. */
    classe: ClasseSuperficie[];
    origem: OrigemSuperficie[];
    /** Classe funcional da via; a contração só passa por nó onde ela não muda. */
    classeVia: string;
  }
  const arcos: Arco[] = [];
  let arcosSubmetricos = 0;
  for (const traco of tracos) {
    const vs = traco.vertices;
    const cortesNo = [0];
    for (let i = 1; i < vs.length; i++) if (ehNo(vs[i]!)) cortesNo.push(i);
    for (let k = 1; k < cortesNo.length; k++) {
      const a = cortesNo[k - 1]!;
      const b = cortesNo[k]!;
      let metros = 0;
      for (let i = a + 1; i <= b; i++) metros += metrosEntre(vs[i - 1]!, vs[i]!);
      if (metros < 1) arcosSubmetricos++;
      arcos.push({
        vertices: vs.slice(a, b + 1),
        classe: new Array<ClasseSuperficie>(b - a).fill(traco.classe),
        origem: new Array<OrigemSuperficie>(b - a).fill(traco.origem),
        classeVia: traco.classeVia,
      });
    }
  }

  /*
   * --- 6b. Contração das cadeias de grau 2 (R-9).
   *
   * O OSM parte a mesma estrada em dezenas de ways (muda o nome, muda a velocidade, muda o
   * colaborador), e cada corte desses virou um nó de grau 2 no passo 5. Juntar de volta é merge de
   * TOPOLOGIA, não simplificação de forma: a polilinha completa é preservada dentro do trecho.
   *
   * A contração só passa por nó de grau 2 — isto é, onde exatamente dois arcos se encontram e mais
   * nada. Passar por um entroncamento de grau 3 ou 4 (ainda que a classe da via case dos dois lados)
   * apagaria aquele nó do grafo, e com ele a possibilidade de entrar ou sair da via ali: ver a nota
   * no relatório da tarefa. Aqui o grafo continua roteável, nó a nó.
   */
  const incidentes = new Map<number, number[]>();
  arcos.forEach((arco, i) => {
    for (const v of [arco.vertices[0]!, arco.vertices[arco.vertices.length - 1]!]) {
      const lista = incidentes.get(v);
      if (lista) lista.push(i);
      else incidentes.set(v, [i]);
    }
  });
  const contraivel = (v: number): number[] | null => {
    const lista = incidentes.get(v);
    if (!lista || lista.length !== 2) return null;
    const [i, j] = lista as [number, number];
    // `i === j` é arco fechado sobre si (rotatória): não há o que contrair.
    if (i === j || arcos[i]!.classeVia !== arcos[j]!.classeVia) return null;
    return lista;
  };

  const visitado = new Uint8Array(arcos.length);
  interface Cadeia {
    vertices: number[];
    classe: ClasseSuperficie[];
    origem: OrigemSuperficie[];
  }
  const cadeias: Cadeia[] = [];
  let arcosContraidos = 0;
  for (let semente = 0; semente < arcos.length; semente++) {
    if (visitado[semente] === 1) continue;
    visitado[semente] = 1;
    /** Arcos da cadeia em ordem, com a marca de quem precisa ser percorrido ao contrário. */
    const frente: Array<[number, boolean]> = [[semente, false]];
    const tras: Array<[number, boolean]> = [];
    const pontaDe = (par: [number, boolean], fimDaCadeia: boolean): number => {
      const a = arcos[par[0]]!;
      // Pedindo a ponta DA FRENTE de um arco invertido, quem responde é o seu primeiro vértice; e
      // vice-versa para a ponta de trás. Daí a igualdade entre "está invertido" e "quero a frente".
      const noInicio = par[1] === fimDaCadeia;
      return noInicio ? a.vertices[0]! : a.vertices[a.vertices.length - 1]!;
    };
    for (const paraFrente of [true, false]) {
      const pilha = paraFrente ? frente : tras;
      for (;;) {
        const ultimoPar = paraFrente
          ? (frente[frente.length - 1] as [number, boolean])
          : ((tras[tras.length - 1] ?? frente[0]) as [number, boolean]);
        const v = pontaDe(ultimoPar, paraFrente);
        const par = contraivel(v);
        if (!par) break;
        const prox = visitado[par[0]!] === 1 ? par[1]! : par[0]!;
        // Já visitado dos dois lados: a cadeia fechou um anel. Parar aqui mantém o anel partido num
        // ponto só, e deixa o nó de corte disponível para quem chegar nele.
        if (visitado[prox] === 1) break;
        visitado[prox] = 1;
        const a = arcos[prox]!;
        // Se `v` é a ponta FINAL do próximo arco, ele entra invertido ao estender para a frente.
        const inverter = paraFrente ? a.vertices[a.vertices.length - 1] === v : a.vertices[0] === v;
        pilha.push([prox, inverter]);
        arcosContraidos++;
      }
    }
    tras.reverse();
    const ordem = [...tras, ...frente];
    const vertices: number[] = [];
    const classe: ClasseSuperficie[] = [];
    const origem: OrigemSuperficie[] = [];
    for (const [idx, inverter] of ordem) {
      const a = arcos[idx]!;
      const vs = inverter ? [...a.vertices].reverse() : a.vertices;
      const cl = inverter ? [...a.classe].reverse() : a.classe;
      const og = inverter ? [...a.origem].reverse() : a.origem;
      for (let i = vertices.length === 0 ? 0 : 1; i < vs.length; i++) vertices.push(vs[i]!);
      for (const c of cl) classe.push(c);
      for (const o of og) origem.push(o);
    }
    // Orientação canônica pela chave de grade, para a saída não depender do sentido em que o way
    // foi digitalizado no OSM nem de por qual arco a cadeia foi semeada.
    if (porChave(vertices[0]!, vertices[vertices.length - 1]!) > 0) {
      vertices.reverse();
      classe.reverse();
      origem.reverse();
    }
    cadeias.push({ vertices, classe, origem });
  }

  /*
   * --- 6c. Banda de 0,5 a 8 km (`SegmentoRotaBase.extensaoKm`).
   *
   * O TETO é imponível: cadeia mais longa é repartida em `ceil(L/8)` pedaços de comprimento igual,
   * cortando no vértice mais próximo de cada alvo — o corte cai num ponto de forma, não inventa
   * geometria e não muda a conectividade (o nó novo tem grau 2).
   *
   * O PISO não é imponível, e forçá-lo seria deformar o dado: um beco de 200 m entre dois
   * entroncamentos reais é 200 m de estrada, e juntá-lo a um vizinho exigiria escolher um dos três
   * ou mais ramos do entroncamento — ou seja, apagar nó do grafo. Quantos trechos ficam abaixo do
   * piso está no diagnóstico.
   */
  interface SegmentoBruto {
    vertices: number[];
    extensaoKm: number;
    classe: ClasseSuperficie;
    origem: OrigemSuperficie;
  }
  let brutos: SegmentoBruto[] = [];
  let cortesPorTeto = 0;
  for (const cadeia of cadeias) {
    const vs = cadeia.vertices;
    const cum = new Float64Array(vs.length);
    for (let i = 1; i < vs.length; i++) cum[i] = cum[i - 1]! + metrosEntre(vs[i - 1]!, vs[i]!);
    const total = cum[vs.length - 1]!;
    const teto = EXTENSAO_MAXIMA_KM * 1000;
    const limites = [0];
    /*
     * Reparte guloso com o alvo RECALCULADO a cada corte (`resto / ceil(resto/teto)`): escolher de
     * uma vez os `n-1` alvos equidistantes e cair no vértice mais próximo de cada um pode estourar
     * o teto num pedaço, porque os vértices não caem onde se quer. Recalcular garante os dois:
     * nenhum pedaço acima de 8 km e todos de comprimento parecido.
     */
    for (;;) {
      const inicio = limites[limites.length - 1]!;
      const resto = total - cum[inicio]!;
      if (resto <= teto) break;
      const alvo = cum[inicio]! + resto / Math.ceil(resto / teto);
      let escolhido = inicio + 1;
      for (let i = inicio + 1; i < vs.length - 1; i++) {
        // Nunca passar do teto; dentro dele, o vértice mais próximo do alvo.
        if (cum[i]! - cum[inicio]! > teto) break;
        if (Math.abs(cum[i]! - alvo) <= Math.abs(cum[escolhido]! - alvo)) escolhido = i;
      }
      // Aresta única maior que o teto: não há vértice onde cortar, e inventar um seria mudar a
      // geometria. O trecho sai acima de 8 km, e o diagnóstico conta.
      if (escolhido >= vs.length - 1) break;
      limites.push(escolhido);
      cortesPorTeto++;
    }
    limites.push(vs.length - 1);
    for (let k = 1; k < limites.length; k++) {
      const a = limites[k - 1]!;
      const b = limites[k]!;
      // Arredondado ao milímetro: a soma de haversines carrega 17 dígitos de ruído de ponto
      // flutuante que só engordam o JSON congelado e poluem o diff a cada reconstrução.
      const extensaoKm = Math.round((cum[b]! - cum[a]!) * 1000) / 1_000_000;
      // Só o comprimento ZERO é descartado — e ele não existe, porque vértices coincidentes já
      // colapsaram no passo 1. Descartar o submétrico é que romperia a via (ver 6).
      if (extensaoKm <= 0) continue;
      /*
       * Revestimento do trecho fundido: vence o que cobre MAIS METROS, não o que aparece em mais
       * arestas — o custo de deslocamento e o fator F4 se medem em quilômetros de estrada, não em
       * contagem de ways. No empate vence a PIOR classe: afirmar pavimento que não se pode provar
       * é o erro caro dos dois.
       */
      const metrosPorClasse: Record<ClasseSuperficie, number> = { Pavimentada: 0, Cascalho: 0, Terra: 0 };
      let algumaInferida = false;
      for (let e = a; e < b; e++) {
        metrosPorClasse[cadeia.classe[e]!] += cum[e + 1]! - cum[e]!;
        if (cadeia.origem[e] === "inferida") algumaInferida = true;
      }
      let classe: ClasseSuperficie = "Terra";
      for (const candidata of ["Cascalho", "Pavimentada"] as const) {
        if (metrosPorClasse[candidata] > metrosPorClasse[classe]) classe = candidata;
      }
      /*
       * Procedência do trecho fundido: UMA aresta inferida basta para o trecho inteiro ser
       * `inferida`. A ficha de proveniência afirma ao usuário o que foi medido; um trecho em que
       * parte do revestimento é palpite não é um trecho observado.
       */
      brutos.push({ vertices: vs.slice(a, b + 1), extensaoKm, classe, origem: algumaInferida ? "inferida" : "observada" });
    }
  }

  /*
   * --- 6d. Poda das componentes conexas minúsculas (R-10). Abaixo de 20 nós não é sub-rede: é
   * estilhaço de borda do recorte — o pedaço de uma via que entrou na caixa e saiu de novo. Mantê-lo
   * só infla a contagem de propriedades inalcançáveis com estrada que o recorte não tem inteira.
   */
  const raiz = new Map<number, number>();
  const acharNo = (v: number): number => {
    let r = v;
    while (raiz.get(r) !== undefined && raiz.get(r) !== r) r = raiz.get(r)!;
    raiz.set(v, r);
    return r;
  };
  for (const s of brutos) {
    for (const v of [s.vertices[0]!, s.vertices[s.vertices.length - 1]!]) if (!raiz.has(v)) raiz.set(v, v);
  }
  for (const s of brutos) {
    const a = acharNo(s.vertices[0]!);
    const b = acharNo(s.vertices[s.vertices.length - 1]!);
    if (a !== b) raiz.set(a, b);
  }
  const nosPorComponente = new Map<number, number>();
  for (const v of raiz.keys()) {
    const r = acharNo(v);
    nosPorComponente.set(r, (nosPorComponente.get(r) ?? 0) + 1);
  }
  const antesDaPoda = brutos.length;
  brutos = brutos.filter((s) => (nosPorComponente.get(acharNo(s.vertices[0]!)) ?? 0) >= componenteMinima);
  const componentesPodadas = [...nosPorComponente.values()].filter((n) => n < componenteMinima).length;
  const trechosPodados = antesDaPoda - brutos.length;
  const abaixoDoPiso = brutos.filter((s) => s.extensaoKm < 0.5).length;
  const acimaDoTeto = brutos.filter((s) => s.extensaoKm > EXTENSAO_MAXIMA_KM).length;

  /*
   * Ordem de saída (C-5): chave geométrica do primeiro vértice, depois a do último, depois a
   * sequência inteira. É ordenação por inteiros da grade — nenhuma comparação de ponto flutuante,
   * nenhuma dependência da ordem de iteração dos `Map` acima. O `sort` do V8 é estável, então
   * segmentos geometricamente idênticos (ways duplicados do OSM) mantêm a ordem do arquivo.
   */
  const ultimo = (s: SegmentoBruto) => s.vertices[s.vertices.length - 1]!;
  const comparar = (a: SegmentoBruto, b: SegmentoBruto): number => {
    const pontas = porChave(a.vertices[0]!, b.vertices[0]!) || porChave(ultimo(a), ultimo(b));
    if (pontas !== 0) return pontas;
    // Mesmas pontas: só traçados alternativos entre os dois mesmos nós empatam aqui. Desempata a
    // sequência inteira, e só então o comprimento — o `sort` estável cuida do resto.
    const n = Math.min(a.vertices.length, b.vertices.length);
    for (let i = 1; i < n - 1; i++) {
      const d = porChave(a.vertices[i]!, b.vertices[i]!);
      if (d !== 0) return d;
    }
    return a.vertices.length - b.vertices.length;
  };
  brutos.sort(comparar);

  // --- 7. Numeração. Os nós ganham id pela chave da grade, independente da ordem dos segmentos.
  const usados = new Set<number>();
  for (const s of brutos) {
    usados.add(s.vertices[0]!);
    usados.add(s.vertices[s.vertices.length - 1]!);
  }
  const ordemNos = [...usados].sort((a, b) => kx[a]! - kx[b]! || ky[a]! - ky[b]!);
  const pad = (n: number, largura: number) => String(n).padStart(largura, "0");
  const idDoNo = new Map<number, string>();
  const nos: NoGrafo[] = ordemNos.map((v, i) => {
    const id = `NO-${pad(i + 1, 4)}`;
    idDoNo.set(v, id);
    return { id, coord: coordDe(v) };
  });

  const segmentos: SegmentoViarioBase[] = brutos.map((s, i) => ({
    id: `SEG-${pad(i + 1, 4)}`,
    paths: [s.vertices.map(coordDe)],
    noA: idDoNo.get(s.vertices[0]!)!,
    noB: idDoNo.get(s.vertices[s.vertices.length - 1]!)!,
    municipios: [],
    extensaoKm: s.extensaoKm,
    classeSuperficie: s.classe,
    declividadeMediaPct: 0,
    origemSuperficie: s.origem,
  }));

  return {
    nos,
    segmentos,
    diagnostico: {
      linhasDescartadas,
      arestas: totalArestas,
      travessias: nTravessias,
      soldas: nSoldas,
      fusoesDePonta,
      arcosSubmetricos,
      trechosSubmetricos: brutos.filter((s) => s.extensaoKm < EXTENSAO_MINIMA_KM).length,
      arcos: arcos.length,
      arcosContraidos,
      cortesPorTeto,
      componentesPodadas,
      trechosPodados,
      abaixoDoPiso,
      acimaDoTeto,
    },
  };
}

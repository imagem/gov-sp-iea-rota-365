import type { ClasseSuperficie, NoGrafo, Ponto } from "../../../domain/types";
import type { BaseViaria, OrigemSuperficie, SegmentoViarioBase } from "../nodificar";

/*
 * Codificação do grafo viário congelado.
 *
 * `viaria.json` é o único artefato do projeto grande o bastante para o formato importar: são ~690
 * mil vértices e ~120 mil trechos, e gravar cada trecho com as chaves do domínio por extenso custa
 * ~195 bytes de andaime por trecho — mais de 20 MB só de nomes de campo e de ids repetidos, contra
 * ~18 MB de geometria, que é o dado de verdade. A contração topológica (R-9) não resolve isso: a
 * malha urbana do OSM tem quadra de 100 m e entroncamento de grau 3 ou 4 em quase todo vértice.
 *
 * O que o formato faz, e por que cada coisa é segura:
 *   - `nos` vira uma lista de coordenadas. O id é posicional (`NO-0001` é o índice 0), que é
 *     exatamente como `nodificar` já os numera — nada se perde.
 *   - `noA`/`noB` viram índices inteiros nessa lista, no lugar de repetir a string do id.
 *   - `municipios` e `declividadeMediaPct` NÃO são gravados, e isso é deliberado: eles não são
 *     propriedade da viária, e sim o cruzamento dela com outras duas bases congeladas (os limites
 *     do IBGE e o Copernicus DEM). Quem os preenche é `montarRedeViaria`, em `scenario.ts`, a cada
 *     geração de cenário, a partir das mesmas bases versionadas — o resultado é igualmente
 *     determinístico (C-5) e o artefato não carrega 28 mil listas de nomes de município nem 28 mil
 *     floats que se recalculam em menos de um segundo. Aqui eles saem `[]` e `0` por construção;
 *     ler `carregarViaria()` direto e esperar encontrá-los preenchidos é erro de quem lê.
 *   - `classeSuperficie` e `origemSuperficie` viram um código único de um dígito (tabela abaixo).
 *
 * Nada disso é perda: `decodificarViaria` devolve o `BaseViaria` idêntico ao que entrou, e há teste
 * de ida e volta. O formato é detalhe de armazenamento — quem lê o artefato chama `carregarViaria`.
 */

/** Ordem do código de superfície; o índice é `classe * 2 + (inferida ? 1 : 0)`. */
const CLASSES: readonly ClasseSuperficie[] = ["Pavimentada", "Cascalho", "Terra"];

export interface SegmentoSerializado {
  /** Geometria: a polilinha completa, `[lon, lat]`. */
  g: Ponto[];
  /** Índices em `nos` das duas pontas. */
  a: number;
  b: number;
  /** `extensaoKm`. */
  e: number;
  /** Código de superfície: 0 Pavimentada/obs, 1 Pavimentada/inf, 2 Cascalho/obs, 3 Cascalho/inf, 4 Terra/obs, 5 Terra/inf. */
  s: number;
}

export interface ViariaSerializada {
  nos: Ponto[];
  segmentos: SegmentoSerializado[];
}

const pad = (n: number) => String(n).padStart(4, "0");

/** Id posicional de um nó. Mesma regra de `nodificar`, para o artefato e o código não divergirem. */
export const idDoNo = (indice: number): string => `NO-${pad(indice + 1)}`;
/** Id posicional de um trecho. */
export const idDoSegmento = (indice: number): string => `SEG-${pad(indice + 1)}`;

export function codificarViaria(base: BaseViaria): ViariaSerializada {
  const indicePorId = new Map(base.nos.map((n, i) => [n.id, i]));
  const exigir = (id: string): number => {
    const i = indicePorId.get(id);
    if (i === undefined) {
      throw new Error(`O trecho aponta para o nó ${id}, que não está na lista de nós; o grafo está inconsistente.`);
    }
    return i;
  };
  return {
    nos: base.nos.map((n) => n.coord),
    segmentos: base.segmentos.map((s) => ({
      // `paths` é sempre uma polilinha só aqui: `nodificar` não produz trecho multiparte.
      g: s.paths[0] ?? [],
      a: exigir(s.noA),
      b: exigir(s.noB),
      e: s.extensaoKm,
      s: CLASSES.indexOf(s.classeSuperficie) * 2 + (s.origemSuperficie === "inferida" ? 1 : 0),
    })),
  };
}

export function decodificarViaria(dados: ViariaSerializada): BaseViaria {
  const nos: NoGrafo[] = dados.nos.map((coord, i) => ({ id: idDoNo(i), coord }));
  const segmentos: SegmentoViarioBase[] = dados.segmentos.map((s, i) => {
    const no = (indice: number): string => {
      const alvo = nos[indice];
      if (!alvo) {
        throw new Error(`O trecho ${idDoSegmento(i)} aponta para o nó de índice ${indice}, fora da lista; viaria.json está corrompido.`);
      }
      return alvo.id;
    };
    const classe = CLASSES[s.s >> 1];
    if (!classe) {
      throw new Error(`Código de superfície ${s.s} desconhecido no trecho ${idDoSegmento(i)}; viaria.json veio de outra versão do codec.`);
    }
    return {
      id: idDoSegmento(i),
      paths: [s.g],
      noA: no(s.a),
      noB: no(s.b),
      // Reconstituídos, não lidos: são os vazios que as Tasks 3 e 5 preenchem (ver o topo do arquivo).
      municipios: [],
      extensaoKm: s.e,
      classeSuperficie: classe,
      declividadeMediaPct: 0,
      origemSuperficie: ((s.s & 1) === 1 ? "inferida" : "observada") satisfies OrigemSuperficie,
    };
  });
  return { nos, segmentos };
}

// Store observável própria (D-001: sem Redux). Um objeto de estado, `atualizar` parcial e `assinar`.
//
// O estado é lido por `store.<campo>`; só `atualizar`/`definirCenario`/`reiniciarStore` o escrevem. Objetos
// (`pesos`, `filtros`, `janelaMapa`) são tratados como imutáveis: a memoização de `selectors.ts` compara por
// referência, e `atualizar` preserva a referência antiga quando o conteúdo novo é igual (não invalida o memo à toa).

import { LIMIAR_DIST_ROTA_M_PADRAO, SEED_PADRAO } from "../config/app.config";
import type { LenteId } from "../config/lentes";
import type { AtributoDasUpas } from "../config/theme";
import { contextoDe, type ContextoNormalizacao } from "../domain/scoring";
import type { Cadeia, ClassePrioridade, ClasseSuperficie, SegmentoRota } from "../domain/types";
import { IDS_FATORES, PERFIS, type PesoSet } from "../domain/weights";
import type { IntencaoAplicada } from "./despacho";
import { ID_INICIAL, type FiltroDaMatriz } from "./consultaRelacoes";

/** Filtros da lista e do mapa (FR-041, FR-045). Combinam por E; dentro de cada lista, por OU. Ausente = sem restrição. */
export interface Filtros {
  municipios?: string[];
  classes?: ClassePrioridade[];
  superficies?: ClasseSuperficie[];
  termo?: string;
}

/** Janela do mapa em graus geográficos: [xmin, ymin, xmax, ymax]. */
export type Janela = readonly [number, number, number, number];

export type Tema = "sistema" | "claro" | "escuro";

/**
 * As páginas da faixa de trabalho (§6.1). A trilha troca a página à mão; a lente a escolhe junto com
 * os controles. `null` é "nenhuma aberta" — a faixa (Task 4) é quem decide o padrão da tela.
 *
 * `panorama` (V-006) e `rota` (W-008) entraram na Fase 3 e são ADITIVAS: nenhuma página existente mudou de id, de ordem ou de
 * conteúdo, e nenhuma lente aponta para ela. Ela vai no FIM da lista de propósito — a ordem desta lista
 * não governa a trilha (quem governa é `registroPaginas`, em shell.ts), mas acrescentar no meio mudaria
 * o índice das outras sem necessidade nenhuma.
 */
export const PAGINAS = ["ranking", "pesos", "plano", "cadeias", "acesso", "clusters", "aptidao", "panorama", "rota", "obras", "interdicao", "relacoes"] as const;
export type PaginaId = (typeof PAGINAS)[number];

/**
 * Camadas que o usuário liga e desliga. É a MESMA lista de `ORDEM_Z` (src/map/layers/index.ts) — ali o
 * significado é ordem de empilhamento, aqui é visibilidade —, e `tests/state/lente.test.ts` trava as duas
 * uma contra a outra. A visibilidade mora na store porque o contrato da lente exige restaurar "as camadas
 * que a pessoa tinha ligado à mão antes de entrar", e a `layer.visible` do SDK não sobrevive a isso.
 *
 * Desde a Task 6 este campo COMANDA o mapa: `src/map/chrome.ts` assina a store e iguala `layer.visible` ao
 * que está aqui, e o botão de camada escreve aqui em vez de escrever no SDK.
 */
export const CAMADAS_ALTERNAVEIS = ["altimetria", "municipios", "rotas", "lupa", "upas", "sedes"] as const;
export type CamadaAlternavel = (typeof CAMADAS_ALTERNAVEIS)[number];
export type VisibilidadeDeCamadas = Readonly<Record<CamadaAlternavel, boolean>>;

/** O estado de partida do mapa: a altimetria nasce desligada (`altimetriaLayer.ts`), o resto ligado. */
export const CAMADAS_VISIVEIS_PADRAO: VisibilidadeDeCamadas = Object.freeze({
  altimetria: false,
  municipios: true,
  rotas: true,
  lupa: true,
  upas: true,
  sedes: true,
});

export interface Estado {
  seed: number;
  pesos: PesoSet;
  filtros: Filtros;
  selecionado: string | null;
  cadeia: Cadeia | null;
  limiarDistM: number;
  municipioFoco: string | null;
  tempoLimiteMin: number;
  tema: Tema;
  /** Plano de perenização (FR-038): ids dos segmentos escolhidos, na ordem de inclusão. */
  plano: readonly string[];
  /** Segmentos do cenário carregado (vazio até o cenário resolver). */
  segmentos: readonly SegmentoRota[];
  /** Parâmetros de normalização do cenário; `null` até haver segmentos. */
  contexto: ContextoNormalizacao | null;
  /** "Seguir mapa" (FR-045): com ele ligado, só entram na lista os segmentos que tocam `janelaMapa`. */
  seguirMapa: boolean;
  janelaMapa: Janela | null;
  /** Página aberta na faixa de trabalho. */
  pagina: PaginaId | null;
  /**
   * A ficha de Proveniência está aberta no painel lateral (Task 7)? Mutuamente exclusiva com `pagina`: abrir
   * uma fecha a outra (quem garante isso é `shell.ts`, não a store). Não é um "controle de pergunta" — fica
   * de fora de `CAMPOS_DO_INSTANTANEO`, a lente não a guarda nem a restaura.
   */
  provenienciaAberta: boolean;
  /**
   * Visibilidade das camadas do mapa: a FONTE DE VERDADE, escrita pelo botão de camada e por uma lente, e
   * guardada no instantâneo. `chrome.ts` (`vincularVisibilidadeDeCamadas`) assina a store e iguala
   * `layer.visible` a este campo — inclusive para as camadas que chegam depois (`montarCamadas`). Ela mora
   * aqui, e não no SDK, porque o contrato da lente exige restaurar "as camadas que a pessoa tinha ligado à
   * mão antes de entrar", e `layer.visible` não sobrevive a isso.
   */
  camadasVisiveis: VisibilidadeDeCamadas;
  /**
   * A lente acesa, ou `null`. Escrita SÓ por `aplicarDespacho`: mexer num controle com a lente ativa a
   * apaga (§6.2), porque a tela deixou de mostrar aquela pergunta.
   */
  lenteAtiva: LenteId | null;
  /** O último despacho aplicado, para a página responder à pergunta que foi feita. Mesma regra de escrita. */
  intencaoAtiva: IntencaoAplicada | null;
  /**
   * O caminho da consulta na página Relações (D-061): ids de nó, da Regional ao nó em foco. Fora de
   * `CAMPOS_DO_INSTANTANEO`: é navegação de uma página só, não controle de pergunta que uma lente restaure.
   */
  consultaRelacoes: readonly string[];
  /** A célula da matriz porte × tempo que filtra a vizinhança, ou `null`. Mesma regra do campo acima. */
  filtroRelacoes: FiltroDaMatriz | null;
  /** Por qual atributo os limites das propriedades são coloridos. Preferência de leitura: fora do instantâneo da lente. */
  upasColorirPor: AtributoDasUpas;
}

/**
 * O que a lente guarda ao entrar e devolve ao sair. É deliberadamente MENOS que `Estado`:
 *
 * - `pesos` está FORA. Uma lente nunca escreve a calibração nem o que está em `localStorage`; se ela se
 *   beneficia de um perfil, ela o oferece (`Lente.perfilSugerido`). Restaurar pesos aqui seria admitir
 *   que alguém os alterou.
 * - `plano` está FORA pelo mesmo motivo: é trabalho do usuário, não posição de controle.
 * - `seed`, `tema`, `segmentos`, `contexto` e `janelaMapa` estão fora porque não são controles de pergunta.
 */
export const CAMPOS_DO_INSTANTANEO = [
  "filtros",
  "selecionado",
  "cadeia",
  "limiarDistM",
  "municipioFoco",
  "tempoLimiteMin",
  "seguirMapa",
  "pagina",
  "camadasVisiveis",
] as const satisfies readonly (keyof Estado)[];

export type InstantaneoDeControles = Pick<Estado, (typeof CAMPOS_DO_INSTANTANEO)[number]>;

export const CHAVE_PESOS = "iea.pesos";
export const LIMITE_PESO = 10;
export const TEMPO_LIMITE_PADRAO_MIN = 60;

const copiaDosPesos = (p: PesoSet): PesoSet => ({ F1: p.F1, F2: p.F2, F3: p.F3, F4: p.F4, F5: p.F5, F6: p.F6 });

/** Verdadeiro se `x` é um `PesoSet` completo, com os seis pesos finitos em [0,10] e ao menos um positivo. */
function ehPesoSetValido(x: unknown): x is PesoSet {
  if (typeof x !== "object" || x === null || Array.isArray(x)) return false;
  const o = x as Record<string, unknown>;
  let algumPositivo = false;
  for (const id of IDS_FATORES) {
    const v = o[id];
    if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > LIMITE_PESO) return false;
    if (v > 0) algumPositivo = true;
  }
  // Todos zerados não pontua nada: a interface impede, então um payload assim é lixo.
  return algumPositivo;
}

/**
 * Lê a calibração salva (FR-027). Nunca lança: armazenamento bloqueado (modo privado, política do navegador),
 * JSON corrompido, chaves faltando ou fora de 0–10 devolvem o perfil Equilibrado. Devolve sempre uma cópia.
 */
export function carregarPesos(): PesoSet {
  try {
    const bruto = window.localStorage.getItem(CHAVE_PESOS);
    if (bruto !== null) {
      const lido: unknown = JSON.parse(bruto);
      if (ehPesoSetValido(lido)) return copiaDosPesos(lido);
    }
  } catch {
    // cai no padrão
  }
  return copiaDosPesos(PERFIS.Equilibrado);
}

/** Grava a calibração. Nunca lança; devolve se conseguiu (cota estourada e armazenamento bloqueado dão `false`). */
export function salvarPesos(pesos: PesoSet = store.pesos): boolean {
  try {
    window.localStorage.setItem(CHAVE_PESOS, JSON.stringify(copiaDosPesos(pesos)));
    return true;
  } catch {
    return false;
  }
}

const estadoInicial = (): Estado => ({
  seed: SEED_PADRAO,
  pesos: carregarPesos(),
  filtros: {},
  selecionado: null,
  cadeia: null,
  limiarDistM: LIMIAR_DIST_ROTA_M_PADRAO,
  municipioFoco: null,
  tempoLimiteMin: TEMPO_LIMITE_PADRAO_MIN,
  tema: "escuro", // R-12: a demonstração é escura por padrão, em qualquer SO (C-11); "sistema" só se alguém o pedir
  plano: [],
  segmentos: [],
  contexto: null,
  seguirMapa: false,
  janelaMapa: null,
  pagina: null,
  provenienciaAberta: false,
  camadasVisiveis: { ...CAMADAS_VISIVEIS_PADRAO },
  lenteAtiva: null,
  intencaoAtiva: null,
  consultaRelacoes: [ID_INICIAL],
  filtroRelacoes: null,
  upasColorirPor: "classe",
});

const estado: Estado = estadoInicial();
/** Visão somente leitura do estado; a escrita passa por `atualizar`. */
export const store: Readonly<Estado> = estado;

type Assinante = (e: Estado) => void;
const assinantes = new Set<Assinante>();

/** Registra `fn` para toda mudança de estado. Devolve a função que cancela. */
export function assinar(fn: Assinante): () => void {
  assinantes.add(fn);
  return () => {
    assinantes.delete(fn);
  };
}

function notificar(): void {
  for (const fn of [...assinantes]) {
    try {
      fn(estado);
    } catch (e) {
      // Um painel com defeito não pode deixar o mapa ou a lista sem a atualização.
      console.error("[IEA] assinante da store lançou", e);
    }
  }
}

const listaIgual = (a: readonly unknown[] | undefined, b: readonly unknown[] | undefined): boolean =>
  a === b || (a !== undefined && b !== undefined && a.length === b.length && a.every((x, i) => x === b[i]));

const pesosIguais = (a: PesoSet, b: PesoSet): boolean => IDS_FATORES.every((id) => a[id] === b[id]);

const filtrosIguais = (a: Filtros, b: Filtros): boolean =>
  listaIgual(a.municipios, b.municipios) &&
  listaIgual(a.classes, b.classes) &&
  listaIgual(a.superficies, b.superficies) &&
  (a.termo ?? "") === (b.termo ?? "");

const janelasIguais = (a: Janela | null, b: Janela | null): boolean => a === b || (a !== null && b !== null && listaIgual(a, b));

const camadasIguais = (a: VisibilidadeDeCamadas, b: VisibilidadeDeCamadas): boolean =>
  CAMADAS_ALTERNAVEIS.every((c) => a[c] === b[c]);

/** Um filtro sem restrição alguma normaliza para `{}`: `{ termo: "" }` e `{}` são o mesmo filtro. */
function normalizarFiltros(f: Filtros): Filtros {
  const r: Filtros = {};
  if (f.municipios !== undefined && f.municipios.length > 0) r.municipios = [...f.municipios];
  if (f.classes !== undefined && f.classes.length > 0) r.classes = [...f.classes];
  if (f.superficies !== undefined && f.superficies.length > 0) r.superficies = [...f.superficies];
  const termo = f.termo?.trim();
  if (termo !== undefined && termo !== "") r.termo = termo;
  return r;
}

/** Escreve os campos de `parcial` sem notificar. Devolve se algo mudou de fato. */
function escreverCampos(parcial: Partial<Estado>): boolean {
  let mudou = false;
  let pesosMudaram = false;
  const escrever = <K extends keyof Estado>(k: K, v: Estado[K]): void => {
    if (estado[k] !== v) {
      estado[k] = v;
      mudou = true;
    }
  };
  for (const chave of Object.keys(parcial) as (keyof Estado)[]) {
    const valor = parcial[chave];
    if (valor === undefined) continue;
    switch (chave) {
      case "pesos": {
        const novo = valor as PesoSet;
        // O domínio não confia no chamador: NaN, fora de 0–10 ou todos zerados não entram (a interface não é o único guardião).
        if (!ehPesoSetValido(novo)) {
          console.warn("[IEA] pesos inválidos ignorados", novo);
          break;
        }
        if (!pesosIguais(estado.pesos, novo)) {
          estado.pesos = copiaDosPesos(novo);
          mudou = pesosMudaram = true;
        }
        break;
      }
      case "filtros": {
        const novo = normalizarFiltros(valor as Filtros);
        if (!filtrosIguais(estado.filtros, novo)) {
          estado.filtros = novo;
          mudou = true;
        }
        break;
      }
      case "janelaMapa": {
        const novo = valor as Janela | null;
        if (!janelasIguais(estado.janelaMapa, novo)) {
          estado.janelaMapa = novo === null ? null : [novo[0], novo[1], novo[2], novo[3]];
          mudou = true;
        }
        break;
      }
      case "consultaRelacoes": {
        const novo = valor as readonly string[];
        if (!listaIgual(estado.consultaRelacoes, novo)) {
          estado.consultaRelacoes = [...novo];
          mudou = true;
        }
        break;
      }
      case "filtroRelacoes": {
        const novo = valor as FiltroDaMatriz | null;
        const atual = estado.filtroRelacoes;
        if (novo === null ? atual !== null : atual === null || atual.porte !== novo.porte || atual.faixa !== novo.faixa) {
          estado.filtroRelacoes = novo === null ? null : { porte: novo.porte, faixa: novo.faixa };
          mudou = true;
        }
        break;
      }
      case "plano": {
        const novo = valor as readonly string[];
        if (!listaIgual(estado.plano, novo)) {
          estado.plano = [...novo];
          mudou = true;
        }
        break;
      }
      case "camadasVisiveis": {
        const novo = valor as VisibilidadeDeCamadas;
        if (!camadasIguais(estado.camadasVisiveis, novo)) {
          estado.camadasVisiveis = Object.freeze({ ...novo });
          mudou = true;
        }
        break;
      }
      case "segmentos":
      case "contexto":
        // O cenário entra por `definirCenario`, que recalcula o contexto junto: aceitá-los por fora dessincronizaria os dois.
        break;
      case "lenteAtiva":
      case "intencaoAtiva":
        // Mesma razão, do outro lado: a lente acesa é CONSEQUÊNCIA de um despacho, nunca um campo que se
        // escreve solto. Quem a acende é `aplicarDespacho`; quem a apaga é mexer em qualquer controle.
        break;
      default:
        escrever(chave, valor as never);
    }
  }
  // Invariante (I1, revisão final da branch): só um de {uma página, a Proveniência} fica visível por vez
  // (ver `sincronizarPainel`, em shell.ts, que dá prioridade à Proveniência quando os dois vêm setados). Um
  // despacho de lente escreve `pagina` sem saber se a Proveniência está aberta — `aplicarDespacho` passa por
  // aqui tanto quanto `atualizar` — então o guardião mora aqui, UMA vez, depois que `estado` já reflete todas
  // as chaves de `parcial`: não dentro do `switch`, porque aí o resultado dependeria da ordem de
  // `Object.keys(parcial)` quando o chamador escreve as duas chaves no mesmo `parcial`.
  if (estado.pagina !== null && estado.provenienciaAberta) {
    estado.provenienciaAberta = false;
    mudou = true;
  }
  if (pesosMudaram) salvarPesos(estado.pesos);
  return mudou;
}

/**
 * Aplica uma mudança parcial e notifica os assinantes UMA vez, se algo mudou de fato. Pesos e filtros de
 * conteúdo igual mantêm a referência anterior (o memo dos seletores não é invalidado). Pesos mudados são
 * persistidos (FR-027), sem lançar.
 *
 * E, se havia lente acesa, ela APAGA (§6.2): mexer num controle diz que a tela deixou de mostrar aquela
 * pergunta. O valor mexido PERMANECE — a lente é um ponto de partida, não um modo que prende.
 */
export function atualizar(parcial: Partial<Estado>): void {
  if (!escreverCampos(parcial)) return;
  if (estado.lenteAtiva !== null || estado.intencaoAtiva !== null) {
    estado.lenteAtiva = null;
    estado.intencaoAtiva = null;
  }
  notificar();
}

/**
 * Escrita em nome do despachante (`state/despacho.ts`): posiciona os controles E acende (ou apaga) a
 * lente numa notificação só, sem disparar a invalidação de `atualizar` — senão a lente se apagaria no
 * mesmo gesto que a acendeu.
 *
 * Existe só para o despachante. Nenhum controle da interface chama isto; todos chamam `atualizar`.
 */
export function aplicarDespacho(parcial: Partial<Estado>, lente: LenteId | null, intencao: IntencaoAplicada | null): void {
  const mudouCampo = escreverCampos(parcial);
  const mudouLente = estado.lenteAtiva !== lente || estado.intencaoAtiva !== intencao;
  estado.lenteAtiva = lente;
  estado.intencaoAtiva = intencao;
  if (mudouCampo || mudouLente) notificar();
}

/**
 * O estado dos controles que a lente guarda ao entrar e devolve ao sair (ver `CAMPOS_DO_INSTANTANEO`).
 * Objetos saem copiados: o instantâneo não pode mudar por baixo de quem o guardou.
 */
export function instantaneo(): InstantaneoDeControles {
  return {
    filtros: { ...estado.filtros },
    selecionado: estado.selecionado,
    cadeia: estado.cadeia,
    limiarDistM: estado.limiarDistM,
    municipioFoco: estado.municipioFoco,
    tempoLimiteMin: estado.tempoLimiteMin,
    seguirMapa: estado.seguirMapa,
    pagina: estado.pagina,
    camadasVisiveis: { ...estado.camadasVisiveis },
  };
}

/** Entrega os segmentos do cenário e recalcula o contexto de normalização (uma vez por cenário). */
export function definirCenario(segmentos: readonly SegmentoRota[]): void {
  estado.segmentos = segmentos;
  estado.contexto = segmentos.length > 0 ? contextoDe(segmentos) : null;
  notificar();
}

/** Volta ao estado de partida, relendo a calibração salva. Os assinantes são mantidos. */
export function reiniciarStore(): void {
  Object.assign(estado, estadoInicial());
}

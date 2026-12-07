// Despachante ÚNICO de intenção (§6.2 e "Lentes e assistente" da spec de design).
//
// POR QUE EXISTE UM SÓ. `aplicarIntencao` tem dois clientes: a barra de lentes (Task 5) e o assistente
// (Task 19). Se cada ponta escrevesse na store do seu jeito, a Task 19 reimplementaria a Task 3 e as duas
// divergiriam no primeiro ajuste. O que as duas compartilham é exatamente a TABELA DE DESPACHO —
// `{página, controles da store, visibilidade de camadas}` — e nada mais: o interpretador de texto livre
// (Task 18) não encolhe por causa disto, porque a lente nasce sem texto.
//
// O QUE UMA INTENÇÃO *NÃO* FAZ. Não filtra por mecanismo próprio. Ela posiciona os controles que já
// existem — `filtros`, `cadeia`, `municipioFoco`, `tempoLimiteMin`, `pagina`, `camadasVisiveis` — e é a
// combinação deles que recorta o mapa. Um segundo mecanismo de filtragem, paralelo ao da aplicação, seria
// capacidade analítica nova, que o redesenho declara como não-objetivo.
//
// PESOS FICAM FORA. Nenhuma entrada desta tabela escreve `pesos`, e portanto nada aqui toca
// `localStorage`. Uma lente que se beneficie de um perfil o OFERECE (`Lente.perfilSugerido`), e quem
// aceita é o usuário, na Calibração. Sobrescrever a calibração em silêncio destruiria trabalho dele.
//
// A CORRESPONDÊNCIA COM AS LENTES É PARCIAL, e de propósito: das seis intenções de FR-093, três têm
// lente equivalente e três (`top-rotas-por-municipio`, `rotas-por-cadeia`, `upas-por-cultura-e-altitude`)
// são paramétricas demais para virar botão; das oito lentes, quatro não têm intenção de assistente e
// ganham entrada própria aqui. `upas-fora-de-tempo` é a única entrada servida por DUAS lentes, que
// diferem só no parâmetro `somenteSemCaminho`. É daí que sai a regra da §"Lentes e assistente": quando o
// despacho corresponde a uma lente, ela acende; quando é paramétrico e não corresponde, NENHUMA acende —
// a barra mostra o estado real, que é "nenhuma pré-configuração ativa".

import { LENTES } from "../config/lentes";
import type { LenteId } from "../config/lentes";
import type { Cadeia } from "../domain/types";
import {
  aplicarDespacho,
  instantaneo,
  store,
  type Estado,
  type InstantaneoDeControles,
  type PaginaId,
  type VisibilidadeDeCamadas,
} from "./store";

/**
 * O vocabulário de despacho. As seis primeiras são as intenções de FR-093 (o assistente as produz a
 * partir de texto); as quatro últimas existem só porque uma lente precisa delas.
 */
export type IntencaoId =
  | "top-rotas-por-municipio"
  | "rotas-por-cadeia"
  | "upas-fora-de-tempo"
  | "clusters-de-porte"
  | "upas-por-cultura-e-altitude"
  | "upas-nao-atendidas-por-cadeia"
  | "corredores-criticos"
  | "trechos-sem-rota-alternativa"
  | "upas-em-risco-de-erosao"
  | "plano-atual";

/** Parâmetros de uma intenção. Todos opcionais: ausente significa "não mexe nesse controle". */
export interface ParamsDeIntencao {
  municipio?: string | null;
  cadeia?: Cadeia | null;
  tempoLimiteMin?: number;
  /** Distingue a lente "Sem caminho até a sede" da "Fora do limiar": as duas usam `upas-fora-de-tempo`. */
  somenteSemCaminho?: boolean;
  altMinM?: number;
  altMaxM?: number;
}

/**
 * Os nomes dos parâmetros, em tempo de execução. Existe porque o tipo some na compilação e o contrato
 * precisa de uma lista que o teste possa percorrer: "todo parâmetro declarado é consumido por alguma
 * entrada" só é verificável com ela. Um nome a mais aqui é erro de compilação (`satisfies`); um nome a
 * menos é erro de compilação em `FaltaEmCamposDeParams`, logo abaixo.
 */
export const CAMPOS_DE_PARAMS = [
  "municipio",
  "cadeia",
  "tempoLimiteMin",
  "somenteSemCaminho",
  "altMinM",
  "altMaxM",
] as const satisfies readonly (keyof ParamsDeIntencao)[];

export type CampoDeParam = (typeof CAMPOS_DE_PARAMS)[number];

/**
 * Falha a compilação se algum campo de `ParamsDeIntencao` ficar de fora de `CAMPOS_DE_PARAMS`.
 *
 * A instrução está na RESTRIÇÃO, e não no nome do parâmetro de tipo, porque o TS2344 imprime
 * `Type 'X' does not satisfy the constraint 'Y'` — ou seja, ele mostra Y e não o nome. Com `extends
 * never` a mensagem era "does not satisfy the constraint 'never'", que diz o que houve e não o que
 * fazer; com a frase abaixo ela sai assim, e aí dispensa quem a leia de vir ler isto aqui:
 *
 *     Type '"tipoDeSolo"' does not satisfy the constraint
 *     'acrescente este nome a CAMPOS_DE_PARAMS, em src/state/despacho.ts'.
 *
 * `never` é atribuível a qualquer coisa, então a lista completa passa; qualquer campo esquecido vira o
 * literal com o seu próprio nome e reprova.
 */
type FaltaEmCamposDeParams<T extends "acrescente este nome a CAMPOS_DE_PARAMS, em src/state/despacho.ts"> = T;
export type _ListaDeParamsCompleta = FaltaEmCamposDeParams<Exclude<keyof ParamsDeIntencao, CampoDeParam>>;

/** O que foi despachado por último. Fica na store para a página responder à pergunta que foi feita. */
export interface IntencaoAplicada {
  id: IntencaoId;
  params: ParamsDeIntencao;
}

/** Uma linha da tabela: a página que abre, os controles que posiciona e as camadas que liga ou desliga. */
interface EntradaDeDespacho {
  pagina: PaginaId;
  /**
   * Os parâmetros que ESTA entrada entende. Um parâmetro fora desta lista faz `aplicarIntencao` lançar,
   * em vez de ser engolido em silêncio — ver a nota sobre rejeição em `aplicarIntencao`, e
   * `paramsNaoConsumidos` para perguntar antes.
   *
   * Entender não é necessariamente virar controle da store: alguns parâmetros não têm controle
   * correspondente (a altitude vive dentro do painel de Aptidão, e a distinção "só sem caminho" dentro
   * do de Cobertura) e viajam em `store.intencaoAtiva.params`. Em qual dos dois caminhos cada um anda
   * está dito na entrada.
   *
   * **PENDÊNCIA DECLARADA (D-023): `consome` garante TRAVESSIA, não leitura.** Hoje ninguém lê
   * `store.intencaoAtiva`: `grep -rn intencaoAtiva src/` só acha `store.ts` e este arquivo, e
   * `AptidaoPanel.ts` existe e não o consulta. A corrente é "declarado consumido → atravessa o despacho
   * → a página lê", e o ÚLTIMO ELO AINDA NÃO EXISTE. Quem o fecha são a Task 14 (Cobertura lendo
   * `somenteSemCaminho`) e a Task 19 (Aptidão lendo a faixa de altitude). Até lá, o parâmetro chega
   * íntegro à store e para ali.
   */
  consome: readonly CampoDeParam[];
  /** Controles da store. NUNCA inclui `pesos` nem `plano`: são trabalho do usuário. */
  controles: (params: ParamsDeIntencao) => Partial<Estado>;
  /** Só as camadas que a pergunta determina; as demais ficam como o usuário as deixou. */
  camadas: Partial<VisibilidadeDeCamadas>;
}

/*
 * As duas constantes abaixo escrevem em `store.camadasVisiveis`, e desde a Task 6 isso MOVE A CAMADA NA TELA:
 * `src/map/chrome.ts` assina a store e iguala `layer.visible` a ela. É aqui que se cumpre a parte "esconder o
 * restante de camadas" do pedido do parceiro — para TRECHOS a escolha dele foi esmaecer (`featureEffect`,
 * FR-045), para CAMADAS é desligar mesmo.
 */
/** Pergunta sobre TRECHOS: §6.3 — "com as lentes, a camada [de propriedades] só aparece quando a pergunta é sobre propriedades". */
const MAPA_DE_TRECHOS: Partial<VisibilidadeDeCamadas> = { rotas: true, upas: false };
/** Pergunta sobre PROPRIEDADES: a camada entra. `rotas` fica como está, porque as sobreposições desenham sobre ela. */
const MAPA_DE_UPAS: Partial<VisibilidadeDeCamadas> = { upas: true };

/** Limpa o recorte de trechos: uma lente de trecho parte da malha inteira, não do filtro que estava lá. */
const SEM_RECORTE: Partial<Estado> = { filtros: {}, selecionado: null };

export const TABELA_DE_DESPACHO: Readonly<Record<IntencaoId, EntradaDeDespacho>> = {
  // --- as seis de FR-093 ---
  "top-rotas-por-municipio": {
    pagina: "ranking",
    consome: ["municipio"], // vira controle: `filtros.municipios` e `municipioFoco`
    controles: (p) => ({
      filtros: p.municipio != null ? { municipios: [p.municipio] } : {},
      municipioFoco: p.municipio ?? null,
      selecionado: null,
    }),
    camadas: MAPA_DE_TRECHOS,
  },
  "rotas-por-cadeia": {
    pagina: "ranking",
    consome: ["cadeia"], // vira controle: `cadeia`
    controles: (p) => ({ ...SEM_RECORTE, cadeia: p.cadeia ?? null }),
    camadas: MAPA_DE_TRECHOS,
  },
  "upas-fora-de-tempo": {
    pagina: "acesso",
    // `municipio` e `tempoLimiteMin` viram controle; `somenteSemCaminho` não tem controle correspondente
    // (o modo do painel de Cobertura é local a ele) e viaja em `intencaoAtiva.params`. É o ÚNICO parâmetro
    // que separa a lente "Sem caminho até a sede" da "Fora do limiar" — `tests/state/lente.test.ts` o trava.
    consome: ["municipio", "tempoLimiteMin", "somenteSemCaminho"],
    // Chave ausente = controle não mexido. A lente "Fora do limiar" usa o `tempoLimiteMin` CORRENTE e
    // preserva o município em foco (§6.2, escopo das contagens); o assistente é que costuma trazer os dois.
    controles: (p) => ({
      ...(p.municipio !== undefined ? { municipioFoco: p.municipio } : {}),
      ...(p.tempoLimiteMin !== undefined ? { tempoLimiteMin: p.tempoLimiteMin } : {}),
    }),
    camadas: MAPA_DE_UPAS,
  },
  "clusters-de-porte": { pagina: "clusters", consome: [], controles: () => ({}), camadas: MAPA_DE_UPAS },
  "upas-por-cultura-e-altitude": {
    pagina: "aptidao",
    // `cadeia` vira controle; a faixa de altitude não tem controle na store (vive no painel de Aptidão) e
    // viaja em `intencaoAtiva.params`. Declará-la aqui é o que impede que o assistente a mande e ela suma.
    consome: ["cadeia", "altMinM", "altMaxM"],
    controles: (p) => ({ cadeia: p.cadeia ?? null }),
    camadas: MAPA_DE_UPAS,
  },
  "upas-nao-atendidas-por-cadeia": {
    pagina: "cadeias",
    consome: ["cadeia"], // vira controle: `cadeia`
    controles: (p) => ({ cadeia: p.cadeia ?? null }),
    camadas: MAPA_DE_UPAS,
  },
  // --- as quatro que só a lente usa ---
  "corredores-criticos": {
    pagina: "ranking",
    consome: [],
    controles: () => ({ filtros: { classes: ["Crítica"] }, selecionado: null }),
    camadas: MAPA_DE_TRECHOS,
  },
  "trechos-sem-rota-alternativa": { pagina: "ranking", consome: [], controles: () => SEM_RECORTE, camadas: MAPA_DE_TRECHOS },
  "upas-em-risco-de-erosao": { pagina: "aptidao", consome: [], controles: () => ({ cadeia: null }), camadas: MAPA_DE_UPAS },
  "plano-atual": { pagina: "plano", consome: [], controles: () => SEM_RECORTE, camadas: MAPA_DE_TRECHOS },
};

/** Forma canônica dos parâmetros: só as chaves definidas, em ordem fixa. Para comparar sem depender da ordem. */
function canonico(p: ParamsDeIntencao): string {
  const entradas = Object.entries(p)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return JSON.stringify(entradas);
}

/**
 * A lente que corresponde EXATAMENTE a este despacho, ou `null`. `null` não é defeito: é o caso
 * paramétrico do assistente ("Tanabi, 30 min"), em que nenhuma pré-configuração está ativa.
 */
export function lenteQueCorresponde(intencao: IntencaoId, params: ParamsDeIntencao): LenteId | null {
  const alvo = canonico(params);
  return LENTES.find((l) => l.intencao === intencao && canonico(l.params) === alvo)?.id ?? null;
}

/**
 * Os parâmetros que `intencao` NÃO consome — vazio quando o despacho é aceitável.
 *
 * Existe para que dê para **perguntar antes**. `aplicarIntencao` lança diante de um parâmetro que
 * ninguém vai ler, e essa exceção é a rede de segurança, não o fluxo normal: quem interpreta o texto
 * (Task 18) é que tem de descobrir, ANTES de despachar, que o pedido não cabe no vocabulário, e
 * responder "não compreendi, tente assim" com exemplos — que é o comportamento que FR-093 já exige dela.
 *
 * O caso que obriga a isto é banal, e não é erro de programação nenhum: **"rotas de café em Tanabi"**. O
 * interpretador extrai `cadeia` e `municipio` corretamente, e aí `rotas-por-cadeia` consome só `cadeia`,
 * `top-rotas-por-municipio` consome só `municipio`, e **nenhuma entrada consome os dois juntos**. É um
 * pedido que o vocabulário não expressa. Sem esta função, a Task 18 teria de alcançar
 * `TABELA_DE_DESPACHO[x].consome` na mão para saber disso, o que ninguém que leia `aplicarIntencao`
 * descobriria.
 */
export function paramsNaoConsumidos(intencao: IntencaoId, params: ParamsDeIntencao): readonly CampoDeParam[] {
  const { consome } = TABELA_DE_DESPACHO[intencao];
  return (Object.keys(params) as CampoDeParam[]).filter((k) => params[k] !== undefined && !consome.includes(k));
}

/**
 * O estado dos controles de antes do despacho que acendeu a lente corrente. `null` quando nenhuma lente
 * está acesa — despacho paramétrico não tem o que restaurar, e o usuário continua no estado que escolheu.
 */
let anterior: InstantaneoDeControles | null = null;

/** Só para o teste: o instantâneo guardado (ou `null`). Não faz parte do contrato de interface. */
export const instantaneoGuardado = (): InstantaneoDeControles | null => anterior;

/**
 * Ponto ÚNICO de aplicação de uma intenção, pela lente e pelo assistente.
 *
 * Sequência, e cada passo tem motivo:
 *  1. se há lente acesa, RESTAURA o estado anterior antes de qualquer coisa — sem isso, ativar uma lente
 *     sobre outra empilharia, e sair devolveria a segunda em vez do que o usuário tinha;
 *  2. tira o instantâneo do estado do usuário, se este despacho vai acender uma lente;
 *  3. aplica página, controles e camadas numa notificação só.
 */
export function aplicarIntencao(intencao: IntencaoId, params: ParamsDeIntencao = {}): void {
  const entrada = TABELA_DE_DESPACHO[intencao];
  /*
   * REJEIÇÃO, e por que lançar em vez de ignorar. Um parâmetro que a entrada não consome sumiria em
   * silêncio: `aplicarIntencao("corredores-criticos", { municipio: "Tanabi" })` produziria exatamente o
   * estado da lente, com o município engolido — e, como `lenteQueCorresponde` compara o PEDIDO, a barra
   * ainda ficaria apagada afirmando "nenhuma pré-configuração ativa" sobre uma tela que mostra uma.
   *
   * A alternativa considerada era fazer a correspondência comparar o ESTADO APLICADO em vez do pedido.
   * Foi descartada: ela acenderia a lente nesse caso e, com isso, ESCONDERIA o defeito — o município
   * continuaria ignorado, só que agora com a barra concordando.
   *
   * DE QUEM É O TRABALHO. **Validar é de quem monta o pedido; lançar aqui é a rede contra a falha dessa
   * validação.** A Task 18 chama `paramsNaoConsumidos` antes de despachar e, se vier não-vazio, responde
   * "não compreendi" com exemplos, em vez de despachar — porque o pedido pode ser perfeitamente razoável
   * e simplesmente não caber no vocabulário ("rotas de café em Tanabi": nenhuma entrada consome `cadeia`
   * e `municipio` juntos). Chegar até aqui com um parâmetro não consumido já é defeito; a exceção existe
   * para que esse defeito apareça, e não para ser o caminho por onde a interface descobre o limite.
   */
  const ignorados = paramsNaoConsumidos(intencao, params);
  if (ignorados.length > 0) {
    throw new Error(
      `A intenção ${intencao} não consome ${ignorados.join(", ")}: o parâmetro seria ignorado em silêncio. ` +
        `Quem monta o pedido deve consultar paramsNaoConsumidos antes de despachar.`,
    );
  }
  if (store.lenteAtiva !== null) restaurarEstadoAnterior();
  const lente = lenteQueCorresponde(intencao, params);
  anterior = lente === null ? null : instantaneo();
  const parcial: Partial<Estado> = {
    ...entrada.controles(params),
    pagina: entrada.pagina,
    camadasVisiveis: { ...store.camadasVisiveis, ...entrada.camadas },
  };
  aplicarDespacho(parcial, lente, { id: intencao, params: { ...params } });
}

/** Devolve os controles ao estado de antes da lente e apaga a lente. Sem lente acesa, não faz nada. */
export function restaurarEstadoAnterior(): void {
  if (store.lenteAtiva === null || anterior === null) return;
  const alvo = anterior;
  anterior = null;
  aplicarDespacho(alvo as Partial<Estado>, null, null);
}

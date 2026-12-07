// As oito lentes da barra superior (§6.2 da spec de design).
//
// O QUE UMA LENTE É. Um atalho nomeado e colorido para uma pergunta já configurada: selecioná-la posiciona
// os controles que já existem, recorta o mapa e abre a página correspondente. "Uma lente não é
// funcionalidade nova: é um estado dos controles que já existem." Por isso cada lente aqui não traz lógica
// nenhuma — traz uma INTENÇÃO e seus parâmetros, e quem a aplica é o despachante único (`state/despacho.ts`).
//
// ESTE ARQUIVO É O DONO DA LISTA. O contrato de estado (Task 3) precisa das oito antes de existir
// interface; a barra (Task 5) CONSOME `LENTES` e não redefine nada.
//
// COR. A cor identifica o BOTÃO e nada mais: não tinge o mapa nem os gráficos (§6.2). No mapa valem as
// classes de prioridade de `renderers.ts`; nos gráficos, o tema categórico por entidade. Sem essa
// separação, a mesma cor significaria "a lente Cadeia produtiva" e "a cadeia citros" ao mesmo tempo.
// O valor é sempre um token (C-16: tokens.css é a fonte de verdade de cor), nunca um literal.
//
// COR NUNCA SOZINHA (C-9). Toda lente tem `rotulo` textual e `icone`; o grupo de Alerta carrega os dois
// justamente porque ali a cor diz GRAVIDADE, não assunto, e gravidade não pode virar "mais uma série".
//
// PESOS. `perfilSugerido` é uma OFERTA, não uma aplicação. Nada em `despacho.ts` escreve `pesos`, e por
// consequência nada toca `localStorage`. Quem aceita o perfil é o usuário, na Calibração.

import type { NomePerfil } from "../domain/weights";
import type { IntencaoId, ParamsDeIntencao } from "../state/despacho";

/** Alerta separa GRAVIDADE de identidade; Explorar é identidade; Sessão é o que o usuário montou. */
export type GrupoDeLente = "alerta" | "explorar" | "sessao";

export type LenteId =
  | "prioridade-critica"
  | "sem-caminho"
  | "fora-do-limiar"
  | "sem-rota-alternativa"
  | "cadeia"
  | "concentracoes"
  | "risco-erosao"
  | "no-plano";

export interface Lente {
  id: LenteId;
  grupo: GrupoDeLente;
  /** Texto do botão. Existe sempre: a seleção e o assunto nunca são indicados só por cor (C-9). */
  rotulo: string;
  /** Uma frase sobre o que o clique FAZ, para a dica rica da barra. Não descreve o estado atual (vem da contagem). */
  explicacao: string;
  /** Nome do ícone; a forma é da Task 5. Só o nome mora aqui, para a lista não depender de SVG. */
  icone: string;
  /** Token de cor, nunca literal (C-16). */
  cor: string;
  intencao: IntencaoId;
  /** Parâmetros fixos desta lente. É por eles que duas lentes podem dividir uma intenção. */
  params: ParamsDeIntencao;
  /** Perfil de pesos que esta lente OFERECE ao usuário. Nunca é aplicado por ela. */
  perfilSugerido?: NomePerfil;
}

export const LENTES: readonly Lente[] = [
  {
    id: "prioridade-critica",
    grupo: "alerta",
    rotulo: "Prioridade crítica",
    explicacao: "Filtra os corredores com algum trecho de classe Crítica e abre o Ranking.",
    icone: "alerta",
    cor: "var(--cor-lente-critico)",
    intencao: "corredores-criticos",
    params: {},
  },
  {
    id: "sem-caminho",
    grupo: "alerta",
    rotulo: "Sem caminho até a sede",
    explicacao: "Mostra as propriedades sem nenhuma rota até a sede do município e abre Cobertura de serviços.",
    icone: "sem-caminho",
    cor: "var(--cor-lente-grave)",
    intencao: "upas-fora-de-tempo",
    params: { somenteSemCaminho: true },
  },
  {
    id: "fora-do-limiar",
    grupo: "alerta",
    rotulo: "Fora do limiar de tempo",
    explicacao: "Mostra as propriedades além do tempo de deslocamento configurado até a sede.",
    icone: "relogio",
    cor: "var(--cor-lente-atencao)",
    intencao: "upas-fora-de-tempo",
    params: {},
  },
  {
    id: "sem-rota-alternativa",
    grupo: "explorar",
    rotulo: "Sem rota alternativa",
    explicacao: "Mostra os trechos de que quase todo mundo depende, sem opção de desvio.",
    icone: "bifurcacao",
    cor: "var(--cor-lente-explorar)",
    intencao: "trechos-sem-rota-alternativa",
    params: {},
    // F3 é a dependência exclusiva: um perfil que a privilegia ajuda, mas a calibração é do usuário.
    perfilSugerido: "Foco em inclusão",
  },
  {
    id: "cadeia",
    grupo: "explorar",
    rotulo: "Cadeia produtiva",
    explicacao: "Mostra, por cadeia, quem fica sem rota reconhecida até o limiar de distância.",
    icone: "cadeia",
    cor: "var(--cor-lente-explorar)",
    intencao: "upas-nao-atendidas-por-cadeia",
    params: {},
  },
  {
    id: "concentracoes",
    grupo: "explorar",
    rotulo: "Concentrações de porte",
    explicacao: "Agrupa as propriedades de grande porte em manchas (DBSCAN) e abre Clusters.",
    icone: "aglomerado",
    cor: "var(--cor-lente-explorar)",
    intencao: "clusters-de-porte",
    params: {},
  },
  {
    id: "risco-erosao",
    grupo: "explorar",
    rotulo: "Risco de erosão",
    explicacao: "Mostra as propriedades com risco alto de erosão e carreamento de fertilizantes.",
    icone: "erosao",
    cor: "var(--cor-lente-explorar)",
    intencao: "upas-em-risco-de-erosao",
    params: {},
  },
  {
    id: "no-plano",
    grupo: "sessao",
    rotulo: "No plano",
    explicacao: "Mostra os trechos já escolhidos para o plano de perenização.",
    icone: "plano",
    cor: "var(--cor-lente-sessao)",
    intencao: "plano-atual",
    params: {},
  },
];

/** Todos os ids, na ordem da barra. */
export const TODAS_AS_LENTES: readonly LenteId[] = LENTES.map((l) => l.id);

const PORID = new Map<LenteId, Lente>(LENTES.map((l) => [l.id, l]));

/** A lente de `id`. Lança: um id fora da lista é erro de programação, não estado possível da tela. */
export function lentePorId(id: LenteId): Lente {
  const l = PORID.get(id);
  if (l === undefined) throw new Error(`Lente desconhecida: ${id}`);
  return l;
}

/** O perfil de pesos que a lente OFERECE, ou `null`. Oferecer é tudo o que ela pode fazer com pesos. */
export const perfilOferecidoPor = (id: LenteId): NomePerfil | null => lentePorId(id).perfilSugerido ?? null;

// O registro de ícones da aplicação (Bloco S da Fase 3, D-038).
//
// POR QUE ESTE ARQUIVO EXISTE. Os traços viviam privados dentro de `ui/BarraLentes.ts`, visíveis só para a
// barra. Assim que um gráfico, uma legenda, um cartão de rota ou o assistente precisassem nomear a mesma
// coisa, cada um desenharia a sua versão — e "cadeia de citros" teria um desenho na barra e outro no
// gráfico. O ganho aqui é COERÊNCIA E REÚSO, não distinção: a unicidade por lente já existia e já era
// garantida por teste (`tests/ui/barraLentes.test.ts`).
//
// AINDA HÁ DOIS DECLARANTES FORA DAQUI: `map/chrome.ts` (forma diferente — string única aplicada por
// `innerHTML`) e `ui/shell.ts`. Eles NÃO foram migrados junto de propósito: `tests/map/chrome.test.ts`
// acabara de ser reescrito prendendo aqueles ícones, e migrá-los no mesmo passo misturaria duas mudanças
// de risco diferente. Quem for unificá-los começa por aqui.
//
// A CONVENÇÃO É A QUE JÁ ESTAVA EM USO, e não se mexe nela: grade de 24×24, traço de 2, pontas e junções
// arredondadas, `fill="none"`, cor herdada por `currentColor`. É a convenção do Lucide, que o arquivo
// original já seguia de fato. Herdar a cor é o que permite a R-17 continuar valendo — quem pinta é o
// contexto (`--cor-lente` na barra), nunca o ícone.
//
// MONOCROMÁTICO, SEMPRE. Nenhum traço traz cor, preenchimento ou opacidade própria. C-16: a cor mora em
// `tokens.css`, e um ícone que trouxesse a sua romperia isso sem ninguém notar.
//
// NENHUM ÍCONE PARA PRODUTO QUE NÃO EXISTE (S-006). As cadeias aqui são exatamente as oito de
// `config/municipios.ts`. Milho e soja foram exemplos numa conversa, não entradas do cenário.

/** Grade, espessura e juntas: a assinatura visual que torna os ícones um conjunto, e não oito desenhos. */
export const GRADE = 24;
export const ESPESSURA = 2;

const NS_SVG = "http://www.w3.org/2000/svg";

/**
 * Os traços de cada ícone, por nome. A chave é o nome que `config/lentes.ts` (e quem mais precisar) declara;
 * o valor é a lista de `d` de `<path>`, desenhados na ordem.
 */
export const TRACOS = {
  // --- Lentes (vindos de BarraLentes.ts sem alteração de forma) -----------------------------------------
  // São SILHUETAS deliberadamente diferentes entre si, porque dentro de um grupo a cor é a mesma (R-17) e
  // quatro botões da mesma cor com ícones parecidos seriam pior do que o problema que a cor-por-grupo
  // resolveu. Qualquer mudança de forma aqui precisa olhar a barra montada, não só o `d`.
  alerta: ["M12 3 2 20h20z", "M12 10v4", "M12 17h.01"],
  "sem-caminho": ["M12 21v-9", "M4 12h16", "M7 8l2-3M12 8l2-3M17 8l2-3"],
  relogio: ["M12 3a9 9 0 1 0 .1 0", "M12 7v5l3 2"],
  bifurcacao: ["M12 21v-6", "M12 15 6 8V4", "M12 15l6-7V4"],
  cadeia: ["M9.5 14.5 14.5 9.5", "M8 12 6.5 13.5a3.5 3.5 0 0 0 5 5L13 17", "M16 12l1.5-1.5a3.5 3.5 0 0 0-5-5L11 7"],
  aglomerado: ["M9 9a1.6 1.6 0 1 0 .1 0M15 7.5a1.6 1.6 0 1 0 .1 0M10.5 14a1.6 1.6 0 1 0 .1 0M16 13a1.6 1.6 0 1 0 .1 0", "M12 3a9 9 0 1 0 .1 0"],
  // Gota sobre terreno ondulado. A primeira versão era uma ENCOSTA com sulcos e, vista na tela a 18 px, a
  // silhueta era um triângulo — a mesma do "Prioridade crítica", com a cor como única diferença. Era
  // exatamente o modo de falha que a cor-por-grupo obriga a evitar; só apareceu olhando a barra montada.
  erosao: ["M12 3c3.2 4.2 5 6.8 5 9.2a5 5 0 0 1-10 0C7 9.8 8.8 7.2 12 3z", "M3 20c3-2 5 2 8 0s5-2 8 0"],
  plano: ["M6 3h12v18l-6-5-6 5z"],

  // --- As oito cadeias produtivas do cenário (S-002) ----------------------------------------------------
  /** Garrafa com faixa. Não é uma gota: a gota é `erosao`, e duas gotas na mesma tela não se distinguem. */
  leite: ["M10 3h4v2.5l2 3.5V19a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2V9l2-3.5z", "M8 13h8"],
  /** Dois ovos, deslocados. O plural é o que separa esta silhueta da gota de `erosao`. */
  ovos: [
    "M9 4.5c2 0 3.3 3 3.3 5.2A3.3 3.3 0 0 1 5.7 9.7C5.7 7.5 7 4.5 9 4.5z",
    "M15.5 11c2 0 3.3 3 3.3 5.2a3.3 3.3 0 0 1-6.6 0c0-2.2 1.3-5.2 3.3-5.2z",
  ],
  /** Folha com nervura: a horta inteira num traço só. */
  hortalicas: ["M4 20c0-8.5 6-14.5 16-15.5C21 13 15 20 6.5 20H4z", "M4 20 12.5 11.5"],
  cafe: ["M4 8h12v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V8z", "M16 9.5h1.5a2.75 2.75 0 0 1 0 5.5H16", "M8 3v2M12 3v2"],
  /** Colmo na diagonal com os nós. A diagonal é o que o separa de `sem-caminho`, que é vertical. */
  cana: ["M7 21 17 3", "M9.4 16.6l3 1.4M12 11.2l3 1.4M14.6 5.8l3 1.4"],
  /** Meia-laranja com gomos: a metade impede confusão com o círculo cheio de `relogio`/`aglomerado`. */
  citros: ["M3 12a9 9 0 0 0 18 0z", "M12 12 7 19.5M12 12v9M12 12l5 7.5"],
  /** Espiga: haste com barbas. É a silhueta mais vertical do conjunto, de propósito. */
  graos: ["M12 21V8", "M12 8 8.5 5M12 8l3.5-3M12 12.5 8.5 9.5M12 12.5l3.5-3M12 17l-3.5-3M12 17l3.5-3"],
  /** Cabeça bovina: orelhas abertas e focinho. */
  corte: [
    "M4.5 5.5c2.2-.8 3.6.3 4.2 2",
    "M19.5 5.5c-2.2-.8-3.6.3-4.2 2",
    "M8.5 7.5h7a3 3 0 0 1 3 3v1.5a6.5 6.5 0 0 1-13 0V10.5a3 3 0 0 1 3-3z",
    "M10 13h.01M14 13h.01",
  ],

  // --- Entidades estruturais do contexto (S-002) --------------------------------------------------------
  /** Percurso: curva entre uma origem e um destino. Curvo de propósito — `trecho` é o reto. */
  rota: ["M5 19a2 2 0 1 0 .1 0", "M19 5a2 2 0 1 0 .1 0", "M6.6 17.4C9.2 14.8 8.2 11.8 11 9.8s5-1.8 6.2-3"],
  /** Um segmento da malha: reto, com as duas pontas marcadas. */
  trecho: ["M6.5 17.5 17.5 6.5", "M5 19a2 2 0 1 0 .1 0", "M19 5a2 2 0 1 0 .1 0"],
  /** Unidade de produção: o talhão cercado, com a árvore dentro. */
  upa: ["M4 5h16v14H4z", "M12 16v-3.5", "M12 12.5a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4z"],
  /** Recorte administrativo: a folha de mapa dobrada. */
  municipio: ["M4 6l5-2 6 2 5-2v14l-5 2-6-2-5 2z", "M9 4v14", "M15 6v14"],
  /** Sede urbana: prédio cívico com colunas. Separado de `upa` pelo telhado e pelas colunas. */
  sede: ["M3 21h18", "M4.5 21V10.5h15V21", "M12 3 3 10.5h18z", "M9 21v-6M12 21v-6M15 21v-6"],
  /** Pessoa. O produtor é quem está do outro lado de toda contagem desta aplicação. */
  produtor: ["M12 11.5a3.8 3.8 0 1 0 0-7.6 3.8 3.8 0 0 0 0 7.6z", "M4.5 21a7.5 7.5 0 0 1 15 0"],
} as const satisfies Record<string, readonly string[]>;

/** Os nomes que o registro conhece. */
export type NomeDeIcone = keyof typeof TRACOS;

/** `true` se o nome existe no registro. Útil para teste e para validação de configuração. */
export const temIcone = (nome: string): nome is NomeDeIcone => Object.hasOwn(TRACOS, nome);

/** Todos os nomes, para quem precisar varrer o registro (testes, galeria). */
export const NOMES_DE_ICONE = Object.keys(TRACOS) as readonly NomeDeIcone[];

export interface OpcoesDoIcone {
  /** Lado do quadrado em px. Padrão 18, que é o tamanho da barra de lentes. */
  tamanho?: number;
}

/**
 * Monta o `<svg>` de `nome`. SEMPRE decorativo (`aria-hidden`): quem usa um ícone tem de ter rótulo textual
 * ou nome acessível próprio — C-9 não admite significado que chegue só pelo desenho.
 *
 * LANÇA em nome desconhecido, e isso é deliberado: um ícone faltando é erro de programação, não estado
 * possível da tela. Devolver um quadrado vazio esconderia a falha justamente onde ela importa.
 */
export function icone(nome: string, opcoes: OpcoesDoIcone = {}): SVGSVGElement {
  const tracos = (TRACOS as Record<string, readonly string[]>)[nome];
  if (tracos === undefined) throw new Error(`Ícone sem traços no registro: ${nome} (ver ui/common/icones.ts).`);
  const lado = String(opcoes.tamanho ?? 18);
  const svg = document.createElementNS(NS_SVG, "svg");
  svg.setAttribute("viewBox", `0 0 ${GRADE} ${GRADE}`);
  svg.setAttribute("width", lado);
  svg.setAttribute("height", lado);
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", String(ESPESSURA));
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  for (const d of tracos) {
    const p = document.createElementNS(NS_SVG, "path");
    p.setAttribute("d", d);
    svg.append(p);
  }
  return svg;
}

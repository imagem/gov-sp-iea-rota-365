// A escolha de entrada (Bloco Y, D-045). UMA porta, no último slide do splash que já existe — nunca
// uma tela nova antes dele (Y-001). Duas telas em sequência fariam a pessoa escolher duas vezes para
// chegar ao mesmo lugar.
//
// POR QUE ISTO É UM MÓDULO, e não código dentro de `SplashIntro.ts` como a §3.2 previa. O arquivo do
// splash está FORA DE COMMIT desde a §3.3: o diff dele é a fiação da arte, que aponta para
// `/splash/*.png`, e a arte aguarda decisão do parceiro. Escrever a porta lá dentro amarraria o Bloco Y
// inteiro àquela decisão. Aqui ela é testável e commitável sozinha; ao splash resta chamar uma função.
// É desvio declarado da superfície de §3.2, pelo motivo acima, e não descuido.
//
// OS DOIS CAMINHOS TÊM PESO IGUAL (Y-004), e isso é lei, não estilo: a lei offline (D-033) diz que o
// caminho público É a demonstração. Por isso ele é descrito pelo que É — "Demonstração completa ·
// dados simulados" —, nunca pelo que lhe falta, e nenhum dos dois botões recebe destaque primário.

import { AUTH_DISPONIVEL } from "../../auth/portalAuth";

export const TITULO_PORTA = "Como você quer entrar?";
/** Y-004: o caminho público descrito pelo que ele É. O texto é exigido literalmente. */
export const ROTULO_PUBLICO = "Demonstração completa · dados simulados";
export const ROTULO_ENTERPRISE = "Entrar com ArcGIS Enterprise";
export const DETALHE_PUBLICO = "Tudo o que a demonstração faz, com o cenário congelado desta regional.";
export const DETALHE_ENTERPRISE = "Acrescenta as camadas publicadas no portal e a página Relações, de análise por grafo.";
/** Y-005: com sessão detectada, o rótulo do caminho credenciado muda — ninguém loga duas vezes. */
export const rotuloContinuar = (usuario: string): string => `Continuar como ${usuario}`;

export interface Sessao {
  readonly usuario: string;
}

export interface OpcoesPorta {
  /** Entrada pública: é também o que o "Pular" do carrossel significa (Y-002). */
  readonly aoEntrarPublico: () => void;
  /** Dispara o login no portal, ou entra direto quando já há sessão. */
  readonly aoEntrarEnterprise: () => void;
  /** Sessão já detectada por `registrarAuthOpcional()`; `null` quando não há (Y-005). */
  readonly sessao?: Sessao | null;
  /** Injetável para teste; por padrão, a constante real de `portalAuth`. */
  readonly authDisponivel?: boolean;
}

const criar = <K extends keyof HTMLElementTagNameMap>(tag: K, classe?: string, texto?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (classe !== undefined) e.className = classe;
  if (texto !== undefined) e.textContent = texto;
  return e;
};

/**
 * A porta, pronta para entrar no lugar do botão "Começar" do último slide.
 *
 * Sem `AUTH_DISPONIVEL` NÃO HÁ SEGUNDO BOTÃO (Y-003). Não um botão desabilitado, não um botão com
 * cadeado: nenhum. É O-002/FASE2 ao pé da letra — sem as variáveis, a tela de abertura é a da Fase 1.
 */
export function montarPortaDeEntrada(o: OpcoesPorta): HTMLElement {
  const disponivel = o.authDisponivel ?? AUTH_DISPONIVEL;
  const raiz = criar("div", "iea-porta");
  raiz.setAttribute("role", "group");
  raiz.setAttribute("aria-label", TITULO_PORTA);

  const via = (chave: string, rotulo: string, detalhe: string, aoClicar: () => void): HTMLButtonElement => {
    // MESMA CLASSE NOS DOIS, e é isto que torna "peso visual igual" verificável em vez de opinável:
    // nenhum recebe `botao--primario`, e o teste compara as duas listas de classe.
    const b = criar("button", "botao iea-porta__via");
    b.type = "button";
    b.dataset["via"] = chave;
    b.append(criar("span", "iea-porta__rotulo", rotulo), criar("span", "iea-porta__detalhe", detalhe));
    b.addEventListener("click", aoClicar);
    return b;
  };

  const publico = via("publico", ROTULO_PUBLICO, DETALHE_PUBLICO, o.aoEntrarPublico);
  raiz.append(publico);

  if (disponivel) {
    const sessao = o.sessao ?? null;
    const rotulo = sessao === null ? ROTULO_ENTERPRISE : rotuloContinuar(sessao.usuario);
    raiz.append(via("enterprise", rotulo, DETALHE_ENTERPRISE, o.aoEntrarEnterprise));
  }
  return raiz;
}

/*
 * SUBIR DE PÚBLICO PARA ENTERPRISE NO MEIO DA SESSÃO (Y-010).
 *
 * O botão da barra já faz o login, e o shell recarrega a página de propósito — é o jeito confiável de
 * as camadas externas serem tentadas de novo com `useIdentity` ligado. Só que o splash abre a cada
 * boot, então, sem isto, quem logasse voltaria a encontrar a escolha de entrada e teria de escolher de
 * novo. Y-010 chama isso de "recarregar a escolha de entrada", e proíbe.
 *
 * A marca é de SESSÃO DO NAVEGADOR e é CONSUMIDA na leitura: ela vale para a recarga seguinte e só
 * para ela. Uma visita nova continua vendo o splash inteiro — o comportamento padrão não muda, e é de
 * propósito que não mude (a introdução é parte da demonstração).
 *
 * `sessionStorage` pode lançar (janela anônima, armazenamento bloqueado). Nos dois lados há try/catch:
 * sem armazenamento, o pior caso é ver o splash de novo, que é exatamente o comportamento de hoje.
 */
const CHAVE_RETOMADA = "iea:entrada-ja-escolhida";

/** Marca que a escolha já foi feita. Chamado antes da recarga que o login provoca. */
export function marcarEntradaEscolhida(): void {
  try {
    sessionStorage.setItem(CHAVE_RETOMADA, "1");
  } catch {
    /* sem armazenamento: cai no comportamento de hoje, que é mostrar o splash */
  }
}

/** Lê E LIMPA a marca. `true` significa "esta carga veio de um login; não reabra a escolha". */
export function consumirEntradaEscolhida(): boolean {
  try {
    const tinha = sessionStorage.getItem(CHAVE_RETOMADA) !== null;
    if (tinha) sessionStorage.removeItem(CHAVE_RETOMADA);
    return tinha;
  } catch {
    return false;
  }
}

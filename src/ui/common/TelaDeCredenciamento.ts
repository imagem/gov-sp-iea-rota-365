// A janela de credenciamento da abertura: UMA janela sobre fundo escuro, com dois caminhos de peso igual.
// Substitui a escolha que ficava no último slide da introdução (Y-001): o fluxo agora é escolher primeiro,
// e a introdução fica para quem a pede pelo botão de ajuda.
//
// O caminho público é descrito pelo que É — a demonstração completa, sobre dados simulados — e nunca pelo que
// lhe falta (Y-004, D-033). O que o login acrescenta (a página Relações) vai no texto do OUTRO caminho.
// Escape e o fundo NÃO fecham sem escolher: Escape é entrar sem login, o caminho seguro (Y-002).

export const TITULO_CREDENCIAL = "Entrar no Rota 365";
export const SUBTITULO_CREDENCIAL = "Priorização de rotas rurais · Regional CATI-SJRP";
/** O cartão é sempre escuro, então só a versão escura do logo serve (a mesma de `shell.ts`, que não pode ser importada aqui). */
const URL_LOGO_CREDENCIAL = "/marca/rota-365-logo-horizontal-dark.svg";
export const ROTULO_CRED_ENTERPRISE = "Entrar com ArcGIS Enterprise";
export const ROTULO_CRED_PUBLICO = "Acessar sem login (dados simulados)";
export const DETALHE_CRED_PUBLICO = "O painel completo, com o cenário simulado desta regional. Funciona sem rede e sem conta.";
export const DETALHE_CRED_ENTERPRISE = "Acrescenta as camadas publicadas no portal e a página Relações, de análise por grafo.";
export const rotuloCredContinuar = (usuario: string): string => `Continuar como ${usuario}`;

export interface OpcoesTelaDeCredenciamento {
  readonly aoEntrarPublico: () => void;
  readonly aoEntrarEnterprise: () => void;
  /** Host do portal, mostrado ao usuário (nunca a URL inteira). */
  readonly portal: string;
  readonly sessao?: { readonly usuario: string } | null;
}

export interface TelaDeCredenciamento {
  readonly elemento: HTMLElement;
  abrir(): void;
  fechar(): void;
}

const criar = <K extends keyof HTMLElementTagNameMap>(tag: K, classe?: string, texto?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (classe !== undefined) e.className = classe;
  if (texto !== undefined) e.textContent = texto;
  return e;
};

export function montarTelaDeCredenciamento(o: OpcoesTelaDeCredenciamento): TelaDeCredenciamento {
  const raiz = criar("div", "iea-credencial");
  raiz.hidden = true;
  raiz.setAttribute("role", "dialog");
  raiz.setAttribute("aria-modal", "true");
  raiz.setAttribute("aria-labelledby", "iea-credencial-titulo");
  raiz.append(criar("div", "iea-credencial__fundo"));

  const cartao = criar("div", "iea-credencial__cartao");
  const logo = criar("img", "iea-credencial__logo");
  logo.src = URL_LOGO_CREDENCIAL;
  logo.alt = "Rota 365";
  logo.width = 220;
  logo.height = 64;
  const titulo = criar("h2", "iea-credencial__titulo", TITULO_CREDENCIAL);
  titulo.id = "iea-credencial-titulo";
  const cabecalho = criar("header", "iea-credencial__cabecalho");
  cabecalho.append(logo, titulo, criar("p", "iea-credencial__subtitulo", SUBTITULO_CREDENCIAL));
  cartao.append(cabecalho, criar("p", "iea-credencial__texto", "Escolha como abrir o painel de priorização de estradas rurais."));

  const fechar = (): void => {
    raiz.hidden = true;
  };
  const caminho = (chave: string, rotulo: string, detalhe: string, aoClicar: () => void): HTMLElement => {
    const bloco = criar("div", "iea-credencial__caminho");
    bloco.dataset["caminho"] = chave;
    // Mesma classe nos dois botões: peso visual igual é verificável, não opinável.
    const b = criar("button", "botao iea-credencial__botao", rotulo);
    b.type = "button";
    b.dataset["via"] = chave;
    b.addEventListener("click", () => {
      fechar();
      aoClicar();
    });
    bloco.append(b, criar("p", "iea-credencial__detalhe", detalhe));
    return bloco;
  };

  const sessao = o.sessao ?? null;
  cartao.append(
    caminho("enterprise", sessao === null ? ROTULO_CRED_ENTERPRISE : rotuloCredContinuar(sessao.usuario), DETALHE_CRED_ENTERPRISE, o.aoEntrarEnterprise),
    criar("div", "iea-credencial__ou", "ou"),
    caminho("publico", ROTULO_CRED_PUBLICO, DETALHE_CRED_PUBLICO, o.aoEntrarPublico),
  );
  const rodape = criar("p", "iea-credencial__rodape");
  rodape.append(`Portal: ${o.portal}`, document.createElement("br"), "A senha é digitada somente no portal; o IEA recebe apenas um token temporário.");
  cartao.append(rodape);
  raiz.append(cartao);

  raiz.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || raiz.hidden) return;
    e.preventDefault();
    fechar();
    o.aoEntrarPublico();
  });

  return {
    elemento: raiz,
    abrir: () => {
      raiz.hidden = false;
      raiz.querySelector<HTMLButtonElement>("button[data-via]")?.focus();
    },
    fechar,
  };
}

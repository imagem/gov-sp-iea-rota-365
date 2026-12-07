// Painel lateral esquerdo: substituto fixo e sem arrasto das janelas flutuantes (JanelaFlutuante.ts).
// Não arrasta, não redimensiona, não colapsa — essas três coisas são exatamente o que o parceiro reclamava
// nas janelas antigas (Task 6 do plano 2026-10-25). Fica sempre na mesma posição, ancorado na borda esquerda
// do mapa; só aparece/some via `hidden`.
//
// A Task 7 mantém as 7 páginas de análise montadas de uma vez (um "pool" escondido) para preservar o estado
// interno de cada uma (rolagem, célula selecionada na matriz etc.) e troca o conteúdo deste painel chamando
// `mostrarConteudo` repetidas vezes. Por isso `mostrarConteudo` usa `replaceChildren`: ele move o nó vivo para
// dentro do corpo (ou para fora, quando outro conteúdo entra no lugar) sem clonar nem destruir — os closures e
// listeners internos da página sobrevivem à troca. Nunca usar `innerHTML` aqui, isso destruiria o nó.
//
// NÃO É um painel Calcite; é HTML sem shadow DOM (D-029), para o CSS do shell valer dentro e os testes poderem
// medir o layout. O chrome usa .vidro-forte, como os outros painéis de vidro deste app.

export interface OpcoesPainelLateral {
  /** Chamado quando o usuário clica em fechar. O painel só se esconde; quem decide o resto do estado é quem chamou. */
  readonly aoFechar?: () => void;
}

export interface PainelLateral {
  /** Nó raiz: posicionado em absoluto, ancorado na borda esquerda do mapa. */
  readonly elemento: HTMLElement;
  /**
   * Troca o título e reparenta `conteudo` para dentro do painel (sem destruir o que estava antes), e mostra. Os nós
   * `extras` vêm depois, na mesma rolagem: é como o modo folhas empilha os resultados e a tabela sob os filtros.
   */
  mostrarConteudo(titulo: string, conteudo: HTMLElement, ...extras: HTMLElement[]): void;
  /** Só esconde (`hidden = true`); o conteúdo atual permanece montado no corpo, pronto para reaparecer. */
  esconder(): void;
  readonly visivel: () => boolean;
}

const criar = <K extends keyof HTMLElementTagNameMap>(tag: K, classe?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (classe !== undefined) e.className = classe;
  return e;
};

export function montarPainelLateral(opcoes: OpcoesPainelLateral = {}): PainelLateral {
  const elemento = criar("section", "iea-painel-esq vidro-forte");
  elemento.hidden = true;

  const cabecalho = criar("header", "iea-painel-esq__cab");
  const titulo = criar("h2", "iea-painel-esq__titulo");
  const btnFechar = criar("button", "iea-painel-esq__botao");
  btnFechar.type = "button";
  btnFechar.dataset["acao"] = "fechar";
  btnFechar.setAttribute("aria-label", "Fechar painel");
  btnFechar.textContent = "×";
  cabecalho.append(titulo, btnFechar);

  const corpo = criar("div", "iea-painel-esq__corpo");

  elemento.append(cabecalho, corpo);

  const esconder = (): void => {
    elemento.hidden = true;
  };

  const mostrarConteudo = (tituloTexto: string, conteudo: HTMLElement, ...extras: HTMLElement[]): void => {
    titulo.textContent = tituloTexto;
    corpo.replaceChildren(conteudo, ...extras); // reparenta o nó vivo; não clona nem destrói (ver comentário no topo)
    elemento.hidden = false;
  };

  btnFechar.addEventListener("click", () => {
    opcoes.aoFechar?.();
  });

  return {
    elemento,
    mostrarConteudo,
    esconder,
    visivel: () => !elemento.hidden,
  };
}

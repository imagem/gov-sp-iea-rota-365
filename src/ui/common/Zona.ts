// As zonas de resultado do layout em três partes (orientação do Raul, 2026-11): filtros à esquerda, gráficos e
// resultados à DIREITA, tabelas EMBAIXO. O painel da esquerda é o `PainelLateral` de sempre; estas são as outras duas.
//
// Diferente do painel da esquerda, estas RECOLHEM. As janelas antigas recolhiam, arrastavam e redimensionavam, e o
// parceiro reclamava das três coisas (ver PainelLateral.ts); aqui não há arrasto nem redimensionamento, só um botão
// que encolhe a zona ao cabeçalho. É o "colapsa quando não usado" da orientação: os resultados e a tabela tapam mapa,
// e quem quer olhar o mapa precisa poder tirá-los da frente sem perder a página.
//
// Como o painel da esquerda, `mostrar` REPARENTA o nó vivo (replaceChildren), nunca clona: a página guarda seus
// ouvintes e seu estado entre uma troca e outra. Sem shadow DOM (D-029), para o CSS do shell valer dentro.

export type LadoDaZona = "dir" | "baixo";

export interface OpcoesZona {
  /** Chamado a cada recolher/expandir: o shell desloca os controles e os créditos do mapa. */
  readonly aoAlternar?: (recolhida: boolean) => void;
}

export interface Zona {
  readonly elemento: HTMLElement;
  /** Troca o título, reparenta `conteudo` para o corpo e mostra a zona. Não mexe no recolhimento. */
  mostrar(titulo: string, conteudo: HTMLElement): void;
  esconder(): void;
  visivel(): boolean;
  recolhida(): boolean;
}

/** O que o botão diz, por lado: a zona da direita é de resultados, a de baixo é de tabela. */
const NOME: Record<LadoDaZona, string> = { dir: "resultados", baixo: "tabela" };

let sequencia = 0;

export function montarZona(lado: LadoDaZona, opcoes: OpcoesZona = {}): Zona {
  const elemento = document.createElement("section");
  elemento.className = `iea-zona iea-zona--${lado} vidro-forte`;
  elemento.hidden = true;

  const cab = document.createElement("header");
  cab.className = "iea-zona__cab";
  const titulo = document.createElement("h2");
  titulo.className = "iea-zona__titulo";
  const botao = document.createElement("button");
  botao.type = "button";
  botao.className = "iea-zona__alternar";
  botao.dataset["acao"] = "recolher";
  const corpo = document.createElement("div");
  corpo.className = "iea-zona__corpo";
  corpo.id = `iea-zona-${lado}-${++sequencia}`;
  botao.setAttribute("aria-controls", corpo.id);
  cab.append(titulo, botao);
  elemento.append(cab, corpo);

  let recolhida = false;
  const aplicar = (): void => {
    corpo.hidden = recolhida;
    elemento.dataset["recolhida"] = String(recolhida);
    botao.setAttribute("aria-expanded", String(!recolhida));
    const rotulo = `${recolhida ? "Expandir" : "Recolher"} ${NOME[lado]}`;
    botao.setAttribute("aria-label", rotulo);
    botao.title = rotulo;
  };
  aplicar();

  // O cabeçalho inteiro alterna: recolhida à direita, a zona vira uma tira estreita, e o título (girado) é o alvo
  // maior que sobra nela. O botão continua sendo o controle acessível; o clique no resto do cabeçalho é atalho.
  cab.addEventListener("click", () => {
    recolhida = !recolhida;
    aplicar();
    opcoes.aoAlternar?.(recolhida);
  });

  return {
    elemento,
    mostrar(t, conteudo) {
      titulo.textContent = t;
      elemento.setAttribute("aria-label", t);
      corpo.replaceChildren(conteudo);
      elemento.hidden = false;
    },
    esconder() {
      elemento.hidden = true;
    },
    visivel: () => !elemento.hidden,
    recolhida: () => recolhida,
  };
}

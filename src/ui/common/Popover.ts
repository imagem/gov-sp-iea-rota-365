// Popover de vidro ancorado a um botão (§6.4). Usado pelos controles do mapa (Camadas, Basemap) e herdável por quem
// precisar do mesmo gesto. Contrato de acessibilidade (C-9): fecha com Escape e DEVOLVE O FOCO À ÂNCORA, fecha ao clicar
// fora, e um segundo clique na âncora fecha (esse último é de quem controla o botão: ver `aberto()`).
//
// ONDE MORA: no `body`, `position: fixed`, com `--z-mapa-popover` (13). Até a Task 6 havia um ramo que o punha
// dentro do host de sobreposição do mapa quando a âncora estava lá; com Camadas e Basemap na trilha, nenhuma âncora
// está, e o ramo virou código morto — saiu. Só um popover fica aberto por vez.
//
// ATENÇÃO, E A TASK 7 MEXE NA MESMA ÁREA: 13 PERDE para a faixa e o rodapé (`--z-barra`, 20). O popover só não fica
// por baixo deles porque o `limite` o mantém DENTRO da área do mapa, onde eles não chegam — é GEOMETRIA segurando
// empilhamento. Quem afrouxar o limite (ou deixar de passá-lo) terá um painel meio escondido, não um erro de z.

const MARGEM_PX = 8;

interface Aberto {
  ancora: HTMLElement;
  fechar: () => void;
}
let atual: Aberto | null = null;

/** A âncora já tem o popover aberto? Quem trata o clique da âncora usa isto para alternar (segundo clique fecha). */
export function popoverAbertoEm(ancora: HTMLElement): boolean {
  return atual?.ancora === ancora;
}

const FOCAVEIS = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Abre o popover e devolve o fechador (idempotente). Move o foco para dentro (primeiro controle, ou o próprio popover).
 * Ao fechar, se o foco estava dentro do popover, ele volta à âncora; com Escape, volta sempre; ao clicar fora, o foco fica
 * onde o usuário clicou. `aoFechar` roda em qualquer fechamento (para soltar ouvintes de quem montou o conteúdo).
 */
export interface OpcoesPopover {
  /**
   * `abaixo` (padrão) para âncora no alto de uma superfície larga; `ao-lado` para âncora numa coluna fina
   * como a trilha, onde abrir para baixo jogaria o painel para fora da área do mapa.
   */
  colocacao?: "abaixo" | "ao-lado";
  /**
   * Retângulo em que o popover tem de caber, lido na hora de posicionar (a janela, por padrão). Os controles
   * do mapa passam a área do mapa: sem isso o painel desceria por baixo da faixa inferior, que é outra linha
   * da grade e vence no empilhamento — ele ficaria metade visível, metade escondido.
   */
  limite?: () => DOMRect;
}

export function abrirPopover(ancora: HTMLElement, conteudo: HTMLElement, aoFechar?: () => void, opcoes: OpcoesPopover = {}): () => void {
  atual?.fechar();

  const popover = document.createElement("div");
  popover.className = "iea-popover-mapa vidro-forte entrada-painel";
  popover.setAttribute("role", "dialog");
  popover.tabIndex = -1;
  const nome = ancora.getAttribute("aria-label");
  if (nome) popover.setAttribute("aria-label", nome);
  popover.append(conteudo);
  document.body.append(popover);
  ancora.setAttribute("aria-expanded", "true");
  posicionar(ancora, popover, opcoes);

  let fechado = false;
  const fechar = (foco: "auto" | "ancora" | "nenhum" = "auto"): void => {
    if (fechado) return;
    fechado = true;
    const focoDentro = popover.contains(document.activeElement);
    document.removeEventListener("keydown", aoTeclar, true);
    document.removeEventListener("pointerdown", aoApontar, true);
    document.removeEventListener("click", aoApontar, true);
    window.removeEventListener("resize", aoRedimensionar);
    popover.remove();
    aoFechar?.();
    ancora.setAttribute("aria-expanded", "false");
    if (atual?.fechar === fecharExterno) atual = null;
    if (foco === "ancora" || (foco === "auto" && focoDentro)) ancora.focus();
  };
  const fecharExterno = (): void => fechar();

  function aoTeclar(e: KeyboardEvent): void {
    if (e.key !== "Escape") return;
    fechar("ancora");
  }
  function aoApontar(e: Event): void {
    const alvo = e.target;
    if (!(alvo instanceof Node)) return;
    // Dentro do popover não fecha; na âncora, quem decide é o clique dela (alternar), senão fecharia e reabriria.
    if (popover.contains(alvo) || ancora.contains(alvo)) return;
    fechar("nenhum"); // o foco vai para onde o usuário clicou; devolvê-lo à âncora o roubaria
  }
  function aoRedimensionar(): void {
    posicionar(ancora, popover, opcoes);
  }

  document.addEventListener("keydown", aoTeclar, true);
  document.addEventListener("pointerdown", aoApontar, true);
  document.addEventListener("click", aoApontar, true);
  window.addEventListener("resize", aoRedimensionar);

  atual = { ancora, fechar: fecharExterno };
  (popover.querySelector<HTMLElement>(FOCAVEIS) ?? popover).focus();
  return fecharExterno;
}

const entre = (v: number, min: number, max: number): number => Math.max(min, Math.min(v, Math.max(min, max)));

/**
 * Abaixo da âncora e alinhado à sua esquerda (`abaixo`), ou à direita dela e alinhado pelo topo (`ao-lado`).
 * Nos dois casos recua para caber no limite — a janela, ou a área que quem abriu declarou.
 */
function posicionar(ancora: HTMLElement, popover: HTMLElement, opcoes: OpcoesPopover): void {
  const a = ancora.getBoundingClientRect();
  const p = popover.getBoundingClientRect();
  const l = opcoes.limite?.() ?? new DOMRect(0, 0, window.innerWidth, window.innerHeight);
  const alturaMax = Math.max(120, l.height - 2 * MARGEM_PX);
  popover.style.maxHeight = `${alturaMax}px`;
  const altura = Math.min(p.height, alturaMax);
  if (opcoes.colocacao === "ao-lado") {
    popover.style.left = `${entre(a.right + MARGEM_PX, l.left + MARGEM_PX, l.right - p.width - MARGEM_PX)}px`;
    popover.style.top = `${entre(a.top, l.top + MARGEM_PX, l.bottom - altura - MARGEM_PX)}px`;
    return;
  }
  popover.style.left = `${entre(a.left, l.left + MARGEM_PX, l.right - p.width - MARGEM_PX)}px`;
  popover.style.top = `${entre(a.bottom + MARGEM_PX, l.top + MARGEM_PX, l.bottom - altura - MARGEM_PX)}px`;
}

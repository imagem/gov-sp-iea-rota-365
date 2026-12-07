// Dica em hover que diz para que serve o controle (§6.4). Acessível por teclado e por leitor de tela (C-9):
// aparece em mouseenter e focus; some em mouseleave, blur e Escape. Nunca captura foco (o alvo mantém o seu), e o
// texto fica ligado ao alvo por aria-describedby. O elemento existe desde a ligação, escondido, porque o leitor de
// tela resolve a descrição pelo id e não pode depender de a dica estar visível.

let contador = 0;
const MARGEM_PX = 8;

/**
 * Liga a dica ao alvo e devolve a função de descarte, que remove o elemento e os ouvintes. Quem re-renderiza o controle
 * deve chamá-la, senão acumula dicas órfãs no body.
 *
 * ATENÇÃO (C-9): o requisito de teclado só vale se o alvo for FOCÁVEL. Em `div` ou ícone sem `tabindex`, o evento
 * `focus` nunca dispara e a dica falha em silêncio para quem usa teclado. Use botão, ou dê `tabindex="0"` ao alvo.
 */
export function comDica(alvo: HTMLElement, texto: string): () => void {
  const id = `iea-dica-${++contador}`;
  const dica = document.createElement("div");
  dica.id = id;
  dica.className = "iea-dica vidro-forte";
  dica.setAttribute("role", "tooltip");
  dica.hidden = true;
  dica.textContent = texto;
  document.body.appendChild(dica);

  // Preserva uma descrição que o alvo já tenha, em vez de a sobrescrever.
  const anterior = alvo.getAttribute("aria-describedby");
  alvo.setAttribute("aria-describedby", anterior ? `${anterior} ${id}` : id);

  const aoTeclar = (e: KeyboardEvent): void => {
    if (e.key === "Escape") esconder();
  };

  function mostrar(): void {
    dica.hidden = false;
    posicionar(alvo, dica);
    document.addEventListener("keydown", aoTeclar);
  }
  function esconder(): void {
    dica.hidden = true;
    document.removeEventListener("keydown", aoTeclar);
  }

  alvo.addEventListener("mouseenter", mostrar);
  alvo.addEventListener("focus", mostrar);
  alvo.addEventListener("mouseleave", esconder);
  alvo.addEventListener("blur", esconder);

  return () => {
    esconder();
    alvo.removeEventListener("mouseenter", mostrar);
    alvo.removeEventListener("focus", mostrar);
    alvo.removeEventListener("mouseleave", esconder);
    alvo.removeEventListener("blur", esconder);
    if (anterior) alvo.setAttribute("aria-describedby", anterior);
    else alvo.removeAttribute("aria-describedby");
    dica.remove();
  };
}

/** Abaixo do alvo; se não couber na janela, acima. Mantém a dica dentro da largura visível. */
function posicionar(alvo: HTMLElement, dica: HTMLElement): void {
  const a = alvo.getBoundingClientRect();
  const d = dica.getBoundingClientRect();
  const largura = window.innerWidth;
  const altura = window.innerHeight;
  let esquerda = a.left + a.width / 2 - d.width / 2;
  esquerda = Math.max(MARGEM_PX, Math.min(esquerda, largura - d.width - MARGEM_PX));
  let topo = a.bottom + MARGEM_PX;
  if (topo + d.height > altura - MARGEM_PX) topo = Math.max(MARGEM_PX, a.top - d.height - MARGEM_PX);
  dica.style.left = `${esquerda}px`;
  dica.style.top = `${topo}px`;
}

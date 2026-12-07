// Chip de acesso na barra (D-045): diz em qual dos dois caminhos a pessoa está. Só existe quando o login é
// possível (O-002) — o shell decide isso; aqui o componente apenas reflete a sessão.
//
// O visitante é descrito pelo que ele É, não pelo que lhe falta (Y-004): "Visitante · dados simulados", nunca
// "acesso limitado". A forma do glifo também muda (C-9): círculo vazio para o visitante, círculo cheio com
// visto para quem está conectado — o estado não depende de cor. Sem botão e sem foco: é leitura, não controle.

const NS = "http://www.w3.org/2000/svg";

export const TEXTO_CHIP_VISITANTE = "Visitante";
export const textoChipConectado = (usuario: string): string => `Conectado como ${usuario}`;

export interface ChipDeAcesso {
  readonly elemento: HTMLElement;
  /** Reflete a sessão atual; `null` volta a visitante. Não recria o elemento. */
  readonly atualizar: (sessao: { usuario: string } | null) => void;
}

function glifo(conectado: boolean): SVGSVGElement {
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("width", "14");
  svg.setAttribute("height", "14");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", "iea-chip-acesso__glifo");
  const circulo = document.createElementNS(NS, "circle");
  circulo.setAttribute("cx", "8");
  circulo.setAttribute("cy", "8");
  circulo.setAttribute("r", conectado ? "7" : "6");
  if (conectado) {
    circulo.setAttribute("fill", "currentColor");
    const visto = document.createElementNS(NS, "path");
    visto.setAttribute("d", "M4.6 8.2l2.4 2.4 4.4-4.8");
    visto.setAttribute("fill", "none");
    visto.setAttribute("stroke", "var(--iea-chip-acesso-visto, #fff)");
    visto.setAttribute("stroke-width", "1.8");
    visto.setAttribute("stroke-linecap", "round");
    visto.setAttribute("stroke-linejoin", "round");
    svg.append(circulo, visto);
  } else {
    circulo.setAttribute("fill", "none");
    circulo.setAttribute("stroke", "currentColor");
    circulo.setAttribute("stroke-width", "1.8");
    svg.append(circulo);
  }
  return svg;
}

export function criarChipDeAcesso(sessao: { usuario: string } | null): ChipDeAcesso {
  const raiz = document.createElement("div");
  raiz.className = "iea-chip-acesso";
  raiz.setAttribute("role", "status");
  const atualizar = (s: { usuario: string } | null): void => {
    raiz.dataset["acesso"] = s === null ? "publico" : "enterprise";
    const texto = document.createElement("span");
    texto.className = "iea-chip-acesso__texto";
    texto.textContent = s === null ? TEXTO_CHIP_VISITANTE : textoChipConectado(s.usuario);
    raiz.replaceChildren(glifo(s !== null), texto);
  };
  atualizar(sessao);
  return { elemento: raiz, atualizar };
}

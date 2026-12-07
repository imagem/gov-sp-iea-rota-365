// Cadeado decorativo (C-9): a FORMA que acompanha a palavra "Bloqueado". Nunca carrega o estado sozinho —
// o texto ao lado é quem o diz, e por isso o glifo é `aria-hidden`.

const NS = "http://www.w3.org/2000/svg";

export function criarCadeado(classe: string): SVGSVGElement {
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("width", "14");
  svg.setAttribute("height", "14");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", classe);
  const corpo = document.createElementNS(NS, "rect");
  for (const [k, v] of Object.entries({ x: "3", y: "7", width: "10", height: "7", rx: "1.5", fill: "currentColor" })) corpo.setAttribute(k, v);
  const argola = document.createElementNS(NS, "path");
  for (const [k, v] of Object.entries({ d: "M5.2 7V5a2.8 2.8 0 0 1 5.6 0v2", fill: "none", stroke: "currentColor", "stroke-width": "1.6" }))
    argola.setAttribute(k, v);
  svg.append(corpo, argola);
  return svg;
}

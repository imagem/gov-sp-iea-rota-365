// Selo persistente de dado simulado (C-1, FR-109). Sem botão de fechar, sem foco, sem estado: o componente não
// tem como ser dispensado. O CSS (`.iea-selo`) o mantém visível em qualquer estado.

export const TEXTO_SELO = "Dados simulados";

export function criarSeloSimulado(): HTMLElement {
  const selo = document.createElement("div");
  selo.className = "iea-selo";
  selo.setAttribute("role", "status");
  selo.textContent = TEXTO_SELO;
  return selo;
}

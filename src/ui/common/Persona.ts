// A persona da demonstração (2026-11-10).
//
// O botão de usuário mostrava um boneco genérico e abria um popover com uma frase só ("Usuário de
// demonstração · sem autenticação"). Numa demonstração de dashboard operacional isso é um buraco: a primeira
// pergunta de quem assiste é "quem usa isto?", e a resposta estava em branco. Uma persona nomeada responde
// antes de a pergunta ser feita, e ancora o resto da tela — o score de perenização é para ALGUÉM decidir.
//
// PESSOA FICTÍCIA, DE PROPÓSITO. Os documentos de `docs/descoberta/` nomeiam servidores reais do IEA. Nenhum deles entra
// aqui: pôr o nome e o rosto de uma pessoa real num protótipo é atribuir a ela decisões que ela não tomou.
// A persona é inventada, e o cargo é o do PAPEL que a ferramenta serve, não o de uma vaga existente.
//
// SEM FOTO DE GENTE. O avatar é um monograma em SVG, não o retrato de um rosto que não existe. Trocar por
// uma foto de verdade é apontar `PERSONA.foto` para um arquivo em `public/`: `criarAvatar` usa a foto quando
// ela existe e recai no monograma quando não.

/** Quem opera a demonstração. Fictícia; ver o cabeçalho deste arquivo. */
export interface Persona {
  nome: string;
  cargo: string;
  lotacao: string;
  iniciais: string;
  /** Caminho de uma foto em `public/`, quando houver. Vazio usa o monograma. */
  foto: string;
}

export const PERSONA: Persona = Object.freeze({
  nome: "Ana Freitas",
  cargo: "Analista de planejamento territorial",
  lotacao: "IEA · APTA / SAA-SP",
  iniciais: "AF",
  foto: "",
});

const NS_SVG = "http://www.w3.org/2000/svg";

/**
 * O avatar da persona no tamanho pedido: a foto, se houver, ou o monograma. Sempre decorativo
 * (`aria-hidden`) — quem nomeia o controle é o `aria-label` do botão, e quem nomeia a pessoa, no popover, é
 * o texto ao lado. Um avatar que também se anunciasse faria o leitor de tela dizer o nome duas vezes.
 */
export function criarAvatar(tamanho: number): HTMLElement | SVGElement {
  if (PERSONA.foto !== "") {
    const img = document.createElement("img");
    img.className = "iea-avatar";
    img.src = PERSONA.foto;
    img.width = tamanho;
    img.height = tamanho;
    img.alt = "";
    img.setAttribute("aria-hidden", "true");
    return img;
  }
  const svg = document.createElementNS(NS_SVG, "svg");
  svg.setAttribute("class", "iea-avatar");
  svg.setAttribute("viewBox", "0 0 40 40");
  svg.setAttribute("width", String(tamanho));
  svg.setAttribute("height", String(tamanho));
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  const fundo = document.createElementNS(NS_SVG, "circle");
  fundo.setAttribute("cx", "20");
  fundo.setAttribute("cy", "20");
  fundo.setAttribute("r", "20");
  // Cor por token, nunca literal: a demonstração troca de tema, e o teste de contraste varre hexadecimais.
  fundo.setAttribute("fill", "var(--iea-avatar-fundo)");
  const texto = document.createElementNS(NS_SVG, "text");
  texto.setAttribute("x", "20");
  texto.setAttribute("y", "20");
  texto.setAttribute("text-anchor", "middle");
  texto.setAttribute("dominant-baseline", "central");
  texto.setAttribute("font-size", "15");
  texto.setAttribute("font-weight", "600");
  texto.setAttribute("fill", "var(--iea-avatar-texto)");
  texto.textContent = PERSONA.iniciais;
  svg.append(fundo, texto);
  return svg;
}

/**
 * O cartão da persona para o popover do usuário: avatar, nome, cargo e lotação. NÃO traz o aviso de
 * autenticação — quem o acrescenta (ou o substitui pelo botão de entrar no portal) é `montarPopUsuario`, que
 * é quem sabe se o Enterprise está configurado.
 */
export function criarCartaoPersona(): HTMLElement {
  const cartao = document.createElement("div");
  cartao.className = "iea-persona";
  cartao.append(criarAvatar(40));
  const dados = document.createElement("div");
  dados.className = "iea-persona__dados";
  const nome = document.createElement("strong");
  nome.className = "iea-persona__nome";
  nome.textContent = PERSONA.nome;
  const cargo = document.createElement("span");
  cargo.className = "iea-persona__cargo";
  cargo.textContent = PERSONA.cargo;
  const lotacao = document.createElement("span");
  lotacao.className = "iea-persona__lotacao";
  lotacao.textContent = PERSONA.lotacao;
  dados.append(nome, cargo, lotacao);
  cartao.append(dados);
  return cartao;
}

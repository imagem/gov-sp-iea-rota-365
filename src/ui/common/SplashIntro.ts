// Splash de introdução à demonstração (§9): um carrossel de 5 telas que explica o que é o IEA, o cenário simulado,
// as lentes e os controles, antes de o parceiro ver o mapa pela primeira vez. A Task 9 liga isto ao boot (mostra uma
// vez) e a um botão de ajuda na barra (reabre a qualquer momento) — este arquivo não sabe de nenhum dos dois: só
// monta o carrossel e expõe abrir()/fechar().
//
// Modal de página inteira (D-029, sem Shadow DOM): mora como os outros diálogos, com o scrim de `--modal-scrim` e
// `--z-modal` (R-2, ver tokens.css) — cobre a barra e o rodapé de propósito, como o resto dos modais do app.
// O cartão é `.vidro-forte`, como os demais painéis de vidro (Popover, PainelLateral).
//
// Os 5 `[data-slide]` ficam todos montados o tempo todo; só `aria-hidden` alterna qual aparece (CSS esconde o que
// está com aria-hidden="true"). Isso evita reconstruir o DOM a cada passo e deixa o teste simples: basta olhar o
// atributo. `abrir()` sempre volta ao primeiro slide — reabrir pelo botão de ajuda começa do início, não de onde
// a pessoa parou da vez anterior.

export interface SplashIntro {
  /** Nó raiz: `position: fixed` cobrindo a página, com o scrim por trás do cartão. */
  readonly elemento: HTMLElement;
  /** Mostra o modal, sempre a partir do primeiro slide. */
  abrir(): void;
  /** Esconde o modal (idempotente). O conteúdo permanece montado, pronto para abrir() de novo. */
  fechar(): void;
}

interface Slide {
  readonly titulo: string;
  readonly texto: string;
  /**
   * Caminho público da arte do slide (ver docs/historico/splash-intro-arte-brief.md).
   *
   * WEBP, e não PNG: os masters de 1600x1200 pesavam 3,2 a 3,8 MB cada em PNG — 17,1 MB só de splash,
   * copiados para `dist/` a cada build. Em WebP de qualidade 82 ficam entre 164 e 272 KB, 1,05 MB no
   * total: 94% a menos, na mesma resolução. Os masters e as referências de estudo saíram do
   * repositório (ver o brief); aqui fica só o que a tela serve.
   */
  readonly imagem: string;
  /** `object-position` da imagem: qual região da arte fica visível no recorte — a arte nunca aparece inteira. */
  readonly foco: string;
  /** Fator extra de `scale()` sobre o recorte já feito por `foco`, para aproximar ainda mais do detalhe. */
  readonly escala: number;
}

// Conteúdo definitivo é responsabilidade de quem revisar (§9/§10); a estrutura — título + um parágrafo curto — é
// o que o teste exige e o que o carrossel foi desenhado para mostrar.
const SLIDES: readonly Slide[] = [
  {
    titulo: "Bem-vindo ao IEA",
    texto:
      "O Índice de Esforço Agropecuário ajuda a CATI-SJRP a enxergar o território rural e priorizar onde atuar primeiro.",
    imagem: "/splash/01-boas-vindas.webp",
    foco: "55% 32%",
    escala: 1.2,
  },
  {
    titulo: "O mapa e o cenário",
    texto:
      "Os dados aqui são simulados, sobre os 24 municípios de São José do Rio Preto, com a malha viária real do OpenStreetMap (© colaboradores do OpenStreetMap, licença ODbL) e o vintage LUPA 2016/17.",
    imagem: "/splash/02-mapa-cenario.webp",
    foco: "62% 52%",
    escala: 1.3,
  },
  {
    titulo: "As lentes",
    texto:
      "Cada atalho colorido é uma lente: um clique já responde a uma pergunta pronta, sem precisar montar filtro nenhum.",
    imagem: "/splash/03-lentes.webp",
    foco: "35% 8%",
    escala: 1.15,
  },
  {
    titulo: "Os controles",
    texto:
      "A trilha à esquerda abre o painel de análise; Camadas e Mapa base ficam sobre o próprio mapa, perto do que eles alteram.",
    imagem: "/splash/04-controles.webp",
    foco: "30% 50%",
    escala: 1.2,
  },
  {
    titulo: "Cinco perguntas, um território",
    texto:
      "Priorização de obra, escoamento por cadeia, cobertura de serviços, concentração de porte, aptidão e risco — escolha uma lente e comece.",
    imagem: "/splash/05-resumo.webp",
    foco: "68% 40%",
    escala: 1.3,
  },
];

const criar = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  classe?: string,
): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (classe !== undefined) e.className = classe;
  return e;
};

/**
 * A PORTA DE ENTRADA (Y-001). Ela substitui o botão "Começar" NO ÚLTIMO SLIDE — nunca uma tela nova
 * antes do carrossel. Duas telas em sequência fariam a pessoa escolher duas vezes para chegar ao mesmo
 * lugar, e D-045 foi explícita: uma porta.
 *
 * Chega por opção, e não é construída aqui, porque quem sabe o que cada caminho faz é o shell: entrar
 * público é fechar o splash; entrar no Enterprise é disparar o login. Sem a opção, o botão "Começar"
 * continua exatamente como era — o splash não depende do Bloco Y para funcionar.
 */
export interface OpcoesSplash {
  readonly porta?: HTMLElement;
}

export function montarSplashIntro(opcoes: OpcoesSplash = {}): SplashIntro {
  const elemento = criar("div", "iea-splash");
  elemento.hidden = true;

  const scrim = criar("div", "iea-splash__scrim");
  const cartao = criar("div", "iea-splash__cartao vidro-forte entrada-painel");
  cartao.setAttribute("role", "dialog");
  cartao.setAttribute("aria-modal", "true");
  cartao.setAttribute("aria-label", "Introdução ao IEA");
  cartao.tabIndex = -1;

  const trilhaSlides = criar("div", "iea-splash__slides");
  const paineis = SLIDES.map((slide, indice) => {
    const painel = criar("div", "iea-splash__slide");
    painel.dataset["slide"] = String(indice);
    painel.setAttribute("aria-hidden", indice === 0 ? "false" : "true");
    const moldura = criar("div", "iea-splash__imagem");
    const foto = criar("img", "iea-splash__foto");
    foto.src = slide.imagem;
    foto.alt = ""; // decorativa: o título logo abaixo já diz o que a cena mostra
    foto.loading = indice === 0 ? "eager" : "lazy";
    foto.style.objectPosition = slide.foco;
    foto.style.transform = `scale(${slide.escala})`;
    moldura.append(foto);
    const titulo = criar("h2", "iea-splash__titulo");
    titulo.textContent = slide.titulo;
    const texto = criar("p", "iea-splash__texto");
    texto.textContent = slide.texto;
    painel.append(moldura, titulo, texto);
    return painel;
  });
  trilhaSlides.append(...paineis);

  const indicadores = criar("div", "iea-splash__indicadores");
  indicadores.setAttribute("role", "presentation");
  const pontos = SLIDES.map((_, indice) => {
    const ponto = criar("span", "iea-splash__ponto");
    ponto.dataset["ponto"] = String(indice);
    return ponto;
  });
  indicadores.append(...pontos);

  // Botões reaproveitam `.botao`/`.botao-primario` (glass.css), os mesmos usados pelos demais diálogos do app;
  // só o que é específico do carrossel (espaçamento do rodapé, ocultar conforme o slide) mora em `.iea-splash__*`.
  const rodape = criar("div", "iea-splash__rodape");
  const btnVoltar = criar("button", "botao");
  btnVoltar.type = "button";
  btnVoltar.dataset["acao"] = "voltar";
  btnVoltar.textContent = "Voltar";

  const btnPular = criar("button", "botao");
  btnPular.type = "button";
  btnPular.dataset["acao"] = "pular";
  btnPular.textContent = "Pular";

  const btnAvancar = criar("button", "botao botao-primario");
  btnAvancar.type = "button";
  btnAvancar.dataset["acao"] = "avancar";
  btnAvancar.textContent = "Avançar";

  const btnComecar = criar("button", "botao botao-primario");
  btnComecar.type = "button";
  btnComecar.dataset["acao"] = "comecar";
  btnComecar.textContent = "Começar";

  const porta = opcoes.porta ?? null;
  // Com porta, o "Começar" sai de cena: as duas ações de fechar nunca competem na mesma tela (R-2 do
  // brief), e agora quem fecha pelo fim do carrossel é a escolha de entrada.
  if (porta !== null) btnComecar.hidden = true;
  rodape.append(btnVoltar, btnPular, btnAvancar, btnComecar);

  /*
   * A PORTA VAI DENTRO DO PAINEL DO ÚLTIMO SLIDE, e isso é o que Y-001 diz ao pé da letra — "no
   * último slide", não "no cartão, depois do carrossel".
   *
   * Duas tentativas anteriores morreram na tela e valem o registro: pendurada no cartão ANTES desta
   * linha, ela virava o primeiro filho e aparecia acima da arte; pendurada DEPOIS, ficava no lugar
   * certo do DOM mas o título e o texto do slide — que são empilhados sobre a trilha — caíam por cima
   * dela. Dentro do painel ela flui com o conteúdo daquele slide, que é onde ela pertence.
   */
  if (porta !== null) paineis[paineis.length - 1]?.append(porta);
  cartao.append(trilhaSlides, indicadores, rodape);
  elemento.append(scrim, cartao);

  const ultimo = SLIDES.length - 1;
  let atual = 0;

  const aplicar = (): void => {
    paineis.forEach((painel, indice) =>
      painel.setAttribute("aria-hidden", indice === atual ? "false" : "true"),
    );
    pontos.forEach((ponto, indice) =>
      ponto.classList.toggle("iea-splash__ponto--ativo", indice === atual),
    );
    btnVoltar.disabled = atual === 0;
    // "Avançar" leva até o penúltimo; no último só "Começar" fecha (R-2 do brief: as duas ações de fechar nunca
    // competem na mesma tela — quem está no fim do carrossel só vê "Começar").
    btnAvancar.hidden = atual === ultimo;
    btnComecar.hidden = porta !== null || atual !== ultimo;
    if (porta !== null) porta.hidden = atual !== ultimo;
  };

  const irPara = (indice: number): void => {
    atual = Math.max(0, Math.min(indice, ultimo)); // clamp: nunca passa das pontas, nunca dá a volta
    aplicar();
  };

  const fechar = (): void => {
    elemento.hidden = true;
  };

  const abrir = (): void => {
    irPara(0); // reabrir sempre começa do início (ver comentário no topo do arquivo)
    elemento.hidden = false;
    cartao.focus();
  };

  btnVoltar.addEventListener("click", () => irPara(atual - 1));
  btnAvancar.addEventListener("click", () => irPara(atual + 1));
  btnPular.addEventListener("click", () => fechar());
  btnComecar.addEventListener("click", () => fechar());

  aplicar();

  return { elemento, abrir, fechar };
}

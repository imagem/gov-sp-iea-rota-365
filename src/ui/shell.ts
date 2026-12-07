// Shell da aplicação (§3.11, §6.3): barra superior, trilha de ícones à esquerda do mapa, painel lateral único
// sobre o mapa e rodapé. As sete páginas de análise mais a Proveniência vivem num só painel fixo (§6.3, Task 7
// do plano 2026-10-25): monta todas de uma vez, escondidas num pool fora do fluxo, e troca qual delas aparece
// — nunca duas ao mesmo tempo, nunca remontando (o estado interno de cada página sobrevive à troca).
// Nada aqui espera o cenário (R-BOOT): o shell é síncrono e o mapa se pendura em `mapContainer`.

import { AUTH_DISPONIVEL, entrarComPortal, registrarAuthOpcional, sairDoPortal, sessaoDoPortal } from "../auth/portalAuth";
import { configDeRelacoes, relacoesLiberadas } from "../config/relacoes";
import { consultaDaUrl } from "../state/consultaRelacoes";
import { consumirEntradaEscolhida, marcarEntradaEscolhida, montarPortaDeEntrada } from "./common/PortaDeEntrada";
import { TITULO_PESOS } from "../config/fatores";
import { sairDaLente } from "../state/lente";
import { assinar, atualizar, store, type PaginaId, type Tema } from "../state/store";
import { aplicarTema, notificarTema, temaEfetivo } from "./common/Tema";
import { montarPainelLateral } from "./common/PainelLateral";
import { montarZona } from "./common/Zona";
import { criarAvatar, criarCartaoPersona, PERSONA } from "./common/Persona";
import { montarSplashIntro } from "./common/SplashIntro";
import { montarTelaDeCredenciamento } from "./common/TelaDeCredenciamento";
import { criarSeloSimulado } from "./common/SeloSimulado";
import { criarChipDeAcesso } from "./common/ChipDeAcesso";
import { definirVintageChip } from "./common/VintageChip";
import { TITULO_ACESSO } from "./panels/AcessoPanel";
import { TITULO_CADEIAS } from "./panels/CadeiasPanel";
import { TITULO_PLANO } from "./panels/PlanoPanel";
import { TITULO_RANKING } from "./panels/RankingPanel";
import { TITULO_PROVENIENCIA, abrirProveniencia, vincularProveniencia } from "./panels/ProvenienciaPanel";

export const TITULO_APP = "IEA · Inteligência Territorial Rural CATI-SJRP";
export const NOME_APLICACAO = "ROTA365";
export const URL_LOGO_ESCURO = "/marca/rota-365-logo-horizontal-dark.svg";
export const URL_LOGO_CLARO = "/marca/rota-365-logo-horizontal-light.svg";
const TITULO_CLUSTERS_SHELL = "Clusters de porte";
const TITULO_APTIDAO_SHELL = "Aptidão e risco";
// Mesma razão dos dois acima: o Panorama vem por import() dinâmico (C-8, o Observable Plot viaja com
// ele), então o shell não importa o módulo só para ler um título — ele repete a palavra.
const TITULO_PANORAMA_SHELL = "Panorama da regional";
// Obras de perenização também vem por import() dinâmico: o painel traz o agrupamento em corredores e o grafo,
// e precisa do cenário já carregado. O shell só repete o título.
const TITULO_OBRAS_SHELL = "Obras de perenização";
// A Interdição também: o painel traz o simulador de caminho mínimo e examina as vias aos poucos, só quando a página abre.
const TITULO_INTERDICAO_SHELL = "Interdição de vias";
const TITULO_RELACOES_SHELL = "Relações";
/** Abaixo desta largura a janela padrão passa a ocupar a tela inteira (modo tablet retrato). */
export const CONSULTA_FOLHAS = "(max-width: 900px)";
/**
 * Página aberta no boot: as obras de perenização. Era a calibração de pesos — seis sliders e um ranking de
 * trechos de 270 m —, e a primeira tela da demonstração pedia ao gestor que calibrasse antes de ver qualquer
 * resposta. Agora a primeira tela JÁ responde a H1 ("o que priorizar com 100 km?"), e calibrar é opcional.
 */
export const PAGINA_PADRAO: PaginaId = "obras";

export interface Shell {
  mapContainer: HTMLElement;
  trilha: HTMLElement;
  sobreposicao: HTMLElement;
  /** Contêiner herdado das janelas flutuantes; o painel lateral (Task 7) mora direto em `mapContainer`. */
  janelas: HTMLElement;
  painelEsq: HTMLElement;
  painelPesos: HTMLElement;
  painelPlano: HTMLElement;
  painelCadeias: HTMLElement;
  painelAcesso: HTMLElement;
  painelClusters: HTMLElement;
  painelAptidao: HTMLElement;
  painelPanorama: HTMLElement;
  painelObras: HTMLElement;
  painelInterdicao: HTMLElement;
  /** Página Relações (D-061): só aparece na trilha com a liberação (`aplicarAcessoRelacoes`). */
  painelRelacoes: HTMLElement;
  /**
   * Põe ou tira o ícone de Relações conforme a sessão (D-061). O shell já chama com a sessão lembrada e com a que
   * `registrarAuthOpcional` confirma; exposto para o teste e para quem souber da sessão depois.
   */
  aplicarAcessoRelacoes(temSessao: boolean): void;
  painelDir: HTMLElement;
  /** Botão da barra que abre e fecha o assistente. O shell não sabe o que ele faz; `main.ts` liga. */
  botaoAssistente: HTMLButtonElement;
  /** Liga o gancho "ficou visível" do Ranking (Task 5), chamado por `main.ts` depois de montar o painel ali. */
  definirAoMostrarRanking(fn: () => void): void;
  /**
   * Põe a página no layout em três zonas (orientação do Raul, 2026-11): o contêiner de sempre fica com os filtros,
   * à esquerda; `resultados` aparece à direita e `tabela` embaixo, sobre o mapa, enquanto a página está aberta.
   * Idempotente: a segunda chamada devolve os mesmos contêineres.
   */
  zonasDaPagina(id: PaginaId, titulos: TitulosDasZonas, opcoes?: OpcoesDasZonas): ZonasDaPagina;
}

export interface TitulosDasZonas {
  resultados: string;
  tabela: string;
}

export interface OpcoesDasZonas {
  /**
   * "larga" (padrão): a tabela corre até a borda direita, por baixo dos resultados. "ate-resultados": para no limite da
   * coluna de resultados, que então desce até o pé do mapa (pedido para os Clusters, 2026-11-23).
   */
  tabela?: "larga" | "ate-resultados";
}

export interface ZonasDaPagina {
  resultados: HTMLElement;
  tabela: HTMLElement;
}

const criar = <K extends keyof HTMLElementTagNameMap>(tag: K, classe?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (classe !== undefined) e.className = classe;
  return e;
};

const NS_SVG = "http://www.w3.org/2000/svg";
const icone = (...traços: string[]): SVGSVGElement => {
  const svg = document.createElementNS(NS_SVG, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", "20");
  svg.setAttribute("height", "20");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  for (const d of traços) {
    const p = document.createElementNS(NS_SVG, "path");
    p.setAttribute("d", d);
    svg.append(p);
  }
  return svg;
};
const ICONE_LUA = ["M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"];
const ICONE_SOL = ["M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z", "M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"];
const ICONE_SINO = ["M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9", "M13.7 21a2 2 0 0 1-3.4 0"];
const ICONE_USUARIO = ["M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2", "M12 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8z"];
const ICONE_PESOS = ["M4 8h6M14 8h6M4 16h10M18 16h2", "M12 5v6M16 13v6"];
const ICONE_RANKING = ["M4 20V9M10 20V4M16 20v-7", "M3 20h18"];
const ICONE_PLANO = ["M4 7h9M4 12h9M4 17h6", "M15 16l2 2 4-4"];
const ICONE_CADEIAS = ["M3 7h9v7H3z", "M12 9h4l4 3v2h-8z", "M7 16a2 2 0 1 0 .1 0M17 16a2 2 0 1 0 .1 0"];
const ICONE_ACESSO = ["M12 3a9 9 0 1 0 .1 0", "M12 7v5l3 2"];
const ICONE_CLUSTERS = ["M7 8a2 2 0 1 0 .1 0M13 5a2 2 0 1 0 .1 0M9 14a2 2 0 1 0 .1 0M17 12a2 2 0 1 0 .1 0M16 18a2 2 0 1 0 .1 0"];
const ICONE_APTIDAO = ["M3 19l6-8 4 5 3-4 5 7z", "M8 6a2 2 0 1 0 .1 0"];
// Painéis lado a lado: a página não é mais um gráfico, é a reunião deles. Deliberadamente diferente do
// ICONE_RANKING (barras), que é o outro candidato óbvio e já está ocupado logo acima na mesma trilha.
const ICONE_PANORAMA = ["M4 4h6v6H4z", "M14 4h6v4h-6z", "M14 12h6v8h-6z", "M4 14h6v6H4z"];
// Uma estrada em perspectiva, com a faixa central tracejada: é a obra, e não o gráfico de barras do ranking.
const ICONE_OBRAS = ["M7 21 10 3", "M17 21 14 3", "M12 6v2", "M12 11v2", "M12 16v2"];
// Sinal de "proibido passar": um círculo com a barra. É a via fechada, e não o relógio do Acesso, que também é um círculo.
const ICONE_INTERDICAO = ["M12 3a9 9 0 1 0 .1 0", "M7 12h10"];
// Relações (D-061): três nós ligados — o desenho de um grafo, distinto dos ícones de barras, rede e camadas da trilha.
const ICONE_RELACOES = ["M6 4.5a2 2 0 1 0 .1 0", "M18 4.5a2 2 0 1 0 .1 0", "M12 16.5a2 2 0 1 0 .1 0", "M8 6.5h8", "M7 8.2l4 8", "M17 8.2l-4 8"];
const ICONE_AJUDA = ["M12 3a9 9 0 1 0 .1 0", "M9.5 9a2.5 2.5 0 0 1 5 0c0 1.5-2.5 2-2.5 3.5", "M12 17h.01"];
// Balão de conversa. O assistente é SOBREPOSIÇÃO (X-008), então o botão dele fica na barra, junto do
// tripleto, e não na trilha de páginas — a trilha é das páginas, e ele não é uma.
const ICONE_ASSISTENTE = [
  "M20.5 11.5a8 8 0 0 1-8.5 8 8.6 8.6 0 0 1-3.8-.9L4 20l1.4-4.1a8 8 0 0 1-1.4-4.4 8 8 0 0 1 16.5 0z",
  "M9 11h.01M12 11h.01M15 11h.01",
];

const botaoDaBarra = (acao: string, rotulo: string, ...traços: string[]): HTMLButtonElement => {
  const b = criar("button", "botao iea-topo__botao");
  b.type = "button";
  b.dataset["acao"] = acao;
  b.setAttribute("aria-label", rotulo);
  b.title = rotulo;
  b.append(icone(...traços));
  return b;
};

const ligarPopover = (botao: HTMLButtonElement, popover: HTMLElement): void => {
  botao.setAttribute("aria-expanded", "false");
  const fechar = (devolverFoco: boolean): void => {
    popover.hidden = true;
    botao.setAttribute("aria-expanded", "false");
    if (devolverFoco) botao.focus();
  };
  botao.addEventListener("click", () => {
    const abrir = popover.hidden;
    for (const outro of document.querySelectorAll<HTMLElement>(".iea-popover")) outro.hidden = true;
    for (const outro of document.querySelectorAll<HTMLElement>("[data-acao][aria-expanded]")) outro.setAttribute("aria-expanded", "false");
    popover.hidden = !abrir;
    botao.setAttribute("aria-expanded", String(abrir));
  });
  popover.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape") fechar(true);
  });
  botao.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape" && !popover.hidden) fechar(false);
  });
};

/** Só o host do portal, para a janela de credenciamento dizer ONDE a senha será digitada. */
function hostDoPortal(): string {
  const url = (import.meta.env.VITE_PORTAL_URL as string | undefined)?.trim();
  try {
    return new URL(url && url !== "" ? url : "https://www.arcgis.com").host;
  } catch {
    return "portal ArcGIS";
  }
}

const TEXTO_USUARIO_PADRAO = "Usuário de demonstração · sem autenticação.";

/**
 * Bloco O (Fase 2, Marco 11): sem `VITE_ARCGIS_CLIENT_ID`/`VITE_ARCGIS_REDIRECT_URI` (o caso deste repositório,
 * §2.9/O-002), `AUTH_DISPONIVEL` é `false` e o popover fica EXATAMENTE como na Fase 1 — nenhum botão novo
 * aparece. Com as duas variáveis, ganha um botão "Entrar no portal"/"Sair"; falha ou cancelamento (O-005/C-15)
 * não muda nada na tela.
 */
function montarPopUsuario(popUsuario: HTMLElement): void {
  // O cartão da persona vem SEMPRE, com ou sem Enterprise: quem opera a ferramenta não depende de haver
  // login. O que muda com o Enterprise é só a forma do aviso — frase solta sem ele, frase mais botão com ele.
  popUsuario.append(criarCartaoPersona());
  if (!AUTH_DISPONIVEL) {
    const aviso = criar("p", "iea-popover__texto");
    aviso.textContent = TEXTO_USUARIO_PADRAO;
    popUsuario.append(aviso);
    return;
  }
  const texto = criar("p", "iea-popover__texto");
  texto.textContent = TEXTO_USUARIO_PADRAO;
  const botao = criar("button", "botao");
  botao.type = "button";
  botao.textContent = "Entrar no portal";
  popUsuario.append(texto, botao);

  const mostrarConectado = (usuario: string): void => {
    texto.textContent = `Conectado como ${usuario}.`;
    botao.textContent = "Sair";
  };

  // Sessão anterior (reload depois de logar, extensão de 2026-10-28): se existir, mostra conectado sem exigir
  // um clique novo. Resolve de forma assíncrona; até lá o popover mostra o estado anônimo padrão (C-15: nunca
  // bloqueia o boot).
  let conectado = false;
  void registrarAuthOpcional().then((resultado) => {
    if (resultado) {
      conectado = true;
      mostrarConectado(resultado.usuario);
    }
  });

  // Entrar/sair recarrega a página de propósito: é o jeito mais simples e confiável de fazer as camadas
  // externas (já montadas como mock) serem tentadas de novo com `useIdentity` ligado (ver arcgis.config.ts).
  botao.addEventListener("click", () => {
    if (conectado) {
      // Y-010: sair também recarrega, e a escolha de entrada não deve voltar por causa disso.
      marcarEntradaEscolhida();
      void sairDoPortal().then(() => window.location.reload());
      return;
    }
    void entrarComPortal().then((resultado) => {
      if (resultado) {
        // ESTE é o caminho de Y-010: subir de público para Enterprise no meio da sessão. A marca
        // impede que a recarga devolva a pessoa à porta de entrada que ela já atravessou.
        marcarEntradaEscolhida();
        window.location.reload();
      }
      // null (O-005/C-15): cancelamento ou erro — popover continua como estava, nada recarrega.
    });
  });
}

export function sincronizarTema(t: Tema = store.tema): void {
  aplicarTema(t);
  const escuro = temaEfetivo(t) === "escuro";
  document.documentElement.classList.toggle("calcite-mode-dark", escuro);
  for (const l of document.querySelectorAll<HTMLLinkElement>("link[rel='stylesheet'][href*='/themes/']")) {
    const dele = l.href.includes("/themes/dark/") ? "escuro" : l.href.includes("/themes/light/") ? "claro" : null;
    if (dele !== null) l.media = dele === temaEfetivo(t) ? "all" : "not all";
  }
  notificarTema(temaEfetivo(t));
}

export function montarShell(root: HTMLElement): Shell {
  definirVintageChip();

  const shell = criar("div", "iea-shell");

  // --- Barra superior -------------------------------------------------------
  const topo = criar("header", "iea-topo vidro-forte");
  const marca = criar("div", "iea-marca");
  marca.dataset["marca"] = "";
  // Duas versões do logo, uma por tema: o CSS mostra a que contrasta com o fundo da barra (`data-tema`).
  const logoEscuro = criar("img", "iea-marca__logo iea-marca__logo--escuro");
  logoEscuro.src = URL_LOGO_ESCURO;
  logoEscuro.alt = NOME_APLICACAO;
  const logoClaro = criar("img", "iea-marca__logo iea-marca__logo--claro");
  logoClaro.src = URL_LOGO_CLARO;
  logoClaro.alt = "";
  logoClaro.setAttribute("aria-hidden", "true");
  for (const img of [logoEscuro, logoClaro]) {
    img.width = 124;
    img.height = 36;
  }
  marca.append(logoEscuro, logoClaro);
  const titulo = criar("h1", "iea-topo__titulo");
  titulo.textContent = TITULO_APP;
  const espaco = criar("span", "iea-topo__espaco");
  espaco.setAttribute("aria-hidden", "true");

  const tripleto = criar("div", "iea-tripleto");
  tripleto.setAttribute("role", "group");
  tripleto.setAttribute("aria-label", "Ajuda, tema, notificações e usuário");
  const botaoAjuda = botaoDaBarra("ajuda", "Ver introdução", ...ICONE_AJUDA);
  const botaoTema = botaoDaBarra("tema", "Alternar tema", ...ICONE_LUA);
  const botaoNotificacoes = botaoDaBarra("notificacoes", "Notificações", ...ICONE_SINO);
  // O botão do usuário mostra o AVATAR da persona, não o boneco genérico: é o que identifica quem está
  // operando sem custar uma palavra na barra. O nome acessível continua sendo texto, no `aria-label`.
  const botaoUsuario = botaoDaBarra("usuario", `Usuário: ${PERSONA.nome}, ${PERSONA.cargo}`);
  botaoUsuario.classList.add("iea-topo__botao--avatar");
  botaoUsuario.replaceChildren(criarAvatar(26));
  const popNotificacoes = criar("div", "iea-popover vidro-forte");
  popNotificacoes.hidden = true;
  popNotificacoes.setAttribute("role", "region");
  popNotificacoes.setAttribute("aria-label", "Notificações");
  popNotificacoes.textContent = "Esta demonstração não tem notificações.";
  const popUsuario = criar("div", "iea-popover vidro-forte");
  popUsuario.hidden = true;
  popUsuario.setAttribute("role", "region");
  popUsuario.setAttribute("aria-label", "Usuário");
  montarPopUsuario(popUsuario);
  const celulaNotificacoes = criar("div", "iea-tripleto__celula");
  celulaNotificacoes.append(botaoNotificacoes, popNotificacoes);
  const celulaUsuario = criar("div", "iea-tripleto__celula");
  celulaUsuario.append(botaoUsuario, popUsuario);
  tripleto.append(botaoAjuda, botaoTema, celulaNotificacoes, celulaUsuario);
  ligarPopover(botaoNotificacoes, popNotificacoes);
  ligarPopover(botaoUsuario, popUsuario);
  // O selo (C-1) mora na barra, colado ao botão de introdução (2026-11-23). Antes ele dividia com a vintage e a
  // atribuição uma faixa sobre o canto do mapa, que o usuário apontou como ruído; a vintage do LUPA já vive na ficha
  // de cada página (C-2) e a atribuição do OpenStreetMap (C-14) está no texto da introdução.
  // O chip de acesso (D-045) só existe com login possível: sem as duas variáveis não há UI de login (O-002).
  // Nasce como visitante e passa a "Conectado como X" quando a sessão anterior (cookie do portal) é confirmada.
  const chipAcesso = AUTH_DISPONIVEL ? criarChipDeAcesso(sessaoDoPortal()) : null;
  if (chipAcesso !== null) void registrarAuthOpcional().then((sessao) => chipAcesso.atualizar(sessao));
  topo.append(marca, titulo, espaco, ...(chipAcesso ? [chipAcesso.elemento] : []), criarSeloSimulado(), tripleto);
  // A barra de lentes foi retirada do topo (2026-11-10): os oito cenários pré-fixados ocupavam uma linha
  // inteira da barra, repetiam filtros que as próprias páginas já oferecem e davam ao topo um peso que a
  // leitura do mapa não devolvia. O componente foi removido; o despacho por intenção (`state/despacho.ts`), que
  // é o que o assistente usa, não dependia dele e segue inteiro.

  // --- Trilha de ícones à esquerda do mapa ---------------------------------
  const trilha = criar("nav", "iea-trilha vidro");
  trilha.setAttribute("aria-label", "Páginas de análise e operações do mapa");
  const grupoPaginas = criar("div", "iea-trilha__grupo");
  const grupoFim = criar("div", "iea-trilha__grupo iea-trilha__grupo--fim");
  const criarAcao = (rotulo: string, chave: string, ...traços: string[]): HTMLButtonElement => {
    const b = criar("button", "botao iea-trilha__botao");
    b.type = "button";
    b.dataset["acao"] = chave;
    b.setAttribute("aria-label", rotulo);
    b.title = rotulo;
    b.setAttribute("aria-pressed", "false");
    b.append(icone(...traços));
    return b;
  };
  const acaoPesos = criarAcao(TITULO_PESOS, "pesos", ...ICONE_PESOS);
  const acaoRanking = criarAcao(TITULO_RANKING, "ranking", ...ICONE_RANKING);
  const acaoPlano = criarAcao(TITULO_PLANO, "plano", ...ICONE_PLANO);
  const acaoCadeias = criarAcao(TITULO_CADEIAS, "cadeias", ...ICONE_CADEIAS);
  const acaoAcesso = criarAcao(TITULO_ACESSO, "acesso", ...ICONE_ACESSO);
  const acaoClusters = criarAcao(TITULO_CLUSTERS_SHELL, "clusters", ...ICONE_CLUSTERS);
  const acaoAptidao = criarAcao(TITULO_APTIDAO_SHELL, "aptidao", ...ICONE_APTIDAO);
  const acaoPanorama = criarAcao(TITULO_PANORAMA_SHELL, "panorama", ...ICONE_PANORAMA);
  const acaoObras = criarAcao(TITULO_OBRAS_SHELL, "obras", ...ICONE_OBRAS);
  const acaoInterdicao = criarAcao(TITULO_INTERDICAO_SHELL, "interdicao", ...ICONE_INTERDICAO);
  // Nasce FORA da trilha: só entra com a liberação (D-061). Sem sessão, a trilha é exatamente a de antes.
  const acaoRelacoes = criarAcao(TITULO_RELACOES_SHELL, "relacoes", ...ICONE_RELACOES);
  const contagemPlano = criar("span", "iea-trilha__contagem");
  contagemPlano.hidden = true;
  contagemPlano.setAttribute("aria-hidden", "true");
  acaoPlano.append(contagemPlano);
  // As obras abrem a trilha: é a resposta a H1, e a página que o gestor deve ver primeiro.
  grupoPaginas.append(acaoObras, acaoInterdicao, acaoPesos, acaoRanking, acaoPlano, acaoCadeias, acaoAcesso, acaoClusters, acaoAptidao, acaoPanorama);
  trilha.append(grupoPaginas, grupoFim);

  // --- Centro: mapa + camada de janelas flutuantes --------------------------
  const mapContainer = criar("div", "iea-mapa");
  mapContainer.setAttribute("role", "region");
  mapContainer.setAttribute("aria-label", "Mapa da regional");
  const sobreposicao = criar("div", "iea-sobreposicao");
  sobreposicao.dataset["sobreposicao"] = "";
  mapContainer.append(sobreposicao);

  const janelas = criar("div", "iea-janelas");
  janelas.dataset["janelasHost"] = "";
  mapContainer.append(janelas);

  // --- Botão flutuante do assistente ----------------------------------------
  // SAIU DO TRIPLETO (2026-11-10). Lá ele era um ícone entre tema, sino e usuário — controles de CONTA e de
  // aparência —, e o assistente não é nenhuma das duas coisas: é a conversa com a ferramenta. No canto
  // inferior direito ele ocupa o lugar que todo mundo já procura quando quer falar com um sistema, e o
  // tripleto volta a ser só o que é.
  // Continua sendo sobreposição (X-008): não é página, não entra em `PAGINAS`, não disputa o painel.
  const botaoAssistente = criar("button", "botao iea-assistente-fab");
  botaoAssistente.type = "button";
  botaoAssistente.dataset["acao"] = "assistente";
  botaoAssistente.setAttribute("aria-label", "Assistente");
  botaoAssistente.title = "Assistente";
  botaoAssistente.append(icone(...ICONE_ASSISTENTE));
  sobreposicao.append(botaoAssistente);

  const miolo = criar("main", "iea-miolo");
  miolo.append(trilha, mapContainer);
  shell.append(topo, miolo);
  root.replaceChildren(shell);

  // --- Splash de introdução (Task 8/9, §9) ----------------------------------
  // Aparece sempre no boot, sem checar localStorage/sessionStorage (decisão do documento de design): a
  // demonstração é vista por parceiros diferentes a cada rodada, então repetir a introdução é o comportamento
  // certo, não um bug a corrigir. O botão de ajuda do tripleto reabre o mesmo carrossel a qualquer momento,
  // sempre do primeiro slide (`abrir()` já garante isso).
  /*
   * A PORTA DE ENTRADA no último slide (Y-001 a Y-005). Entrar público é fechar o splash; entrar no
   * Enterprise é disparar o login — o mesmo caminho do botão da barra, que já existia.
   *
   * `Pular` SIGNIFICA ENTRADA PÚBLICA (Y-002): ele já fechava o splash, e fechar o splash é entrar
   * público. O caminho seguro é o padrão, e ninguém entra sem ter feito uma escolha.
   */
  const entrarNoEnterprise = (): void => {
    marcarEntradaEscolhida(); // Y-010: a recarga do login não pode reabrir a escolha
    void entrarComPortal().then((r) => {
      if (r !== null) window.location.reload();
    });
  };
  /*
   * Com credenciais configuradas, a escolha de entrada é a JANELA DE CREDENCIAMENTO (uma janela sobre fundo
   * escuro, antes de qualquer outra coisa) e a introdução fica para quem a pede pelo botão de ajuda, sem porta.
   * Sem credenciais, nada muda: a introdução abre como sempre, com o único caminho que existe (Y-003).
   */
  const splash = montarSplashIntro(
    AUTH_DISPONIVEL
      ? {}
      : {
          porta: montarPortaDeEntrada({
            aoEntrarPublico: () => splash.fechar(),
            aoEntrarEnterprise: () => {
              splash.fechar();
              entrarNoEnterprise();
            },
            sessao: sessaoDoPortal(),
          }),
        },
  );
  shell.append(splash.elemento);
  botaoAjuda.addEventListener("click", () => splash.abrir());
  // Y-010: vindo de um login, a escolha JÁ foi feita. A marca é consumida na leitura: vale para esta carga só.
  if (!consumirEntradaEscolhida()) {
    if (!AUTH_DISPONIVEL) splash.abrir();
    else
      // A sessão anterior (cookie do portal) é conferida ANTES de abrir, para o botão já dizer "Continuar como".
      void registrarAuthOpcional().then((sessao) => {
        const tela = montarTelaDeCredenciamento({
          aoEntrarPublico: () => undefined,
          aoEntrarEnterprise: entrarNoEnterprise,
          portal: hostDoPortal(),
          sessao,
        });
        shell.append(tela.elemento);
        tela.abrir();
      });
  }

  // --- Painel lateral único: pool escondido + o que aparece nele -----------
  // As sete páginas de análise mais a Proveniência montam de uma vez, escondidas num "pool" fora do fluxo
  // (não dentro do painel): cada uma guarda seu estado interno (rolagem, filtros, seleção) entre uma troca de
  // página e outra, porque `PainelLateral.mostrarConteudo` reparenta o nó vivo — nunca clona, nunca desmonta.
  // Quem enche esses contêineres com conteúdo de verdade é `main.ts`, depois que `montarShell` devolve os
  // campos do `Shell` (ver `painelEsq`, `painelPesos` etc. no retorno, embaixo); aqui eles nascem vazios.
  const pool = criar("div", "iea-pool");
  pool.hidden = true;
  shell.append(pool);

  const conteudoPesos = criar("div");
  const conteudoRanking = criar("div");
  const conteudoPlano = criar("div");
  const conteudoCadeias = criar("div");
  const conteudoAcesso = criar("div");
  const conteudoClusters = criar("div");
  const conteudoAptidao = criar("div");
  const conteudoPanorama = criar("div");
  // O painel de obras só monta depois do cenário (precisa dos corredores), e a página abre no boot: sem este
  // texto o primeiro quadro mostraria um painel vazio com título, e ninguém saberia se está carregando ou quebrou.
  const conteudoObras = criar("div");
  conteudoObras.textContent = "Preparando as obras de perenização…";
  // Mesma razão das obras: o simulador só existe depois do cenário.
  const conteudoInterdicao = criar("div");
  conteudoInterdicao.textContent = "Preparando a simulação de interdição…";
  const conteudoProveniencia = criar("div");
  const conteudoRelacoes = criar("div");
  conteudoRelacoes.textContent = "Preparando a página Relações…";
  pool.append(conteudoRelacoes);
  pool.append(conteudoObras, conteudoInterdicao, conteudoPesos, conteudoRanking, conteudoPlano, conteudoCadeias, conteudoAcesso, conteudoClusters, conteudoAptidao, conteudoPanorama, conteudoProveniencia);

  /**
   * Fecha o que estiver na tela agora — o × sempre fecha o painel de vez (seu `aria-label`, em
   * PainelLateral.ts, é "Fechar painel"; nenhum ramo deixa uma página aberta por trás). A lente, se houver,
   * SEMPRE restaura primeiro — não importa o que o painel esteja mostrando agora: a barra de lentes fica
   * visível o tempo todo, independente do painel, então uma lente pode acender com a Proveniência aberta
   * (hoje isso já fecha a Proveniência no mesmo instante, por força da invariante de `escreverCampos` em
   * store.ts — I1 da revisão final — mas o `if` abaixo cobre também o caso sem lente, Proveniência aberta
   * sozinha). Fechar com `atualizar({ provenienciaAberta: false })` antes de restaurar a lente apagaria a
   * lente como efeito colateral de QUALQUER escrita bem-sucedida (`atualizar`: "mexer apaga a lente"), sem
   * nunca chamar `restaurarEstadoAnterior()` — e `filtros`/`cadeia`/`limiarDistM`/`camadasVisiveis` ficariam
   * presos no que a lente deixou, nunca devolvidos ao que o usuário tinha antes. Por isso: lente primeiro
   * (ela já restaura `pagina`, que é campo do instantâneo); Proveniência depois, só se ainda estiver aberta;
   * e por fim `pagina` SEMPRE volta a `null`, havendo lente ou não — com lente, `lenteAtiva` já está `null`
   * e `sairDaLente()` já deixou os outros controles no lugar certo, então este último `atualizar` só fecha o
   * painel, sem reacender nem reapagar nada (a lente já se foi).
   */
  const fecharAtual = (): void => {
    const tinhaLente = store.lenteAtiva !== null;
    if (tinhaLente) sairDaLente();
    if (store.provenienciaAberta) {
      atualizar({ provenienciaAberta: false });
      return;
    }
    atualizar({ pagina: null });
  };

  const painel = montarPainelLateral({ aoFechar: fecharAtual });
  mapContainer.append(painel.elemento);

  // --- Zonas de resultado: direita (gráficos) e embaixo (tabelas) -------------------------------------------
  // Só aparecem para a página que as pediu (`zonasDaPagina`). O estado de cada uma — aberta, recolhida ou
  // ausente — fica escrito no mapa (`data-zona-dir`, `data-zona-baixo`, `data-painel-esq`) para o CSS tirar os
  // controles e os créditos do mapa da frente delas: um dono só da geometria, que é o CSS; aqui só se declara.
  const marcarZonasNoMapa = (): void => {
    const marcar = (chave: "zonaDir" | "zonaBaixo", z: typeof zonaDir): void => {
      if (z.visivel()) mapContainer.dataset[chave] = z.recolhida() ? "recolhida" : "aberta";
      else delete mapContainer.dataset[chave];
    };
    marcar("zonaDir", zonaDir);
    marcar("zonaBaixo", zonaBaixo);
  };
  const zonaDir = montarZona("dir", { aoAlternar: () => marcarZonasNoMapa() });
  const zonaBaixo = montarZona("baixo", { aoAlternar: () => marcarZonasNoMapa() });
  mapContainer.append(zonaDir.elemento, zonaBaixo.elemento);

  interface RegistroPagina {
    readonly id: PaginaId;
    readonly titulo: string;
    readonly conteudo: HTMLElement;
    readonly acao: HTMLButtonElement;
    /**
     * Remede/redesenha ao sair do pool escondido (só o Ranking tem, Task 5 — as outras seis páginas devolvem
     * só `desmontar` de `montarXPanel`, sem gancho). Começa `undefined`: quem monta o conteúdo de verdade do
     * Ranking (`montarRankingPanel`) é `main.ts`, DEPOIS de `montarShell` devolver os contêineres, então o
     * gancho só existe depois disso. `main.ts` o entrega de volta chamando `Shell.definirAoMostrarRanking`,
     * logo após montar — ver esse método no retorno desta função, mais embaixo.
     */
    aoMostrar?: () => void;
    /** Presente só nas páginas que já migraram para as três zonas (ver `zonasDaPagina`). */
    zonas?: ZonasRegistradas;
  }

  interface ZonasRegistradas extends ZonasDaPagina {
    readonly titulos: TitulosDasZonas;
    readonly opcoes: OpcoesDasZonas;
    /** No modo folhas não há espaço para zonas sobre o mapa: resultados e tabela descem para o painel, nestas seções. */
    readonly secaoResultados: HTMLElement;
    readonly secaoTabela: HTMLElement;
  }

  const registroPaginas: RegistroPagina[] = [
    { id: "pesos", titulo: TITULO_PESOS, conteudo: conteudoPesos, acao: acaoPesos },
    { id: "ranking", titulo: TITULO_RANKING, conteudo: conteudoRanking, acao: acaoRanking },
    { id: "plano", titulo: TITULO_PLANO, conteudo: conteudoPlano, acao: acaoPlano },
    { id: "cadeias", titulo: TITULO_CADEIAS, conteudo: conteudoCadeias, acao: acaoCadeias },
    { id: "acesso", titulo: TITULO_ACESSO, conteudo: conteudoAcesso, acao: acaoAcesso },
    { id: "clusters", titulo: TITULO_CLUSTERS_SHELL, conteudo: conteudoClusters, acao: acaoClusters },
    { id: "aptidao", titulo: TITULO_APTIDAO_SHELL, conteudo: conteudoAptidao, acao: acaoAptidao },
    { id: "panorama", titulo: TITULO_PANORAMA_SHELL, conteudo: conteudoPanorama, acao: acaoPanorama },
    { id: "obras", titulo: TITULO_OBRAS_SHELL, conteudo: conteudoObras, acao: acaoObras },
    { id: "interdicao", titulo: TITULO_INTERDICAO_SHELL, conteudo: conteudoInterdicao, acao: acaoInterdicao },
    { id: "relacoes", titulo: TITULO_RELACOES_SHELL, conteudo: conteudoRelacoes, acao: acaoRelacoes },
  ];
  // Referência estável à entrada do Ranking: `definirAoMostrarRanking` (no retorno) escreve nela depois que
  // `main.ts` monta o conteúdo de verdade — `aoMostrar` não é `readonly` em `RegistroPagina` por causa disto.
  const registroRanking = registroPaginas.find((r) => r.id === "ranking")!;

  for (const r of registroPaginas) {
    r.acao.addEventListener("click", () => {
      if (store.pagina === r.id) fecharAtual();
      else atualizar({ pagina: r.id, provenienciaAberta: false });
    });
  }

  // --- Proveniência ---------------------------------------------------------
  // A ficha PERDEU os dois pontos de entrada que tinha na moldura (o ícone da trilha e o botão do rodapé),
  // mas continua montada e ligada à store: `provenienciaAberta` ainda a mostra no painel lateral, então o
  // despacho por intenção — e qualquer caminho futuro — abre a mesma ficha, com o mesmo conteúdo.
  const abrirProvenienciaInterno = (): void => atualizar({ pagina: null, provenienciaAberta: true, selecionado: null });
  vincularProveniencia({ conteudo: conteudoProveniencia, expandir: abrirProvenienciaInterno, aberto: () => store.provenienciaAberta });

  // --- Modo folhas (tablet retrato) ----------------------------------------
  const consulta = window.matchMedia(CONSULTA_FOLHAS);
  const aplicarModo = (folhas: boolean): void => {
    shell.dataset["modo"] = folhas ? "folhas" : "lado-a-lado";
  };
  aplicarModo(consulta.matches);
  // Virar o tablet muda onde moram os resultados e a tabela (sobre o mapa ou dentro do painel): ressincroniza.
  consulta.addEventListener("change", (ev) => {
    aplicarModo(ev.matches);
    sincronizarPainel();
  });

  // --- Tema -----------------------------------------------------------------
  const rotuloTema = (): void => {
    const escuro = temaEfetivo(store.tema) === "escuro";
    botaoTema.setAttribute("aria-label", escuro ? "Alternar tema: escuro ativo, mudar para claro" : "Alternar tema: claro ativo, mudar para escuro");
    botaoTema.title = botaoTema.getAttribute("aria-label") ?? "";
    botaoTema.replaceChildren(icone(...(escuro ? ICONE_LUA : ICONE_SOL)));
  };
  sincronizarTema();
  rotuloTema();
  window
    .matchMedia("(prefers-color-scheme: dark)")
    .addEventListener("change", () => {
      if (store.tema !== "sistema") return;
      sincronizarTema();
      rotuloTema();
    });
  botaoTema.addEventListener("click", () => atualizar({ tema: temaEfetivo(store.tema) === "escuro" ? "claro" : "escuro" }));
  let temaAnterior = store.tema;
  assinar((e) => {
    if (e.tema === temaAnterior) return;
    temaAnterior = e.tema;
    sincronizarTema(e.tema);
    rotuloTema();
  });

  // --- O que aparece no painel, e o aria-pressed de cada ícone da trilha ---
  // Mostra a página ou a Proveniência (nunca as duas: `atualizar` do item acima garante exclusão mútua) e
  // chama `aoMostrar`, se a entrada tiver um (só o Ranking, e só no dia em que algo o ligar — ver comentário
  // em `RegistroPagina` acima). Sem nenhuma das duas, o painel some.
  const mostrarPagina = (alvo: RegistroPagina): void => {
    const z = alvo.zonas;
    if (z === undefined) {
      painel.mostrarConteudo(alvo.titulo, alvo.conteudo);
      return;
    }
    if (shell.dataset["modo"] === "folhas") {
      z.secaoResultados.append(z.resultados);
      z.secaoTabela.append(z.tabela);
      painel.mostrarConteudo(alvo.titulo, alvo.conteudo, z.secaoResultados, z.secaoTabela);
      return;
    }
    painel.mostrarConteudo(alvo.titulo, alvo.conteudo);
    zonaDir.mostrar(z.titulos.resultados, z.resultados);
    zonaBaixo.mostrar(z.titulos.tabela, z.tabela);
  };

  // --- Página Relações: liberação por sessão (D-061) --------------------------
  // Enterprise: só com sessão. Local (só em `vite dev`): sempre. Sem as tabelas configuradas: nunca. O ícone entra no
  // FIM da trilha quando a página é liberada e sai quando deixa de ser; uma URL com `?rel=` só abre a página depois da
  // liberação, e uma vez só (a primeira vez que ela acontece).
  const configRelacoes = configDeRelacoes(import.meta.env, import.meta.env.DEV);
  let relacoesLiberadasAgora = relacoesLiberadas(sessaoDoPortal() !== null, configRelacoes);
  let urlDeRelacoesAplicada = false;
  function aplicarAcessoRelacoes(temSessao: boolean): void {
    relacoesLiberadasAgora = relacoesLiberadas(temSessao, configRelacoes);
    if (!relacoesLiberadasAgora) {
      acaoRelacoes.remove();
      if (store.pagina === "relacoes") atualizar({ pagina: null });
      return;
    }
    if (acaoRelacoes.parentElement !== grupoPaginas) grupoPaginas.append(acaoRelacoes);
    if (urlDeRelacoesAplicada) return;
    urlDeRelacoesAplicada = true;
    const daUrl = consultaDaUrl(window.location.search);
    if (daUrl !== null) atualizar({ pagina: "relacoes", provenienciaAberta: false, consultaRelacoes: daUrl.pilha, filtroRelacoes: daUrl.filtro });
  }

  const sincronizarPainel = (): void => {
    // Sem liberação, Relações não abre por caminho nenhum (lente, assistente, URL): a página fecha antes de aparecer.
    // Só o shell que está na tela decide (um shell desmontado que ainda ouça a store não fecha a página de outro).
    if (store.pagina === "relacoes" && !relacoesLiberadasAgora && shell.isConnected) {
      atualizar({ pagina: null });
      return;
    }
    if (store.provenienciaAberta) {
      painel.mostrarConteudo(TITULO_PROVENIENCIA, conteudoProveniencia);
    } else if (store.pagina !== null) {
      const alvo = registroPaginas.find((r) => r.id === store.pagina);
      if (alvo) {
        mostrarPagina(alvo);
        alvo.aoMostrar?.();
      } else {
        painel.esconder();
      }
    } else {
      painel.esconder();
    }
    // Zona sem página que a peça some; e o painel da esquerda só estreita quando as zonas estão de fato na tela.
    const paginaComZonas = !store.provenienciaAberta && store.pagina !== null && registroPaginas.find((r) => r.id === store.pagina)?.zonas !== undefined;
    if (!paginaComZonas || shell.dataset["modo"] === "folhas") {
      zonaDir.esconder();
      zonaBaixo.esconder();
      delete mapContainer.dataset["painelEsq"];
      delete mapContainer.dataset["tabela"];
    } else {
      // Relações: o grafo é o assunto da página, então o painel da esquerda fica LARGO (D-061).
      mapContainer.dataset["painelEsq"] = store.pagina === "relacoes" ? "largo" : "estreito";
      const tabela = registroPaginas.find((r) => r.id === store.pagina)?.zonas?.opcoes.tabela;
      if (tabela === "ate-resultados") mapContainer.dataset["tabela"] = tabela;
      else delete mapContainer.dataset["tabela"];
    }
    marcarZonasNoMapa();
    const paginaMostrada = store.provenienciaAberta ? null : store.pagina;
    for (const r of registroPaginas) r.acao.setAttribute("aria-pressed", String(r.id === paginaMostrada));
  };

  // --- Página inicial: a calibração nasce aberta ---------------------------
  const paginaInicial = store.pagina ?? PAGINA_PADRAO;
  atualizar({ pagina: paginaInicial });

  // --- Mudança de página/Proveniência via store (trilha, lentes, assistente, X do painel) ------
  // Nada aqui pode dessincronizar do `store` como as janelas antigas podiam (a Task 7 existe por isto): o
  // painel não tem `hidden` próprio que alguém mexa por fora — só `sincronizarPainel` escreve nele, e só a
  // partir do que a store diz agora. Por isso basta UMA assinatura central, com guarda de igualdade na dupla
  // (pagina, provenienciaAberta); não existe mais o caso (ver o antigo "Lente ativa também mostra a janela")
  // de uma lente re-despachar a MESMA página com a janela escondida por fora — sem janela própria, não há
  // "escondida por fora" para re-sincronizar.
  let paginaVista = store.pagina;
  let provenienciaVista = store.provenienciaAberta;
  sincronizarPainel();
  assinar((e) => {
    if (e.pagina === paginaVista && e.provenienciaAberta === provenienciaVista) return;
    paginaVista = e.pagina;
    provenienciaVista = e.provenienciaAberta;
    sincronizarPainel();
  });

  // Relações: a sessão lembrada já vale agora; a confirmada pelo portal chega depois e só AMPLIA o acesso (sair do
  // portal recarrega a página, então não há rebaixamento a fazer aqui).
  if (relacoesLiberadasAgora) aplicarAcessoRelacoes(sessaoDoPortal() !== null);
  if (AUTH_DISPONIVEL)
    void registrarAuthOpcional().then((sessao) => {
      if (sessao !== null) aplicarAcessoRelacoes(true);
    });

  // --- Contagem do plano no ícone ------------------------------------------
  const marcarPlano = (n: number): void => {
    contagemPlano.textContent = String(n);
    contagemPlano.hidden = n === 0;
    acaoPlano.setAttribute("aria-label", n > 0 ? `${TITULO_PLANO} (${n})` : TITULO_PLANO);
    acaoPlano.title = acaoPlano.getAttribute("aria-label") ?? "";
  };
  marcarPlano(store.plano.length);
  assinar((e) => marcarPlano(e.plano.length));

  /**
   * `main.ts` chama isto logo depois de montar o conteúdo de verdade do Ranking (`montarRankingPanel`), para
   * entregar o `aoMostrar` que `montarRankingPanel` devolve (Task 5) — ele remede a altura visível da lista ao
   * sair do pool escondido. Seguro chamar a qualquer momento depois que `montarShell` retornar: a entrada do
   * Ranking em `registroPaginas` já existe desde antes do retorno, então não há corrida de montagem possível.
   */
  const definirAoMostrarRanking = (fn: () => void): void => {
    registroRanking.aoMostrar = fn;
  };

  const zonasDaPagina = (id: PaginaId, titulos: TitulosDasZonas, opcoes: OpcoesDasZonas = {}): ZonasDaPagina => {
    const r = registroPaginas.find((p) => p.id === id);
    if (r === undefined) throw new Error(`Página sem registro no shell: ${id}`);
    if (r.zonas !== undefined) return r.zonas;
    const secao = (titulo: string): HTMLElement => {
      const s = criar("section", "iea-painel-esq__secao");
      const h = criar("h3", "iea-painel-esq__secao-titulo");
      h.textContent = titulo;
      s.append(h);
      return s;
    };
    r.zonas = {
      resultados: criar("div", "iea-zona__conteudo"),
      tabela: criar("div", "iea-zona__conteudo"),
      titulos,
      opcoes,
      secaoResultados: secao(titulos.resultados),
      secaoTabela: secao(titulos.tabela),
    };
    // A página pode já estar aberta (é a do boot, ou a store mudou antes de main.ts montar): mostra agora.
    sincronizarPainel();
    return r.zonas;
  };

  return {
    zonasDaPagina,
    mapContainer,
    trilha,
    sobreposicao,
    janelas,
    painelEsq: conteudoRanking,
    painelPesos: conteudoPesos,
    painelPlano: conteudoPlano,
    painelCadeias: conteudoCadeias,
    painelAcesso: conteudoAcesso,
    painelClusters: conteudoClusters,
    painelAptidao: conteudoAptidao,
    painelPanorama: conteudoPanorama,
    painelObras: conteudoObras,
    painelInterdicao: conteudoInterdicao,
    painelRelacoes: conteudoRelacoes,
    aplicarAcessoRelacoes,
    painelDir: conteudoProveniencia,
    botaoAssistente,
    definirAoMostrarRanking,
  };
}

// Ponto de entrada. Boot assíncrono e não bloqueante (R-BOOT): mapa e malha municipal aparecem de imediato;
// UPAs, rotas e sedes chegam quando o cenário resolve. A seed padrão é buscada como artefato gerado no build;
// só seeds alternativas são geradas aqui (síncrono, alguns segundos de CPU), sempre DEPOIS da primeira pintura.

import "./config/arcgis.config";
import { setAssetPath } from "@esri/calcite-components";
import "./styles/tokens.css";
import "./styles/app.css";
import "./styles/tailwind.css";
import { BUILD_COM_DIGEST, carregarCenarioParaTela } from "./data/repository";
import { ativarSelecaoPorClique, destacarUpa, limparSelecao, selecionarSegmento } from "./map/interactions";
import { ligarEstiloDasUpas } from "./map/estiloDasUpas";
import { ESCALA_DE_TROCA, montarAltimetria, montarCamadas, montarMalhaInicial } from "./map/layers/index";
import { criarMapView } from "./map/mapView";
import type MapView from "@arcgis/core/views/MapView.js";
import { ligarContextoDaPagina } from "./state/contextoDaPagina";
import { atualizarOverlayAcesso } from "./map/acessoOverlay";
import { atualizarOverlayCadeias, type DadosOverlay } from "./map/cadeiasOverlay";
import { atualizarOverlayClusters } from "./map/clustersOverlay";
import { atualizarOverlayAptidao } from "./map/aptidaoOverlay";
import { atualizarOverlayInterdicao } from "./map/interdicaoOverlay";
import { atualizarOverlayObras, enquadrarObra } from "./map/obrasOverlay";
import { recortarPelaRegional } from "./map/recorteRegional";
import { montarAssistente } from "./ui/common/Assistente";
import { ligarSincronia } from "./map/sincronia";
import { segmentosPontuados } from "./state/selectors";
import { assinar, atualizar, definirCenario, store } from "./state/store";
import { estadoInicialDaUrl } from "./state/urlState";
import type { LayerKey, ResultadoCamada } from "./providers/types";
import { atualizarProveniencia } from "./ui/panels/ProvenienciaPanel";
import { montarAcessoPanel, type DadosDoMapaAcesso } from "./ui/panels/AcessoPanel";
import { montarCadeiasPanel } from "./ui/panels/CadeiasPanel";
import { montarPesosPanel } from "./ui/panels/PesosPanel";
import { montarPlanoPanel } from "./ui/panels/PlanoPanel";
import { montarRankingPanel } from "./ui/panels/RankingPanel";
import { montarRotaCard, vincularRotaCard } from "./ui/panels/RotaCard";
import { coberturaDoMapa } from "./ui/coberturaDoMapa";
import { configDeRelacoes } from "./config/relacoes";
import { criarFonte } from "./providers/relacoesProvider";
import { montarShell } from "./ui/shell";

setAssetPath("/assets/calcite/"); // assets locais do Calcite, sem CDN (C-8)

/** Origem e aviso de cada camada já montada, no formato da ficha de proveniência. */
const camadasParaFicha = (m: ReadonlyMap<LayerKey, ResultadoCamada>) => {
  const r: Partial<Record<"municipios" | "rotas" | "upas" | "sedes", { origem: ResultadoCamada["origem"]; aviso?: string }>> = {};
  for (const chave of ["municipios", "rotas", "upas", "sedes"] as const) {
    const c = m.get(chave);
    if (c !== undefined) r[chave] = { origem: c.origem, ...(c.aviso === undefined ? {} : { aviso: c.aviso }) };
  }
  return r;
};

const marca = (nome: string): void => {
  performance.mark(`iea:${nome}`);
  console.info(`[IEA] ${nome}: ${Math.round(performance.now())} ms desde o início da navegação`);
};

/**
 * Cede o laço de eventos até depois de uma pintura. Aba em segundo plano não dispara `requestAnimationFrame`:
 * o teto de 250 ms evita que o boot fique parado esperando um quadro que não virá.
 */
const aposPintura = (): Promise<void> =>
  new Promise((ok) => {
    const teto = setTimeout(ok, 250);
    requestAnimationFrame(() =>
      setTimeout(() => {
        clearTimeout(teto);
        ok();
      }, 0),
    );
  });

async function iniciar(): Promise<void> {
  const raiz = document.getElementById("app");
  if (raiz === null) throw new Error("Elemento #app ausente em index.html");
  const { seed } = estadoInicialDaUrl(window.location.search);
  atualizar({ seed });

  // O CENÁRIO SAI NA FRENTE. Buscar e verificar o artefato não depende do mapa, do shell nem de camada nenhuma
  // — é rede mais um SHA-256 sobre o corpo —, e esperava a malha municipal pintar para só então começar: eram
  // ~1,5 s em série no meio do boot. Disparado aqui, corre junto com o shell e o mapa, e o `await` lá embaixo
  // encontra o trabalho feito. A promessa é SÓ disparada: quem trata o erro é aquele `await`, no lugar onde
  // sempre tratou. O `catch` vazio existe só para o intervalo entre o disparo e o `await` não virar
  // `unhandledrejection` no console da demonstração.
  const cenarioEmVoo = carregarCenarioParaTela(seed);
  cenarioEmVoo.catch(() => undefined);

  // O shell é síncrono: selo, chip e rodapé já estão na tela antes de o mapa existir (C-1, C-2).
  const { mapContainer, sobreposicao, painelEsq, painelPesos, painelPlano, painelCadeias, painelAcesso, painelClusters, painelAptidao, painelPanorama, painelObras, painelInterdicao, painelRelacoes, botaoAssistente, definirAoMostrarRanking, zonasDaPagina } =
    montarShell(raiz);
  /*
   * O assistente (Bloco X) sobe COM O SHELL, e não depois do mapa como os painéis pesados.
   *
   * Ele é leve — uma tabela de palavras, sem SDK e sem Plot —, e o que ele faz é DESPACHAR: cada
   * resposta dele abre uma página e acende uma lente pelo `aplicarIntencao`. Montá-lo tarde deixaria o
   * botão da barra na tela sem nada atrás durante os segundos do cenário, que é pior que não tê-lo.
   */
  const assistente = montarAssistente(sobreposicao);
  botaoAssistente.addEventListener("click", () => {
    assistente.alternar();
    botaoAssistente.setAttribute("aria-expanded", String(assistente.aberto()));
  });
  botaoAssistente.setAttribute("aria-expanded", "false");
  // Três zonas: perfis e critérios no painel, o efeito da calibração à direita, o ranking de trechos embaixo.
  montarPesosPanel(painelPesos, { zonas: zonasDaPagina("pesos", { resultados: "Efeito da calibração", tabela: "Ranking de trechos" }) });
  atualizarProveniencia({ seed, buildComDigest: BUILD_COM_DIGEST });
  // Ranking (FR-041 a FR-049) e plano (FR-038, FR-039): falam com a store e sobem já com o shell (R-BOOT); o mapa só
  // executa o que a seleção pede, e só existe depois. Da lista, a câmera centraliza e mantém a escala (FR-046).
  let mapa: MapView | undefined;
  const selecionarDaLista = (id: string): void => {
    if (mapa === undefined) atualizar({ selecionado: id });
    else selecionarSegmento(mapa, id, { zoom: "manter" });
  };
  // `aoMostrar` (Task 5) remede a altura visível da lista ao sair do pool escondido do painel único (Task 7):
  // o shell chama este gancho sempre que o Ranking fica visível, incluindo a primeira vez.
  // Três zonas: filtros no painel, resumo por classe à direita, a lista embaixo (linhas de uma linha só).
  definirAoMostrarRanking(
    montarRankingPanel(painelEsq, { aoSelecionar: selecionarDaLista, zonas: zonasDaPagina("ranking", { resultados: "Ranking de trechos: resumo", tabela: "Trechos, do maior para o menor" }) }).aoMostrar,
  );
  // Três zonas: o que é o plano e as ações no painel, os totais à direita, os trechos embaixo.
  montarPlanoPanel(painelPlano, { aoSelecionar: selecionarDaLista, zonas: zonasDaPagina("plano", { resultados: "Plano de perenização: totais", tabela: "Trechos do plano" }) });
  // Escoamento por cadeia (FR-051 a FR-058): o painel calcula, o mapa desenha. A sobreposição é uma camada de gráficos
  // que só entra DEPOIS das camadas do cenário (a ordem de z delas conta os ids presentes): até lá, guarda o último pedido.
  let dadosCadeias: DadosOverlay | null = null;
  let camadasProntas = false;
  montarCadeiasPanel(painelCadeias, {
    // Três zonas: cadeia e limiar no painel; leitura, comparação e sequência à direita; as tabelas embaixo.
    zonas: zonasDaPagina("cadeias", { resultados: "Escoamento por cadeia: resultado", tabela: "Propriedades não atendidas" }),
    aoSelecionar: selecionarDaLista,
    aoDestacarUpa: (id) => {
      if (mapa !== undefined) destacarUpa(mapa, id);
    },
    aoAtualizarMapa: (dados) => {
      dadosCadeias = dados;
      if (mapa !== undefined && camadasProntas) atualizarOverlayCadeias(mapa, dados);
    },
  });
  // Cobertura de serviços (FR-061 a FR-070): mesma divisão, sobreposição própria e a mesma espera pelas camadas.
  let dadosAcesso: DadosDoMapaAcesso | null = null;
  montarAcessoPanel(painelAcesso, {
    // Três zonas: município, tempo e velocidades no painel; contagem e legenda à direita; a tabela embaixo.
    zonas: zonasDaPagina("acesso", { resultados: "Cobertura de serviços: resultado", tabela: "Cobertura por município" }),
    aoAtualizarMapa: (dados) => {
      dadosAcesso = dados;
      if (mapa !== undefined && camadasProntas) atualizarOverlayAcesso(mapa, dados);
    },
  });
  marca("shell montado");

  const view = await criarMapView(mapContainer, sobreposicao);
  mapa = view;
  marca("mapa pronto");
  const malha = await montarMalhaInicial(view, seed);
  atualizarProveniencia({ camadas: camadasParaFicha(new Map([["municipios", malha]])) });
  await view.whenLayerView(malha.layer);
  await aposPintura();
  marca("malha municipal pintada");

  ativarSelecaoPorClique(view);
  // Ficha da rota (FR-031 a FR-037): cartão ancorado ao trecho, sobre o mapa; segue `store.selecionado`.
  vincularRotaCard(
    montarRotaCard(view, sobreposicao, {
      aoVerNoMapa: (id) => selecionarSegmento(view, id),
      aoDestacarUpa: (id) => destacarUpa(view, id),
    }),
  );
  let selAnterior = store.selecionado;
  assinar((e) => {
    if (e.selecionado === selAnterior) return;
    selAnterior = e.selecionado;
    if (e.selecionado === null) limparSelecao(view);
  });

  await aposPintura();
  const { cenario, origem, verificacao } = await cenarioEmVoo;
  marca(`cenário pronto (${origem}${verificacao === undefined ? "" : `, verificação ${verificacao}`}): ${cenario.segmentos.length} segmentos, ${cenario.nos.length} nós`);
  atualizarProveniencia({ cenario: { origem, ...(verificacao === undefined ? {} : { verificacao }) } });
  // A store recebe os segmentos ANTES das camadas: a de rotas nasce com o score gravado (pesos salvos ou padrão).
  definirCenario(cenario.segmentos);
  const montadas = await montarCamadas(view, cenario, new Map([["municipios", malha]]), segmentosPontuados());
  atualizarProveniencia({ camadas: camadasParaFicha(montadas) });
  camadasProntas = true;
  atualizarOverlayCadeias(view, dadosCadeias);
  atualizarOverlayAcesso(view, dadosAcesso);
  // A base de cada página (2026-11-23): depois das camadas, porque `chrome.ts` só iguala o que já existe no mapa.
  ligarContextoDaPagina();
  // Limites das propriedades: cor pelo atributo escolhido e escala conforme a página (ver `map/estiloDasUpas.ts`).
  ligarEstiloDasUpas(view, ESCALA_DE_TROCA);
  // A camada de REFERÊNCIA dos limites do IBGE saiu do mapa (2026-11-10). Ela desenhava exatamente o mesmo
  // contorno que a camada analítica "Municípios" já desenha — a análise corre sobre estes limites desde que o
  // Voronoi foi aposentado (D-004/D-006) —, então a lista de Camadas trazia duas entradas para um contorno só
  // e a tela, dois traços sobrepostos. Era conferência de proveniência virada em ruído.
  // `map/layers/limitesIbge.ts` fica no repositório, com seus testes: o dado congelado não mudou, e a ficha de
  // Proveniência continua dizendo de onde o contorno vem.
  // Clusters (FR-071 a FR-078): módulo pesado (DBSCAN), montado por import() dinâmico (C-8) depois das camadas. O mapa já
  // existe aqui, então o painel desenha de imediato; focar um cluster centraliza a câmera mantendo uma escala próxima.
  void import("./ui/panels/ClustersPanel")
    .then(({ montarClustersPanel }) =>
      montarClustersPanel(painelClusters, {
        // Três zonas: porte e parâmetros no painel; cartões e perfil à direita; a tabela dos clusters embaixo.
        zonas: zonasDaPagina("clusters", { resultados: "Clusters de porte: resultado", tabela: "Lista dos clusters" }, { tabela: "ate-resultados" }),
        aoFocar: (centroide) => {
          void view.goTo({ center: [centroide[0], centroide[1]], zoom: 11 }).catch(() => undefined);
        },
        aoAtualizarMapa: (dados) => atualizarOverlayClusters(view, dados),
      }),
    )
    .catch((e: unknown) => avisarFalhaDePainel(painelClusters, "o painel de clusters", e));
  // Aptidão e risco (FR-079 a FR-090, Bloco H): módulo pesado por import() dinâmico (C-8). O hillshade (FR-087) liga
  // o marcador de altimetria, que por sua vez adiciona o relevo público (a análise não depende dele — FR-088).
  void import("./ui/panels/AptidaoPanel")
    .then(({ montarAptidaoPanel }) =>
      montarAptidaoPanel(painelAptidao, {
        // Primeira página no layout em três zonas (orientação do Raul): filtros no painel, matriz e histograma à
        // direita, a lista das propriedades embaixo.
        zonas: zonasDaPagina("aptidao", { resultados: "Aptidão e risco: resultados", tabela: "Propriedades da seleção" }),
        aoFocar: (centroide) => {
          void view.goTo({ center: [centroide[0], centroide[1]], zoom: 14 }).catch(() => undefined);
        },
        aoAtualizarMapa: (dados) => atualizarOverlayAptidao(view, dados),
        // Um dono só (D-026): o relevo ao fundo É a camada de altimetria, então isto escreve na STORE e o
        // assinante do mapa move a camada. Escrever `layer.visible` aqui criava um segundo dono — e o
        // assinante desfazia a mudança em seguida, deixando o botão aceso sobre um relevo que nunca aparecia.
        aoAlternarHillshade: (ligado) => atualizar({ camadasVisiveis: { ...store.camadasVisiveis, altimetria: ligado } }),
      }),
    )
    .catch((e: unknown) => avisarFalhaDePainel(painelAptidao, "o painel de aptidão", e));
  // Panorama (Bloco V, V-006): módulo pesado por import() dinâmico (C-8) — o Observable Plot viaja com ele,
  // e nenhuma página de boot desenha gráfico. Monta DEPOIS das camadas porque lê o cenário já carregado:
  // montado antes, `cenarioAtual()` geraria um cenário inteiro no navegador só para desenhar seis figuras.
  // O mapa do Panorama é só a mancha em hexágonos (única camada à mostra, ver `contextoDaPagina`): clicar numa figura
  // filtra os hexágonos e aproxima a vista, como as obras fazem com a estrada.
  void Promise.all([import("./ui/panels/PanoramaPanel"), import("./map/panoramaOverlay"), import("./map/obrasOverlay")])
    .then(([{ montarPanoramaPanel }, { atualizarOverlayPanorama }, { enquadrarObra }]) =>
      // Três zonas: introdução e índice no painel, as seis figuras à direita, a tabela por município embaixo.
      montarPanoramaPanel(painelPanorama, {
        zonas: zonasDaPagina("panorama", { resultados: "Panorama: figuras", tabela: "Cada município contra a média" }),
        aoAtualizarMapa: (dados) => atualizarOverlayPanorama(view, dados),
        aoEnquadrar: (paths) => enquadrarObra(view, paths, coberturaDoMapa(mapContainer)),
      }),
    )
    .catch((e: unknown) => avisarFalhaDePainel(painelPanorama, "o panorama", e));
  // Obras de perenização (H1): import() dinâmico (C-8) — traz o agrupamento em corredores e o grafo. Monta
  // depois das camadas porque lê o cenário carregado. A página abre no boot (PAGINA_PADRAO), então este é o
  // painel que o gestor vê primeiro: ele desenha o plano padrão (100 km) no mapa assim que monta.
  void import("./ui/panels/ObrasPanel")
    .then(({ montarObrasPanel }) =>
      montarObrasPanel(painelObras, {
        // Três zonas: controles no painel, o resultado do plano à direita, a tabela das obras embaixo.
        zonas: zonasDaPagina("obras", { resultados: "Obras de perenização: resultado", tabela: "Lista das obras" }),
        aoAtualizarMapa: (dados) => atualizarOverlayObras(view, dados),
        // O enquadramento reserva o que o painel e as zonas tapam, medido na hora do clique.
        aoEnquadrar: (paths) => enquadrarObra(view, paths, coberturaDoMapa(mapContainer)),
      }),
    )
    .catch((e: unknown) => avisarFalhaDePainel(painelObras, "as obras de perenização", e));
  // Interdição de vias: "e se esta via fechar?". import() dinâmico (C-8) — traz o simulador de caminho mínimo.
  // Monta junto das obras, mas só EXAMINA a malha quando a página abre: ~2,5 s de cálculo que a primeira tela
  // não precisa pagar. O enquadramento reserva o que o painel e as zonas cobrem, como o das obras.
  void import("./ui/panels/InterdicaoPanel")
    .then(({ montarInterdicaoPanel }) =>
      montarInterdicaoPanel(painelInterdicao, {
        // Três zonas: a lista de vias no painel, o efeito à direita, as propriedades afetadas embaixo.
        zonas: zonasDaPagina("interdicao", { resultados: "Efeito da interdição", tabela: "Propriedades afetadas" }, { tabela: "ate-resultados" }),
        aoAtualizarMapa: (dados) => atualizarOverlayInterdicao(view, dados),
        aoEnquadrar: (paths) => enquadrarObra(view, paths, coberturaDoMapa(mapContainer)),
      }),
    )
    .catch((e: unknown) => avisarFalhaDePainel(painelInterdicao, "a interdição de vias", e));
  // Relações (D-061): análise por grafo, liberada só com sessão (o shell decide quem vê o ícone). Monta só quando há
  // fonte: as tabelas publicadas no Enterprise ou, em `vite dev`, os CSV locais. import() dinâmico (C-8): o d3 do grafo
  // e a página não pesam no boot. A página só consulta a fonte quando é aberta.
  const fonteRelacoes = criarFonte(configDeRelacoes(import.meta.env, import.meta.env.DEV));
  if (fonteRelacoes !== null) {
    const zonasRelacoes = zonasDaPagina("relacoes", { resultados: "Relações: nó selecionado", tabela: "Propriedades relacionadas" });
    void Promise.all([import("./ui/panels/RelacoesPanel"), import("./map/relacoesOverlay")])
      .then(([{ montarRelacoesPanel }, { atualizarOverlayRelacoes, enquadrarRelacoes }]) =>
        montarRelacoesPanel(painelRelacoes, {
          fonte: fonteRelacoes,
          zonas: zonasRelacoes,
          aoAtualizarMapa: (dados) => atualizarOverlayRelacoes(view, dados),
          aoEnquadrar: (dados) => enquadrarRelacoes(view, dados, coberturaDoMapa(mapContainer)),
        }),
      )
      .catch((e: unknown) => avisarFalhaDePainel(painelRelacoes, "a página Relações", e));
  }
  // Rota A→B (Bloco W) NÃO é mais montada (2026-11-10): a página pedia dois cliques no mapa para devolver
  // um caminho que o gestor não usa para decidir nada — a pergunta do IEA é "qual obra priorizar", não
  // "como vou daqui até ali". A página, o overlay e o Network Analysis foram removidos; o motor de caminho
  // mínimo (`domain/rota.ts`) ficou, porque a simulação de interdição o consome.
  const rotas = montadas.get("rotas");
  if (rotas !== undefined) {
    ligarSincronia(view, rotas.layer);
    // Recorte da malha viária pelo contorno dos 24 municípios (ver `map/recorteRegional.ts`): a base do OSM
    // vem de um recorte RETANGULAR e transbordava a mancha municipal por todos os lados. Não é aguardado —
    // um filtro de vista que demore não pode segurar o boot — e não altera a análise, só o que é desenhado.
    void recortarPelaRegional(view, rotas.layer, cenario.municipios);
  }
  await Promise.all((view.map?.layers.toArray() ?? []).map((l) => view.whenLayerView(l)));
  await aposPintura();
  marca("camadas do cenário no mapa");
  // Altimetria (FR-015): opcional e fora do caminho crítico. Não é aguardada: um item lento não segura nada.
  const mapaSdk = view.map;
  if (mapaSdk) {
    void montarAltimetria(mapaSdk, { verificar: (l) => view.whenLayerView(l) })
      .then((e) => marca(`altimetria: ${e.fonte}`))
      .catch((e: unknown) => console.warn("[IEA] falha inesperada na altimetria", e));
  }
}

/** Um painel que não monta não pode deixar a página em branco: o aviso fica no lugar dele, além do console. */
function avisarFalhaDePainel(container: HTMLElement, oQue: string, e: unknown): void {
  console.warn(`[IEA] falha ao montar ${oQue}`, e);
  const aviso = document.createElement("p");
  aviso.setAttribute("role", "alert");
  aviso.className = "iea-aviso-falha";
  aviso.textContent = `Não foi possível carregar ${oQue}. Recarregue a página; se persistir, avise a equipe.`;
  container.replaceChildren(aviso);
}

iniciar().catch((e: unknown) => console.error("[IEA] falha no boot", e));

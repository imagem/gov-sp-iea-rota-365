// Montagem do CONTEÚDO da ficha de proveniência (FR-110, FR-113): função pura das entradas de estado, sem DOM.
// É o que torna a demonstração honesta: cada frase aqui vem de uma decisão registrada em DECISIONS.md ou de um
// estado real do aplicativo. Nada é afirmado além do que o código faz (ver D-012 e D-014).

import type { ModoVerificacao } from "../../data/artefato";
import type { OrigemCenario } from "../../data/repository";
import { SEED_PADRAO } from "../../config/app.config";
import { rotuloVintage } from "../../domain/vintage";
import type { EstadoAltimetria } from "../../map/layers/altimetriaLayer";
import type { OrigemCamada } from "../../providers/types";

export type ChaveDeLinha = "altimetria" | "municipios" | "rotas" | "upas" | "sedes";

export interface EntradaProveniencia {
  seed: number;
  /** Ausente enquanto o cenário não resolveu (R-BOOT: a ficha pode ser aberta antes). */
  cenario?: { origem: OrigemCenario; verificacao?: ModoVerificacao };
  /** O build injetou o digest do artefato? (`BUILD_COM_DIGEST`). Sem ele a conferência contra o build é pulada. */
  buildComDigest: boolean;
  altimetria: EstadoAltimetria;
  camadas: Partial<Record<Exclude<ChaveDeLinha, "altimetria">, { origem: OrigemCamada; aviso?: string }>>;
  hoje: Date;
}

export type Vintage = { tipo: "lupa"; rotulo: string } | { tipo: "texto"; texto: string };

export interface LinhaCamada {
  chave: ChaveDeLinha;
  nome: string;
  origem: string;
  geometria: string;
  vintage: Vintage;
  /** O que faria isso em produção (FR-113). */
  producao: string;
  aviso?: string;
}

export interface LinhaAnalise {
  analise: string;
  nestaDemo: string;
  producao: string;
}

export interface Secao {
  id: "cenario" | "altimetria" | "base-real" | "limitacoes";
  titulo: string;
  itens: string[];
}

export interface Ficha {
  camadas: LinhaCamada[];
  analises: LinhaAnalise[];
  secoes: Secao[];
}

export const CAP_NETWORK_ANALYST = "ArcGIS Network Analyst";
export const CAP_SERVICE_AREA = "ArcGIS Network Analyst (Service Area)";
export const CAP_SPATIAL_STATISTICS = "ArcGIS Spatial Statistics";
export const CAP_ELEVACAO = "ArcGIS Spatial Analyst / Image Analyst";

/** Atribuição do OpenStreetMap (ODbL, C-14): permanente na interface. Idêntica à do cabeçalho de `viaria.json`. */
export const ATRIBUICAO_OSM = "© colaboradores do OpenStreetMap";
/** Atribuição do Copernicus DEM. Idêntica à do cabeçalho de `relevo.json`; um teste confere as duas. */
export const ATRIBUICAO_COPERNICUS =
  "Contém dados Copernicus modificados. © DLR e.V. 2010-2014 e © Airbus Defence and Space GmbH 2014-2018, fornecidos sob COPERNICUS pela União Europeia e ESA; todos os direitos reservados.";

/** Frase de abertura da ficha: só afirma como simulado o que a tabela abaixo também trata como simulado. */
export const INTRODUCAO =
  "Os dados de negócio (produção, cadeias produtivas e equipamentos por propriedade) e o score são simulados. Os limites das propriedades (CAR/SICAR, autodeclarados), os limites municipais, as sedes, a malha viária e o relevo de base são dados públicos reais, congelados no repositório. O relevo exibido como camada no mapa, quando aparece, é um serviço externo real e serve só para leitura visual. Nomes de municípios e sedes são públicos. Esta ficha diz de onde vem cada camada, com fonte, licença e data, e o que faria o mesmo trabalho em produção.";

const AGUARDANDO = "aguardando o cenário";

function linhaDeCamada(
  e: EntradaProveniencia,
  chave: Exclude<ChaveDeLinha, "altimetria">,
  nome: string,
  simulada: { geometria: string; vintage: Vintage; producao: string },
  externa: { geometria: string; vintage: Vintage },
  /** Quando a origem embutida (`simulado` no resolvedor) é, nesta camada, dado público real: o rótulo a exibir. */
  real?: string,
): LinhaCamada {
  const r = e.camadas[chave];
  if (r === undefined) {
    return { chave, nome, origem: AGUARDANDO, geometria: "a definir quando a camada chegar", vintage: simulada.vintage, producao: simulada.producao };
  }
  const base = r.origem === "simulado" ? simulada : { ...externa, producao: simulada.producao };
  const origem = r.origem === "simulado" && real !== undefined ? real : r.origem;
  return { chave, nome, origem, ...base, ...(r.aviso === undefined ? {} : { aviso: r.aviso }) };
}

function linhaAltimetria(a: EstadoAltimetria): LinhaCamada {
  const producao = `${CAP_ELEVACAO} (altitude e declividade por propriedade sobre modelo digital de elevação)`;
  const nome = "Altimetria";
  switch (a.fonte) {
    case "living-atlas":
      return {
        chave: "altimetria", nome, origem: "externo (Living Atlas)",
        geometria: "Real (raster de serviço externo), só para leitura visual",
        vintage: { tipo: "texto", texto: "Sem base LUPA; data do serviço não consultada" }, producao,
      };
    case "carregada-sem-verificar":
      return {
        chave: "altimetria", nome, origem: "externo (Living Atlas), NÃO VERIFICADA",
        geometria: "Real (raster de serviço externo), só para leitura visual; a vista não confirmou a camada",
        vintage: { tipo: "texto", texto: "Sem base LUPA; data do serviço não consultada" }, producao,
      };
    case "hillshade-publico":
      return {
        chave: "altimetria", nome, origem: "externo (relevo público, substituto)",
        geometria: "Real (Esri World Hillshade), só para leitura visual",
        vintage: { tipo: "texto", texto: "Sem base LUPA; data do serviço não consultada" }, producao,
      };
    case "nenhuma":
      return {
        chave: "altimetria", nome, origem: "indisponível",
        geometria: "Nenhuma camada de relevo em uso",
        vintage: { tipo: "texto", texto: "Não se aplica" }, producao,
      };
  }
}

function camadas(e: EntradaProveniencia): LinhaCamada[] {
  const lupa: Vintage = { tipo: "lupa", rotulo: rotuloVintage(e.hoje) };
  const externa = { geometria: "Definida pela fonte externa configurada; não verificada aqui" };
  return [
    linhaAltimetria(e.altimetria),
    linhaDeCamada(e, "municipios", "Municípios",
      {
        geometria:
          "Real: limites oficiais do IBGE (API de malhas v3, qualidade intermediária, ou seja, generalizados), congelados em 2026-10-05; 24 municípios, 7.538 km². Dado público do IBGE, uso livre com citação da fonte. Junto à divisa a generalização pode deslocar o traçado em relação ao limite de maior detalhe",
        vintage: { tipo: "texto", texto: "Limites do IBGE, congelados em 2026-10-05" },
        producao: "Malha municipal oficial do IBGE em resolução completa, servida como feature service",
      },
      { ...externa, vintage: { tipo: "texto", texto: "Conforme a fonte externa" } },
      "público real (IBGE)"),
    linhaDeCamada(e, "rotas", "Rotas",
      {
        geometria:
          "Real: malha viária RURAL do OpenStreetMap (extrato Sudeste da Geofabrik, ODbL 1.0, extraído em 2026-10-07, EPSG:4326, escala variável de mapeamento colaborativo; 28.467 trechos, 15.113 km). Só as classes track, unclassified, tertiary, secondary e primary: a malha urbana (residential e service) ficou de fora. O revestimento é 22,6% inferido da classe da via, não medido (ver a seção de base real). O valor de produção agregado por trecho vem da produção simulada das propriedades",
        vintage: lupa,
        producao: `${CAP_NETWORK_ANALYST} (roteirização); áreas de serviço com ${CAP_SERVICE_AREA}`,
      },
      { ...externa, vintage: lupa },
      "público real (OpenStreetMap, ODbL)"),
    linhaDeCamada(e, "upas", "Propriedades rurais (UPAs)",
      {
        geometria:
          "Real: limites de 15.361 imóveis rurais do CAR/SICAR (Serviço Florestal Brasileiro), camada AREA_IMOVEL, 24 municípios da regional; área, módulo fiscal, classe fundiária e situação do cadastro vêm do CAR, que é AUTODECLARADO e não certificado. Produção, cadeia produtiva, valor e equipamentos por propriedade são SIMULADOS sobre esses limites; não há produtor nem proprietário nesta base",
        vintage: lupa,
        producao: `Base LUPA oficial da CATI; agrupamentos com ${CAP_SPATIAL_STATISTICS}`,
      },
      { ...externa, vintage: lupa },
      "geometria real (CAR/SICAR); produção simulada"),
    linhaDeCamada(e, "sedes", "Sedes urbanas",
      {
        geometria:
          "Real: IBGE BC250 2025, camada lml_posic_geo_localidade_p, escala 1:250.000, extraída em 2026-10-07 (dado público do IBGE, uso livre com citação da fonte). 21 das 24 coordenadas têm só 3 casas decimais (cerca de 100 m de quantização): não prometa precisão métrica",
        vintage: { tipo: "texto", texto: "BC250 2025, extraído em 2026-10-07" },
        producao: "Coordenadas oficiais das sedes na resolução completa da malha do IBGE",
      },
      { ...externa, vintage: { tipo: "texto", texto: "Conforme a fonte externa" } },
      "público real (IBGE BC250)"),
  ];
}

function analises(): LinhaAnalise[] {
  return [
    { analise: "Roteirização", nestaDemo: "Menor tempo por Dijkstra sobre a rede viária rural real do OpenStreetMap, no navegador", producao: CAP_NETWORK_ANALYST },
    {
      analise: "Isócronas (acessibilidade à sede)",
      nestaDemo: "Faixas de tempo e tempo máximo de deslocamento sobre o mesmo grafo viário rural real, no navegador (painel Cobertura de serviços)",
      producao: CAP_SERVICE_AREA,
    },
    {
      analise: "Agrupamentos (clusters)",
      nestaDemo: "Agrupamento por densidade no navegador (ainda não disponível nesta versão)",
      producao: CAP_SPATIAL_STATISTICS,
    },
    {
      analise: "Elevação e declividade",
      nestaDemo: "Atributo pré-computado por propriedade, amostrado no build do Copernicus DEM GLO-30 real (DSM, 30 m); a camada de relevo no mapa é só visual",
      producao: CAP_ELEVACAO,
    },
  ];
}

function secaoCenario(e: EntradaProveniencia): Secao {
  const itens: string[] = [];
  const c = e.cenario;
  if (c === undefined) {
    itens.push("Cenário: ainda carregando. O mapa e a malha municipal já estão na tela; propriedades, rotas e sedes chegam quando o cenário resolver.");
  } else if (c.origem === "artefato-de-build") {
    itens.push("Origem do cenário: artefato gerado no build (data/cenario-padrao.json), entregue como arquivo estático. O navegador o lê e não recalcula nada.");
    if (c.verificacao === "sem-hash-de-corpo") {
      itens.push(
        "Verificação do artefato: o hash do corpo não foi conferido, porque este navegador não oferece crypto.subtle (só há em contexto seguro: HTTPS ou localhost). Valem apenas o digest do cabeçalho e as contagens de registros, contra truncamento e mistura de arquivos.",
      );
    } else if (c.verificacao === "completa") {
      itens.push(
        "Verificação do artefato: o hash do corpo foi conferido contra o digest do cabeçalho (defesa contra truncamento e corrupção) e as contagens de registros conferem.",
      );
    }
    itens.push(
      e.buildComDigest
        ? "Versão do build: o digest do cabeçalho foi comparado ao digest deste build; um artefato de deploy anterior seria recusado."
        : "Versão do build: este build não trouxe digest, então a conferência contra a versão do build foi pulada e um artefato de deploy anterior não seria detectado. O modo \"completa\" não significa que a versão do build tenha sido conferida.",
    );
  } else {
    itens.push(
      "Origem do cenário: gerado no navegador, agora, a partir da seed. Nenhum artefato foi verificado: não há arquivo, hash nem digest a conferir.",
    );
  }

  // O texto de reprodutibilidade deriva da ORIGEM desta sessão, não da seed: senão o painel diria "gerado no build"
  // logo abaixo de "gerado no navegador" (o fallback), justamente quando os números não são os validados.
  const motivo =
    "funções de ponto flutuante como exponencial, logaritmo, seno e cosseno não dão resultados idênticos bit a bit em todos os motores JavaScript, e a variação chega a cerca de 0,2%";
  if (c === undefined) {
    itens.push(`Reprodutibilidade (D-010): a origem do cenário ainda não foi resolvida; ${motivo}.`);
  } else if (c.origem === "artefato-de-build") {
    itens.push(
      `Reprodutibilidade (D-010): esta sessão usa o artefato gerado no build. ${
        c.verificacao === "completa" && e.buildComDigest
          ? "As duas conferências descritas acima (hash do corpo e digest do build) foram feitas nesta sessão."
          : "Esta sessão não fez a verificação completa do arquivo (ver acima): os números vieram do artefato, sem que esta sessão confirme que são os gerados no build."
      } Por que não gerar no navegador: ${motivo}.`,
    );
  } else if (e.seed === SEED_PADRAO) {
    itens.push(
      `Reprodutibilidade (D-010): esta sessão gerou o cenário no navegador (o artefato do build não foi usado), mesmo sendo a seed padrão. Os números podem divergir cerca de 0,2% dos validados pela suíte de testes: ${motivo}.`,
    );
  } else {
    itens.push(
      `Seed alternativa (seed ${e.seed}, por ?seed=): esta sessão gerou o cenário no navegador, não pelo artefato do build. Os números dependem do motor JavaScript em uso e podem diferir em cerca de 0,2% dos de outro motor (D-010).`,
    );
  }
  return { id: "cenario", titulo: "Cenário e verificação", itens };
}

function secaoAltimetria(a: EstadoAltimetria): Secao {
  const motivo = a.motivo === undefined ? "" : ` Motivo: ${a.motivo}.`;
  const itens: string[] = [];
  switch (a.fonte) {
    case "living-atlas":
      itens.push(
        "Relevo em uso: Living Atlas. O item foi carregado e a vista da camada foi criada. Isso não prova que os tiles foram desenhados nem que o serviço respondeu para toda a regional.",
      );
      break;
    case "carregada-sem-verificar":
      itens.push(
        "Relevo: camada do Living Atlas carregada, mas NÃO VERIFICADA. Ninguém confirmou que a vista a criou; não a trate como o relevo do Living Atlas em uso.",
      );
      break;
    case "hillshade-publico":
      itens.push(`Relevo em uso: substituto público e gratuito (Esri World Hillshade), ligado pelo usuário no lugar do Living Atlas.${motivo}`);
      break;
    case "nenhuma":
      itens.push(`Relevo: nenhum em uso. O relevo público está disponível ao ligar a camada de altimetria.${motivo}`);
      break;
  }
  itens.push(
    "A análise altimétrica (aptidão por faixa de altitude e declividade) usa atributo pré-computado por propriedade, amostrado no build do Copernicus DEM GLO-30 congelado no repositório (ver a seção de base real). Nunca amostra o serviço de relevo em tempo real.",
  );
  return { id: "altimetria", titulo: "Altimetria", itens };
}

function secaoBaseReal(): Secao {
  return {
    id: "base-real",
    titulo: "Base pública real: fonte, licença e ressalvas",
    itens: [
      `Malha viária: OpenStreetMap, extrato Sudeste da Geofabrik, recortado no envelope da regional; licença ODbL 1.0; extraída em 2026-10-07; EPSG:4326. Atribuição, na introdução e nesta ficha: ${ATRIBUICAO_OSM}.`,
      "Rede de análise só RURAL: mantidas as classes track, unclassified, tertiary, secondary e primary; excluídas residential e service, que são malha urbana (62,4% das vias, mas só 38,4% dos km). A demonstração trata de estradas rurais e perenização; pavimentar rua de centro urbano não é o que o programa Melhor Caminho faz. Consequência: a rede não representa a circulação dentro das cidades.",
      "Revestimento INFERIDO, não medido: 22,6% dos trechos (6.438 de 28.467) não trazem a tag surface do OSM; 22.029 são observados. Quando a tag existe, ela vale; quando falta, vale a classe da via (primary, secondary, tertiary e residential: Pavimentada; unclassified: Cascalho; service e track: Terra). Isso importa porque a classe de superfície alimenta o custo de viagem, o fator F4 do score e a narrativa de perenização.",
      "Cascalho é quase todo inferido: cerca de 99,85% (só cerca de 6 trechos observados). Nesta demonstração, Cascalho significa via unclassified do OSM, não cascalho medido em campo. Não diluir isto na média de 22,6%.",
      "Sedes urbanas: IBGE BC250 2025, camada lml_posic_geo_localidade_p, escala 1:250.000, extraída em 2026-10-07, EPSG:4326; dado público do IBGE, uso livre com citação da fonte. 21 das 24 coordenadas têm só 3 casas decimais (cerca de 100 m de quantização), próximo da mediana de deslocamento contra as coordenadas antigas (cerca de 150 m): a precisão métrica a jusante não é garantida.",
      `Relevo: Copernicus DEM GLO-30 (DSM, 30 m), dois COGs públicos na AWS (copernicus-dem-30m), extraídos em 2026-10-07, EPSG:4326, média dos pixels em células de 0,0025°. É modelo de superfície: inclui copas e edificações. Faixa real da regional: 357 a 611 m; declividade máxima de trecho 11,96%. Limitação de cobertura: a grade amostrada termina na latitude -20,2°, e a borda norte da regional (uma faixa de cerca de 3,3 km em Palestina, ~20 km², 0,27% do território) fica acima dela — ali altitude e declividade NÃO foram amostradas, são EXTRAPOLADAS da célula de borda da grade. Alargar a grade está previsto para a etapa seguinte (H2-B). Licença: uso livre com atribuição (Termos de uso do Copernicus Data Space). ${ATRIBUICAO_COPERNICUS}`,
      "Propriedades: CAR/SICAR (Serviço Florestal Brasileiro), camada AREA_IMOVEL do estado de São Paulo, SIRGAS 2000, dado público (Lei 12.527/2011). Recorte pelos 24 códigos IBGE da regional: 17.276 imóveis, dos quais 16.177 ativos; saem os cancelados, suspensos e pendentes. Destes, 816 duplicatas quase totais (90% ou mais da área já coberta por imóvel mais antigo) foram removidas, restando 15.361, que somam 6.691 km² (88,8% do território municipal). Geometria simplificada a 3 m e gravada a 1,1 m de resolução.",
      "O CAR é AUTODECLARADO e NÃO certificado: a divisa é a que o declarante desenhou. A sobreposição parcial entre imóveis não foi corrigida: 713 propriedades têm mais de 20% da área sobre outro imóvel, e cada uma traz o percentual no campo de sobreposição. Não use estes limites como prova de domínio, divisa ou área legal.",
      "Produção por propriedade SIMULADA: o censo LUPA 2016/17 não publica dado por imóvel, então cadeia produtiva, produção, valor e equipamentos são sorteados sobre os imóveis reais, com preferência de cadeia por porte e por região. Não há ligação entre o código do CAR e produtor, cultura ou colheita reais. O chip de vintage LUPA 2016/17 e a defasagem em anos continuam valendo.",
      "Propriedades inalcançáveis: 0,18% das UPAs (28 de 15.361) não têm caminho até a sede. É propriedade da rede real, não defeito: o recorte da regional corta estradas na borda. A causa não foi medida no nível de propriedade, e esta ficha não a atribui a nada além disso. A categoria Inalcançável existe para dizer isso.",
      "Limitação conhecida do score: o teto de saturação de 15% de declividade do fator F4 nunca é atingido, porque a declividade real vai só a 11,96%. A renormalização é tarefa à parte e ainda não foi feita.",
    ],
  };
}

function secaoLimitacoes(): Secao {
  return {
    id: "limitacoes",
    titulo: "O que este dado simulado não é",
    itens: [
      "Malha municipal (D-006): os 24 limites são os oficiais do IBGE (qualidade intermediária, generalizada), com 7.538 km² no total e áreas de 92 a 808 km² (razão entre a maior e a menor de cerca de 8,8). A malha sintética que a antecedeu foi aposentada. Propriedades e rotas são atribuídas aos municípios por esses limites.",
      "Sedes (D-004): as coordenadas das 24 sedes são as do BC250 2025 do IBGE, com a quantização de 3 casas decimais descrita acima. O codIbge dos municípios é o código OFICIAL do IBGE (UF 35, São Paulo).",
      "Propriedades (D-062): o número (15.361) é o dos imóveis ativos do CAR na regional, não mais derivado da densidade do LUPA (D-007, aposentado). Somam 88,8% do território municipal, com área média de 43,6 ha e mediana de 17,3 ha: 58% são minifúndios (menos de 1 módulo fiscal), 32% pequenas, 9% médias e 2% grandes propriedades. É mais fracionado que o LUPA (média de 60,6 ha por UPA) porque o CAR registra imóveis, e não unidades de produção.",
      "Cadeias (D-009): cada uma das 8 cadeias tem ao menos 507 propriedades (3,3% do total). É um piso de demonstrabilidade, não é uma afirmação de fidelidade: hortaliças e ovos ficaram no piso. A distribuição real das cadeias é desigual.",
      "Valor (D-008): o score agrega o valor da produção (R$), não toneladas, porque toneladas de cadeias diferentes não são comparáveis. Os preços são indicativos, de meados da década de 2010; a calibração pelos totais do SIDRA fica para a etapa seguinte (H2-B).",
      "Distância à rota (D-016): na rede viária real, sobre os limites reais do CAR, a maior distância entre propriedade e rota reconhecida é 6.243 m (mediana de 270 m; 6,8% das propriedades a mais de 1 km). O limiar do painel de escoamento vai até 7.000 m; acima da maior distância a contagem de não atendidas é zero e descreve o cenário, não o território.",
      "Tempo até a sede (D-013): tempoSedeMin é ligeiramente subestimado para propriedades próximas de trechos longos, porque a distância percorrida pela via desde o ponto de projeção não é contada. Os números de pior caso (1.949 m, mediana de 207 m e p95 de 820 m) foram medidos na malha sintética anterior e não foram remedidos na rede real, que tem trechos de até 7,96 km; na rede real o tempo até a sede tem mediana de 27,2 min entre as propriedades alcançáveis.",
      "Agrupamentos (D-017): a varredura original do eps do DBSCAN foi medida na malha sintética e nenhum valor dela vale para esta base. Sobre os imóveis reais o padrão da classe Grande foi recalibrado de 3 km para 2,5 km (a 3 km a classe percola e vira um só agrupamento com 66% dela; a 2,5 km são 62 manchas, a maior com 5%); o da classe Pequena (1 km, 8 vizinhos) segue válido (152 manchas, a maior com 11%).",
    ],
  };
}

export function montarFicha(e: EntradaProveniencia): Ficha {
  return {
    camadas: camadas(e),
    analises: analises(),
    secoes: [secaoCenario(e), secaoAltimetria(e.altimetria), secaoBaseReal(), secaoLimitacoes()],
  };
}

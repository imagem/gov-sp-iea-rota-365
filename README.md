# IEA — Inteligência Territorial Rural CATI-SJRP

Demonstração de WebGIS para o **Instituto de Economia Agrícola (IEA)**, construída para explorar
cinco perguntas de negócio sobre a regional **CATI-SJRP** (24 municípios em torno de São José do
Rio Preto, SP):

1. Quais as rotas com o maior número de propriedades e volume de produção?
2. Quais as rotas com o maior número de propriedades por cadeia produtiva (ex.: laticínio, ovos)?
3. Quais propriedades estão a X minutos do centro urbano de um dado município?
4. Quais propriedades têm o maior número de equipamentos, área de produção e área total?
5. Quais propriedades estão numa faixa de altitude X–Y com uma cultura específica?

A aplicação roda inteiramente no navegador: um ranking de rotas rurais, explicável fator a fator,
cruzado com a malha viária, propriedades rurais (limites reais do CAR, produção simulada) e relevo da regional. Não há
backend — tudo é estático, e todo cálculo analítico é função pura sobre um cenário gerado uma vez.

## Capturas de tela

Todas com dado simulado (o selo "Dados simulados" aparece no topo de cada tela).

**Panorama da regional** — leitura agregada dos 24 municípios, com o mapa em hexágonos coloridos pelo valor médio por propriedade.

![Panorama da regional: mapa em hexágonos e valor da produção por município](pics/screenshot-1-panorama-regional.png)

**Interdição de vias** — ao fechar uma via, as propriedades ficam isoladas (vermelho) ou com desvio (âmbar), e as demais são esmaecidas no mapa.

![Interdição de vias: propriedades isoladas, desvios e efeito da via fechada](pics/screenshot-1-interdicao-vias.png)

**Relações** — análise por grafo: da cadeia produtiva às propriedades e corredores relacionados, com o realce correspondente no mapa.

![Relações: grafo da cadeia Café e propriedades relacionadas no mapa](pics/screenshot-1-relacoes.png)

![Relações: corredor selecionado e as cinco propriedades que ele atende](pics/screenshot-2-relacoes.png)

## Contexto do projeto

Este repositório nasceu de uma especificação original (mantida só localmente pela equipe, fora do git)
que construiu o motor analítico inteiro — score de rotas, ranking, plano de perenização, escoamento
por cadeia, cobertura de serviços, clusters de porte, aptidão e risco — sobre um **cenário 100%
sintético**: malha viária, limites municipais, sedes urbanas e relevo eram todos inventados por um
gerador aleatório semeado (determinístico, mas sem lastro no mundo real).

Um segundo ciclo de trabalho (documentado localmente, fora do git)
está substituindo essa geometria sintética por **dado público real**, sem alterar o motor analítico
em si — e, em paralelo, redesenhando a interface, hoje construída em Esri Calcite, para uma
linguagem visual mais limpa e própria do projeto. Veja [Estado atual e dado real vs. simulado](#estado-atual-e-dado-real-vs-simulado)
para o retrato exato de onde cada peça está.

**Por que isso importa:** um gestor do IEA precisa confiar no que a tela mostra. Por isso a
aplicação nunca esconde o que é simulado — há um selo permanente de "dado simulado" e uma **ficha de
proveniência** que declara, camada por camada, a origem, a escala e a defasagem de cada dado exibido
(o censo LUPA, referência de toda a produção agrícola do cenário, é de 2016/17).

### Arquitetura, em uma frase por camada

| Camada | Responsabilidade |
|---|---|
| `src/domain/` | Regras de negócio puras (score, ranking, grafo, aptidão…) — nunca importa o SDK do ArcGIS |
| `src/data/` | Geração determinística do cenário (sintético) e carregamento da base geográfica congelada (real) |
| `src/providers/` | Decide, por camada, se a origem é mock ou externa |
| `src/map/` | ArcGIS Maps SDK for JavaScript — desenho do mapa, camadas, interações |
| `src/ui/` | Interface (Calcite, em transição para um novo sistema visual) |

Um teste de arquitetura permanente (`tests/arquitetura.test.ts`) garante essas fronteiras: `domain`
nunca importa o SDK, `ui` nunca instancia `FeatureLayer` diretamente, e nada em `src/` usa
`Math.random()` — todo sorteio vem de um PRNG semeado, para que o mesmo `seed` sempre produza o
mesmo cenário byte a byte.

## Instalação

Requer **Node ≥ 22**.

```bash
npm install
```

### Scripts disponíveis

| Comando | O que faz |
|---|---|
| `npm run dev` | Sobe o servidor de desenvolvimento (Vite) |
| `npm run build` | Build de produção (estático, sem backend) |
| `npm run preview` | Serve o build de produção localmente |
| `npm test` | Roda a suíte de testes (Vitest) |
| `npm run test:cov` | Suíte de testes com cobertura |
| `npm run lint` | ESLint |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run preview:5200` | O mesmo `preview`, fixo na porta 5200 |
| `npm run gerar:cenario` | Regenera manualmente o cenário sintético padrão (o `dev`/`build` já fazem isso sozinhos) |
| `npm run gerar:relacoes` | Gera as tabelas da página Relações em `dados/relacoes/` (fora do git); com `VITE_RELACOES_FONTE=local`, o `dev` as lê sem Enterprise |
| `npm run gerar:grafo` | Gera as tabelas do knowledge graph em `dados/knowledge/` a partir do cenário simulado |
| `npm run publicar` | Publica camadas e Web Map no portal (manual, exige credenciais de Publisher no `.env`) |
| `npm run publicar:relacoes` | Publica as tabelas da Relações no Enterprise. Sem `-- --confirmar` apenas simula; nunca sobrescreve nem apaga |
| `npm run sondar` | Sonda somente leitura do Enterprise (versões, papéis, privilégios); não altera nada |

Os três últimos são **manuais** e só devem rodar por quem tem a credencial e a autorização de
governança/TI; o dado publicado é simulado.

**Pastas só locais (fora do git):** os comandos `gerar:*`, `publicar*` e `sondar` dependem de `scripts/`, e os dados de
origem ficam em `dados/` e `dados-brutos/`; junto com `docs/` e `DECISIONS.md`, nenhum deles é versionado. O que o build
precisa está em `build/` (pré-geração do cenário) e os dados congelados do app, em `src/data/geo/base/`. Os ativos da
marca ficam em `public/design/` e `public/marca/`.

Sem nenhuma configuração adicional, `npm run dev` já é suficiente: **a aplicação roda 100%
funcional sem nenhuma variável de ambiente**, porque todo dado que ainda não tem fonte real
configurada cai automaticamente no gerador sintético.

## Configuração (`.env`)

Copie o exemplo e ajuste o que for preciso:

```bash
cp .env.example .env
```

Todas as variáveis abaixo são **opcionais**. A tabela diz o que cada uma habilita e o que acontece
quando ela fica vazia.

| Variável | Para que serve | Vazia / ausente |
|---|---|---|
| `VITE_ARCGIS_API_KEY` | Habilita basemaps adicionais (ex. tema escuro `dark-gray-vector`) e conteúdo de assinatura do ArcGIS Living Atlas | Basemap público sem chave (`osm`); altimetria do Living Atlas fica indisponível, com um substituto público de hillshade no lugar |
| `VITE_ALTIMETRIA_ITEM_ID` | Item de catálogo do Living Atlas "Terrain: Elevation Tinted Hillshade" | Camada de altimetria do Living Atlas desligada (a análise de relevo não depende dela — ver abaixo) |
| `VITE_PORTAL_URL` | Portal ArcGIS alvo, quando alguma camada vier de origem externa | Sem efeito — só é lido se alguma `VITE_LAYER_*` abaixo estiver preenchida |
| `VITE_LAYER_MUNICIPIOS` | ID de item de portal ou URL de feature service para os limites municipais | Usa a base de limites oficiais do IBGE já congelada no projeto |
| `VITE_LAYER_UPAS` | Idem, para as propriedades rurais (UPAs) | Usa os imóveis reais do CAR congelados em `src/data/geo/base/imoveis-car.json` (D-062) |
| `VITE_LAYER_ROTAS` | Idem, para a malha viária | Usa a malha viária real (OpenStreetMap) já congelada no projeto |
| `VITE_LAYER_LUPA` | Idem, para os atributos de produção do censo LUPA | Usa produção sintética, calibrada contra os totais reais do LUPA |
| `VITE_LAYER_SEDES` | Idem, para as sedes urbanas | Usa as sedes reais do IBGE BC250 já congeladas no projeto |
| `VITE_ARCGIS_CLIENT_ID` / `VITE_ARCGIS_REDIRECT_URI` | Login opcional no portal (OAuth). Só o ID vai ao bundle, nunca o secret | Sem as duas, o login não aparece e a aplicação só abre no modo simulado |
| `VITE_RELACOES_NOS_URL` / `VITE_RELACOES_ARESTAS_URL` | URLs HTTPS das duas tabelas publicadas por `npm run publicar:relacoes`; a página Relações só aparece com sessão | Sem as duas, a página não existe |
| `VITE_RELACOES_FONTE` | `local` (só em `vite dev`): lê `dados/relacoes/*.csv` sem Enterprise | Ignorada |

A seed do cenário **não** é variável de ambiente: o padrão é `SEED_PADRAO` (`20260928`, em
`src/config/app.config.ts`) e pode ser trocada por `?seed=<inteiro positivo>` na URL.

As variáveis sem prefixo `VITE_` (`CLIENT_ID`, `CLIENT_SECRET`, `PORTAL_USERNAME`, `PORTAL_PASSWORD`,
`PORTAL_BASE_URL`, `PORTAL_PASTA_PROJETO`) são lidas **somente por scripts Node** e nunca podem chegar
ao navegador. O `.env` está no `.gitignore`: nunca o commite.

> **Nota:** "congelado no projeto" quer dizer que o dado real já foi baixado, processado e
> versionado dentro do repositório (`src/data/geo/base/`) — a aplicação não faz nenhuma chamada de
> rede para carregá-lo. Isso é intencional: a demonstração precisa funcionar de forma determinística
> e offline, sem depender de um servidor de terceiro estar de pé durante uma reunião.

---

## Estado atual e dado real vs. simulado

Esta seção é o retrato **de hoje** do que já é dado público real, o que é simulado mas calibrado
contra o real, e o que ainda depende inteiramente de um gerador sintético.

Nenhuma destas camadas é consumida ao vivo por uma API ainda — "real" aqui significa **dado público
verdadeiro, baixado e processado uma vez, e então congelado** no repositório, como descrito na nota
acima. Trazer uma camada ao vivo (consultar a API a cada carregamento) é uma etapa posterior, já
identificada e planejada, mas ainda não implementada.

| Camada | Situação | Fonte quando real | Observação |
|---|:---:|---|---|
| Limites municipais (24 municípios) | 🟢 Real | IBGE Malhas v3 | Substituiu um diagrama de Voronoi sintético |
| Sedes urbanas | 🟢 Real | IBGE BC250 2025 | Deslocamento médio de ~150 m, até 2,7 km nos piores casos, contra a antiga aproximação manual |
| Malha viária (rotas) | 🟢 Real | OpenStreetMap (extrato Geofabrik), filtrado às classes rurais | Reconstruída como grafo roteável; vias urbanas foram descartadas de propósito — a demonstração é sobre estradas rurais |
| Relevo / altimetria | 🟢 Real | Copernicus DEM (30 m) | Substituiu um campo de relevo gerado por função aleatória |
| Propriedades (UPAs): limites, área, módulo fiscal | 🟢 Real (CAR/SICAR, autodeclarado) | Camada AREA_IMOVEL do SICAR, estado de SP, recortada nos 24 municípios; só imóveis ativos, sem duplicatas quase totais | 15.361 propriedades, 6.691 km²; a sobreposição parcial não é corrigida e vai em cada propriedade (D-062) |
| Propriedades (UPAs): cadeia, produção, valor, equipamentos | 🔴 Simulado | Sorteado sobre os imóveis reais, ancorado no LUPA 2016/17 | O CAR não traz produção; nenhum produtor ou cultura é real |
| Tamanho de cada propriedade | 🟡 Simulado, calibrado contra o real | — | Distribuição estatística ajustada para reproduzir a média real do LUPA (60,6 ha/UPA); não existe geometria pública por propriedade |
| Produção / cadeia produtiva de cada propriedade | 🔴 Simulado | — | O censo LUPA só publica agregados por município, nunca por propriedade individual — é uma limitação do dado público disponível, não uma escolha de projeto |
| Valor de produção (R$) | 🔴 Simulado (preços indicativos) | — | Existe fonte real pronta para uso (ver abaixo) |
| Score de prioridade das rotas | — | — | Não é uma camada de dado: é o resultado do modelo analítico aplicado sobre as camadas acima |

### Prontas para conectar ao vivo (API pública, gratuita, sem chave, já testada)

- **IBGE Malhas v4** — limites municipais
- **IBGE SIDRA** — produção e valor agrícola reais por município (resolveria o item 🔴 acima)
- **DNIT / CETESB** — rodovias federais e estaduais, como camada de contexto

### Não prontas (maior esforço de integração)

- **CAR/SICAR ao vivo** — os polígonos já estão congelados no repositório (tabela acima), mas a
  consulta ao vivo não existe: o acesso público é por download manual por município, protegido por
  captcha, sem API disponível.

---

## As páginas da aplicação

Tudo acontece em torno de um único mapa central. Cada botão na barra lateral esquerda abre um
painel que lê e filtra o mesmo cenário, e desenha o resultado de volta no mapa.

A aplicação abre numa **tela de entrada**: "Acessar sem login" (cenário simulado, funciona sem rede e
sem conta) ou "Entrar com ArcGIS Enterprise" (só com `VITE_ARCGIS_CLIENT_ID` configurado), que libera
as camadas do portal e a página Relações. A página inicial é **Obras de perenização**.

### Obras de perenização
Monta um plano por orçamento de quilômetros (e custo por km, opcional): agrupa trechos em obras,
mostra quantas propriedades e quanto de produção cada plano atende, e ordena pelo ganho por km
combinado com a nota da calibração. Há também o ranking das obras e o botão "Adotar como plano".

### Interdição de vias
Responde "e se esta via fechar?": lista as vias mais críticas da regional e, para a escolhida,
mostra quem fica isolado, em que município e cadeia, e as propriedades afetadas.

### Panorama da regional
Leitura agregada, sem tocar o mapa: seis figuras e uma tabela de cada município contra a média.

### Relações *(só com sessão, ou em `vite dev` com `VITE_RELACOES_FONTE=local`)*
Análise por grafo sobre as tabelas publicadas no Enterprise: a regional, os municípios, as cadeias,
as classes de prioridade e as de porte, com as propriedades relacionadas ao nó selecionado
(exportáveis em CSV). O dado é simulado e a página diz isso.

### Assistente
Botão no canto do mapa. É **determinístico** (sem modelo de linguagem): entende perguntas que
mapeiam para uma página e uma lente, e responde "não sei" quando não reconhece.

### Proveniência
Não é uma análise — é a "nota de rodapé honesta" da aplicação. Declara, camada por camada, se o
dado é real ou simulado, de onde veio, e a defasagem do censo LUPA em relação a hoje. É o selo de
confiança de toda a demonstração.

### Calibração de pesos
Os seis fatores que compõem o score de prioridade de cada trecho de estrada — propriedades
atendidas, produção escoada, dependência exclusiva, criticidade física, conectividade a serviços e
retorno por quilômetro. O usuário ajusta os pesos com sliders e vê o ranking mudar imediatamente. É
o coração conceitual da demonstração: explicar **por que** uma estrada é prioridade e outra não.

### Ranking de trechos
Lista ordenável e filtrável de todos os trechos de rota por score, com busca por nome e filtro por
classe (Crítica, Alta, Média, Baixa). Responde: "mostre as piores estradas da regional".

### Plano de perenização
O usuário seleciona trechos no mapa ou na lista e monta um plano de obra: soma quilometragem,
propriedades atendidas e valor de produção beneficiado, exportável em CSV. Responde: "se eu
pavimentar estes cinco trechos, qual o impacto esperado".

### Escoamento por cadeia
Filtra toda a análise por cadeia produtiva (leite, ovos, café, cana, citros, grãos, hortaliças,
corte) e mostra quais propriedades daquela cadeia ficam sem atendimento acima de um limiar de
distância. Responde à pergunta de negócio nº 2 ("qual rota tem mais produtores de laticínio").

### Cobertura de serviços
Para um município escolhido, calcula quais propriedades ficam dentro ou fora de X minutos até a
sede urbana — um proxy para acesso a serviços de saúde e segurança pública. Responde à pergunta de
negócio nº 3.

### Clusters de porte
Agrupa espacialmente propriedades de grande porte (muitos equipamentos, muita área) para identificar
onde estão as concentrações de grandes produtores. Responde à pergunta de negócio nº 4.

### Aptidão e risco
Cruza altitude real com cultura, classificando cada propriedade como apta, marginal ou inapta por
faixa altimétrica, somado a um índice de risco de erosão (declividade × proximidade de curso
d'água). Responde à pergunta de negócio nº 5.

> Com a altimetria real já integrada, café e uva mostram discriminação real por faixa de altitude;
> cana, citros, grãos e hortaliças aparecem como aptas em quase toda a regional — um achado
> agronomicamente coerente (a região é de cana, citros e pecuária, não de café de altitude). A
> página ainda não explica essa leitura ao usuário — é um dos pontos do próximo ciclo de trabalho.

## Implantação (Vercel)

Esta é a versão de produção da demonstração; o desenvolvimento acontece no repositório de desenvolvimento e é
sincronizado para cá só com o necessário. **Protótipo**: dados simulados, sem avaliação de arquitetura, testes não
funcionais e segurança por equipe de entrega.

- `vercel.json` define o framework (Vite), `npm ci`, `npm run build` e a saída em `dist/`, com cache longo para
  `/assets/*` e cabeçalhos básicos de segurança.
- O build pré-gera o cenário em `public/data/` (`build/gerarArtefato.mjs`); não há banco nem backend. Node 22 ou superior.
- Sem variáveis de ambiente a aplicação roda 100% simulada. Para habilitar login ArcGIS, camadas ou a página Relações,
  defina na Vercel (Project Settings → Environment Variables) apenas as variáveis `VITE_*` do `.env.example`.
  **Nunca** coloque segredo, senha ou token nelas: tudo que começa com `VITE_` vai para o navegador.

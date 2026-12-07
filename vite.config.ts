import { defineConfig } from "vitest/config";
import type { Plugin } from "vite";
import tailwindcss from "@tailwindcss/vite";
import { viteStaticCopy } from "vite-plugin-static-copy";
import { gerarArtefato } from "./build/gerarArtefato.mjs";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * Gera o cenário da seed padrão em `public/data/` no início de `vite build` e `vite dev`, independentemente
 * dos scripts npm: um pipeline que chame `vite build` direto não pode ficar sem o artefato, senão a tela cairia
 * em silêncio para a geração no navegador e perderia a garantia de determinismo entre motores. Não roda no Vitest.
 */
function cenarioPreGerado(): Plugin {
  let raiz = process.cwd();
  let ativo = false;
  let id = "";
  return {
    name: "iea:cenario-pre-gerado",
    configResolved(cfg) {
      raiz = cfg.root;
      ativo = !process.env["VITEST"];
    },
    async buildStart() {
      if (!ativo) return;
      const r = await gerarArtefato(raiz);
      id = r.id;
      console.info(r.resumo);
    },
    // O digest do artefato entra no código: a URL de busca leva `?v=<digest>` (cache HTTP não serve o artefato
    // de um deploy anterior) e a aplicação recusa um artefato cujo digest difira.
    transform(codigo, arquivo) {
      if (!ativo || !arquivo.replace(/\\/g, "/").endsWith("/src/data/repository.ts")) return null;
      return codigo.replaceAll('"__IEA_ARTEFATO_ID__"', JSON.stringify(id));
    },
  };
}

/**
 * Só em `vite dev` (D-061): serve `dados/relacoes/nos.csv` e `arestas.csv` em `/__relacoes/`, para a página Relações
 * rodar no modo local (VITE_RELACOES_FONTE=local) sem o Enterprise. Não entra no build: em produção a página lê as
 * tabelas publicadas no portal. Gere os arquivos com `npm run gerar:relacoes`.
 */
function relacoesLocais(): Plugin {
  return {
    name: "iea:relacoes-locais",
    apply: "serve",
    configureServer(servidor) {
      servidor.middlewares.use("/__relacoes", (req, res, proximo) => {
        const arquivo = (req.url ?? "").replace(/^\/+/, "").split("?")[0];
        if (arquivo !== "nos.csv" && arquivo !== "arestas.csv") return proximo();
        const caminho = resolve(servidor.config.root, "dados", "relacoes", arquivo);
        if (!existsSync(caminho)) {
          res.statusCode = 404;
          res.end(`dados/relacoes/${arquivo} não existe: rode npm run gerar:relacoes`);
          return;
        }
        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.end(readFileSync(caminho));
      });
    },
  };
}

export default defineConfig({
  // Só o app é entrada: sem isto o Vite varre todo .html da raiz (preview da marca, mockups históricos).
  optimizeDeps: { entries: ["index.html"] },
  // Porta fixa: o item OAuth DEV_AUTH no Enterprise registra só `http://localhost:5199/oauth-callback.html`.
  // `strictPort` faz o Vite falhar em vez de subir noutra porta, o que daria "Invalid redirect_uri" no login.
  // As flags `--port` do .claude/launch.json (5201, 5202) continuam valendo e sobrepõem isto.
  server: { port: 5199, strictPort: true },
  plugins: [
    cenarioPreGerado(),
    relacoesLocais(),
    tailwindcss(),
    viteStaticCopy({
      targets: [
        { src: "node_modules/@arcgis/core/assets/**/*", dest: "assets/arcgis", rename: { stripBase: 4 } },
        {
          src: "node_modules/@esri/calcite-components/dist/cdn/assets/**/*",
          dest: "assets/calcite/assets", // o Calcite busca <base>/assets/<componente>/...
          rename: { stripBase: 6 },
        },
      ],
    }),
  ],
  test: {
    environment: "jsdom",
    /*
     * O RECORTE QUE O VITEST NÃO PODE EXTERNALIZAR (§3.4, D-058).
     *
     * Por padrão o Vitest entrega `node_modules` ao carregador NATIVO do Node, que não sabe transformar
     * `.css`. E pedir o gerenciador de identidade arrasta CSS — a cadeia, medida com um gancho de
     * resolução do Node, é:
     *
     *   IdentityManager.js -> IdentityManagerBase.js -> IdentityModal.js
     *     -> widgets/support/componentsUtils.js -> @esri/calcite-components/dist/index.js
     *       -> chunks/runtime.js -> ../cdn/main.css
     *
     * Ou seja: o MODAL de login puxa a biblioteca inteira de componentes. Com as variáveis de OAuth
     * preenchidas (o caso do Bloco Y), cada montagem do shell deixava uma rejeição não tratada.
     * Inlinando este recorte, o Vite transforma o CSS como faz no navegador, e o `import()` funciona
     * de verdade em vez de ser evitado. NADA é mockado — é o requisito de NFR-206.
     *
     * POR QUE SÓ ESTE RECORTE, e não `@arcgis/core` inteiro: `mapView.ts` importa
     * `widgets/Attribution.js`, então inlinar `widgets/` inteiro levaria a árvore de widgets em cada
     * arquivo que monta mapa. Medido na suíte completa: 445 s com este recorte, 463 s com `widgets/`
     * inteiro, 480 s com o pacote todo. A linha de base, sem inline nenhum, era 374 s.
     */
    server: { deps: { inline: [/@arcgis\/core\/identity\//, /@arcgis\/core\/widgets\/support\//, "@esri/calcite-components"] } },
    include: ["tests/**/*.test.ts"],
    // Carrega as bases congeladas (relevo, viária) antes de qualquer teste: `gerarCenario` é síncrono (R-14).
    setupFiles: ["tests/setup.ts"],
    /*
     * Vários arquivos regeneram o cenário inteiro; 5 s (o padrão) não é um limite com significado para eles
     * e estoura sob carga paralela. O orçamento de desempenho que importa é medido no navegador (Task 36,
     * Checkpoint 3) e, no Node, pelo tempo registrado em `cenario.test.ts`.
     *
     * Os números triplicaram quando o cenário passou a correr sobre a rede viária REAL: o grafo saiu de
     * 2.804 para 28.467 trechos, a geração de ~3 s para ~12 s, e cada `Cenario` retido passou a custar
     * ~110 MB de heap sobre os ~420 MB das bases congeladas que cada worker carrega.
     */
    testTimeout: 120_000,
    hookTimeout: 180_000, // `beforeAll` que gera o cenário cai na mesma conta
    /*
     * Teto de workers: com um worker por arquivo e as bases congeladas carregadas em cada um, a suíte
     * inteira em paralelo passava da memória da máquina e caía em `heap out of memory` — e, antes de
     * cair, o thrashing fazia testes de 5 s estourarem limites de 60 s. Não é otimização, é o que
     * mantém a suíte determinística sob carga.
     *
     * REQUISITO DE MÁQUINA, e o número honesto (D-019): 6 workers x 6144 MB de heap é um TETO de
     * ~36 GB, não uma reserva — na prática só os arquivos pesados chegam perto, e a calibração foi
     * feita numa ÚNICA máquina, de 32 GB. Nunca foi medida em CI nem em máquina menor. Em um runner
     * de 8 a 16 GB o modo de falha é traiçoeiro: o thrashing faz testes RÁPIDOS estourarem timeout
     * ANTES de aparecer o `heap out of memory`, ou seja, parece defeito de lógica e não de memória
     * (foi exatamente o que produziu um falso diagnóstico de "teste pré-existente instável"). Nesse
     * caso, baixe `maxWorkers` (ou `--max-old-space-size`) antes de investigar o teste.
     */
    maxWorkers: 6,
    /*
     * Heap por worker. Os arquivos que montam camadas do SDK sobre os 28.467 trechos reais (sincronia,
     * mockProvider) passaram do limite padrão do Node e o processo morria com `heap out of memory`,
     * derrubando o arquivo inteiro. O teto maior é por processo, não reserva: só os arquivos pesados chegam perto.
     */
    execArgv: ["--max-old-space-size=6144"],
  },
});

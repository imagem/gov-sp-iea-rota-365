// Pré-gera o cenário da seed padrão com o Node e grava em public/data/. É chamado pelo plugin do Vite
// (vite.config.ts, hook buildStart), então `vite build` e `vite dev` o executam sem depender de scripts npm.
// Motivo: funções transcendentais (exp, log, sin, cos, pow...) não são idênticas entre motores JavaScript;
// gerar aqui, uma vez, faz o navegador exibir exatamente os números que a suíte valida no Node.
import { mkdirSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { dirname, resolve } from "node:path";
import { createServer } from "vite";

/** Gera `public/data/cenario-padrao.json` sob `raiz` e devolve o resumo de uma linha e o `id` (digest) do artefato. */
export async function gerarArtefato(raiz) {
  const servidor = await createServer({
    root: raiz,
    configFile: false,
    appType: "custom",
    server: { middlewareMode: true, hmr: false, watch: null },
    logLevel: "error",
  });
  try {
    const { SEED_PADRAO } = await servidor.ssrLoadModule("/src/config/app.config.ts");
    const { gerarCenario } = await servidor.ssrLoadModule("/src/data/scenario.ts");
    const { serializarCenario, digestDoArtefato, CAMINHO_ARTEFATO } = await servidor.ssrLoadModule("/src/data/artefato.ts");
    const { prepararBase } = await servidor.ssrLoadModule("/src/data/geo/base/index.ts");
    await prepararBase();
    const t0 = performance.now();
    const cenario = gerarCenario(SEED_PADRAO);
    const texto = await serializarCenario(cenario);
    const destino = resolve(raiz, "public", CAMINHO_ARTEFATO);
    mkdirSync(dirname(destino), { recursive: true });
    writeFileSync(destino, texto);
    const kb = (n) => (n / 1024).toFixed(0);
    const resumo =
      `[IEA] cenário da seed ${SEED_PADRAO}: ${cenario.segmentos.length} segmentos, ${cenario.nos.length} nós, ` +
      `${kb(Buffer.byteLength(texto))} KB (${kb(gzipSync(texto).length)} KB gzip), ${Math.round(performance.now() - t0)} ms`;
    return { resumo, id: digestDoArtefato(texto) };
  } finally {
    await servidor.close();
  }
}

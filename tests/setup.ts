import { prepararBase } from "../src/data/geo/base";

// `gerarCenario` e `criarCampoRelevo` são síncronos; as bases congeladas chegam por `import()` dinâmico (R-14).
await prepararBase();

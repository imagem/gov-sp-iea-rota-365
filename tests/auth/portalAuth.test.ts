import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * O CONTRATO C-15 DE `portalAuth`: estas funções NUNCA lançam. É o defeito de §3.4 em forma de teste.
 *
 * O QUE É FÁCIL TESTAR ERRADO AQUI. Um teste que apenas chame `registrarAuthOpcional()` passa de
 * graça neste repositório, porque sem `VITE_ARCGIS_CLIENT_ID` a função devolve `null` na primeira
 * linha e NUNCA chega ao `import()` — exatamente o caminho onde o defeito morava. Pior: ele passaria
 * em silêncio numa máquina e exercitaria outra coisa na máquina ao lado, conforme o `.env` local.
 *
 * Por isso cada teste abaixo CRAVA as variáveis com `vi.stubEnv` e recarrega o módulo, e os que
 * exercitam o caminho da falha exigem que o `import()` tenha sido de fato tentado. Sem essa exigência,
 * o teste voltaria a passar de graça no dia em que alguém mudasse a condição de entrada.
 */

const MODULO = "../../src/auth/portalAuth";

beforeEach(() => {
  vi.resetModules();
  vi.unstubAllEnvs();
});
afterEach(() => {
  vi.resetModules();
  vi.unstubAllEnvs();
  vi.doUnmock("@arcgis/core/identity/OAuthInfo.js");
  vi.doUnmock("@arcgis/core/identity/IdentityManager.js");
});

const comCredenciais = (): void => {
  vi.stubEnv("VITE_ARCGIS_CLIENT_ID", "id-de-teste");
  vi.stubEnv("VITE_ARCGIS_REDIRECT_URI", "https://exemplo.invalido/oauth");
};
const semCredenciais = (): void => {
  vi.stubEnv("VITE_ARCGIS_CLIENT_ID", "");
  vi.stubEnv("VITE_ARCGIS_REDIRECT_URI", "");
};

describe("sem as duas variáveis, nada acontece (O-002)", () => {
  it("AUTH_DISPONIVEL é falso e registrarAuthOpcional devolve null sem tentar importar nada", async () => {
    semCredenciais();
    let tentou = false;
    vi.doMock("@arcgis/core/identity/OAuthInfo.js", () => {
      tentou = true;
      return {};
    });
    const { AUTH_DISPONIVEL, registrarAuthOpcional } = await import(MODULO);
    expect(AUTH_DISPONIVEL).toBe(false);
    await expect(registrarAuthOpcional()).resolves.toBeNull();
    expect(tentou, "sem credencial o módulo de identidade não pode nem ser carregado (C-8)").toBe(false);
  });
});

describe("com as duas variáveis, a falha de CARGA não vira rejeição (§3.4, C-15)", () => {
  it("registrarAuthOpcional resolve null quando o import() falha — e não REJEITA", async () => {
    /*
     * Esta é a regressão de §3.4. O módulo de identidade arrasta `calcite-components`, que importa um
     * `.css`; no Node isso falhava, e como o shell chama a função com `void ... .then()`, a rejeição
     * ficava solta e o arquivo inteiro de teste do shell acusava uma por montagem. Aqui a falha de
     * carga é forçada de propósito: o contrato tem de valer para QUALQUER motivo de falha, não só
     * para o `.css`.
     */
    comCredenciais();
    let tentou = false;
    vi.doMock("@arcgis/core/identity/OAuthInfo.js", () => {
      tentou = true;
      throw new Error("Unknown file extension '.css' (simulando o §3.4)");
    });
    const { AUTH_DISPONIVEL, registrarAuthOpcional } = await import(MODULO);
    expect(AUTH_DISPONIVEL, "o teste precisa das credenciais cravadas para chegar ao import()").toBe(true);
    await expect(registrarAuthOpcional()).resolves.toBeNull();
    expect(tentou, "o teste não chegou ao import(): ele passaria de graça").toBe(true);
  });

  it("sairDoPortal também não rejeita quando o import() falha", async () => {
    comCredenciais();
    let tentou = false;
    vi.doMock("@arcgis/core/identity/IdentityManager.js", () => {
      tentou = true;
      throw new Error("falha de carga");
    });
    const { sairDoPortal } = await import(MODULO);
    await expect(sairDoPortal()).resolves.toBeUndefined();
    expect(tentou).toBe(true);
  });

  it("entrarComPortal mantém o mesmo contrato — ele já estava certo, e continua", async () => {
    comCredenciais();
    vi.doMock("@arcgis/core/identity/IdentityManager.js", () => {
      throw new Error("falha de carga");
    });
    const { entrarComPortal } = await import(MODULO);
    await expect(entrarComPortal()).resolves.toBeNull();
  });
});

describe("O-003: o segredo de publicação não passa por aqui", () => {
  it("o módulo não menciona CLIENT_SECRET em lugar nenhum", async () => {
    const { readFileSync } = await import("node:fs");
    expect(readFileSync("src/auth/portalAuth.ts", "utf8")).not.toMatch(/CLIENT_SECRET/);
  });
});

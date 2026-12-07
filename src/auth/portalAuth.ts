// Marco 11 (Bloco O, Fase 2) — esqueleto de autenticação do visitante. Opcional e nunca bloqueante (C-14):
// sem VITE_ARCGIS_CLIENT_ID/VITE_ARCGIS_REDIRECT_URI (o caso deste repositório, §2.9), registrarAuthOpcional()
// é no-op e nenhum botão de login aparece na barra (O-002) — estado esperado aqui, não uma pendência.
//
// Este módulo NUNCA referencia o segredo de publicação (O-003): essa credencial é exclusiva do script de
// publicação (scripts/publicar-portal.ts), nunca do bundle do navegador, e nem está disponível em import.meta.env.
//
// `@arcgis/core/identity/*` só é importado por `import()` dinâmico (C-8), nunca no topo do arquivo: um import
// estático puxa CSS que o ambiente de teste (Vitest/Node) não sabe transformar, derrubando `tests/ui/shell.test.ts`
// inteiro mesmo com AUTH_DISPONIVEL false (medido: o arquivo foi de 24 testes passando para 0, suíte inteira
// falhando ao importar). Com AUTH_DISPONIVEL false (o caso deste repositório), o import() nunca dispara.

const CLIENT_ID = (import.meta.env.VITE_ARCGIS_CLIENT_ID as string | undefined)?.trim();
const PORTAL_URL = (import.meta.env.VITE_PORTAL_URL as string | undefined)?.trim();
const REDIRECT_URI = (import.meta.env.VITE_ARCGIS_REDIRECT_URI as string | undefined)?.trim();

/** `true` só quando as duas variáveis obrigatórias (C-14/O-002) estão preenchidas. */
export const AUTH_DISPONIVEL = Boolean(CLIENT_ID) && Boolean(REDIRECT_URI);

const URL_SHARING = (): string => `${PORTAL_URL && PORTAL_URL !== "" ? PORTAL_URL : "https://www.arcgis.com"}/sharing`;

/**
 * A sessão corrente, lembrada aqui depois de detectada ou obtida. Existe porque o Bloco Y precisa
 * perguntar "há sessão?" em dois lugares além do popover — a porta de entrada (Y-005) e a condição do
 * Network Analysis (Y-006) — e nenhum deles pode pagar um `checkSignInStatus` novo nem reabrir o
 * `import()` do módulo de identidade só para saber disso.
 *
 * NÃO é estado de aplicação, e por isso não vai para a store (§3.2 não toca `store.ts`): é o cache do
 * resultado de uma pergunta feita ao portal. Quem decide algo com ele decide sobre ORIGEM de dado,
 * nunca sobre número — C-20: o login não muda resposta.
 */
let sessaoAtual: { usuario: string } | null = null;

/** A sessão corrente, ou `null`. Sem efeito colateral: não dispara login nem carrega módulo. */
export const sessaoDoPortal = (): { usuario: string } | null => sessaoAtual;

/** Só para o teste: esquece a sessão lembrada. Não faz parte do contrato de interface. */
export const esquecerSessao = (): void => {
  sessaoAtual = null;
};

/**
 * Registra a credencial OAuth e verifica se já existe uma sessão válida (reload depois de logar — a extensão
 * de 2026-10-28, ver arcgis.config.ts). Devolve o usuário conectado, ou `null` se não há sessão (C-15: nunca
 * lança). Chamado uma vez, no boot do shell — antes das camadas externas serem montadas (`main.ts`).
 */
export async function registrarAuthOpcional(): Promise<{ usuario: string } | null> {
  if (!AUTH_DISPONIVEL) return null; // O-002: sem as duas, segue anônimo — estado esperado neste repositório
  /*
   * O `import()` FICA DENTRO DO TRY, e isto corrige um defeito real, não é zelo.
   *
   * A função promete, no seu próprio cabeçalho, "C-15: nunca lança" — e lançava. Com os dois `import()`
   * fora do try, QUALQUER falha de carga virava rejeição não tratada, porque o shell a chama sem
   * aguardar (`void registrarAuthOpcional().then(...)`): não há ninguém para pegar. Foi assim que o
   * defeito de §3.4 apareceu — o módulo de identidade arrasta `calcite-components`, que importa um
   * `.css` que o carregador nativo do Node não sabe ler, e cada montagem do shell deixava uma rejeição
   * solta. `entrarComPortal`, logo abaixo, sempre fez certo; estas duas é que estavam fora do padrão.
   *
   * Carregar o módulo é parte da operação, e falhar ao carregá-lo é uma das formas de a operação
   * falhar. Tratar as duas no mesmo lugar é o que torna a promessa verdadeira em qualquer ambiente —
   * inclusive naquele em que o `import()` resolve DEPOIS de a página (ou o teste) ter ido embora.
   */
  try {
    const [{ default: OAuthInfo }, { default: IdentityManager }] = await Promise.all([
      import("@arcgis/core/identity/OAuthInfo.js"),
      import("@arcgis/core/identity/IdentityManager.js"),
    ]);
    const info = new OAuthInfo({
      appId: CLIENT_ID!,
      popup: true,
      flowType: "auto", // PKCE quando suportado
      ...(PORTAL_URL && PORTAL_URL !== "" ? { portalUrl: PORTAL_URL } : {}),
    });
    IdentityManager.registerOAuthInfos([info]);
    const credencial = await IdentityManager.checkSignInStatus(URL_SHARING());
    const { habilitarIdentidade } = await import("../config/arcgis.config");
    habilitarIdentidade();
    sessaoAtual = { usuario: credencial.userId ?? "conectado" };
    return sessaoAtual;
  } catch {
    return null; // sem sessão anterior, ou módulo que não carregou — segue anônimo (C-15)
  }
}

export async function entrarComPortal(): Promise<{ usuario: string } | null> {
  if (!AUTH_DISPONIVEL) return null;
  try {
    const { default: IdentityManager } = await import("@arcgis/core/identity/IdentityManager.js");
    const credencial = await IdentityManager.getCredential(URL_SHARING());
    const { habilitarIdentidade } = await import("../config/arcgis.config");
    habilitarIdentidade();
    sessaoAtual = { usuario: credencial.userId ?? "conectado" };
    return sessaoAtual;
  } catch {
    return null; // O-005/C-15: cancelamento ou erro de login é silencioso, nunca bloqueante
  }
}

export async function sairDoPortal(): Promise<void> {
  if (!AUTH_DISPONIVEL) return;
  // Mesma correção de `registrarAuthOpcional`: o shell chama isto com `void`, então uma falha de carga
  // não teria quem a pegasse. Sair é melhor-esforço — a página recarrega logo depois de qualquer jeito.
  sessaoAtual = null; // sair esquece a sessão mesmo que o módulo não carregue: o cache nunca mente
  try {
    const { default: IdentityManager } = await import("@arcgis/core/identity/IdentityManager.js");
    IdentityManager.destroyCredentials();
  } catch {
    /* C-15: sair nunca bloqueia nem lança. */
  }
}

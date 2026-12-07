// Configuração global do SDK. Importar este módulo ANTES de qualquer outro do `@arcgis/core`.
import esriConfig from "@arcgis/core/config.js";
import { setLocale } from "@arcgis/core/intl.js";

esriConfig.assetsPath = "/assets/arcgis"; // assets locais, sem CDN externa
const key = import.meta.env.VITE_ARCGIS_API_KEY;
if (key) esriConfig.apiKey = key; // C-3: estritamente opcional
// Sem identidade, um item protegido (ex.: altimetria do Living Atlas, conteúdo de assinatura) falha em silêncio
// e a camada degrada, em vez de abrir o diálogo de login do ArcGIS. É o que se quer numa demonstração: a
// aplicação não autentica em lugar nenhum (mock, artefato same-origin, basemap sem chave). A chave opcional
// acima é outro mecanismo e continua valendo. Ativar fontes reais de portal (`VITE_LAYER_*`) exige revisitar esta linha.
esriConfig.request.useIdentity = false;
setLocale("pt-BR"); // NFR-009

/**
 * Decisão do usuário (2026-10-28, extensão do Marco 11/Bloco O além de O-004): logar no portal passa a
 * desbloquear as camadas externas de verdade, não só exibir o nome do usuário. Chamada só depois de um login
 * explícito (botão) ou de uma sessão anterior confirmada (`checkSignInStatus`) — nunca no boot por padrão —
 * para não reabrir o risco que esta linha existe para evitar (diálogo de login automático em item protegido).
 */
export function habilitarIdentidade(): void {
  esriConfig.request.useIdentity = true;
}

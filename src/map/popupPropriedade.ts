// O pop-up da propriedade (D-061, item 2 da revisão de interface): todos os atributos da camada, com o rótulo em
// português de `ESQUEMA_CAMPOS`, e a ação "Ver relações" — só quando a página Relações está liberada (com sessão).
//
// A vista tem `popupEnabled: false` de propósito (o pop-up padrão competiria com a seleção de trechos). Este pop-up abre
// à mão, por `interactions.ts`, quando o clique cai numa propriedade e não numa rota.

import { ESQUEMA_CAMPOS } from "../providers/fieldMap";

export const ACAO_VER_RELACOES = "ver-relacoes";

/** Campos técnicos que não dizem nada a quem lê: o id já está no título; o nó de acesso é interno da rede. */
const FORA_DO_POPUP = new Set(["id", "noAcessoId"]);

/**
 * Os campos em três blocos, pela PROCEDÊNCIA (D-062): o que o CAR declara; o que se calcula sobre dado real (relevo do
 * Copernicus, malha viária do OpenStreetMap) usando a geometria real; e o que é simulado. Quem lê o pop-up não deve
 * precisar da ficha de proveniência para saber que o código do imóvel é real e a produção não é.
 */
const BLOCOS: { titulo: string; campos: readonly string[] }[] = [
  {
    titulo: "Cadastro Ambiental Rural (dado real, autodeclarado)",
    campos: ["codCar", "municipio", "areaTotalHa", "moduloFiscal", "classeFundiaria", "situacaoCar", "sobreposicaoPct"],
  },
  {
    titulo: "Terreno e acesso (calculados sobre dados reais)",
    campos: ["altitudeMediaM", "altitudeMinM", "altitudeMaxM", "declividadeMediaPct", "distRotaM", "tempoSedeMin"],
  },
  {
    titulo: "Produção (simulada)",
    campos: ["cadeia", "classePorte", "areaProducaoHa", "producaoTAno", "valorProducaoRS", "nEquipamentos", "distCursoDaguaM", "vintageProducao"],
  },
];

const CASAS_DECIMAIS: Record<string, number> = { areaTotalHa: 2, moduloFiscal: 2 };

export interface TemplateDaPropriedade {
  title: string;
  content: {
    type: "fields";
    title: string;
    fieldInfos: { fieldName: string; label: string; format?: { digitSeparator: boolean; places: number } }[];
  }[];
  actions: { id: string; title: string; type: "button" }[];
}

export function templateDaPropriedade(comRelacoes: boolean): TemplateDaPropriedade {
  const esquema = new Map(ESQUEMA_CAMPOS.upas.filter((c) => !FORA_DO_POPUP.has(c.nome)).map((c) => [c.nome, c]));
  const content = BLOCOS.map((b) => ({
    type: "fields" as const,
    title: b.titulo,
    fieldInfos: b.campos.flatMap((nome) => {
      const c = esquema.get(nome);
      if (c === undefined) return [];
      return [
        {
          fieldName: c.nome,
          label: c.alias,
          ...(c.tipo === "double" || c.tipo === "integer"
            ? { format: { digitSeparator: true, places: c.tipo === "integer" ? 0 : (CASAS_DECIMAIS[c.nome] ?? 1) } }
            : {}),
        },
      ];
    }),
  }));
  return {
    title: "Propriedade {id}",
    content,
    actions: comRelacoes ? [{ id: ACAO_VER_RELACOES, title: "Ver relações", type: "button" }] : [],
  };
}

/** O caminho que "Ver relações" abre: Regional › município da propriedade › a propriedade. */
export function consultaDaPropriedade(id: string, municipio: string, municipios: readonly { nome: string; codIbge: string }[]): string[] {
  const cod = municipios.find((m) => m.nome === municipio)?.codIbge;
  return cod === undefined ? ["REG", id] : ["REG", `MUN-${cod}`, id];
}

import esriConfig from "@arcgis/core/config.js";
import { expect, it } from "vitest";
import "../../src/config/arcgis.config";

it("a identidade do ArcGIS fica desligada: item protegido não abre diálogo de login (D-011)", () => {
  expect(esriConfig.request.useIdentity).toBe(false);
});

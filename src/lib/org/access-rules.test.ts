import { describe, it as test } from "node:test";
import assert from "node:assert/strict";
const expect = (actual: unknown) => ({ toEqual: (expected: unknown) => assert.deepEqual(actual, expected), toBe: (expected: unknown) => assert.equal(actual, expected) });
import { effectiveModules, subscriberSchema, withModuleDependencies } from "./access-rules";

describe("permissões de novas contas", () => {
  test("empresa suspensa não libera módulos nem para administrador da empresa", () => {
    expect(effectiveModules("suspended", ["crm"], "org_admin", ["crm"])).toEqual([]);
  });
  test("membro comum recebe apenas módulos contratados e permitidos", () => {
    expect(effectiveModules("active", ["crm", "tasks"], "user", ["crm", "projects"])).toEqual(["crm"]);
  });
  test("conta sem permissões individuais não recebe módulos automaticamente", () => {
    expect(effectiveModules("active", ["crm"], "user", [])).toEqual([]);
  });
  test("agenda é base: projetos não puxa tarefas; Core AI precisa do CRM", () => {
    expect(withModuleDependencies(["projects"])).toEqual(["projects"]);
    expect(withModuleDependencies(["core_ai"])).toEqual(["core_ai", "crm"]);
  });
  test("cadastro requer exatamente uma empresa de destino e não aceita papel global", () => {
    const input = { email: "new@example.com", password: "abcdef", accountName: "Nova conta", plan: "comercial", priceMonthly: 0, capabilities: [], role: "user", moduleCodes: ["crm"] };
    expect(subscriberSchema.safeParse(input).success).toBe(false);
    expect(subscriberSchema.safeParse({ ...input, organizationName: "Empresa" }).success).toBe(true);
    expect(subscriberSchema.safeParse({ ...input, organizationName: "Empresa", role: "super_admin" }).success).toBe(false);
  });
  test("administrador da empresa só recebe os módulos contratados", () => {
    expect(effectiveModules("active", ["crm"], "org_admin", ["projects"])).toEqual(["crm"]);
  });
  test("empresa cancelada não recebe módulos", () => {
    expect(effectiveModules("cancelled", ["crm", "tasks"], "user", ["crm", "tasks"])).toEqual([]);
  });
});
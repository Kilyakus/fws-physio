import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createApplication, defineModule } from "framework-preparatorio/core";
import manifest from "../src/config/module.js";

const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const stub = (id, version = "99.0.0") => defineModule({ id, version });
const stubs = (ids) => Object.fromEntries(ids.map((id) => [id, stub(id, id === "evolvia" ? "1.1.99" : id === "physio" ? "0.3.99" : "0.1.99")]));

test("паспорт модуля корректен и версия совпадает с package.json", () => {
  const module = defineModule(manifest);
  assert.equal(module.id, "physio");
  assert.equal(module.version, pkg.version);
  assert.equal(pkg.exports["./module"], "./src/config/module.js");
});

test("модуль подключается к приложению вместе с зависимостями", async () => {
  const deps = Object.keys(manifest.requires);
  const app = createApplication({ modules: { ...stubs(deps), physio: manifest } });
  await app.init();
  assert.equal(app.modules.at(-1).id, "physio");
  for (const id of Object.keys(manifest.components)) assert.equal(app.has(id), true, id);
});

test("модуль не запускается без обязательных зависимостей", async () => {
  if (!Object.keys(manifest.requires).length) return;
  await assert.rejects(createApplication({ modules: { physio: manifest } }).init(), /требует модуль/);
});

test("physio.session создаётся из параметров приложения и освобождается с ним", async () => {
  const app = createApplication({ params: { physio: { gravity: -3 } }, modules: { physio: manifest } });
  await app.run();
  const session = await app.get("physio.session");
  assert.equal(typeof session.dispose, "function");
  assert.equal(app.params.get("physio.gravity"), -3);
  await app.dispose();
});

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const walk = (dir) => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name);
  return statSync(path).isDirectory() ? walk(path) : /\.(?:js|mjs|cjs)$/.test(name) ? [path] : [];
});

test("Physio не зависит от Evolvia: ни в package.json, ни в исходниках", () => {
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  const declared = { ...pkg.dependencies, ...pkg.peerDependencies, ...pkg.devDependencies };
  assert.equal("fws-evolvia" in declared, false);
  assert.deepEqual(Object.keys(pkg.exports).filter((key) => /hair|evolvia/.test(key)), []);
  for (const file of [...walk(join(root, "src")), ...walk(join(root, "api"))]) {
    assert.doesNotMatch(readFileSync(file, "utf8"), /fws-evolvia/, file);
  }
});

test("сцена Physio не читает локальные переменные до объявления", () => {
  // Регрессия: `hairState=apis.hair` стояло раньше `let hairState`, и запуск
  // 3D-области падал с сообщением «поддержка WebGL недоступна».
  const source = readFileSync(join(root, "src/plugins/viewport3d/scene.js"), "utf8");
  assert.doesNotMatch(source, /apis\.hair/);
  assert.doesNotMatch(source, /requires:\{[^}]*'hair'/);
});

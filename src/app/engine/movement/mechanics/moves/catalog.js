/**
 * Вклад движка Locomotion в корневой реестр плагинов.
 *
 * Механика движения разложена на плагины-мувы: проект включает нужный набор
 * (`resolveMoves`), а ядро остаётся независимым от того, какие именно приёмы
 * доступны герою. Каждый мов объявляет `provides` / `requires`, поэтому набор
 * проверяется на целостность (зависимости и порядок).
 */

import groundMotion from './ground-motion.js';
import airMotion from './air-motion.js';
import jump from './jump.js';
import landing from './landing.js';

// The library movement set: walk, run, jump and landing. Every other move
// (dashes, rolls, slides, wall runs, ledge hangs, vaults, jetpack flight) is a
// game mechanic and belongs to a separate plugin engine.
export const MOVE_PLUGINS = Object.freeze([
  groundMotion,
  airMotion,
  jump,
  landing,
]);

export const LOCOMOTION_PLUGIN_CONTRIBUTION = Object.freeze({
  engine: 'viewport3d',
  plugins: Object.freeze(
    MOVE_PLUGINS.map((move) =>
      Object.freeze({
        id: `move.${move.id}`,
        kind: 'locomotion-move',
        engine: 'viewport3d',
        order: move.order,
        moveId: move.id,
        name: move.name,
        description: move.description,
        provides: move.provides,
        requires: move.requires,
      }),
    ),
  ),
});

export const plugins = LOCOMOTION_PLUGIN_CONTRIBUTION.plugins;

/**
 * Разрешает набор мувов: порядок по `order`, проверка зависимостей.
 * @param {{ only?: string[], skip?: string[] }} [options]
 * @returns {{ moves: object[], missing: string[] }}
 */
export function resolveMoves(options = {}) {
  const only = Array.isArray(options.only) && options.only.length ? new Set(options.only) : null;
  const skip = Array.isArray(options.skip) ? new Set(options.skip) : null;
  let moves = MOVE_PLUGINS.filter((m) => {
    if (only && !only.has(m.id)) return false;
    if (skip && skip.has(m.id)) return false;
    return true;
  });
  const ids = new Set(moves.map((m) => m.id));
  const missing = [];
  for (const move of moves) {
    for (const dep of move.requires) {
      if (!ids.has(dep)) missing.push(`${move.id} → ${dep}`);
    }
  }
  moves = [...moves].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
  return { moves, missing };
}

/** Ничего не регистрирует: движок не пишет в реестры приложения сам. */
export function registerEnginePlugins() {
  return MOVE_PLUGINS;
}

export default LOCOMOTION_PLUGIN_CONTRIBUTION;

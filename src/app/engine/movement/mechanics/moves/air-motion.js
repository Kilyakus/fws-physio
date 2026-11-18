/**
 * Move plugin «Air motion & gravity» — Гравитация с множителями, предельная скорость падения, планирование, парение.
 *
 * Плагин объявляет, ЧТО он даёт движку (`provides`), что ему нужно
 * (`requires`) и какие ключи тюнинга он читает. Ядро Locomotion не зависит от
 * набора: проект включает только те механики, которые ему нужны.
 */

export const id = 'air-motion';
export const order = 20;
export const name = 'Air motion & gravity';
export const description = 'Гравитация с множителями, предельная скорость падения, планирование, парение.';
export const provides = Object.freeze(['air.gravity', 'air.terminal']);
export const requires = Object.freeze(['ground-motion']);
export const tuning = Object.freeze(['MOVE.airControl', 'MOVE.fallGravity', 'MOVE.maxFall']);
export const config = null;

export default {
  id,
  order,
  name,
  description,
  provides,
  requires,
  tuning,
  config,
};

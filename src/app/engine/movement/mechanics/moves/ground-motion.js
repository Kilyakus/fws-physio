/**
 * Move plugin «Ground motion» — Разгон с инерцией, торможение против хода, упор при развороте, режимы «бег/шаг».
 *
 * Плагин объявляет, ЧТО он даёт движку (`provides`), что ему нужно
 * (`requires`) и какие ключи тюнинга он читает. Ядро Locomotion не зависит от
 * набора: проект включает только те механики, которые ему нужны.
 */

export const id = 'ground-motion';
export const order = 10;
export const name = 'Ground motion';
export const description = 'Разгон с инерцией, торможение против хода, упор при развороте, режимы «бег/шаг».';
export const provides = Object.freeze(['ground.momentum']);
export const requires = Object.freeze([]);
export const tuning = Object.freeze(['MOVE.accel', 'MOVE.brake', 'MOVE.sprintMul', 'MOVE.walkMul', 'MOVE.pivot']);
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

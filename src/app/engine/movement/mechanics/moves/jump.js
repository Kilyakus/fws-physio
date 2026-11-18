/**
 * Move plugin «Jump, coyote & buffer» — Земляной прыжок, койот-тайм, буфер прыжка, двойной прыжок только на подъёме.
 *
 * Плагин объявляет, ЧТО он даёт движку (`provides`), что ему нужно
 * (`requires`) и какие ключи тюнинга он читает. Ядро Locomotion не зависит от
 * набора: проект включает только те механики, которые ему нужны.
 */

export const id = 'jump';
export const order = 30;
export const name = 'Jump, coyote & buffer';
export const description = 'Земляной прыжок, койот-тайм и буфер прыжка.';
export const provides = Object.freeze(['jump.ground', 'jump.buffer', 'jump.coyote']);
export const requires = Object.freeze(['air-motion']);
export const tuning = Object.freeze(['MOVE.coyote', 'MOVE.jumpBuffer', 'CFG.physics.jumpVel']);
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

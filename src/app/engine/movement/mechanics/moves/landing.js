/**
 * Move plugin «Landing & stagger» — Классификация удара о землю, подгибающиеся колени, глубина просадки.
 *
 * Плагин объявляет, ЧТО он даёт движку (`provides`), что ему нужно
 * (`requires`) и какие ключи тюнинга он читает. Ядро Locomotion не зависит от
 * набора: проект включает только те механики, которые ему нужны.
 */

export const id = 'landing';
export const order = 100;
export const name = 'Landing & stagger';
export const description = 'Классификация удара о землю, подгибающиеся колени, глубина просадки.';
export const provides = Object.freeze(['landing.classify', 'landing.stagger']);
export const requires = Object.freeze(['air-motion']);
export const tuning = Object.freeze(['MOVE.staggerImpact', 'MOVE.staggerSpan']);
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

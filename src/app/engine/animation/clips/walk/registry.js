import clipData from './clip.js';

export default Object.freeze({
  id: "walk",
  label: "Walk · Шаг (CMU 08_01)",
  file: 'clip.js',
  order: 2,
  loop: true,
  gait: "walk",
  dirDeg: 0,
  reuse: false,
  viewerItems: [
  {
    "id": "mocap-walk",
    "group": "locomotion",
    "label": "CMU 08_01 · Шаг",
    "stance": "stand",
    "phase": "walk",
    "kind": "walk"
  }
],
  url: new URL('./clip.js', import.meta.url).href,
  data: clipData,
});

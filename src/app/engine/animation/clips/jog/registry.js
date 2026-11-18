import clipData from './clip.js';

export default Object.freeze({
  id: "jog",
  label: "Jog · Труcца (CMU 16_35)",
  file: 'clip.js',
  order: 3,
  loop: true,
  gait: "jog",
  dirDeg: 0,
  reuse: false,
  viewerItems: [
  {
    "id": "mocap-jog",
    "group": "locomotion",
    "label": "CMU 16_35 · Трусца",
    "stance": "stand",
    "phase": "jog",
    "kind": "jog"
  }
],
  url: new URL('./clip.js', import.meta.url).href,
  data: clipData,
});

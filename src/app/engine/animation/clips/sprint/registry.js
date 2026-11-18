import clipData from './clip.js';

export default Object.freeze({
  id: "sprint",
  label: "Sprint · Спринт (CMU 16_46)",
  file: 'clip.js',
  order: 5,
  loop: true,
  gait: "sprint",
  dirDeg: 0,
  reuse: false,
  viewerItems: [
  {
    "id": "mocap-sprint",
    "group": "locomotion",
    "label": "CMU 16_46 · Спринт",
    "stance": "stand",
    "phase": "sprint",
    "kind": "sprint"
  }
],
  url: new URL('./clip.js', import.meta.url).href,
  data: clipData,
});

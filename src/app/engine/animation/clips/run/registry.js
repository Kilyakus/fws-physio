import clipData from './clip.js';

export default Object.freeze({
  id: "run",
  label: "Run · Бег (CMU 09_01)",
  file: 'clip.js',
  order: 4,
  loop: true,
  gait: "run",
  dirDeg: 0,
  reuse: false,
  viewerItems: [
  {
    "id": "mocap-run",
    "group": "locomotion",
    "label": "CMU 09_01 · Бег",
    "stance": "stand",
    "phase": "run",
    "kind": "run"
  }
],
  url: new URL('./clip.js', import.meta.url).href,
  data: clipData,
});

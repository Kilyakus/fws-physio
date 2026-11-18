import clipData from './clip.js';

export default Object.freeze({
  id: "jump",
  label: "Jump & Land · Прыжок и приземление (CMU 13_11)",
  file: 'clip.js',
  order: 6,
  loop: false,
  gait: null,
  dirDeg: null,
  reuse: false,
  viewerItems: [
  {
    "id": "mocap-jump",
    "group": "air",
    "label": "CMU 13_11 · Прыжок",
    "stance": "air",
    "phase": "jump",
    "kind": "jump"
  }
],
  url: new URL('./clip.js', import.meta.url).href,
  data: clipData,
});

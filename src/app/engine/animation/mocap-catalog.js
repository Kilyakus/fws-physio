// The seven built-in locomotion clips are the unchanged sampled data files
// shipped with the package. No runtime FBX or network request is required.
import walk from './clips/walk/clip.js';
import jog from './clips/jog/clip.js';
import run from './clips/run/clip.js';
import sprint from './clips/sprint/clip.js';
import jump from './clips/jump/clip.js';
import crouchIdle from './clips/crouch-idle/clip.js';
import crouchWalk from './clips/crouch-walk/clip.js';

const samples = new Map([
  ['walk', walk], ['jog', jog], ['run', run], ['sprint', sprint],
  ['jump', jump], ['crouch-idle', crouchIdle], ['crouch-walk', crouchWalk],
]);
const info = [
  ['walk', 'CMU 08_01 · Шаг', 'gait', true, ['walk']],
  ['jog', 'CMU 16_35 · Трусца', 'gait', true, ['walk']],
  ['run', 'CMU 09_01 · Бег', 'gait', true, ['walk']],
  ['sprint', 'CMU 16_46 · Спринт', 'gait', true, ['walk']],
  ['jump', 'CMU 13_11 · Прыжок и приземление', 'jump', false, ['jump']],
  ['crouch-idle', 'FBX · Низкий присед', 'crouch', true, ['crouch']],
  ['crouch-walk', 'FBX · Ходьба в приседе', 'crouch', true, ['crouch-walk']],
];
export const MOCAP_ANIMATIONS = Object.freeze(info.map(([kind,label,playback,loop,slots]) => {
  const data=samples.get(kind);
  const duration=playback==='gait' ? data.stride/data.speed : playback==='jump' ? .55+data.land.dur : data.duration;
  return Object.freeze({id:`mocap-${kind}`,label,type:'mocap',mocapKind:kind,playback,loop,
    slots:Object.freeze(slots),sourceDuration:duration,duration});
}));
export function mocapEntry(id) {return MOCAP_ANIMATIONS.find(entry=>entry.id===id) ?? null;}
export function mocapData(kind) {return samples.get(kind) ?? null;}

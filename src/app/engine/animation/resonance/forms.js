// Movement-only form data adapted from Resonance stances.js, poses.js and agility-data.js.
// POWER TRIP © 2026 Caleb Zinabu. See LICENSE-RESONANCE.txt.
//
// The studio keeps one neutral walking style. Named combat stances and their
// acrobatic move tables (evade, roll, dash, double jump, wall kick) are gone:
// a full game build loads them from its own plugin engine.
export const BASE_FORM = 'walk';
export const FORMS = Object.freeze({
 walk:{name:'Walk',move:.86,accel:.65,gait:{amp:1.2,lift:.78,bob:.85,lean:.8},foot:{crouch:-.17,splay:.52,lead:.08,lean:.12},land:{depth:1.35,spring:.75,splay:.35},run:{twist:.7,pump:.8},glide:{legs:'tuck',pitch:-.08},jump:{tuck:.45}},
});
export const formFor = id => FORMS[id] || FORMS[BASE_FORM];

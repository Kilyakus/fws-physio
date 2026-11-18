/** Optional Three.js animation layer. Physics and CineCam remain independent. */
export { MOCAP_ANIMATIONS, mocapData, mocapEntry } from './mocap-catalog.js';
export { MocapPlayer, sampleCurve } from './mocap-player.js';
export { MapPoseRig, createModelPoseRig, resolveModelBones, MODEL_BONE_ALIASES, CORE_BONES } from './pose-rig.js';
export { ResonanceAnimator } from './resonance/animator.js';
export { ResonancePreview, blendToIdle } from './resonance/preview.js';
export { solveCrouchLegs, orientCrouchLegs, CROUCH_LATERAL_STRIDE } from './crouch-ik.js';
export { CrouchFooting } from './crouch-footing.js';
export { MocapLocomotionAnimator, measureSkinnedLowestPoint } from './locomotion-animator.js';

// CineCam public entry point; implementation parts stay flat beside this module.
export {
  CINECAM_BODY_RELATIVE_KEYS,
  CINECAM_REFERENCE_BODY_HEIGHT_M,
  DEFAULT_CINECAM_CONFIG,
  applyCineCamBodyHeight,
  resolveCineCamConfig,
} from './config/cinecam-config.js';
export { CineCamInputController } from './input/cinecam-input.js';
export {
  CineCam,
  applyCineCamPose,
  buildCineCamFirstPersonPose,
  updateCineCamFov,
} from './core/cinecam-engine.js';
export { CineCamRig } from './rig/cinecam-rig.js';
export { CineCam as default } from './core/cinecam-engine.js';

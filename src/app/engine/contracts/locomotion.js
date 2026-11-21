// Stable, data-only locomotion/animation tuning shared across Physio hosts.
// Keep this module independent of the movement and animation implementations.

/** Planted-foot gait tuning: distances in metres, speeds in m/s, rig values in model units. */
export const GAIT = {
  step: [0.5, 0.145, 2.0],
  duty: [0.6, 0.32],
  runFrom: 2.5, runAt: 7,
  lift: [0.07, 0.3],
  bob: [0.022, 0.07],
  runDrop: 0.06,
  blendFrom: 0.15, blendTo: 1.1,
  reachDown: 0.35,
  hipSink: 0.8,
  walkStride: 1.0,
  walkSway: 0.3,
  accelLean: 0.014, accelBank: 0.011, accelMax: 0.2, accelSmooth: 9,
};

/** Idle foot placement tuning: distances in metres, angles in radians. */
export const FOOTING = {
  reach: 0.16,
  turn: 0.6,
  stepTime: 0.2,
  lift: 0.09,
  lead: 0.12,
  cutStrike: 0.37,
  spinRate: 6,
};

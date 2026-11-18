// Locomotion engine — tuning that used to live in `src/app/data/movement.js`.
// Ground/air movement, parkour, gait and footing are engine data: они описывают
// механику движения и не зависят от конкретной игры.

/* GAIT: how the feet carry the body (player/anim/gait.js). The legs are solved to planted foot targets, so a foot on
   the ground stays where it landed instead of skating. Distances are metres in the world, speeds m/s.
   A stance's `gait` (data/stances.js) scales these: amp → step length, lift → foot lift, bob → hip bob. */
export const GAIT = {
  step: [0.5, 0.145, 2.0],  // step length = base + per (m/s) of speed, capped: a walk takes short steps, a sprint long ones
  duty: [0.6, 0.32],        // share of each foot's cycle spent on the ground, walk → run (below 0.5 both feet leave it)
  runFrom: 2.5, runAt: 7,   // speeds (m/s) the walk becomes a run over
  lift: [0.07, 0.3],        // swing foot clearance, walk → run (the run's heel kicks up behind)
  bob: [0.022, 0.07],       // hip dip at each footfall (rig units), walk → run
  runDrop: 0.06,            // hips sit this much lower at a run so the knees stay flexed
  blendFrom: 0.15, blendTo: 1.1,   // below `blendFrom` m/s the stance footwork owns the legs; above `blendTo` the gait does
  // weight: the body leans with ACCELERATION (a push to start, a sit-back to stop, a bank into a turn), on top of the
  // small speed lean animation.js already gives
  // uneven ground: each foot stands on what is under it; the hips sink to let the lower foot reach
  reachDown: 0.35,      // furthest (m) a foot reaches below the body's support (past an edge it hangs)
  hipSink: 0.8,         // share of the lower foot's drop the hips sink by
  // walk mode (Q): a brisk, menacing PACE, not a stroll. The captured walk is kept (never the jog it would blend into
  // at this speed) and sped up with quicker steps as much as longer ones; the hips and shoulders stay level instead of
  // rocking side to side over each foot
  walkStride: 1.0,      // step length multiplier while walking (above 1: fewer, longer steps; below: quicker ones)
  walkSway: 0.3,        // share of the stride's side-to-side hip sway and roll kept while walking
  accelLean: 0.014, accelBank: 0.011, accelMax: 0.2, accelSmooth: 9,
};

/* FOOTING: standing and slow footwork (player/anim/footing.js). Feet stay locked on the floor; one steps when it is
   out of place. Distances in metres, angles in radians. */
export const FOOTING = {
  reach: 0.16,      // a foot this far from where the stance wants it takes a step
  turn: 0.6,        // ... or when the body has turned this far from the way the foot points
  stepTime: 0.2,    // seconds for a step (a little longer for a big one)
  lift: 0.09,       // how high the stepping foot comes up
  lead: 0.12,       // a step aims this many seconds of drift ahead
  cutStrike: 0.37,  // a cut's lead step plants at this share of the swing (as the blade lands)
  spinRate: 6,      // the body turning faster than this (rad/s, a spinning cut) pivots the feet with it
};

// Locomotion engine — tuning for the library movement set.
// Ground/air movement and gait are engine data: они описывают механику движения
// и не зависят от конкретной игры.

export const MOVE = {
  // ground: speed builds instead of snapping to the top; planting to turn or stop brakes harder than you accelerate
  accel: 22,            // m/s² toward the input direction
  brake: 46,            // m/s² when stopping or reversing against your momentum
  // air: a jump keeps its takeoff momentum; WASD only nudges it
  airControl: 0.22,     // fraction of ground accel available while airborne
  fallGravity: 1.6,     // gravity multiplier once falling — a sharper arc, no hang at the top
  maxFall: 30,          // terminal fall speed
  coyote: 0.1,          // seconds after running off a ledge that a jump still counts as a ground jump
  jumpBuffer: 0.13,     // a jump pressed this close before landing fires on touchdown
  // landings: past `staggerImpact` (m/s) the knees buckle
  staggerImpact: 22.5,  // a plain jump lands ~12; a drop past ~6 m buckles
  staggerMin: 0.16, staggerMax: 0.5, staggerSpan: 12,   // stagger seconds, ramped over `staggerSpan` m/s past the threshold
  staggerMove: 0.3,     // movement multiplier while staggered
  // sprint and walk: Shift is the run modifier, plain WASD is the walk
  sprintMul: 1.3,       // top speed while running (×6.4 ≈ 8.3 m/s)
  walkMul: 0.47,        // top speed while walking (×6.4 ≈ 3.0 m/s: a brisk pace, still a walk, see GAIT.walkStride)
  runAccel: 90, runBrake: 110,   // m/s² up to speed and down to a stop, × the form's accel
  sprintAccel: 0.55,    // steering while sprinting is heavier (accel multiplier)
  sprintTurn: 4.2,      // max body turn rate while sprinting (rad/s)
  // turning weight: the body turns at a capped rate instead of snapping
  turnRate: 10,         // rad/s
  pivotAngle: 2.1,      // reversing input by more than this (rad) at speed plants the feet and pivots
  pivotTime: 0.16, pivotMinSpeed: 5,
};

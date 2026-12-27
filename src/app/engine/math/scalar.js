/** Scalar helpers shared by the engine, animation, camera and studio. */

/** Clamp `v` into [min, max]. */
export const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

/** Clamp `v` into [0, 1]. */
export const clamp01 = v => clamp(v, 0, 1);

/** Wrap an angle into (-π, π]. */
export const wrapAngle = x => Math.atan2(Math.sin(x), Math.cos(x));

/** Signed shortest angle from `current` to `target`, in (-π, π]. */
export const shortestAngle = (target, current) => wrapAngle(target - current);

// Pose solvers for the hero rig: two-bone arm IK and "point this held thing that way" for blades and guns.
//
// Everything here works in CHEST space (the rig's chest joint: +x is the weapon-hand side, +y up, +z the way the
// hero faces), so a pose authored as "hand here, blade pointing there" turns with the upper body for free.

import { clamp } from '../math/spring-ik-math.js';

// THREE and the host rig dimensions are injected; no dependency on the game.
export function createCombatIk(THREE, DIM) {
  if (!THREE || !DIM || !Number.isFinite(DIM.upper) || !Number.isFinite(DIM.fore) || !(DIM.upper > 0) || !(DIM.fore > 0)) throw new TypeError('createCombatIk requires THREE and positive upper/fore lengths');

const UP = new THREE.Vector3(0, 1, 0);
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion(), _m = new THREE.Matrix4();
// Fixed 90deg anatomical palm grip for cylindrical bladed hilts: maps local +Y (emitter/blade) out the +Z thumb side of A.wr
const _qPalm = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI * 0.5);

/* The rotation taking `from`-local directions into `to`'s frame, read from the world matrices. Not via
   getWorldQuaternion: the hero model is mirrored (see rig.js MIRROR), and a world quaternion can't hold a mirror. */
const _m2 = new THREE.Matrix4();
function relRot(to, from, out){
  _m2.copy(to.matrixWorld).invert().multiply(from.matrixWorld);
  return out.setFromRotationMatrix(_m.extractRotation(_m2));
}

/* Two-bone IK: put the arm's wrist at `target` (chest space), bending the elbow toward `pole` (a chest-space
   direction the elbow should point, e.g. down and out). Writes sh.quaternion and el.rotation; leaves wr alone. */
function solveArm(arm, target, pole){
  const a = DIM.upper, b = DIM.fore;
  const S = arm.sh.position;
  const d = _a.subVectors(target, S);
  if (!Number.isFinite(d.x + d.y + d.z) || d.lengthSq() < 1e-8) {
    d.set(0, -1, 0.05);
  }
  const dist = clamp(d.length(), 0.08, a + b - 0.002);
  const dn = d.normalize();
  // elbow bend from the law of cosines; the forearm folds toward the arm's local +z
  const inner = Math.acos(clamp((a*a + b*b - dist*dist) / (2*a*b), -1, 1));
  const bend = Math.PI - inner;
  arm.el.rotation.set(-bend, 0, 0);
  // the wrist in the shoulder's rest frame, then the swing that lays that onto the target direction
  const h = _b.set(0, -a - b*Math.cos(bend), b*Math.sin(bend)).normalize();
  _q.setFromUnitVectors(h, dn);
  // twist about the shoulder→wrist line so the elbow points toward the pole
  const e = _c.set(0, -a, 0).applyQuaternion(_q);
  e.addScaledVector(dn, -e.dot(dn));
  const p = (pole && Number.isFinite(pole.x + pole.y + pole.z))
    ? _d.copy(pole)
    : _d.set(0, -1, -0.25);
  p.addScaledVector(dn, -p.dot(dn));
  if (e.lengthSq() > 1e-8 && p.lengthSq() > 1e-8){
    e.normalize(); p.normalize();
    const ang = Math.atan2(_b.crossVectors(e, p).dot(dn), e.dot(p));
    _q2.setFromAxisAngle(dn, ang);
    _q.premultiply(_q2);
  }
  arm.sh.quaternion.copy(_q);
}

const _qShDyn = new THREE.Quaternion(), _qElDyn = new THREE.Quaternion();
const _qShAnc = new THREE.Quaternion(), _qShAncInv = new THREE.Quaternion(), _qElAnc = new THREE.Quaternion();
const _qSwing = new THREE.Quaternion(), _qRoll = new THREE.Quaternion(), _qId = new THREE.Quaternion();
const _elChest = new THREE.Vector3(), _foreAnc = new THREE.Vector3(), _foreWant = new THREE.Vector3(), _foreDir = new THREE.Vector3();
const _bSh = new THREE.Vector3(), _bAncSh = new THREE.Vector3(), _pCur = new THREE.Vector3(), _pAnc = new THREE.Vector3();

/**
 * Pelvis-level block IK solver:
 * - At `lockWeight === 1`, locks `arm.sh.quaternion` 100% rigidly static at `(anchorTarget, anchorPole)` so the upper arm
 *   and shoulder never pump, twist, or wing out while holding a pelvis-level block.
 * - Allows `arm.el.quaternion` (the forearm) to rotate ONLY very slightly (`<= maxForeSwingRad` swing + `<= maxForeRollRad`
 *   pronation/supination roll) around its anchored bend, leaving 90%+ of blade movement to the wrist (`aimHeld`).
 */
function solvePelvisAnchoredArm(
  arm,
  anchorTarget,
  anchorPole,
  liveTarget,
  livePole,
  bladeDir,
  anchorBladeDir,
  lockWeight = 1,
  maxForeSwingRad = 0.085,
  maxForeRollRad = 0.10
){
  const w = clamp(lockWeight, 0, 1);
  if (w <= 1e-4) {
    solveArm(arm, liveTarget, livePole);
    return;
  }
  if (w < 0.999) {
    solveArm(arm, liveTarget, livePole);
    _qShDyn.copy(arm.sh.quaternion);
    _qElDyn.copy(arm.el.quaternion);
  }

  // Exact static shoulder & base elbow pose for the pelvis anchor
  solveArm(arm, anchorTarget, anchorPole);
  _qShAnc.copy(arm.sh.quaternion);
  _qShAncInv.copy(_qShAnc).invert();
  _qElAnc.copy(arm.el.quaternion);

  // Elbow origin in chest space with static shoulder
  _elChest.set(0, -DIM.upper, 0).applyQuaternion(_qShAnc).add(arm.sh.position);
  // Anchor forearm unit direction in `arm.sh` local space
  _foreAnc.set(0, -1, 0).applyQuaternion(_qElAnc).normalize();

  // Desired forearm direction in `arm.sh` local space (subtle live-hand delta + tiny sympathetic blade-tilt follow)
  _foreWant.subVectors(liveTarget, _elChest).applyQuaternion(_qShAncInv);
  if (_foreWant.lengthSq() < 1e-6) _foreWant.copy(_foreAnc).multiplyScalar(DIM.fore);
  _foreWant.normalize();

  if (bladeDir && anchorBladeDir) {
    _bSh.copy(bladeDir).applyQuaternion(_qShAncInv);
    _bAncSh.copy(anchorBladeDir).applyQuaternion(_qShAncInv);
    _foreWant.addScaledVector(_pCur.subVectors(_bSh, _bAncSh), 0.065).normalize();
  }

  _qSwing.setFromUnitVectors(_foreAnc, _foreWant);
  const swingAng = 2 * Math.acos(clamp(Math.abs(_qSwing.w), 0, 1));
  if (swingAng > maxForeSwingRad && swingAng > 1e-6) {
    _qSwing.copy(_qId).slerp(_q2.copy(_qSwing), maxForeSwingRad / swingAng);
  }
  _foreDir.copy(_foreAnc).applyQuaternion(_qSwing).normalize();

  // Subtle forearm pronation/supination roll around the forearm axis
  _qRoll.identity();
  if (bladeDir && anchorBladeDir) {
    _pAnc.copy(_bAncSh).addScaledVector(_foreDir, -_bAncSh.dot(_foreDir));
    _pCur.copy(_bSh).addScaledVector(_foreDir, -_bSh.dot(_foreDir));
    if (_pAnc.lengthSq() > 0.015 && _pCur.lengthSq() > 0.015) {
      _pAnc.normalize();
      _pCur.normalize();
      const rawRoll = Math.atan2(_c.crossVectors(_pAnc, _pCur).dot(_foreDir), _pAnc.dot(_pCur));
      const clampedRoll = clamp(rawRoll * 0.18, -maxForeRollRad, maxForeRollRad);
      _qRoll.setFromAxisAngle(_foreDir, clampedRoll);
    }
  }

  _q3.copy(_qRoll).multiply(_qSwing).multiply(_qElAnc);

  if (w >= 0.999) {
    arm.sh.quaternion.copy(_qShAnc);
    arm.el.quaternion.copy(_q3);
  } else {
    arm.sh.quaternion.copy(_qShDyn).slerp(_qShAnc, w);
    arm.el.quaternion.copy(_qElDyn).slerp(_q3, w);
  }
}

/* Point a held node so its local `axis` (e.g. the blade's +y) lies along `dir` (chest space), splitting the turn
   between the wrist joint (`wristShare` of it, the visible wrist snap) and the node itself. Call after the arm is
   posed. `chest` and the arm must have up-to-date world matrices (updateWorldMatrix). */
function aimHeld(chest, wr, node, axis, dir, wristShare = 0.35, upAxis = null, upHint = null){
  // chest-space dir → the elbow's frame (the wrist joint's parent)
  const el = wr.parent;
  el.updateWorldMatrix(true, false);
  relRot(el, chest, _q2);   // chest → elbow frame
  const want = _a.copy(dir).applyQuaternion(_q2).normalize();
  if (!upAxis && Math.abs(axis.y) > 0.8) {
    // Cylindrical sword/saber hilt: rest inside the closed palm (_qPalm) so regular grip (+Y) exits out the thumb (+Z)
    // side of the fist and wristShare only drives true anatomical wrist flexion without flipping the fist upside-down.
    _b.copy(axis).normalize().applyQuaternion(_qPalm);
    const wristFull = _q.setFromUnitVectors(_b, want);
    wr.quaternion.identity().slerp(wristFull, wristShare);
    node.quaternion.copy(wr.quaternion).invert().multiply(wristFull).multiply(_qPalm);
    return;
  }
  if (upAxis && upHint) {
    // Anatomical Capsule Mannequin palm grip (`_qPalm = Rx(+PI/2)`):
    // maps node +Z (barrel / front face) out the forearm/knuckles (-Y of A.wr) and node +Y (top / sights) to the
    // thumb edge (+Z of A.wr), so `wristFull` is pure natural wrist flexion/deviation and the pistol grip stays inside the fist!
    _b.copy(axis).normalize().applyQuaternion(_qPalm);
    const wristFull = _q.setFromUnitVectors(_b, want);
    const cur = _c.copy(upAxis).applyQuaternion(_qPalm).applyQuaternion(wristFull);
    const hint = _d.copy(upHint).applyQuaternion(_q2);
    cur.addScaledVector(want, -cur.dot(want));
    hint.addScaledVector(want, -hint.dot(want));
    if (cur.lengthSq() > 1e-8 && hint.lengthSq() > 1e-8) {
      cur.normalize();
      hint.normalize();
      const ang = Math.atan2(_b.crossVectors(cur, hint).dot(want), cur.dot(hint));
      wristFull.premultiply(_q3.setFromAxisAngle(want, ang));
    }
    wr.quaternion.identity().slerp(wristFull, wristShare);
    node.quaternion.copy(wr.quaternion).invert().multiply(wristFull).multiply(_qPalm);
    return;
  }
  const full = _q.setFromUnitVectors(_b.copy(axis).normalize(), want);
  wr.quaternion.identity().slerp(full, wristShare);
  node.quaternion.copy(wr.quaternion).invert().multiply(full);   // node = wr⁻¹ · full
}

/* A point on a held node (node-local), expressed in chest space — e.g. where the off-hand closes on the hilt. */
function pointInChest(chest, node, local, out){
  node.updateWorldMatrix(true, false);
  out.copy(local).applyMatrix4(node.matrixWorld);
  chest.updateWorldMatrix(true, false);
  return out.applyMatrix4(_m.copy(chest.matrixWorld).invert());
}

/* The wrist's position in chest space (for seeding an IK pose from wherever FK left the arm). */
function wristInChest(chest, arm, out){
  arm.wr.updateWorldMatrix(true, false);
  out.setFromMatrixPosition(arm.wr.matrixWorld);
  chest.updateWorldMatrix(true, false);
  return out.applyMatrix4(_m.copy(chest.matrixWorld).invert());
}
/* A held node's axis direction in chest space. */
function axisInChest(chest, node, axis, out){
  node.updateWorldMatrix(true, false);
  chest.updateWorldMatrix(true, false);
  return out.copy(axis).applyQuaternion(relRot(chest, node, _q3)).normalize();
}

/* Direction slerp (handles the long sweeps of a cut without collapsing through the middle). */
function slerpDir(a, b, t, out){
  const dot = clamp(a.dot(b), -1, 1);
  if (dot > 0.9995) return out.copy(a).lerp(b, t).normalize();
  const th = Math.acos(dot);
  if (th > Math.PI - 1e-3){   // opposite: go round through UP-ish
    const mid = _c.crossVectors(a, UP).lengthSq() > 1e-6 ? _c.crossVectors(a, UP).normalize() : _c.set(1, 0, 0);
    return t < 0.5 ? slerpDir(a, mid, t*2, out) : slerpDir(mid, b, t*2 - 1, out);
  }
  const s = Math.sin(th);
  return out.copy(a).multiplyScalar(Math.sin((1-t)*th) / s).addScaledVector(b, Math.sin(t*th) / s).normalize();
}

/* Hand path: interpolate around a pivot (the chest centre) so cuts travel on an arc, not a straight chord. */
function arcLerp(a, b, t, pivot, out){
  const ra = _c.subVectors(a, pivot), la = ra.length();
  const rb = _d.subVectors(b, pivot), lb = rb.length();
  if (la < 1e-4 || lb < 1e-4) return out.copy(a).lerp(b, t);
  const da = ra.clone().divideScalar(la), db = rb.clone().divideScalar(lb);
  slerpDir(da, db, t, out);
  return out.multiplyScalar(la + (lb - la) * t).add(pivot);
}

return Object.freeze({ solveArm, solvePelvisAnchoredArm, aimHeld, pointInChest, wristInChest, axisInChest, slerpDir, arcLerp });
}

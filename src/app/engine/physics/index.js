import * as CANNON from 'cannon-es';
import {clamp} from '../math/scalar.js';

// Compatible with Rephlexia's ragdoll filters. All coordinates are SI metres.
export const GROUPS = Object.freeze({ GROUND: 1, RAGDOLL: 2, ACTOR: 2, PROP: 4, PROPS: 4 });
/** Character prop collider anatomy, ported from Rephlexia ragdoll _buildRig:
 * [centerX, centerYfromGround, centerZ, halfX, halfY, halfZ] per body part
 * for a 1.74 m figure. Shared by the physics body and its debug wireframe. */
export const CHARACTER_PROP_PARTS = Object.freeze([
  [0, .96, 0, .145, .09, .095],                                  // pelvis
  [0, 1.27, 0, .165, .22, .105],                                 // torso
  [0, 1.62, 0, .105, .12, .11],                                  // head
  [.115, .69, 0, .06, .21, .06], [-.115, .69, 0, .06, .21, .06], // thighs
  [.115, .28, 0, .05, .20, .05], [-.115, .28, 0, .05, .20, .05], // shins
  [.115, .04, .035, .065, .04, .12], [-.115, .04, .035, .065, .04, .12], // feet
  [.225, 1.29, 0, .045, .14, .045], [-.225, 1.29, 0, .045, .14, .045], // upper arms
  [.225, 1.01, 0, .04, .14, .04], [-.225, 1.01, 0, .04, .14, .04],   // forearms
].map(row => Object.freeze(row)));
const finite = (v, fallback) => Number.isFinite(v) ? v : fallback;
const positive = (v, fallback) => Number.isFinite(v) && v > 0 ? v : fallback;
const xyz = (value, fallback = [0, 0, 0]) => {
  const v = Array.isArray(value) ? value : value && [value.x, value.y, value.z];
  if (!v || v.length !== 3 || !v.every(Number.isFinite)) return [...fallback];
  return v;
};
const vec = (C, value, fallback) => new C.Vec3(...xyz(value, fallback));

/** Rephlexia's water, pool boundary, terrain and limb-push rules, extracted
 * without a renderer or application dependency. Call once per physics substep,
 * before world.step(). The caller may pass bodies it owns, not only props. */
export function applyEnvironmentEffects({ world, props = [], pools = [], heightfield = null,
  strikers = [], waterBodies = [], dt = 1 / 120 } = {}) {
  if (!Number.isFinite(dt) || dt <= 0) return;
  for (const pool of pools || []) {
    if (pool?.type !== 'water') continue;
    const minX = pool.xM - pool.halfXM, maxX = pool.xM + pool.halfXM;
    const minZ = pool.zM - pool.halfZM, maxZ = pool.zM + pool.halfZM;
    const level = finite(pool.waterLevelM, 0.34);
    for (const p of props) {
      const b = p?.body, pos = b?.position;
      if (!pos || b.mass <= 0 || pos.x < minX || pos.x > maxX || pos.z < minZ || pos.z > maxZ || pos.y >= level + 0.08) continue;
      const submerged = clamp((level - pos.y + 0.14) / 0.28, 0, 1);
      if (submerged <= 0) continue;
      b.wakeUp();
      b.velocity.y += submerged * (p.buoyant ? 19.5 : 11.5) * dt;
      b.velocity.x *= Math.max(0.85, 1 - 2.6 * dt);
      b.velocity.y *= Math.max(0.80, 1 - 4.8 * dt);
      b.velocity.z *= Math.max(0.85, 1 - 2.6 * dt);
    }
    for (const b of waterBodies) {
      if (!b?.position || !b.velocity) continue;
      const p = b.position;
      if (p.x >= minX && p.x <= maxX && p.z >= minZ && p.z <= maxZ && p.y < level) {
        b.velocity.x *= Math.max(0.88, 1 - 2.2 * dt);
        b.velocity.z *= Math.max(0.88, 1 - 2.2 * dt);
      }
    }
  }
  for (const p of props) {
    const b = p?.body, pos = b?.position;
    if (!pos || b.mass <= 0) continue;
    // Simple per-prop support for host heightfields; static boxes/ramps use
    // Cannon contacts instead. This is deliberately not a full terrain mesh.
    if (typeof heightfield?.heightAtMeters === 'function') {
      const ground = heightfield.heightAtMeters(pos.x, pos.z);
      const halfH = p.halfHeightM ?? p.radiusM ?? 0.18;
      if (Number.isFinite(ground) && pos.y < ground + halfH) {
        pos.y = ground + halfH;
        if (b.velocity.y < 0) b.velocity.y = -b.velocity.y * 0.25;
        b.aabbNeedsUpdate = true;
      }
    }
    const bounds = p.boundsM;
    if (bounds && pos.y < finite(bounds.maxYM, 0.42)) {
      const r = p.boundRadiusM ?? p.radiusM ?? 0.16;
      const x0 = bounds.minXM + r, x1 = bounds.maxXM - r;
      const z0 = bounds.minZM + r, z1 = bounds.maxZM - r;
      if (Number.isFinite(x0) && Number.isFinite(x1) && x0 <= x1) {
        if (pos.x < x0) { pos.x = x0; if (b.velocity.x < 0) b.velocity.x *= -0.65; b.aabbNeedsUpdate = true; }
        else if (pos.x > x1) { pos.x = x1; if (b.velocity.x > 0) b.velocity.x *= -0.65; b.aabbNeedsUpdate = true; }
      }
      if (Number.isFinite(z0) && Number.isFinite(z1) && z0 <= z1) {
        if (pos.z < z0) { pos.z = z0; if (b.velocity.z < 0) b.velocity.z *= -0.65; b.aabbNeedsUpdate = true; }
        else if (pos.z > z1) { pos.z = z1; if (b.velocity.z > 0) b.velocity.z *= -0.65; b.aabbNeedsUpdate = true; }
      }
    }
    for (const limb of strikers) {
      if (!limb?.position || !limb.velocity) continue;
      const dx = pos.x - limb.position.x, dy = pos.y - limb.position.y, dz = pos.z - limb.position.z;
      const distance = Math.hypot(dx, dy, dz), hitR = (p.radiusM || 0.22) + 0.19;
      if (distance <= 1e-4 || distance >= hitR) continue;
      const speed = Math.hypot(limb.velocity.x, limb.velocity.y, limb.velocity.z);
      if (speed <= 0.65) continue;
      const push = Math.min(4.8, speed * 0.55) / Math.max(1, (b.mass || 3) * 0.32);
      b.wakeUp();
      b.velocity.x += dx / distance * push * 8 * dt + limb.velocity.x * 0.9 * dt;
      b.velocity.y += Math.max(0.2, dy / distance * push * 4 * dt + 1.4 * dt);
      b.velocity.z += dz / distance * push * 8 * dt + limb.velocity.z * 0.9 * dt;
    }
  }
}

/** The directional strike used by Rephlexia, independent of the character. */
export function strikeProps(props, origin, direction, reach = 1.25, impulse = 18) {
  if (!origin || !direction || !(reach > 0)) return 0;
  let hits = 0;
  for (const p of props || []) {
    const b = p?.body;
    if (!b || b.mass <= 0) continue;
    const dx = b.position.x - origin.x, dy = b.position.y - origin.y, dz = b.position.z - origin.z;
    const d = Math.hypot(dx, dy, dz);
    if (d > reach || d < 1e-4) continue;
    const dot = (dx * direction.x + dz * direction.z) / Math.max(1e-4, Math.hypot(dx, dz));
    if (dot < -0.15) continue;
    const falloff = Math.max(0.25, 1 - d / reach);
    const dv = impulse * falloff / Math.max(1.2, b.mass || 4);
    b.wakeUp();
    b.velocity.x += direction.x * dv + dx / d * dv * 0.35;
    b.velocity.y += Math.max(1.1, direction.y * dv + 1.8 * falloff);
    b.velocity.z += direction.z * dv + dz / d * dv * 0.35;
    b.angularVelocity.set(-direction.z * dv * 0.8, 0, direction.x * dv * 0.8);
    hits++;
  }
  return hits;
}

/**
 * A self-contained Cannon world, or a non-owning adapter over an existing world.
 * Bodies/constraints created by this instance are owned and removed by dispose.
 * A borrowed world's other bodies, timestep and gravity are never overwritten.
 */
export class PhysioWorld {
  constructor({ world = null, material = null, cannon = CANNON, gravity = [0, -9.81, 0],
    floor = world == null, floorY = 0, iterations = 24, tolerance = 0.0005,
    maxStep = 1 / 120, maxFrame = 1 / 15 } = {}) {
    this.C = cannon;
    this.world = world ?? new cannon.World();
    this.ownsWorld = !world;
    this.material = material ?? new cannon.Material('physio');
    this.props = new Set(); this.statics = []; this.actors = new Map(); this.grabs = new Set();
    this.pools = []; this.heightfield = null; this.disposed = false;
    this.maxStep = positive(maxStep, 1 / 120); this.maxFrame = positive(maxFrame, 1 / 15);
    if (this.ownsWorld) {
      this.world.gravity.set(...xyz(gravity, [0, -9.81, 0]));
      this.world.allowSleep = true; this.world.solver.iterations = iterations; this.world.solver.tolerance = tolerance;
      this.contact = new cannon.ContactMaterial(this.material, this.material, {
        friction: 0.65, restitution: 0, contactEquationStiffness: 1e7, contactEquationRelaxation: 4,
      });
      this.world.addContactMaterial(this.contact);
    }
    this.floorBody = null;
    if (floor) {
      this.floorBody = new cannon.Body({mass: 0, material: this.material, collisionFilterGroup: GROUPS.GROUND,
        collisionFilterMask: GROUPS.PROP | GROUPS.RAGDOLL});
      this.floorBody.addShape(new cannon.Plane()); this.floorBody.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
      this.floorBody.position.y = finite(floorY, 0); this.world.addBody(this.floorBody);
    }
  }
  _assertLive() { if (this.disposed) throw new Error('PhysioWorld has been disposed'); }
  setGravity(x, y, z) {
    this._assertLive(); const v = arguments.length === 1 ? xyz(x, [0, -9.81, 0]) : xyz([x, y, z], [0, -9.81, 0]);
    this.world.gravity.set(...v);
    for (const p of this.props) p.body.wakeUp();
  }
  createProp(spec = {}) {
    this._assertLive();
    const C = this.C, type = spec.type ?? 'sphere';
    if (!['sphere', 'box', 'pendulumBag', 'character', 'lampPost'].includes(type)) throw new TypeError(`Unknown prop type: ${type}`);
    const radius = positive(spec.radiusM, type === 'character' ? 0.28 : type === 'pendulumBag' ? 0.22 : 0.18);
    const height = positive(spec.heightM, type === 'character' ? 1.75 : type === 'lampPost' ? 3.4 : 0.88);
    const position = vec(C, spec.positionM, type === 'character' || type === 'lampPost' ? [0, height / 2, 0] : [0, 0.5, 0]);
    const he = xyz(spec.halfExtentsM, [0.18, 0.18, 0.18]).map(v => positive(v, 0.18));
    const mass = type === 'lampPost' ? 0 : positive(spec.mass, type === 'pendulumBag' ? 16 : type === 'character' ? 20 : 3.5);
    const damping = type === 'pendulumBag' ? [0.14, 0.35] : type === 'character' ? [0.12, 0.22] : type === 'box' ? [0.12, 0.18] : [0.10, 0.14];
    const body = new C.Body({mass, material: this.material,
      linearDamping: clamp(finite(spec.linearDamping, damping[0]), 0, 1),
      angularDamping: clamp(finite(spec.angularDamping, damping[1]), 0, 1),
      collisionFilterGroup: GROUPS.PROP, collisionFilterMask: GROUPS.GROUND | GROUPS.RAGDOLL | GROUPS.PROP});
    // Character: compound collider from the Rephlexia anatomy table
    // (ragdoll _buildRig): one box per body part — pelvis, torso, head,
    // thighs, shins, feet, upper arms, forearms — as shapes of this single
    // rigid body. Table heights are from the ground for a 1.74 m figure;
    // k rescales the whole set to the requested heightM.
    if (type === 'sphere') body.addShape(new C.Sphere(radius));
    else if (type === 'character') {
      const k = height / 1.74;
      for (const [x, y, z, hx, hy, hz] of CHARACTER_PROP_PARTS)
        body.addShape(new C.Box(new C.Vec3(hx * k, hy * k, hz * k)), new C.Vec3(x * k, (y - .87) * k, z * k));
      body.updateMassProperties();
      body.aabbNeedsUpdate = true;
    }
    else if (type === 'lampPost') {
      // Static street lamp (mass 0): pole + base + lamp-head boxes of one
      // rigid body. Origin is the pole mid-height; head reaches +X.
      body.addShape(new C.Box(new C.Vec3(.07, height / 2, .07)));
      body.addShape(new C.Box(new C.Vec3(.16, .12, .16)), new C.Vec3(0, -height / 2 + .12, 0));
      body.addShape(new C.Box(new C.Vec3(.30, .07, .12)), new C.Vec3(.35, height / 2 - .08, 0));
      body.updateMassProperties();
      body.aabbNeedsUpdate = true;
    }
    else body.addShape(new C.Box(new C.Vec3(...(type === 'box' ? he : [radius, height / 2, radius]))));
    body.position.copy(position);
    if (spec.velocityM) body.velocity.copy(vec(C, spec.velocityM));
    this.world.addBody(body);
    const entry = { type, spec, body, radiusM: type === 'sphere' || type === 'pendulumBag' || type === 'character' ? radius : undefined,
      halfHeightM: type === 'box' ? he[1] : type === 'pendulumBag' || type === 'character' || type === 'lampPost' ? height / 2 : radius,
      boundRadiusM: type === 'box' ? Math.max(he[0], he[2]) : type === 'lampPost' ? .45 : radius,
      heightM: type === 'pendulumBag' || type === 'character' || type === 'lampPost' ? height : undefined,
      halfExtentsM: type === 'box' ? he : undefined,
      buoyant: !!spec.buoyant, boundsM: spec.boundsM ?? null, initialPosM: position.clone(),
      isMapProp: spec.isMapProp !== false, anchorBody: null, anchorPosM: null, constraint: null };
    if (type === 'pendulumBag') {
      const anchor = vec(C, spec.anchorM, [position.x, position.y + 1.25, position.z]);
      const anchorBody = new C.Body({mass: 0}); anchorBody.position.copy(anchor); this.world.addBody(anchorBody);
      const top = height * 0.5 + 0.04;
      const constraint = new C.PointToPointConstraint(body, new C.Vec3(0, top, 0), anchorBody,
        new C.Vec3(0, -(anchor.y - (position.y + top)), 0), 2400);
      this.world.addConstraint(constraint);
      Object.assign(entry, {anchorBody, anchorPosM: anchor, constraint});
    }
    this.props.add(entry); return entry;
  }
  resetProp(p) {
    if (!p?.body || !p.initialPosM) return false;
    p.body.position.copy(p.initialPosM); p.body.quaternion.set(0, 0, 0, 1);
    p.body.velocity.set(0, 0, 0); p.body.angularVelocity.set(0, 0, 0);
    p.body.aabbNeedsUpdate = true; p.body.wakeUp(); return true;
  }
  removeProp(p) {
    // A host can share this Cannon world with other systems. Never remove a
    // body/constraint merely because a foreign object resembles a prop.
    if (!p || !this.props.has(p)) return false;
    for (const grab of [...this.grabs]) if (grab.prop === p) this.releaseGrab(grab);
    if (p.constraint) { this.world.removeConstraint(p.constraint); p.constraint = null; }
    if (p.anchorBody) { this.world.removeBody(p.anchorBody); p.anchorBody = null; }
    if (p.body) this.world.removeBody(p.body);
    this.props.delete(p); return true;
  }
  clearProps() { for (const p of [...this.props]) this.removeProp(p); }
  impulse(prop, impulse, relativePoint = [0, 0, 0]) {
    const b = prop?.body;
    if (!b || b.mass <= 0) return false;
    b.wakeUp(); b.applyImpulse(vec(this.C, impulse), vec(this.C, relativePoint)); return true;
  }
  strike(origin, direction, reach, impulse) { return strikeProps(this.props, origin, direction, reach, impulse); }
  grab(prop, worldPoint = prop?.body?.position) {
    this._assertLive();
    if (!this.props.has(prop) || !prop.body || prop.body.mass <= 0) return null;
    const C = this.C, point = vec(C, worldPoint), anchor = new C.Body({mass: 0, type: C.Body.KINEMATIC, collisionFilterGroup: 0, collisionFilterMask: 0});
    anchor.position.copy(point); this.world.addBody(anchor);
    const pivot = prop.body.pointToLocalFrame(point, new C.Vec3());
    const constraint = new C.PointToPointConstraint(prop.body, pivot, anchor, new C.Vec3(), 1200);
    this.world.addConstraint(constraint); prop.body.wakeUp();
    const grab = {prop, anchor, constraint}; this.grabs.add(grab); return grab;
  }
  moveGrab(grab, position) {
    if (!this.grabs.has(grab)) return false;
    grab.anchor.position.copy(vec(this.C, position)); grab.anchor.aabbNeedsUpdate = true;
    grab.prop.body.wakeUp(); return true;
  }
  releaseGrab(grab, throwVelocity = null) {
    if (!this.grabs.delete(grab)) return false;
    this.world.removeConstraint(grab.constraint); this.world.removeBody(grab.anchor);
    if (throwVelocity && grab.prop?.body) {
      const v = xyz(throwVelocity), speed = Math.hypot(...v), scale = speed > 12 ? 12 / speed : 1;
      grab.prop.body.velocity.set(v[0] * scale, v[1] * scale, v[2] * scale); grab.prop.body.wakeUp();
    }
    return true;
  }
  clearEnvironment() {
    const hadColliders = this.statics.length > 0;
    for (const b of this.statics) this.world.removeBody(b);
    this.statics.length = 0;
    // A sleeping object resting on a removed platform must fall again.
    if (hadColliders) for (const prop of this.props) prop.body.wakeUp();
  }
  /** Replace only map colliders; inputs in scene units unless unitsPerMeter=1. */
  setEnvironment({boxes = [], ramps = [], cylinders = [], unitsPerMeter = 1,
    origin = [0, 0, 0], pools = [], heightfield = null, walkableRagdoll = true} = {}) {
    this._assertLive(); this.clearEnvironment(); this.pools = pools || []; this.heightfield = heightfield;
    const C = this.C, s = positive(unitsPerMeter, 1), offset = xyz(origin), mask = GROUPS.RAGDOLL | GROUPS.PROP;
    for (const box of boxes || []) {
      if (!Array.isArray(box?.position) || !Array.isArray(box?.halfExtents) || box.position.length !== 3 || box.halfExtents.length !== 3 || ![...box.position, ...box.halfExtents].every(Number.isFinite)) continue;
      const [px, py, pz] = box.position.map((v, i) => (v - offset[i]) / s);
      const [hx, hy, hz] = box.halfExtents.map(v => Math.max(0.02, Math.abs(v / s)));
      const walkable = walkableRagdoll && !box.isWall && py + hy <= 0.68 && hy * 2 <= 0.68;
      const b = new C.Body({mass: 0, material: this.material, collisionFilterGroup: GROUPS.GROUND,
        collisionFilterMask: walkable ? GROUPS.PROP : mask});
      b.addShape(new C.Box(new C.Vec3(hx, hy, hz))); b.position.set(px, py, pz);
      if (Number.isFinite(box.rotationY) && box.rotationY !== 0)
        b.quaternion.setFromAxisAngle(new C.Vec3(0, 1, 0), box.rotationY);
      b.aabbNeedsUpdate = true;
      this.world.addBody(b); this.statics.push(b);
    }
    for (const r of ramps || []) {
      if (![r.minXM, r.maxXM, r.minZM, r.maxZM, r.hStartM, r.hEndM].every(Number.isFinite)) continue;
      const sx = Math.max(0.1, r.maxXM - r.minXM), sz = Math.max(0.1, r.maxZM - r.minZM), dh = r.hEndM - r.hStartM;
      const b = new C.Body({mass: 0, material: this.material, collisionFilterGroup: GROUPS.GROUND, collisionFilterMask: GROUPS.PROP});
      if (r.axis === 'x') { b.addShape(new C.Box(new C.Vec3(Math.hypot(sx, dh) / 2, 0.04, sz / 2))); b.quaternion.setFromAxisAngle(new C.Vec3(0, 0, 1), Math.atan2(dh, sx)); }
      else { b.addShape(new C.Box(new C.Vec3(sx / 2, 0.04, Math.hypot(sz, dh) / 2))); b.quaternion.setFromAxisAngle(new C.Vec3(1, 0, 0), -Math.atan2(dh, sz)); }
      b.position.set((r.minXM + r.maxXM) / 2, (r.hStartM + r.hEndM) / 2 - 0.04, (r.minZM + r.maxZM) / 2);
      b.aabbNeedsUpdate = true; this.world.addBody(b); this.statics.push(b);
    }
    for (const c of cylinders || []) {
      const x = finite(c.xM, c.x), z = finite(c.zM, c.z), radius = positive(c.radiusM, c.r), h = positive(c.heightM, c.h);
      if (![x, z, radius, h].every(Number.isFinite)) continue;
      const b = new C.Body({mass: 0, material: this.material, collisionFilterGroup: GROUPS.GROUND, collisionFilterMask: mask});
      b.addShape(new C.Cylinder(radius, radius, h, 12)); b.position.set(x, h / 2, z); b.aabbNeedsUpdate = true;
      this.world.addBody(b); this.statics.push(b);
    }
    return this.statics;
  }
  /** A kinematic body for a non-Cannon character: pushes dynamic props on contact. */
  addActor(id, { position = [0, 0, 0], radius = 0.28, height = 1.7 } = {}) {
    this._assertLive(); if (this.actors.has(id)) return this.actors.get(id);
    const C = this.C, r = positive(radius, 0.28), h = Math.max(r * 2, positive(height, 1.7));
    // Cannon also puts kinematic bodies to sleep. Once both the actor and a
    // resting prop are asleep, broadphase skips their pair, even if the host
    // later moves the actor. Keep this proxy awake; a low wake threshold lets
    // even slow walking wake a sleeping prop without waking it while stationary.
    const body = new C.Body({mass: 0, type: C.Body.KINEMATIC, allowSleep: false, sleepSpeedLimit: 0.001,
      collisionFilterGroup: GROUPS.RAGDOLL, collisionFilterMask: GROUPS.PROP, material: this.material});
    // Compound proxy from the same Rephlexia anatomy table as the character
    // prop: one box per body part instead of a single capsule. The host
    // keeps the body yaw-aligned via moveActor's rotationY.
    const k = h / 1.74;
    for (const [x, y, z, hx, hy, hz] of CHARACTER_PROP_PARTS)
      body.addShape(new C.Box(new C.Vec3(hx * k, hy * k, hz * k)), new C.Vec3(x * k, (y - .87) * k, z * k));
    body.updateMassProperties();
    const foot = xyz(position); body.position.set(foot[0], foot[1] + h / 2, foot[2]);
    body.aabbNeedsUpdate = true; this.world.addBody(body);
    const actor = {id, body, radius: r, height: h, target: body.position.clone()}; this.actors.set(id, actor); return actor;
  }
  moveActor(id, position, {teleport = false, rotationY = null} = {}) {
    const actor = this.actors.get(id); if (!actor) return false;
    const [x, y, z] = xyz(position); actor.target.set(x, y + actor.height / 2, z);
    // Keep compound part boxes aligned with the visible character's facing.
    if (Number.isFinite(rotationY)) actor.body.quaternion.setFromAxisAngle(new this.C.Vec3(0, 1, 0), rotationY);
    if (teleport) { actor.body.position.copy(actor.target); actor.body.velocity.set(0,0,0); actor.body.aabbNeedsUpdate = true; }
    return true;
  }
  removeActor(id) { const actor = this.actors.get(id); if (!actor) return false; this.world.removeBody(actor.body); this.actors.delete(id); return true; }
  /** Step only a self-owned world; borrowed hosts keep their existing timestep. */
  step(dt) {
    this._assertLive();
    if (!this.ownsWorld) throw new Error('Borrowed world must be stepped by its host');
    if (!Number.isFinite(dt) || dt <= 0) return 0;
    const frame = Math.min(dt, this.maxFrame), count = Math.max(1, Math.ceil(frame / this.maxStep)), sub = frame / count;
    for (const a of this.actors.values()) {
      const b = a.body, dx = a.target.x - b.position.x, dy = a.target.y - b.position.y, dz = a.target.z - b.position.z;
      // Teleports do not sweep through the room and cannot launch nearby props.
      if (Math.hypot(dx, dy, dz) > 1.25) { b.position.copy(a.target); b.velocity.set(0,0,0); b.aabbNeedsUpdate = true; }
      else b.velocity.set(dx / frame, dy / frame, dz / frame);
    }
    for (let i = 0; i < count; i++) {
      applyEnvironmentEffects({world: this.world, props: this.props, pools: this.pools, heightfield: this.heightfield, dt: sub});
      this.world.step(sub);
    }
    for (const a of this.actors.values()) { a.body.position.copy(a.target); a.body.velocity.set(0,0,0); a.body.aabbNeedsUpdate = true; }
    return frame;
  }
  dispose() {
    if (this.disposed) return false;
    for (const g of [...this.grabs]) this.releaseGrab(g);
    for (const id of [...this.actors.keys()]) this.removeActor(id);
    this.clearProps(); this.clearEnvironment();
    if (this.floorBody) this.world.removeBody(this.floorBody);
    this.floorBody = null; this.disposed = true; return true;
  }
}
export { CANNON };
export default PhysioWorld;

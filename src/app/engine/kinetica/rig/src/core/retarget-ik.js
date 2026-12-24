// Mannequin limb fitting with mirror-safe frame handling. Host supplies Three.js.
export function createRetargetIk(THREE) {
  if (!THREE) throw new TypeError('createRetargetIk requires THREE');
// Quaternion of node in ancestor coordinates. Accumulate local rotations rather
// than decomposing matrixWorld, which is reflected by the game's MIRROR=-1.
function relativeQuaternion(node, ancestor, out = new THREE.Quaternion()) {
  out.identity();
  const chain = [];
  for (let n = node; n && n !== ancestor; n = n.parent) chain.push(n);
  if (!chain.length || chain[chain.length - 1].parent !== ancestor)
    throw new Error('Retarget node is not a descendant of its expected root');
  for (let i=chain.length-1; i>=0; i--) out.multiply(chain[i].quaternion);
  return out.normalize();
}

function positionIn(node, root) {
  node.updateWorldMatrix(true, false);
  root.updateWorldMatrix(true, false);
  return root.worldToLocal(node.getWorldPosition(new THREE.Vector3()));
}

// Bend a source two-bone chain towards a controller target without stretching
// either source bone. The pole selects the elbow/knee side. Work in visual-root
// coordinates to avoid the reflected world-matrix quaternion ambiguity.
function fitLimb(vis, upper, middle, end, targetControl, poleControl, { kneeHip = null } = {}) {
  const p0 = positionIn(upper, vis), p1 = positionIn(middle, vis), p2 = positionIn(end, vis);
  const target = positionIn(targetControl, vis), pole = positionIn(poleControl, vis);
  const l1 = p0.distanceTo(p1), l2 = p1.distanceTo(p2), to = target.clone().sub(p0);
  const distance = to.length();
  if (distance < 1e-6 || l1 < 1e-6 || l2 < 1e-6) return;
  const axis = to.multiplyScalar(1 / distance);
  const d = Math.max(Math.abs(l1-l2)+1e-5, Math.min(l1+l2-1e-5, distance));
  const x = (l1*l1-l2*l2+d*d)/(2*d), h = Math.sqrt(Math.max(0,l1*l1-x*x));
  const bend = pole.sub(p0);
  bend.addScaledVector(axis, -bend.dot(axis));
  if (kneeHip) {
    // The controller and reference hips do not coincide. Using the old knee
    // as a position relative to the new hip can put the pole behind the leg
    // even when the animated knee bends forward. The control thigh's local
    // +Z is its anatomical forward bend direction (also in a mirrored vis).
    kneeHip.updateWorldMatrix(true, false);vis.updateWorldMatrix(true, false);
    const toVis = new THREE.Matrix4().copy(vis.matrixWorld).invert().multiply(kneeHip.matrixWorld);
    const forward = new THREE.Vector3(0,0,1).transformDirection(toVis);
    forward.addScaledVector(axis, -forward.dot(axis));
    if (forward.lengthSq() > 1e-8) bend.copy(forward);
  }
  // Collinear pole: use the existing bent-chain direction, then a safe axis.
  if (bend.lengthSq() < 1e-8) {
    bend.copy(p1).sub(p0); bend.addScaledVector(axis, -bend.dot(axis));
    if (bend.lengthSq() < 1e-8) {
      bend.set(Math.abs(axis.z) < 0.9 ? 0 : 1, 0, Math.abs(axis.z) < 0.9 ? 1 : 0);
      bend.addScaledVector(axis, -bend.dot(axis));
    }
  }
  bend.normalize();
  const wantedMiddle = p0.clone().addScaledVector(axis,x).addScaledVector(bend,h);
  const preserveEnd = relativeQuaternion(end, vis);
  function aim(bone, currentDir, wantDir) {
    const delta=new THREE.Quaternion().setFromUnitVectors(currentDir.normalize(),wantDir.normalize());
    const q=relativeQuaternion(bone,vis), parent=relativeQuaternion(bone.parent,vis).invert();
    bone.quaternion.copy(parent.multiply(delta).multiply(q)).normalize();
    bone.updateWorldMatrix(true,true);
  }
  aim(upper,p1.clone().sub(p0),wantedMiddle.sub(p0));
  const midNow=positionIn(middle,vis), endNow=positionIn(end,vis);
  aim(middle,endNow.sub(midNow),target.sub(midNow));
  const parent=relativeQuaternion(end.parent,vis).invert();
  end.quaternion.copy(parent.multiply(preserveEnd)).normalize();
}

return Object.freeze({ relativeQuaternion, positionIn, fitLimb });
}

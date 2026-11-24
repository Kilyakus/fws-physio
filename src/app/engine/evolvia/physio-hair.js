/** Evolvia hair adapter for Physio's capsule mannequin.
 *
 * Physio builds the same `createCapsuleMannequin` as Morphia's CapsulePreloader,
 * so `findHairTarget` / `prepareCapsuleHairGeometry` from Morphia's Evolvia
 * adapter work unchanged. This module is the Physio-side lifecycle:
 * attach to the Head bone, build the layer, create the hair system, animate
 * it in the scene sync loop, and tear it down on dispose.
 *
 * The hair state store is Evolvia's `createHairState` — no Physio-specific
 * state channel is needed. The studio scope can drive it through Evolvia's
 * own `createScopeExchange({hair})` if a UI panel is added later.
 */
import * as THREE from 'three';
import * as evolviaHair from 'fws-evolvia/engine';
import { findHairTarget, prepareMorphiaHairGeometry } from './geometry.js';
import { setHairAttachmentFrame } from './procedural.js';

/** Tag hair meshes so framing, AO and occlusion passes skip them. */
function tagHair(root) {
  root?.traverse(node => {
    node.userData.hairPlugin = true;
    node.userData.framingExclude = true;
  });
}

const modelCache = new Map();
function modelFor(offset) {
  if (modelCache.has(offset)) return modelCache.get(offset);
  const model = evolviaHair.createSphereModel({ growthOffset: offset });
  modelCache.set(offset, model);
  if (modelCache.size > 4) modelCache.delete(modelCache.keys().next().value);
  return model;
}

/**
 * Create a Physio hair attachment for a capsule mannequin root.
 *
 * @param {object} options
 * @param {THREE.Object3D} options.root - mannequin root (body.group)
 * @param {THREE.WebGLRenderer} options.renderer - for sphere scene build
 * @param {object} options.hair - Evolvia hair state (createHairState)
 * @param {object} options.catalog - Evolvia catalog (HAIR_PRESET_BY_ID, etc.)
 * @param {number} [options.growthOffset=1] - scalp boundary offset (-1..1)
 * @param {string} [options.cacheCharacter='capsule'] - cache key prefix
 * @returns {{attach, detach, update, dispose, system, state, ready}}
 */
export function createPhysioHair({ root, renderer, hair, catalog, growthOffset = 1, cacheCharacter = 'capsule' } = {}) {
  if (!root) throw new TypeError('Physio hair: root is required');
  if (!renderer) throw new TypeError('Physio hair: renderer is required');
  if (!hair) throw new TypeError('Physio hair: hair state is required');
  if (!catalog?.HAIR_PRESET_BY_ID) throw new TypeError('Physio hair: catalog is required');

  let disposed = false;
  let targetRoot = null;
  let targetHair = null; // attachment group on Head bone
  let layer = null; // {model, sphere, zoneLayer, prepared}
  let system = null;
  let serial = 0;
  let timer = null;
  let simMatrix = new THREE.Matrix4();
  let simPosition = new THREE.Vector3();
  let simRotation = new THREE.Quaternion();
  let simScale = new THREE.Vector3();

  function simulationMatrix(matrix) {
    matrix.decompose(simPosition, simRotation, simScale);
    const scale = Math.max(1e-6, (Math.abs(simScale.x) + Math.abs(simScale.y) + Math.abs(simScale.z)) / 3);
    simPosition.multiplyScalar(1 / scale);
    return simMatrix.compose(simPosition, simRotation, new THREE.Vector3(1, 1, 1));
  }

  function disposeLayer() {
    if (!layer) return;
    layer.zoneLayer?.overlay?.removeFromParent();
    layer.zoneLayer?.dispose();
    layer.prepared?.body?.collision?.geometry?.dispose();
    layer.sphere?.dispose();
    layer = null;
  }

  function disposeSystem() {
    if (!system) return;
    system.dispose();
    system = null;
  }

  function buildLayer(ticket) {
    if (ticket !== serial) throw new DOMException('Отменено', 'AbortError');
    disposeLayer();
    const model = modelFor(growthOffset);
    const sphere = evolviaHair.buildSphereScene(THREE, model, renderer);
    let prepared = null, zoneLayer = null;
    try {
      const target = findHairTarget(targetRoot);
      if (!target) throw new Error('У персонажа не найдены голова и тело.');
      prepared = prepareMorphiaHairGeometry(targetRoot, target, sphere.sphere.quaternion);
      setHairAttachmentFrame(targetHair, prepared.localFrame);
      zoneLayer = evolviaHair.createProjectedHeadOverlay(THREE, sphere.sphere, prepared.projector, 'EvolviaGrowthZones');
      tagHair(zoneLayer.overlay);
      targetHair.add(zoneLayer.overlay);
      zoneLayer.overlay.visible = !!hair.value.showZones;
      layer = { model, sphere, zoneLayer, prepared };
      return layer;
    } catch (error) {
      zoneLayer?.dispose();
      prepared?.body?.collision?.geometry?.dispose();
      sphere?.dispose();
      layer = null;
      throw error;
    }
  }

  function schedulePrepare() {
    if (!targetRoot || !targetHair || disposed) return;
    const ticket = ++serial;
    clearTimeout(timer);
    hair.setStatus({ stage: 'preparing', progress: 0, message: 'Подготавливаем голову и зоны роста…' });
    const prepare = () => {
      timer = null;
      if (ticket !== serial || !targetRoot || disposed) return;
      let sys = null;
      try {
        if (!layer) buildLayer(ticket);
        else if (ticket !== serial) throw new DOMException('Отменено', 'AbortError');
        sys = evolviaHair.createHairSystem({
          model: layer.model,
          layer: {
            body: layer.prepared.body,
            projector: layer.prepared.projector,
            overlay: layer.zoneLayer.overlay,
            surfaces: layer.zoneLayer.surfaces,
          },
          hair,
          catalog,
          cacheCharacter,
          invalidate: () => {},
          getSimulationMatrix: matrix => simulationMatrix(matrix),
          onGeometry: () => {
            const info = sys?.cacheInfo ?? null;
            const source = info?.source ?? 'generated';
            hair.setStatus({
              stage: 'ready', progress: 100,
              strands: sys?.result?.strands ?? 0,
              message: sys?.result?.strands ? `${sys.result.strands.toLocaleString('ru-RU')} прядей` : 'Волосы отсутствуют',
            });
          },
        });
        tagHair(sys.group);
        targetHair.add(sys.group);
        disposeSystem();
        system = sys;
        sys.setActive(true);
      } catch (error) {
        sys?.dispose();
        if (ticket !== serial || error?.name === 'AbortError') return;
        console.warn('Physio Evolvia hair: не удалось подготовить волосы:', error);
        hair.setStatus({ stage: 'error', progress: 0, message: `Не удалось подготовить волосы: ${error.message}` });
      }
    };
    timer = setTimeout(prepare, 180);
  }

  function attach(newRoot) {
    if (disposed) return false;
    if (!newRoot || !['capsule'].includes('capsule')) return false;
    if (targetRoot === newRoot && targetHair) return true;
    detach();
    const target = findHairTarget(newRoot);
    if (!target) {
      hair.setStatus({ stage: 'error', progress: 0, message: 'Не найдены голова и тело для волос.' });
      return false;
    }
    targetRoot = newRoot;
    targetHair = new THREE.Group();
    targetHair.name = 'EvolviaHairAttachment';
    targetHair.userData.hairPlugin = true;
    targetHair.userData.framingExclude = true;
    target.bone.add(targetHair);
    schedulePrepare();
    return true;
  }

  function detach() {
    ++serial;
    clearTimeout(timer);
    timer = null;
    disposeSystem();
    disposeLayer();
    targetHair?.removeFromParent();
    targetHair = null;
    targetRoot = null;
  }

  function update(_dt, active = true) {
    if (!system) return;
    system.setActive(!!active);
    if (active) system.animate(performance.now(), false);
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    detach();
  }

  return Object.freeze({
    attach,
    detach,
    update,
    dispose,
    get system() { return system; },
    get state() { return hair; },
    get ready() { return !!system; },
    get targetRoot() { return targetRoot; },
  });
}

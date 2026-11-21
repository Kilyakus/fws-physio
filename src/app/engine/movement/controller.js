/**
 * Controller implementation moved from Morphia to Physio. Scene-specific rig,
 * animation catalog and Three are injected by the host; this module imports
 */
import { PhysicsBridge } from './mechanics/bridge.js';

/** Create an isolated controller type from host animation and rendering adapters. */
export function createMotionControllerClass(deps = {}) {
  const {THREE, buildPose, armDown, CORE_BONES, parseDance, CharacterDancePlayer,
    TemporaryFbxPlayer, MocapPlayer, solveCrouchLegs, orientCrouchLegs,
    CROUCH_LATERAL_STRIDE, CrouchFooting, ResonanceAnimator, BASE_FORM, formFor,
    ResonancePreview, blendToIdle} = deps;
  if (!THREE?.Vector3 || !THREE?.MathUtils || !Array.isArray(CORE_BONES) ||
      [buildPose, armDown, parseDance, CharacterDancePlayer, TemporaryFbxPlayer,
       MocapPlayer, solveCrouchLegs, orientCrouchLegs, CrouchFooting,
       ResonanceAnimator, formFor, ResonancePreview, blendToIdle].some(x => typeof x !== 'function') ||
      !Number.isFinite(CROUCH_LATERAL_STRIDE) || !BASE_FORM) {
    throw new TypeError('Physio movement: a complete host animation/Three adapter is required');
  }
/**
 * Движение персонажа: поза покоя, приветствие, танец, ходьба по клавишам,
 * прыжок и мимика VRM.
 *
 * Это ядро: контроллер не читает клавиатуру и не ищет кнопки. Студия передаёт
 * ему `pressKey`/`releaseKey` (горячие клавиши — её дело), а он двигает модель.
 */
return class MotionController {
  /**
   * @param {object} options
   * @param {object} options.adapter Host adapter exposing root, activeCharacter and getAvatar().
   * @param {object} [options.library] Optional host reference retained for compatibility.
   * @param {(type: string, payload?: object) => void} [options.emit]
   */
  constructor({ adapter, library = null, emit }) {
    if (!adapter || typeof adapter.getAvatar !== 'function') throw new TypeError('Locomotion: an adapter with getAvatar is required');
    this.library = library;
    this.adapter = adapter;
    this.emit = emit ?? (() => {});
    this.keys = new Set();
    this.motion = "idle";
    this.dance = null;
    this.danceRequest = 0;
    this.pendingDance = false;
    this.preview = null;
    this.danceCache = new Map();
    this.danceLoads = new Map();
    this.temporaryAssignment = () => null;
    this.animationAssignment = slot => slot === 'walk' ? {type:'mocap',id:'mocap-walk'} : slot === 'jump' ? {type:'mocap',id:'mocap-jump'} : slot === 'crouch' ? {type:'mocap',id:'mocap-crouch-idle'} : slot === 'crouch-walk' ? {type:'mocap',id:'mocap-crouch-walk'} : null;
    this.mocapPlayer = null;this._crouchStylePose=null;this._crouchStyleTransition=null;this._legacyCrouchPose=null;this._crouchFooting=null;this._crouchStrideDirection=null;this.cameraShoulderSide=1;this._crouchMirrorMix=0;
    this.resonanceAnimator = null;
    this._reticleWasLocked=false;this._reticleWasSpecial=false;this._reticleTurnBlend=0;
    this.movementForm = BASE_FORM;
    this.mocapLandRemaining = 0;
    this.temporaryPlayer = null;
    this.temporaryDescriptor = null;
    this.temporaryGesture = null;
    this.suspendTemporary = false;
    this.walkPhase = 0;
    this._jumpTime = 0;
    this.suspendPhysics = false;
    this.physics = new PhysicsBridge(adapter, (type, payload) => {
      this.emit(type,payload);
    });
    this.crouching = false;
    this.crouchBlend = 0;
    this.crouchOffset = 0;
    this.prone = false;
    this.proneBlend = 0;
    this.proneGroundOffset = 0;
    this.posturePoseApplied = false;
    this.baseY = 0;
    this.elapsed = 0;
    this.pointer = { x: 0, y: 0 };
    /**
     * Заморозка позы анимации.
     *
     * Заморозка позы: при включённой заморозке контроллер по-прежнему двигает
     * модель по клавишам и прыгает, но НЕ переписывает повороты костей.
     */
    this.poseLocked = false;
    // Выбранная поза из «Анимации → Реакции → Позы». null — обычная стойка.
    this.posePreset = null;
  }

  /**
   * Поставить позу из каталога («Спокойная», «A-поза», «T-поза», «X-поза»).
   *
   * Возвращает true, если поза применена. Ходьба снимает её: движение важнее
   * статичной позы, иначе персонаж «залипнет» и будет ехать, не переставляя
   * ноги. Повторный выбор той же позы ничего не меняет.
   */
  applyPosePreset(id) {
    if (!this.root || !this.adapter.getAvatar(this.activeCharacter)?.poseRig) return false;
    this.setMotion("idle");
    this.posePreset = id && id !== "idle" ? id : null;
    this.update(0);
    this.emit("pose", { id: id ?? "idle", character: this.activeCharacter });
    return true;
  }

  /** Снять выбранную позу и вернуться к стойке. */
  clearPosePreset() {
    if (!this.posePreset) return false;
    this.posePreset = null;
    this.update(0);
    this.emit("pose", { id: "idle", character: this.activeCharacter });
    return true;
  }

  /** Идентификатор текущей позы для подсветки в интерфейсе. */
  get posePresetId() {
    return this.posePreset ?? "idle";
  }

  /** Включить/выключить заморозку позы (анимация костей не пишется). */
  setPoseLock(locked) {
    const next = Boolean(locked);
    if (next === this.poseLocked) return this.poseLocked;
    if (next && (this.dance || this.pendingDance || this.temporaryGesture)) this.setMotion("idle");
    else if (next && this.temporaryPlayer) this.stopTemporary();
    if (next && (this.crouching || this.crouchBlend > 0 || this.prone || this.proneBlend > 0)) {
      this.resetCrouch();
      this.update(0);
    }
    this.poseLocked = next;
    this.emit("pose-lock", { locked: next });
    return this.poseLocked;
  }

  get jumpTime() { return this._jumpTime; }
  set jumpTime(value) {
    this._jumpTime = Number.isFinite(value) ? Math.max(0, value) : 0;
    if (this._jumpTime === 0 && !this.suspendPhysics) this.physics?.resetVertical();
  }

  get root() {
    return this.adapter.root;
  }

  get activeCharacter() {
    return this.adapter.activeCharacter;
  }

  /** Запомнить «пол» персонажа: высоту, на которой он стоит. */
  setBaseY(value, { preservePosition = false } = {}) {
    if (!Number.isFinite(value)) return;
    // A skin handover can change the body's rest-foot offset. Rebase the
    // bridge now, not at its next ensure(), so its old position and velocity
    // are not shifted by that delta halfway through a jump or movement.
    if (preservePosition && this.physics.root === this.root)
      this.physics.rebasePreservingPosition(value);
    this.baseY = value;
  }

  pressKey(code) {
    if ((this.dance || this.pendingDance || this.temporaryGesture) && ["KeyW","KeyA","KeyS","KeyD","ArrowUp","ArrowLeft","ArrowDown","ArrowRight","up","left","down","right"].includes(code)) this.setMotion("idle");
    this.keys.add(code);
  }

  releaseKey(code) {
    this.keys.delete(code);
  }

  clearKeys() {
    this.keys.clear();
    // An explicit input reset (blur, camera/mode change) must not leave the
    // character drifting; ordinary keyup still preserves physical inertia.
    const state=this.physics?.state;
    if (state) {state.moveVel.x=state.moveVel.z=state.vel.x=state.vel.z=0;state.slideT=0;}
  }

  /** Присед — переключаемый режим; в полёте и при ручной фиксации позы недоступен. */
  setCrouch(enabled) {
    const next = Boolean(enabled);
    if (next && (this.jumpTime > 0 || this.poseLocked || !this.root)) return false;
    if (next && (this.dance || this.pendingDance || this.temporaryGesture)) this.setMotion("idle");
    if (next) this.setProne(false);
    if (next !== this.crouching) {
      this.crouching = next;
      this.emit("crouch", { active: next });
    }
    return true;
  }

  toggleCrouch() { return this.setCrouch(!this.crouching); }

  /** Prone and crouch are exclusive; posture is session-only, never persisted. */
  setProne(enabled) {
    const next = Boolean(enabled);
    if (next && (this.jumpTime > 0 || this.poseLocked || !this.root)) return false;
    if (next && (this.dance || this.pendingDance || this.temporaryGesture)) this.setMotion("idle");
    if (next) this.setCrouch(false);
    if (next !== this.prone) { this.prone = next; this.emit("prone", { active: next }); }
    return true;
  }
  toggleProne() { return this.setProne(!this.prone); }

  /** Полный сброс без сохранения режима между персонажами. */
  resetCrouch() {
    this.setCrouch(false);
    this.setProne(false);
    this.proneBlend = 0;
    this.proneGroundOffset = 0;
    this.crouchBlend = 0;
    this.crouchOffset = 0;
    if (this.posturePoseApplied && this.adapter.shouldResetPostureRig?.(this.activeCharacter)) {
      this.adapter.resetPostureRig?.(this.activeCharacter);
      this.posturePoseApplied = false;
    }
    if (this.root && this.jumpTime <= 0) {
      const ground=this.physics?.root===this.root ? this.physics.state.groundY : this.root.position.y;
      this.root.position.y=Number.isFinite(ground)?ground:this.baseY;
    }
  }

  jump() {
    if (!this.root) return false;
    if (this.preview) {
      if (this._jumpTime > 0) return false;
      this._jumpTime = .55;
      return true;
    }
    this.physics.ensure(this.root,this.baseY);
    const move=this.#activeMovement();
    const direction=new THREE.Vector3(move.x,0,move.z);
    if(Number.isFinite(this.cameraYaw))direction.applyAxisAngle(new THREE.Vector3(0,1,0),this.cameraYaw);
    const frame=this.physics.frame(direction,this.keys,this.cameraYaw || 0);
    const fullJumpVelocity=this.physics.engine.config.physics.jumpVel??10.2;
    const success=this.physics.jump(frame,{jumpVel:fullJumpVelocity});
    if(success) {
      if (this.dance || this.pendingDance || this.temporaryGesture) this.setMotion("idle");
      this.setCrouch(false);this.setProne(false);
      this._jumpTime=this.physics.state.grounded ? 0 : .55;
    }
    return success;
  }

  snapshotAnimationState() { return {crouchStylePose:this._crouchStylePose,crouchStyleTransition:this._crouchStyleTransition,legacyCrouchPose:this._legacyCrouchPose,crouchStrideDirection:this._crouchStrideDirection,crouchMirrorMix:this._crouchMirrorMix}; }
  restoreAnimationState(saved) { if(saved){this._crouchStylePose=saved.crouchStylePose;this._crouchStyleTransition=saved.crouchStyleTransition;this._legacyCrouchPose=saved.legacyCrouchPose;this._crouchStrideDirection=saved.crouchStrideDirection;this._crouchMirrorMix=saved.crouchMirrorMix??0;} }
  resetPhysics({preserveSupport=false}={}) {
    const root=this.root;
    const ground=this.physics.root===root ? this.physics.state.groundY : root?.position.y;
    this._crouchStylePose=null;this._crouchStyleTransition=null;this._legacyCrouchPose=null;this._crouchFooting=null;this._crouchStrideDirection=null;this._standingGroundCache=null;
    this.physics.reset();
    if(preserveSupport && Number.isFinite(ground)) {
      this.physics.state.position.y=ground;this.physics.state.groundY=ground;
    }
    this._jumpTime=0;this.mocapLandRemaining=0;this.mocapPlayer=null;this.resonanceAnimator=null;
  }

  stopTemporary() {
    this.temporaryPlayer?.reset();
    this.temporaryPlayer = null; this.temporaryDescriptor = null; this.temporaryGesture = null;
  }

  playTemporaryGesture(entry) {
    if (!entry || this.poseLocked || !this.root) return false;
    this.setMotion("idle");this.resetCrouch();this.jumpTime=0;this.clearKeys();this.resetPhysics({preserveSupport:true});
    this.temporaryGesture=entry;this.motion=entry.id;
    this.emit("motion", {name:entry.id,character:this.activeCharacter});
    return true;
  }

  setMotion(name) {
    // Любое движение снимает статичную позу: танец и жест должны играть,
    // а не замирать в «звёздочке». Поза ставится уже после этого вызова.
    if (this.posePreset) { this.posePreset = null; this.emit("pose", { id: "idle", character: this.activeCharacter }); }
    this.stopTemporary();
    this.danceRequest++;
    this.pendingDance = false;
    this.dance?.reset();
    this.dance = null;
    if (name !== "idle") this.setProne(false);
    this.motion = name;
    this.emit("motion", { name, character: this.activeCharacter });
    return this.motion;
  }

  /** Fetch once for preview metadata and playback; the rig is not changed. */
  async loadDanceClip(descriptor, character) {
    let clip = this.danceCache.get(descriptor.url);
    if (!clip) {
      let promise = this.danceLoads.get(descriptor.url);
      if (!promise) {
        promise = (async () => {
          const response = await fetch(descriptor.url);
          if (!response.ok) throw new Error(`Не удалось загрузить анимацию: ${response.status}`);
          return parseDance(await response.arrayBuffer());
        })();
        this.danceLoads.set(descriptor.url, promise);
      }
      try { clip = await promise; } finally { if (this.danceLoads.get(descriptor.url) === promise) this.danceLoads.delete(descriptor.url); }
    }
    // The active skin selects the catalog/profile; the file may be baked for
    // its shared capsule body. Still validate the real source in the header.
    const sourceCharacter = descriptor.sourceCharacter ?? character;
    if (clip.meta.id !== descriptor.id || clip.meta.character !== sourceCharacter) throw new Error("Анимация не принадлежит выбранному персонажу");
    this.danceCache.set(descriptor.url, clip);
    return clip;
  }

  /** Load only an animation registered by the active character, then bind its rig. */
  async playDance(descriptor, character) {
    const request = ++this.danceRequest;
    this.pendingDance = true;
    try {
      const clip = await this.loadDanceClip(descriptor, character);
      if (request !== this.danceRequest || this.activeCharacter !== character || this.poseLocked) return false;
      const avatar = this.adapter.getAvatar(character);
      if (!avatar?.root || !avatar.poseRig) throw new Error("Для персонажа не найден скелет анимации");
      this.stopTemporary();
      this.dance?.reset();
      this.resetCrouch();
      this.jumpTime = 0;
      this.clearKeys();
      // Keep the world's current support when resetting velocities: a dance on
      // a raised platform must not teleport the body back to scene Y=0.
      const supportY = this.physics.root === avatar.root && Number.isFinite(this.physics.state.groundY)
        ? this.physics.state.groundY : avatar.root.position.y;
      this.resetPhysics();
      this.physics.state.position.y = supportY;
      this.physics.state.groundY = supportY;
      avatar.root.position.y = supportY;
      this.dance = new CharacterDancePlayer({root: avatar.root, rig: avatar.poseRig, clip});
      this.motion = descriptor.id;
      this.dance.apply(0, supportY);
      this.emit("motion", { name: descriptor.id, character });
      return true;
    } catch (error) {
      if (request !== this.danceRequest || this.activeCharacter !== character) return false;
      throw error;
    } finally {
      if (request === this.danceRequest) this.pendingDance = false;
    }
  }

  /** Optional face-expression support is supplied by the host adapter. */
  setExpression(name) { return this.adapter.setExpression?.(name) ?? false; }

  /** Prevent animated shoes/body from penetrating the floor on a different rig. */
  correctDanceFloor() {
    const player = this.dance && this.motion === this.dance.clip.meta.id ? this.dance : this.temporaryPlayer;
    if (!player || !this.adapter.measureLowestPoint) return;
    const root = this.root;
    const lowest = this.adapter.measureLowestPoint(root, { step: 6 });
    const ground = this.physics?.state?.groundY;
    // groundY includes the rig's resting base offset, while mesh vertices are
    // in world metres. Compare with the actual support, not global zero.
    const support = Number.isFinite(ground) ? ground - this.baseY : 0;
    const correction = Number.isFinite(lowest) ? Math.max(0, support - lowest) : 0;
    player.floorCorrection = correction;
    if (correction > 0) {
      root.position.y += correction;
      root.updateMatrixWorld(true);
      this.adapter.afterUpdate?.();
    }
  }

  setPointer(x, y) {
    this.pointer.x = x;
    this.pointer.y = y;
  }

  #activeMovement() {
    if ((this.preview?.type === 'mocap' && (this.preview.descriptor?.playback==='gait' || this.preview.slot==='crouch-walk')) || this.preview?.id === "walk" || this.preview?.id === "crouch-walk" || this.preview?.id === "prone-walk" || (this.preview?.type === "fbx" && ["walk","crouch-walk","prone-walk"].includes(this.preview.slot))) return { x: 0, z: -1 };
    if (this.preview) return { x: 0, z: 0 };
    const keys = this.keys;
    const fwd = keys.has("KeyW") || keys.has("ArrowUp") || keys.has("up");
    const back = keys.has("KeyS") || keys.has("ArrowDown") || keys.has("down");
    const left = keys.has("KeyA") || keys.has("ArrowLeft") || keys.has("left");
    const right =
      keys.has("KeyD") || keys.has("ArrowRight") || keys.has("right");
    return { x: Number(right) - Number(left), z: Number(back) - Number(fwd) };
  }

  update(dt, animationDelta = dt) {
    // Follow the same damping as the shoulder camera; this controls only the
    // crouch FBX pose, never camera settings or physical movement.
    if(!this.suspendPhysics && dt>0){
      const mirrorTarget=this.cameraShoulderSide<0?1:0;
      this._crouchMirrorMix=mirrorTarget+(this._crouchMirrorMix-mirrorTarget)*Math.exp(-5*dt);
      if(Math.abs(this._crouchMirrorMix-mirrorTarget)<1e-5)this._crouchMirrorMix=mirrorTarget;
    }
    const preview = this.preview;
    const elapsed = preview ? (preview.paused ? 0 : dt * preview.speed) : dt;
    if ((preview?.id === "jump" || (preview?.type === "fbx" && preview.slot === "jump")) && !preview.paused && this.jumpTime <= 0) this.jump();
    const position = preview && this.root ? [this.root.position.x, this.root.position.z, this.root.rotation.y] : null;
    this.elapsed += elapsed;
    this.#animateMovement(elapsed, animationDelta);
    if (position && this.root) {
      this.root.position.x = position[0]; this.root.position.z = position[1]; this.root.rotation.y = position[2];
    }
    // Host may mirror the completed body pose to a separate visual skin. This
    // is deliberately after direct IK/dance/preview writers and root restore.
    this.adapter.afterUpdate?.();
  }

  #animateMovement(dt, animationDelta) {
    const resetPostureRig = this.adapter.shouldResetPostureRig?.(this.activeCharacter) ?? false;
    const avatar = this.adapter.getAvatar(this.activeCharacter);
    if (!avatar?.root) return;
    const root = avatar.root;

    const targetBlend = (this.crouching || (!this.preview && this.physics.state.slideT > 0)) && !this.poseLocked && this.jumpTime <= 0 ? 1 : 0;
    const transitionRate = this.jumpTime > 0 ? 6 : 4;
    this.crouchBlend = THREE.MathUtils.clamp(
      this.crouchBlend + THREE.MathUtils.clamp(targetBlend - this.crouchBlend, -dt * transitionRate, dt * transitionRate), 0, 1,
    );
    const targetProne = this.prone && !this.poseLocked && this.jumpTime <= 0 ? 1 : 0;
    this.proneBlend = THREE.MathUtils.clamp(
      this.proneBlend + THREE.MathUtils.clamp(targetProne - this.proneBlend, -dt * transitionRate, dt * transitionRate), 0, 1,
    );
    const move = this.#activeMovement();
    const moveVector = new THREE.Vector3(move.x, 0, move.z);
    if (!this.preview && Number.isFinite(this.cameraYaw)) moveVector.applyAxisAngle(new THREE.Vector3(0, 1, 0), this.cameraYaw);
    let walking = moveVector.lengthSq() > 0;
    // Пошёл — поза больше не нужна: статичная поза не переставляет ноги.
    if (walking && this.posePreset) { this.posePreset = null; this.emit("pose", { id: "idle", character: this.activeCharacter }); }

    if (walking) {
      moveVector.normalize();
      const fastCrouch=this.crouching&&(this.keys.has("ShiftLeft")||this.keys.has("ShiftRight"));
      this.walkPhase += dt * 8.5 * (fastCrouch?1.5:1);
    }

    // Physics owns world position; previews animate in place and never advance it.
    this.physics.ensure(root,this.baseY);
    const wasGrounded=this.physics.state.grounded;
    if (!this.preview && !this.suspendPhysics) {
      const configuredSpeed=this.adapter.movementSpeed?.(this.activeCharacter,this.motion);
      const runSpeedMultiplier=Number.isFinite(this.adapter.runSpeedMultiplier)?Math.max(0,this.adapter.runSpeedMultiplier):1;
      const speedRatio=(Number.isFinite(configuredSpeed)?configuredSpeed:(this.motion === "dance" ? .62 : 1.05))/1.05*runSpeedMultiplier;
      const frame=this.physics.frame(moveVector,this.keys,this.cameraYaw || 0);
      // Preserve the studio's existing absolute crouch/crawl rates while the
      // ordinary run uses the full-sized speed.
      const physicsCfg=this.physics.engine.config;
      const runSpeed=physicsCfg.physics.speed*(physicsCfg.move.sprintMul||1);
      // Shift is a held speed modifier only while crouching. The physical
      // integrator still handles acceleration, direction and boundaries.
      const crouchSpeed=1.575*(this.crouching&&frame.shiftHeld?1.5:1);
      const crouchRate=Math.min(1,crouchSpeed/Math.max(.001,runSpeed*formFor(this.movementForm).move*runSpeedMultiplier));
      const crawlRate=Math.min(1,.294/Math.max(.001,runSpeed*formFor(this.movementForm).move*runSpeedMultiplier));
      this.physics.form=this.movementForm;this.physics.lookY=-Math.sin(this.cameraPitch||0);
      // Only the normal, holstered ground walk uses the reduced run-arm swing.
      // The reference is the same old run speed for the chosen form/direction;
      // the gait phase still follows the actual walking distance.
      const gaitState=this.physics.state;
      gaitState.holsteredWalkArms=!frame.shiftHeld&&gaitState.grounded&&!this.crouching&&!this.prone&&this.crouchBlend<=0&&this.proneBlend<=0;
      const normalGroundSpeed=physicsCfg.physics.speed*speedRatio*formFor(this.movementForm).move;
      gaitState.holsteredWalkSpeed=normalGroundSpeed*.5;
      gaitState.holsteredRunSpeed=normalGroundSpeed*(frame.forward?(physicsCfg.move.sprintMul||1):1);
      this.physics.step(dt,frame,speedRatio*(1-this.crouchBlend*(1-crouchRate))*(1-this.proneBlend*(1-crawlRate)),{preservePosture:this.crouching||this.prone||this.crouchBlend>0||this.proneBlend>0,stanceSpeed:formFor(this.movementForm).move,accel:formFor(this.movementForm).accel,pivotAllowed:!this.cameraReticleLocked});
      this.physics.publish(root);
      // The body faces the camera in the normal reticle view;
      // close portrait view uses velocity-facing instead.
      const velocity=this.physics.state.moveVel;
      const locked=!!this.cameraReticleLocked&&Number.isFinite(this.cameraYaw);
      if(locked){
        const target=this.cameraYaw+Math.PI;
        const diff=Math.atan2(Math.sin(target-root.rotation.y),Math.cos(target-root.rotation.y));
        if(!this._reticleWasLocked&&Math.abs(diff)>.04)this._reticleTurnBlend=.16;
        if(this._reticleTurnBlend>0){this._reticleTurnBlend=Math.max(0,this._reticleTurnBlend-dt);root.rotation.y+=diff*(1-Math.exp(-26*dt));if(Math.abs(diff)<.025)this._reticleTurnBlend=0;}
        else root.rotation.y+=diff;
        this._reticleWasLocked=true;
      }else{
        this._reticleWasLocked=false;this._reticleTurnBlend=0;
        if(walking&&Math.hypot(velocity.x,velocity.z)>.12){
          const target=Math.atan2(velocity.x,velocity.z);
          const diff=Math.atan2(Math.sin(target-root.rotation.y),Math.cos(target-root.rotation.y));
          const rate=this.physics.state.sprinting?this.physics.engine.config.move.sprintTurn:this.physics.engine.config.move.turnRate;
          root.rotation.y+=THREE.MathUtils.clamp(diff*(1-Math.exp(-11*dt)),-rate*dt,rate*dt);
        }
      }
      // Gait follows actual momentum during braking, not just a held key.
      const s=this.physics.state;
      walking ||= s.grounded && Math.hypot(s.moveVel.x+s.vel.x,s.moveVel.z+s.vel.z)>.02;
      this._jumpTime=this.physics.state.grounded ? 0 : .55;
      if(!wasGrounded && this.physics.state.grounded && this.mocapPlayer?.id==='mocap-jump') {
        this.mocapLandRemaining=1.05*.7;
        this.mocapPlayer.time=Math.max(.55,this.mocapPlayer.time);
      }
      if(this.mocapLandRemaining>0)this.mocapLandRemaining=Math.max(0,this.mocapLandRemaining-dt);
    }
    const physicsY=this.physics.state.position.y;

    // Замороженная поза: персонаж стоит как в редакторе, и его конечности
    // можно тянуть — анимация не должна перебивать правку каждый кадр.
    const rig = avatar.poseRig;
    if (this.dance && this.motion === this.dance.clip.meta.id && !this.poseLocked) {
      const anchorY = this.preview || this.suspendPhysics ? this.physics.state.groundY : physicsY;
      this.dance.apply(dt, Number.isFinite(anchorY) ? anchorY : this.baseY);
      return;
    }
    // Neutral fit temporarily suspends the dance without losing its time.
    if (this.dance && this.motion !== this.dance.clip.meta.id) this.dance.reset();
    const slot=this.jumpTime>0 ? "jump" : this.prone ? (walking?"prone-walk":"prone") : this.crouching ? (walking?"crouch-walk":"crouch") : walking?"walk":"idle";
    const temporary = this.suspendTemporary || this.poseLocked ? null
      : this.preview?.type === "fbx" ? this.preview.descriptor
      : this.preview ? null : this.temporaryGesture ?? (this.motion === "idle" ? this.temporaryAssignment(slot) : null);
    if (temporary && rig) {
      if (this.temporaryDescriptor !== temporary || this.temporaryPlayer?.root !== root) {
        this.temporaryPlayer?.reset();
        this.temporaryPlayer = new TemporaryFbxPlayer({asset:temporary.asset,clip:temporary.clip,root,rig});
        this.temporaryDescriptor = temporary;
      }
      if (this.preview && this.jumpTime > 0) this._jumpTime = Math.max(0,this.jumpTime-dt);
      const jumpHeight=this.preview ? (this.jumpTime>0 ? Math.sin((this.jumpTime/.55)*Math.PI)*.34 : 0) : physicsY-this.baseY;
      const loop=slot!=="jump" && !(this.temporaryGesture && temporary.slots.includes("greeting"));
      this.temporaryPlayer.apply(this.preview?.paused ? 0 : animationDelta * (this.preview?.speed ?? 1),this.baseY+jumpHeight,{loop});
      if(this.temporaryGesture && !loop && this.temporaryPlayer.time>=temporary.clip.duration) this.setMotion("idle");
      return;
    }
    if (!this.suspendTemporary && this.temporaryPlayer) { this.temporaryPlayer.reset(); this.temporaryPlayer=null; this.temporaryDescriptor=null; }
    if (rig && !this.poseLocked) {
      // Сравниваем высоту суставов стоп в покое и в приседе для данного рига.
      // Это учитывает рост и пропорции, а не опускает все модели на одно число.
      const getFootY = () => {
        root.updateMatrixWorld(true);
        const nodes = ["leftFoot", "rightFoot"].map(name =>
          rig.bones?.get(name) ?? rig.vrm?.humanoid?.getNormalizedBoneNode(name),
        ).filter(Boolean);
        if (!nodes.length) return null;
        return Math.min(...nodes.map(node => node.getWorldPosition(new THREE.Vector3()).y));
      };
      let standingFootY = null;
      if (this.crouchBlend > 0) { rig.reset(); standingFootY = getFootY(); }
      // Existing rig adapters remain the sole writers of bone transforms.
      const assigned = !this.suspendTemporary && !this.preview && this.motion === 'idle' ? this.animationAssignment(slot) : null;
      let clipId = this.preview?.type==='mocap' ? this.preview.id : assigned?.type==='mocap' ? assigned.id : null;
      // FBX and explicit procedural selections keep priority over the landing clip.
      if (!this.preview && !this.suspendTemporary && !walking && !this.crouching && !this.prone && this.mocapLandRemaining>0 && assigned?.type!=='fbx') clipId='mocap-jump';
      // Выбранная поза каталога статична: клип покоя не должен перебивать её
      // каждый кадр — иначе ноги всегда стоят в стойке mocap, а из пресета
      // доходят только руки.
      const sourceIdle=!this.posePreset && !this.preview && !this.suspendTemporary && !walking && !this.crouching && !this.prone && this.motion==='idle' && (!assigned || (assigned.id==='idle' && !assigned.explicit));
      if(sourceIdle) clipId='mocap-walk';
      const crouchSource=clipId==='mocap-crouch-idle'||clipId==='mocap-crouch-walk';
      let pose=this.#composePose(rig.signs, walking, !crouchSource);
      const posturePose=pose;
      if (clipId) {
        const sourceMotion=!this.preview && ['mocap-walk','mocap-jog','mocap-run','mocap-sprint','mocap-jump'].includes(clipId);
        if(sourceMotion && this.resonanceAnimator?.rig!==rig) {
          try { this.resonanceAnimator=new ResonanceAnimator({root,rig,groundAt:(x,z,y)=>{const w=this.physics.world;return typeof w.groundAt==='function'?w.groundAt(x,z,y):root.position.y}}); }
          catch { this.resonanceAnimator=null; }
        }
        {
          const wantPreview=!!this.preview;
          const isSourcePreview=!!this.mocapPlayer?._previewPlayback;
          if (this.mocapPlayer?.id!==clipId || this.mocapPlayer?.rig!==rig || wantPreview!==isSourcePreview) {
            if(wantPreview) {
              try {
                const category=this.preview.descriptor?.playback;
                this.mocapPlayer=category==='crouch'||category==='jump'&&this.preview.descriptor.mocapKind!=='jump'?new MocapPlayer({id:clipId,rig,root}):new ResonancePreview({id:clipId,rig,root});
              } catch(error) {this.mocapPlayer=new MocapPlayer({id:clipId,rig,root});}
            } else this.mocapPlayer=new MocapPlayer({id:clipId,rig,root});
            this.mocapPlayer._previewPlayback=wantPreview;
          }
          if(sourceMotion && this.resonanceAnimator) {this.mocapPlayer.advance(dt);pose=this.resonanceAnimator.apply(pose,dt,this.physics.state,{form:this.movementForm,combat:false,clip:clipId==='mocap-walk'&&!assigned?.explicit?null:clipId.startsWith('mocap-')&&clipId!=='mocap-jump'?clipId.slice(6):null});}
          else if(crouchSource){
            // A full gait cycle travels the sampled source stride, scaled to
            // this rig; actual physics speed controls phase, never root motion.
            // Idle retains the mild 1.1x timing. Walking is distance-driven:
            // one cycle corresponds to the source's measured stride, so
            // increasing physical speed naturally advances the gait faster.
            let step=dt*(clipId==='mocap-crouch-idle'?1.1:1);
            if(!this.preview && clipId==='mocap-crouch-walk'){
              const st=this.physics.state,vx=st.moveVel.x+st.vel.x,vz=st.moveVel.z+st.vel.z,speed=Math.hypot(vx,vz);
              const nominal=(this.mocapPlayer.data.rootTravel*this.mocapPlayer.legScale)/this.mocapPlayer.clip.duration;
              const reverse=!!this.cameraReticleLocked&&move.z>0;
              // Physical velocity may reverse in one frame while braking. A
              // raw normalized velocity would rotate the entire swing path
              // 180 degrees instantly and snap the knee. Turn the stride axis
              // continuously, without changing the actual physics or speed.
              if(!this.suspendPhysics&&speed>.05){
                const sign=reverse?-1:1,target=Math.atan2(vx*sign,vz*sign);
                const prior=this._crouchStrideDirection?.angle;
                const delta=Number.isFinite(prior)?Math.atan2(Math.sin(target-prior),Math.cos(target-prior)):0;
                const angle=Number.isFinite(prior)?prior+THREE.MathUtils.clamp(delta,-8*dt,8*dt):target;
                this._crouchStrideDirection={angle,moveVel:{x:Math.sin(angle),z:Math.cos(angle)}};
              }
              const direction=this._crouchStrideDirection?.moveVel;
              const localVelocity=new THREE.Vector3(direction?.x??vx,0,direction?.z??vz).applyQuaternion(root.getWorldQuaternion(new THREE.Quaternion()).invert());
              const lateral=direction?Math.abs(localVelocity.x):(speed>.05?Math.abs(localVelocity.x)/speed:0);
              // Match the faster cadence to the reduced lateral stride; actual
              // world speed remains entirely controlled by the physics.
              const stride=1-(1-CROUCH_LATERAL_STRIDE)*THREE.MathUtils.clamp(lateral,0,1);
              step=dt*THREE.MathUtils.clamp(speed/Math.max(nominal*stride,.001),0,3)*(reverse?-1:1);
            }
            const captured=this.mocapPlayer.apply(pose,step,this._crouchMirrorMix);
            pose=blendToIdle(pose,captured,this.preview?1:this.crouchBlend);
            if(!this.preview){
              if(this._crouchStyleTransition?.legacy)this._crouchStyleTransition=null;
              if(this._legacyCrouchPose&&!this._crouchStylePose){this._crouchStyleTransition={from:this._legacyCrouchPose,time:0};this._legacyCrouchPose=null;}
              if(this._crouchStylePose && this._crouchStylePose.id!==clipId)this._crouchStyleTransition={from:this._crouchStylePose.pose,legs:this._crouchStylePose.legs,time:0};
              const tr=this._crouchStyleTransition;
              if(tr){tr.time=Math.min(.25,tr.time+dt);const t=tr.time/.25;pose=blendToIdle(tr.from,pose,t*t*(3-2*t));if(t>=1)this._crouchStyleTransition=null;}
              let legs=this.mocapPlayer.sampledLegs;
              if(tr?.legs && legs){
                const u=THREE.MathUtils.clamp(tr.time/.25,0,1),t=u*u*(3-2*u),combined={};
                for(const side of ['left','right']){combined[side]={contact:legs[side].contact};for(const name of ['knee','foot'])combined[side][name]=legs[side][name].map((v,i)=>THREE.MathUtils.lerp(tr.legs[side][name][i],v,t));}
                legs=combined;
              }
              this._crouchStylePose={id:clipId,pose,legs,legScale:this.mocapPlayer.legScale};
            }
          } else pose=this.mocapPlayer.apply(pose,dt);
        }
        // Blend the new airborne pose out of an existing crouch instead of
        // snapping the knees and the grounded root on the take-off frame.
        if (!this.preview && this.jumpTime>0 && this.crouchBlend>0 && !this._crouchStylePose) {
          const weight=(1-this.crouchBlend)**2;
          for(const [name,angles] of Object.entries(pose.bones)) {
            const prior=posturePose.bones[name] ?? [0,0,0];
            pose.bones[name]=angles.map((v,i)=>v*weight+(prior[i]??0)*(1-weight));
          }
        }
      } else this.mocapPlayer=null;
      // Blend from the last displayed captured crouch to the next action,
      // including a jump, instead of reverting to the older procedural squat.
      let legacyCrouchWeight=null;
      if(!this.preview&&!crouchSource&&this._crouchStylePose&&this.crouchBlend>0){
        if(this.crouching){
          // A user may replace the active slot while already crouched. Fade
          // to the explicitly selected procedural/other animation, rather
          // than keeping the last captured FBX pose frozen indefinitely.
          let tr=this._crouchStyleTransition;
          if(!tr?.legacy)tr=this._crouchStyleTransition={legacy:true,time:0,from:this._crouchStylePose.pose};
          tr.time=Math.min(.25,tr.time+dt);const u=tr.time/.25,t=u*u*(3-2*u);
          pose=blendToIdle(tr.from,pose,t);legacyCrouchWeight=1-t;
          if(u>=1){this._crouchStylePose=null;this._crouchStyleTransition=null;}
        } else pose=blendToIdle(pose,this._crouchStylePose.pose,this.crouchBlend);
      } else if(!crouchSource&&this.crouchBlend<=0){this._crouchStylePose=null;this._crouchStyleTransition=null;this._crouchStrideDirection=null;}
      // The calibrated channels are in avatar axes. Parents must be applied
      // before children, otherwise mapped FBX rigs conjugate child rotations
      // against the previous frame's parent orientation.
      if(crouchSource || (this._crouchStylePose && this.crouchBlend>0)){
        const ordered={};for(const name of CORE_BONES)if(pose.bones[name])ordered[name]=pose.bones[name];
        for(const [name,value] of Object.entries(pose.bones))if(!Object.hasOwn(ordered,name))ordered[name]=value;
        pose={...pose,bones:ordered};
      }
      // Капсула — структурное тело, скин — поза поверх него: одна и та же поза
      // ставится и туда, и туда (см. `library.applyBodyPose`).
      if (typeof this.library?.applyBodyPose === "function") this.library.applyBodyPose(pose, avatar);
      else avatar.applyPose(pose);
      if(this.preview && crouchSource && this.mocapPlayer?.sampledLegs){
        solveCrouchLegs(rig,root,this.mocapPlayer.sampledLegs,this.mocapPlayer.legScale,1);
      } else if(this._crouchStylePose?.legs && this.crouchBlend>0){
        const tr=this._crouchStyleTransition,transition=tr&&!tr.legs?THREE.MathUtils.clamp(tr.time/.25,0,1):1;
        solveCrouchLegs(rig,root,crouchSource&&this.mocapPlayer?.id==='mocap-crouch-walk'?orientCrouchLegs(this._crouchStylePose.legs,root,this._crouchStrideDirection??this.physics.state,false,this._crouchStyleTransition?THREE.MathUtils.smoothstep(this._crouchStyleTransition.time,0,.25):1):this._crouchStylePose.legs,this._crouchStylePose.legScale,this.crouchBlend*transition*(legacyCrouchWeight??1));
      }
      if (resetPostureRig) this.posturePoseApplied = true;
      const crouchedFootY = standingFootY == null ? null : getFootY();
      const legacyOffset=crouchedFootY == null ? 0 : Math.max(0, crouchedFootY-standingFootY);
      this.crouchOffset = legacyCrouchWeight!=null ? legacyOffset*(1-legacyCrouchWeight) : crouchSource || (this._crouchStylePose && this.crouchBlend>0) ? 0 : legacyOffset;
      if(!this.preview && this.crouching && !crouchSource && !this._crouchStylePose){
        // Legacy crouch grounds via root offset; express that same visual
        // position as a hip offset while blending back into captured motion.
        const scale=Math.max(Math.abs(root.getWorldScale(new THREE.Vector3()).y),1e-6),hip=pose.offsets?.hips??[0,0,0];
        this._legacyCrouchPose={...pose,offsets:{...pose.offsets,hips:[hip[0],hip[1]-this.crouchOffset/scale,hip[2]]}};
      } else if(!this.crouching && this.crouchBlend<=0)this._legacyCrouchPose=null;
    } else this.crouchOffset = 0;

    if (this.preview && this.jumpTime > 0) {
      this._jumpTime = Math.max(0, this.jumpTime - dt);
      root.position.y = this.baseY - this.crouchOffset + Math.sin((this.jumpTime / 0.55) * Math.PI) * 0.34;
    } else root.position.y = (this.suspendPhysics ? this.baseY : physicsY) - this.crouchOffset;

    if (this.preview?.type==='mocap' && this.preview.descriptor?.playback==='jump' && this.mocapPlayer) {
      const t=Math.min(1,this.mocapPlayer.time/.55);
      root.position.y=this.baseY+Math.sin(t*Math.PI)*.34;
    }
    // Flight previews depict an airborne pose rather than a floating stance.
    // Retargeted feet/hips may cross the floor on differently proportioned rigs.
    // Correct the visual root only; physics remains the sole world integrator.
    if (this.mocapPlayer && (this.preview || this.physics.state.grounded) && this.adapter.measureLowestPoint) {
      // The physics origin is the rest-pose root, not the sole. On elevated
      // support the visible floor is therefore groundY minus that rest offset.
      const floor=(Number.isFinite(this.physics.state.groundY)?this.physics.state.groundY:this.baseY)-this.baseY;
      const groundRoll=(this.mocapPlayer.entry?.playback==='crouch') ||
          (this.preview?.descriptor?.playback==='jump' && (this.mocapPlayer?.time??0)>=.55);
      const standing=this.physics.state.grounded&&!this.preview&&!walking&&!this.crouching&&!this.prone;
      // Idle poses and true ground rolls must both touch the support; an air
      // flip, jump or running stride may intentionally lift above it.
      const contact=groundRoll||standing;
      // Grounding is a visual skeletal offset, not physical root motion. Moving
      // the root below the floor during a roll makes camera/physics disagree
      // and throws the camera back up at recovery.
      const adjustVisualY=amount=>{
        if(!Number.isFinite(amount)||Math.abs(amount)<1e-8)return;
        const hips=rig?.bones?.get('hips')??rig?.vrm?.humanoid?.getNormalizedBoneNode('hips');
        if(!hips?.parent){root.position.y+=amount;return;}
        hips.updateWorldMatrix(true,false);
        const target=hips.getWorldPosition(new THREE.Vector3());target.y+=amount;
        hips.position.copy(hips.parent.worldToLocal(target));hips.updateWorldMatrix(false,true);
        this.adapter.updateBeforeGround?.(avatar,this.activeCharacter);
      };
      if(standing){
        // Standing legs barely change between frames, whereas sampling every
        // skinned vertex on every idle frame is expensive on dense avatars.
        // Refresh more often during the stance transition; never cache rolls.
        const key=`${this.activeCharacter}:${this.movementForm}:${floor}`;
        let cache=this._standingGroundCache;
        const a=this.resonanceAnimator,R=a?.R;
        const signature=R?[R.legL.hip.rotation.x,R.legL.hip.rotation.z,R.legL.knee.rotation.x,R.legL.ank.rotation.x,
          R.legR.hip.rotation.x,R.legR.hip.rotation.z,R.legR.knee.rotation.x,R.legR.ank.rotation.x,
          a.vis.rotation.x,a.vis.rotation.z,a.hips.rotation.x,a.hips.position.y*a.scale]:[];
        const changing=cache?.signature?.length===signature.length&&signature.some((x,i)=>Math.abs(x-cache.signature[i])>.02);
        const landing=this.mocapLandRemaining>0||(a?.landT??0)>0;
        if(!cache||cache.key!==key||cache.ticks<=0||changing||landing){
          this.adapter.updateBeforeGround?.(avatar,this.activeCharacter);
          const lowest=this.adapter.measureLowestPoint(root,{step:8});
          cache=this._standingGroundCache={key,signature,ticks:8,correction:Number.isFinite(lowest)?floor-lowest:0};
        }
        cache.ticks--;adjustVisualY(cache.correction);
      }else{
        this._standingGroundCache=null;
        this.adapter.updateBeforeGround?.(avatar,this.activeCharacter);
        const lowest=this.adapter.measureLowestPoint(root,{step:contact?8:64});
        if(Number.isFinite(lowest) && (contact || lowest<floor)) adjustVisualY(floor-lowest);
      }
    } else this._standingGroundCache=null;
    // Keep the measured FBX foot contacts planted in world space, then
    // follow the source swing toward the next terrain-aware landing. The
    // earlier source-pose IK and floor pass remain responsible for shape;
    // this pass constrains feet after the visual hip correction.
    const crouchCaptured=!this.preview&&!this.suspendPhysics&&this.crouching&&this.physics.state.grounded&&
      ['mocap-crouch-idle','mocap-crouch-walk'].includes(this.mocapPlayer?.id)&&this._crouchStylePose?.legs&&rig&&!this.poseLocked;
    if(crouchCaptured){
      if(!this._crouchFooting||this._crouchFooting.rig!==rig||this._crouchFooting.root!==root)this._crouchFooting=new CrouchFooting({rig,root});
      const floor=(Number.isFinite(this.physics.state.groundY)?this.physics.state.groundY:this.baseY)-this.baseY;
      const walk=this.mocapPlayer.id==='mocap-crouch-walk';
      const legs=walk?orientCrouchLegs(this._crouchStylePose.legs,root,this._crouchStrideDirection??this.physics.state,false,this._crouchStyleTransition?THREE.MathUtils.smoothstep(this._crouchStyleTransition.time,0,.25):1):this._crouchStylePose.legs;
      const scale=this._crouchStylePose.legScale;
      const targets=this._crouchFooting.update({legs,dt,floor,groundAt:this.physics.world.groundAt,groundContext:this.physics.world,allowPlant:this._crouchMirrorMix<.03||this._crouchMirrorMix>.97});
      solveCrouchLegs(rig,root,legs,scale,this.crouchBlend,targets);
      this.adapter.updateBeforeGround?.(avatar,this.activeCharacter);
    }else if(!this.suspendPhysics){this._crouchFooting=null;if(this.mocapPlayer?.id!=='mocap-crouch-walk')this._crouchStrideDirection=null;}

    // Sample the actually skinned body in world space: unlike a fixed height,
    // this works for differently scaled VRM, AnimeBase and capsule rigs.
    // Sparse vertices bound CPU cost; standing/crouch retain their old path.
    if (this.proneBlend > 0 && rig && !this.poseLocked && this.adapter.measureLowestPoint) {
      this.adapter.updateBeforeGround?.(avatar,this.activeCharacter);
      const lowest = this.adapter.measureLowestPoint(root, { step: 24 });
      if (Number.isFinite(lowest)) {
        const jumpHeight = this.preview ? (this.jumpTime > 0 ? Math.sin((this.jumpTime / 0.55) * Math.PI) * 0.34 : 0) : physicsY-this.baseY;
        this.proneGroundOffset = -lowest + jumpHeight;
        root.position.y += this.proneGroundOffset;
      }
    } else this.proneGroundOffset = 0;
  }

  /**
   * Поза кадра: пресет, спокойное дыхание, танец или шаг.
   *
   * Поза описана в «пространстве аватара» и не зависит от скелета, поэтому
   * один и тот же набор углов ставится и VRM (`PoseRig`), и AnimeBase
   * (`MapPoseRig`): Мика получает ту же спокойную позу, дыхание и ходьбу.
   */
  #composePose(signs = { left: 1, right: 1 }, walking = false, applyLegacyCrouch = true) {
    // Явно выбранная поза перекрывает стойку и жест: персонаж замирает в ней,
    // пока не выберут другую позу или не начнут движение.
    const preset = this.posePreset ?? (this.motion === "wave" ? "wave" : "idle");
    const pose = buildPose(preset, signs);
    pose.bones = { ...pose.bones };
    // Спокойное дыхание: персонаж не «замирает статуей», когда ничего не
    // происходит. Амплитуды крошечные (доли градуса — градус на сустав),
    // поэтому поза остаётся естественной.
    if (!walking && this.motion === "idle" && !this.poseLocked && !this.posePreset) {
      const t = this.elapsed;
      const breath = Math.sin(t * 1.35);
      const sway = Math.sin(t * 0.62);
      pose.bones.spine = [breath * 2.4, sway * 1.1, 0];
      pose.bones.chest = [-breath * 1.7, 0, sway * 0.7];
      pose.bones.neck = [-breath * 0.9, sway * 1.8, 0];
      pose.bones.head = [breath * 0.8, sway * 2.6, -sway * 1.0];
      pose.bones.leftUpperArm = [0, 0, armDown(74, signs.left) - breath * 1.9];
      pose.bones.rightUpperArm = [0, 0, armDown(74, signs.right) + breath * 1.9];
      pose.bones.leftLowerArm = [-8 - breath * 2.0, 0, 0];
      pose.bones.rightLowerArm = [-8 - breath * 2.0, 0, 0];
    }
    if (this.motion === "dance" && !this.posePreset) {
      const t = this.elapsed;
      const wave = Math.sin(t * 5.2);
      pose.bones = {
        ...pose.bones,
        spine: [Math.sin(t * 3) * 5, 0, wave * 7],
        leftUpperArm: [-12, 0, -35 * signs.left + wave * 17],
        rightUpperArm: [12, 0, -35 * signs.right - wave * 17],
        leftLowerArm: [0, 0, -28 * signs.left],
        rightLowerArm: [0, 0, 28 * signs.right],
        leftUpperLeg: [wave * 13, 0, 0],
        rightUpperLeg: [-wave * 13, 0, 0],
      };
    }
    if (walking) {
      const swing = Math.sin(this.walkPhase) * 27;
      pose.bones.leftUpperLeg = [swing, 0, 0];
      pose.bones.rightUpperLeg = [-swing, 0, 0];
      pose.bones.leftLowerLeg = [Math.max(0, -swing) * 0.55, 0, 0];
      pose.bones.rightLowerLeg = [Math.max(0, swing) * 0.55, 0, 0];
      pose.bones.leftUpperArm = [
        Math.sin(this.walkPhase + Math.PI) * 12,
        0,
        -74 * signs.left,
      ];
      pose.bones.rightUpperArm = [
        Math.sin(this.walkPhase) * 12,
        0,
        -74 * signs.right,
      ];
    }
    if (this.crouchBlend > 0 && applyLegacyCrouch) {
      const b = this.crouchBlend;
      const step = walking ? Math.sin(this.walkPhase) * 12 * b : 0;
      const mix = (name, angle) => {
        const prior = pose.bones[name] ?? [0, 0, 0];
        pose.bones[name] = prior.map((n, i) => n * (1 - b) + (angle[i] ?? 0) * b);
      };
      mix("leftUpperLeg", [-58 + step, 0, 0]);
      mix("rightUpperLeg", [-58 - step, 0, 0]);
      mix("leftLowerLeg", [116 + Math.max(0, -step), 0, 0]);
      mix("rightLowerLeg", [116 + Math.max(0, step), 0, 0]);
      mix("leftFoot", [-58, 0, 0]);
      mix("rightFoot", [-58, 0, 0]);
      mix("spine", [12, 0, 0]);
      mix("chest", [-7, 0, 0]);
    }
    if (this.proneBlend > 0) {
      const b = this.proneBlend;
      const phase = walking ? Math.sin(this.walkPhase * 0.75) : 0;
      // Hips first is important for both the VRM and mapped FBX pose rigs.
      pose.bones = { hips: [90 * b, 0, 0], ...pose.bones };
      const mix = (name, angle) => {
        const prior = pose.bones[name] ?? [0, 0, 0];
        pose.bones[name] = prior.map((n, i) => n * (1 - b) + (angle[i] ?? 0) * b);
      };
      mix("spine", [-7, 0, 0]);
      mix("chest", [-5, 0, 0]);
      mix("neck", [-15, 0, 0]);
      mix("head", [-8, 0, 0]);
      mix("leftUpperArm", [-22 + phase * 24, 0, armDown(42, signs.left)]);
      mix("rightUpperArm", [-22 - phase * 24, 0, armDown(42, signs.right)]);
      mix("leftLowerArm", [-55 - Math.max(0, phase) * 15, 0, 0]);
      mix("rightLowerArm", [-55 - Math.max(0, -phase) * 15, 0, 0]);
      mix("leftUpperLeg", [-8 - phase * 20, 0, -5]);
      mix("rightUpperLeg", [-8 + phase * 20, 0, 5]);
      mix("leftLowerLeg", [22 + Math.max(0, phase) * 25, 0, 0]);
      mix("rightLowerLeg", [22 + Math.max(0, -phase) * 25, 0, 0]);
      mix("leftFoot", [-10, 0, 0]);
      mix("rightFoot", [-10, 0, 0]);
      pose.bones = Object.fromEntries(CORE_BONES.filter(name => pose.bones[name]).map(name => [name, pose.bones[name]]));
    }
    return pose;
  }
}

}

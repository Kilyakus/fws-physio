// Единый реестр тонуса для управляемых игровых режимов Rephlexia.
//
// idle / active — базовый stiffnessScale до влияния Rephlexia и глобального
// ползунка мышечной силы. joints — относительные множители к этой базе:
// 1.0 = 100%, 0.75 = 75%, 0.5 = 50%. Если сустава нет в таблице, используется
// defaultJointTension. Профили падения, подъёма, захвата и limp намеренно остаются
// в специализированных модулях: они не должны случайно менять защитную физику.

const freezeProfile = (profile) =>
  Object.freeze({
    ...profile,
    joints: Object.freeze({ ...(profile.joints || {}) }),
  });

export const REPHLEXIA_PLAY_TENSION_PROFILES = Object.freeze({
  stand: freezeProfile({
    idle: 1.45,
    active: 2.05,
    defaultJointTension: 1.0,
  }),
  locomotion: freezeProfile({
    idle: 1.45,
    active: 2.05,
    defaultJointTension: 1.0,
  }),
  crouch: freezeProfile({
    idle: 1.9,
    active: 2.8,
    defaultJointTension: 1.0,
  }),
  crawl: freezeProfile({
    idle: 1.9,
    active: 2.8,
    defaultJointTension: 0.25,
    blendStart: 0.05,
    blendEnd: 0.45,
    joints: {
      neck: 1.0,
      shoulderL: 1.0,
      shoulderR: 1.0,
      elbowL: 0.75,
      elbowR: 0.75,
      wristL: 0.75,
      wristR: 0.75,
      waist: 0.50,
      chest: 0.50,
      kneeL: 1.0,
      kneeR: 1.0,
    },
  }),
  attack: freezeProfile({
    idle: 2.45,
    active: 2.45,
    defaultJointTension: 1.0,
  }),
  jump: freezeProfile({
    idle: 1.45,
    active: 2.05,
    defaultJointTension: 1.0,
  }),
  mocap: freezeProfile({
    idle: 1.85,
    active: 2.7,
    defaultJointTension: 1.0,
  }),
});

/** Выбирает профиль игрового управления с сохранением прежнего приоритета режимов. */
export function resolvePlayTensionProfile({
  isAttacking = false,
  isAirborne = false,
  crouchBlend = 0,
  proneBlend = 0,
  moveBlend = 0,
  activeMotion = false,
} = {}) {
  const prone = Number.isFinite(proneBlend) ? proneBlend : 0;
  const crouch = Number.isFinite(crouchBlend) ? crouchBlend : 0;
  const movement = Number.isFinite(moveBlend) ? moveBlend : 0;

  if (isAttacking) return REPHLEXIA_PLAY_TENSION_PROFILES.attack;
  if (prone > 0.3) return REPHLEXIA_PLAY_TENSION_PROFILES.crawl;
  if (crouch > 0.3) return REPHLEXIA_PLAY_TENSION_PROFILES.crouch;
  if (isAirborne) return REPHLEXIA_PLAY_TENSION_PROFILES.jump;
  if (movement > 0.04 || activeMotion) return REPHLEXIA_PLAY_TENSION_PROFILES.locomotion;
  return REPHLEXIA_PLAY_TENSION_PROFILES.stand;
}

/** Множитель конкретного сустава в профиле (1 = без изменения базового тонуса). */
export function resolveJointTension(profile, jointName) {
  const value = profile?.joints?.[jointName] ?? profile?.defaultJointTension ?? 1.0;
  return Number.isFinite(value) ? Math.max(0, value) : 1.0;
}

/** Плавный вход в профиль по диапазону blendStart → blendEnd, если он задан. */
export function resolveTensionBlend(profile, blendValue) {
  const start = profile?.blendStart;
  const end = profile?.blendEnd;
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return 1;
  if (!Number.isFinite(blendValue)) return 0;
  return Math.max(0, Math.min(1, (blendValue - start) / (end - start)));
}

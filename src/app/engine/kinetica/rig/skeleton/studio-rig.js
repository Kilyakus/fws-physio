// Канонический скелет Studio: 21 узел приложения, независимый от персонажей и FBX-плагинов.
const STUDIO_RIG = {
  nodes: {
    head:      { label: 'Голова', group: 'Голова', x: 0, y: 168, z: 6, mass: 1.35 },
    neck:      { label: 'Шея', group: 'Корпус', x: 0, y: 132, z: 4, mass: 1.1 },
    chest:     { label: 'Грудь', group: 'Корпус', x: 0, y: 98, z: 0, mass: 1.4 },
    waist:     { label: 'Талия', group: 'Корпус', x: 0, y: 70, z: -2, mass: 1.35 },
    root:      { label: 'Таз / корень', group: 'Корпус', x: 0, y: 38, z: -4, mass: 1.6 },
    // Coordinate convention used by Rephlexia and imported character rigs:
    // the character's Left side is +X, and Right is -X.
    shoulderL: { label: 'Плечо · левое', group: 'Левая рука', x: 44, y: 110, z: 6, mass: 0.8 },
    elbowL:    { label: 'Локоть · левый', group: 'Левая рука', x: 72, y: 90, z: 8, mass: 0.66 },
    wristL:    { label: 'Запястье · левое', group: 'Левая рука', x: 78, y: 52, z: 10, mass: 0.55 },
    handL:     { label: 'Кисть · левая', group: 'Левая рука', x: 80, y: 36, z: 10, mass: 0.45 },
    shoulderR: { label: 'Плечо · правое', group: 'Правая рука', x: -44, y: 110, z: 6, mass: 0.8 },
    elbowR:    { label: 'Локоть · правый', group: 'Правая рука', x: -72, y: 90, z: 8, mass: 0.66 },
    wristR:    { label: 'Запястье · правое', group: 'Правая рука', x: -78, y: 52, z: 10, mass: 0.55 },
    handR:     { label: 'Кисть · правая', group: 'Правая рука', x: -80, y: 36, z: 10, mass: 0.45 },
    hipL:      { label: 'Бедро · левое', group: 'Левая нога', x: 20, y: 38, z: -4, mass: 0.95 },
    kneeL:     { label: 'Колено · левое', group: 'Левая нога', x: 26, y: -20, z: -4, mass: 0.78 },
    ankleL:    { label: 'Лодыжка · левая', group: 'Левая нога', x: 30, y: -86, z: -6, mass: 0.55 },
    footL:     { label: 'Стопа · левая', group: 'Левая нога', x: 46, y: -94, z: -8, mass: 0.48 },
    hipR:      { label: 'Бедро · правое', group: 'Правая нога', x: -20, y: 38, z: -4, mass: 0.95 },
    kneeR:     { label: 'Колено · правое', group: 'Правая нога', x: -26, y: -20, z: -4, mass: 0.78 },
    ankleR:    { label: 'Лодыжка · правая', group: 'Правая нога', x: -30, y: -86, z: -6, mass: 0.55 },
    footR:     { label: 'Стопа · правая', group: 'Правая нога', x: -46, y: -94, z: -8, mass: 0.48 }
  },
  bones: [
    ['head', 'neck'], ['neck', 'chest'], ['chest', 'waist'], ['waist', 'root'],
    ['shoulderL', 'chest'], ['chest', 'shoulderR'],
    ['shoulderL', 'elbowL'], ['elbowL', 'wristL'], ['wristL', 'handL'],
    ['shoulderR', 'elbowR'], ['elbowR', 'wristR'], ['wristR', 'handR'],
    ['root', 'hipL'], ['hipL', 'kneeL'], ['kneeL', 'ankleL'], ['ankleL', 'footL'],
    ['root', 'hipR'], ['hipR', 'kneeR'], ['kneeR', 'ankleR'], ['ankleR', 'footR']
  ],
  poses: {
    relaxed: {
      label: 'Расслабленная',
      changes: {}
    },
    tpose: {
      label: 'T-поза',
      changes: {
        shoulderL: { x: 52, y: 110, z: 6 }, elbowL: { x: 112, y: 110, z: 8 }, wristL: { x: 165, y: 110, z: 8 }, handL: { x: 187, y: 110, z: 8 },
        shoulderR: { x: -52, y: 110, z: 6 }, elbowR: { x: -112, y: 110, z: 8 }, wristR: { x: -165, y: 110, z: 8 }, handR: { x: -187, y: 110, z: 8 }
      }
    },
    a_pose: {
      label: 'A-поза',
      changes: {
        shoulderL: { x: 51, y: 110, z: 6 }, elbowL: { x: 106, y: 66, z: 8 }, wristL: { x: 151, y: 44, z: 8 }, handL: { x: 170, y: 38, z: 8 },
        shoulderR: { x: -51, y: 110, z: 6 }, elbowR: { x: -106, y: 66, z: 8 }, wristR: { x: -151, y: 44, z: 8 }, handR: { x: -170, y: 38, z: 8 }
      }
    }
  }
};

export { STUDIO_RIG };
export default STUDIO_RIG;

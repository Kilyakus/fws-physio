// Чистая математика Spring IK.
//
// Ни Three.js, ни DOM, ни состояния: функции работают с простыми объектами
// { x, y, z } и числами. Поэтому модуль можно проверять тестами без браузера и
// переиспользовать в любом проекте — движок принимает векторы любой библиотеки,
// у которых есть поля x, y, z (Three.js Vector3 подходит напрямую).

export function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

/**
 * Вес кости в цепочке IK в зависимости от расстояния до схваченной точки.
 *
 * Ближняя к захвату кость поворачивается почти полностью, дальние — с
 * сопротивлением, поэтому конечность изгибается плавно, а не «складывается»
 * вокруг одного сустава. Для захватов торса есть мягкий профиль (soft): он
 * распределяет поворот по нескольким позвонкам, и корпус читается живым.
 *
 * @param {number} index расстояние от кончика цепи (0 — самая дальняя кость)
 * @param {{soft?: boolean}} [options]
 * @returns {number} вес 0..1
 */
export function chainWeight(index, { soft = false } = {}) {
  if (soft) {
    const profile = [1.0, 0.9, 0.75, 0.6, 0.45, 0.3, 0.2];
    return profile[Math.min(Math.max(index, 0), profile.length - 1)];
  }
  if (index === 0) return 1.0;
  if (index === 1) return 0.85;
  if (index === 2) return 0.22;
  if (index === 3) return 0.10;
  return 0.05 * Math.pow(0.75, index - 4);
}

const _r = { x: 0, y: 0, z: 0 };
const _d1 = { x: 0, y: 0, z: 0 };
const _d2 = { x: 0, y: 0, z: 0 };

/**
 * Кратчайшее расстояние между двумя отрезками [p1,q1] и [p2,q2].
 *
 * Используется самоколлизией скелета: сравниваются расстояния между сегментами
 * «кость—кость» без физического движка. Работает без аллокаций; при передаче
 * out1/out2 в них записываются ближайшие точки.
 *
 * @returns {number} расстояние между отрезками
 */
export function segmentSegmentDistance(p1, q1, p2, q2, out1 = null, out2 = null) {
  const d1x = q1.x - p1.x;
  const d1y = q1.y - p1.y;
  const d1z = q1.z - p1.z;
  const d2x = q2.x - p2.x;
  const d2y = q2.y - p2.y;
  const d2z = q2.z - p2.z;
  _r.x = p1.x - p2.x;
  _r.y = p1.y - p2.y;
  _r.z = p1.z - p2.z;

  const a = d1x * d1x + d1y * d1y + d1z * d1z;
  const e = d2x * d2x + d2y * d2y + d2z * d2z;
  const f = d2x * _r.x + d2y * _r.y + d2z * _r.z;

  let s;
  let t;
  if (a <= 1e-8 && e <= 1e-8) {
    // Оба отрезка выродились в точки.
    if (out1) { out1.x = p1.x; out1.y = p1.y; out1.z = p1.z; }
    if (out2) { out2.x = p2.x; out2.y = p2.y; out2.z = p2.z; }
    return Math.hypot(q1.x - p2.x, q1.y - p2.y, q1.z - p2.z);
  }
  if (a <= 1e-8) {
    s = 0;
    t = clamp(f / e, 0, 1);
  } else {
    const c = d1x * _r.x + d1y * _r.y + d1z * _r.z;
    if (e <= 1e-8) {
      t = 0;
      s = clamp(-c / a, 0, 1);
    } else {
      const b = d1x * d2x + d1y * d2y + d1z * d2z;
      const denom = a * e - b * b;
      s = denom !== 0 ? clamp((b * f - c * e) / denom, 0, 1) : 0;
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = clamp(-c / a, 0, 1);
      } else if (t > 1) {
        t = 1;
        s = clamp((b - c) / a, 0, 1);
      }
    }
  }

  _d1.x = p1.x + d1x * s;
  _d1.y = p1.y + d1y * s;
  _d1.z = p1.z + d1z * s;
  _d2.x = p2.x + d2x * t;
  _d2.y = p2.y + d2y * t;
  _d2.z = p2.z + d2z * t;
  if (out1) { out1.x = _d1.x; out1.y = _d1.y; out1.z = _d1.z; }
  if (out2) { out2.x = _d2.x; out2.y = _d2.y; out2.z = _d2.z; }

  return Math.hypot(_d1.x - _d2.x, _d1.y - _d2.y, _d1.z - _d2.z);
}

/** Расстояние между двумя точками {x,y,z}. */
export function distance3(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

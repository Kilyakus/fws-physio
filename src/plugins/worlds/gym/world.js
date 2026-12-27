// Окружение «Зал»: Полноценная круговая арена-полигон с препятствиями,
// каскадным подиумом, наклонной горкой-эстакадой (для теста подъёма и спуска по склону),
// двумя бассейнами (водный бассейн с гидродинамикой и сухой бассейн с физическими шарами)
// и сектором интерактивных физических пропсов (подвесная боксёрская груша, пирамида ящиков, фитболы).

export const spawnPoints = [
  { id: 'center', label: 'Центр зала', x: 0, z: 0, yaw: 0 },
];

// Same positions/facing as the two Rephlexia Gym test characters, in metres.
export const npcSpawns = Object.freeze([
  { id: 'gym-animebase-1', characterId: 'animebase', name: 'AnimeBase 1', x: -1.35, z: 1.8, yaw: Math.atan2(1.35, -1.8) },
  { id: 'gym-animebase-2', characterId: 'animebase', name: 'AnimeBase 2', x: 1.35, z: 1.8, yaw: Math.atan2(-1.35, -1.8) },
]);


function spawnArenaProps(self, ctx) {
  if (self.propsSpawned) return;
  // Props are host-owned meshes; the world bridge spawns them in metres.
  const bridge = ctx?.state?.mapBridge;
  if (!bridge || typeof bridge.spawnMapProp !== 'function') return;
  self.propsSpawned = true;

  ctx.physics.clearMapProps();

  // 1. Плавающие мячи в Водном бассейне (x = 5.6, z = -2.8)
  const waterBounds = {
    minXM: 5.6 - 1.58,
    maxXM: 5.6 + 1.58,
    minZM: -2.8 - 1.58,
    maxZM: -2.8 + 1.58,
    maxYM: 0.42,
  };
  const waterBalls = [
    { pos: [5.1, 0.24, -3.2], r: 0.17, color: 0x38bdf8 },
    { pos: [6.0, 0.24, -3.1], r: 0.19, color: 0xf43f5e },
    { pos: [5.5, 0.24, -2.5], r: 0.16, color: 0xfacc15 },
    { pos: [6.1, 0.24, -2.3], r: 0.18, color: 0x22c55e },
    { pos: [5.0, 0.24, -2.4], r: 0.17, color: 0xa855f7 },
  ];
  for (const wb of waterBalls) {
    bridge.spawnMapProp({
      type: 'sphere',
      positionM: wb.pos,
      radiusM: wb.r,
      mass: 1.6,
      color: wb.color,
      buoyant: true,
      boundsM: waterBounds,
    });
  }

  // 2. Шары и мягкие кубы в Сухом бассейне (Ball Pit, x = 5.6, z = +2.8)
  const pitBounds = {
    minXM: 5.6 - 1.58,
    maxXM: 5.6 + 1.58,
    minZM: 2.8 - 1.58,
    maxZM: 2.8 + 1.58,
    maxYM: 0.44,
  };
  const pitPalette = [0xf43f5e, 0xf59e0b, 0x10b981, 0x3b82f6, 0x8b5cf6, 0xec4899, 0x06b6d4];
  let idx = 0;
  for (let gx = -1; gx <= 1; gx++) {
    for (let gz = -1; gz <= 1; gz++) {
      const px = 5.6 + gx * 0.68 + (idx % 2 === 0 ? 0.08 : -0.08);
      const pz = 2.8 + gz * 0.68;
      const isCube = idx % 3 === 1;
      if (isCube) {
        bridge.spawnMapProp({
          type: 'box',
          positionM: [px, 0.22, pz],
          halfExtentsM: [0.14, 0.14, 0.14],
          mass: 1.8,
          color: pitPalette[idx % pitPalette.length],
          boundsM: pitBounds,
        });
      } else {
        bridge.spawnMapProp({
          type: 'sphere',
          positionM: [px, 0.22, pz],
          radiusM: 0.16 + (idx % 3) * 0.02,
          mass: 1.5,
          color: pitPalette[idx % pitPalette.length],
          boundsM: pitBounds,
        });
      }
      idx++;
    }
  }

  // 3. Подвесная боксёрская груша (x = -4.6, z = -2.2)
  bridge.spawnMapProp({
    type: 'pendulumBag',
    positionM: [-4.6, 1.24, -2.2],
    anchorM: [-4.6, 2.42, -2.2],
    radiusM: 0.22,
    heightM: 0.86,
    mass: 50.0,
    color: 0xdc2626,
  });

  // 4. Пирамида из 6 ящиков (x = -4.8, z = +2.2)
  const crateHalf = 0.20;
  const crateH = crateHalf * 2;
  const crateRows = [
    [-4.8, crateHalf + 0.01, 2.2 - 0.44, 0xd97706],
    [-4.8, crateHalf + 0.01, 2.2, 0xea580c],
    [-4.8, crateHalf + 0.01, 2.2 + 0.44, 0xd97706],
    [-4.8, crateH + crateHalf + 0.02, 2.2 - 0.22, 0xf59e0b],
    [-4.8, crateH + crateHalf + 0.02, 2.2 + 0.22, 0xf59e0b],
    [-4.8, crateH * 2 + crateHalf + 0.03, 2.2, 0xfbbf24],
  ];
  for (const [cx, cy, cz, col] of crateRows) {
    bridge.spawnMapProp({
      type: 'box',
      positionM: [cx, cy, cz],
      halfExtentsM: [crateHalf, crateHalf, crateHalf],
      mass: 3.8,
      color: col,
    });
  }

  // 5. Упругие фитболы и медболы на дорожке арены
  const fitballs = [
    { pos: [-2.6, 0.28, -0.4], r: 0.26, mass: 2.8, color: 0x3b82f6 },
    { pos: [-2.8, 0.24, 1.4], r: 0.22, mass: 2.4, color: 0x10b981 },
    { pos: [2.4, 0.28, 0.2], r: 0.26, mass: 2.8, color: 0xec4899 },
  ];
  for (const fb of fitballs) {
    bridge.spawnMapProp({
      type: 'sphere',
      positionM: fb.pos,
      radiusM: fb.r,
      mass: fb.mass,
      color: fb.color,
    });
  }
}

export const id = 'gym';
export const label = 'Зал';
export const description = 'Круговой полигон: горки, водный бассейн, бассейн с шарами, груша и пропсы';
export const shortcut = 'Shift 4';

export const settingsSchema = [
  {key:'props',label:'Физические предметы',type:'toggle',default:true},
  {key:'waves',label:'Волны воды',type:'toggle',default:true},
];
// Runtime state belongs to a viewport context, not the shared module. This
// permits multiple studios to mount the same map independently.
const runtimes = new WeakMap();
function runtimeFor(ctx) {
  if (!ctx || (typeof ctx !== 'object' && typeof ctx !== 'function')) throw new TypeError('Gym requires a viewport context');
  let runtime = runtimes.get(ctx);
  if (!runtime) {
    runtime = {settings:{props:true,waves:true}, waterMesh:null, waterBaseY:null, waterTime:0, propsSpawned:false, mounted:false};
    runtimes.set(ctx,runtime);
  }
  return runtime;
}
export function getSettings(ctx){return {...runtimeFor(ctx).settings};}
export function updateSettings(partial={},ctx){
  const runtime=runtimeFor(ctx), settings=runtime.settings;
  if(partial.props!=null && !!partial.props!==settings.props){
    settings.props=!!partial.props;
    if(runtime.mounted){ctx.physics.clearMapProps();runtime.propsSpawned=false;if(settings.props)spawnArenaProps(runtime,ctx);}
  }
  if(partial.waves!=null)settings.waves=!!partial.waves;
  return getSettings(ctx);
}

export function mount(ctx) {
  const { THREE } = ctx;
  // Physio and viewport3d use metres directly.
  const groundY = 0;
  const s = 1;
  const gymRuntime=runtimeFor(ctx), settings=gymRuntime.settings;
  gymRuntime.mounted=true;

  // Просторная круговая арена радиусом 13.5 м (3510 ед. сцены)
  const arenaRadiusM = 13.5;
  const arenaHalfScene = Math.round(arenaRadiusM * s);

  ctx.look({
    clearColor: 0x161b26,
    background: 0x161b26,
    fog: {
      color: 0x161b26,
      near: arenaHalfScene * 1.6,
      far: arenaHalfScene * 5.5,
    },
    grid: { visible: true },
    // Пол карты рисует сам: у арены свой диск (`baseDisc`) и своя разметка.
    // Плоскость базового пола нужна только как земля за ограждением, поэтому
    // она опущена на 6 см — иначе две почти совпадающие поверхности (диск на
    // 0 и плоскость на −4 мм) спорили по глубине, и пол «рябил» полосами.
    floor: {
      visible: true,
      y: -0.06,
      color: 0x1e2533,
      roughness: 0.85,
      metalness: 0.05,
    },
    lights: {
      hemi: { sky: 0xeef5ff, ground: 0x3d485c, intensity: 0.88 },
      dir: { intensity: 1.35 },
      fill: { color: 0x9aa4f8, intensity: 0.28 },
    },
  });
  // No square movement clamp: the circular parapet colliders below are the
  // boundary, so there is no invisible wall at ±arenaHalf behind them.

    const root = new THREE.Group();
    root.name = 'EnvGymCircularArena';
    ctx.own(()=>{const geometries=new Set(),materials=new Set();root.traverse(o=>{if(o.geometry)geometries.add(o.geometry);for(const m of Array.isArray(o.material)?o.material:[o.material])if(m)materials.add(m)});for(const g of geometries)g.dispose();for(const m of materials)m.dispose();});

    // Набор материалов полигона
    const matArenaFloor = new THREE.MeshStandardMaterial({
      color: 0x1e2533,
      roughness: 0.82,
      metalness: 0.08,
    });
    // Разметка лежит на диске арены тонкими кольцами. Без polygon offset и с
    // зазором в 4 мм кольца на дальнем крае (12 м, взгляд почти вдоль пола)
    // спорили с диском по глубине и мерцали — теперь зазор 2 см плюс смещение.
    const decal = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 };
    const matTrackRing = new THREE.MeshStandardMaterial({
      color: 0x283246,
      roughness: 0.72,
      metalness: 0.12,
      ...decal,
    });
    const matAccentLine = new THREE.MeshStandardMaterial({
      color: 0x4b7bec,
      emissive: 0x1c3f94,
      emissiveIntensity: 0.55,
      roughness: 0.35,
      metalness: 0.2,
      ...decal,
    });
    const matWarmAccent = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0x78350f,
      emissiveIntensity: 0.42,
      roughness: 0.38,
      metalness: 0.18,
    });
    const matConcrete = new THREE.MeshStandardMaterial({
      color: 0x3b4559,
      roughness: 0.65,
      metalness: 0.14,
    });
    const matPodiumTop = new THREE.MeshStandardMaterial({
      color: 0x4a5770,
      roughness: 0.52,
      metalness: 0.18,
    });
    const matRampSurface = new THREE.MeshStandardMaterial({
      color: 0x354966,
      roughness: 0.58,
      metalness: 0.15,
    });
    const matPoolWall = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.48,
      metalness: 0.16,
    });
    const matWaterTile = new THREE.MeshStandardMaterial({
      color: 0x0ea5e9,
      emissive: 0x0369a1,
      emissiveIntensity: 0.38,
      roughness: 0.3,
      metalness: 0.1,
    });
    const matBallPitPad = new THREE.MeshStandardMaterial({
      color: 0x4f46e5,
      roughness: 0.55,
      metalness: 0.1,
    });
    const matSteel = new THREE.MeshStandardMaterial({
      color: 0x64748b,
      roughness: 0.34,
      metalness: 0.68,
    });

    // Вспомогательная функция добавления физического и визуального бокса (в метрах)
    const addBoxMeters = (xM, yBottomM, zM, sizeXM, sizeYM, sizeZM, mat, opts = {}) => {
      const w = sizeXM * s;
      const h = sizeYM * s;
      const d = sizeZM * s;
      const cx = xM * s;
      const cy = groundY + (yBottomM + sizeYM * 0.5) * s;
      const cz = zM * s;

      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      mesh.position.set(cx, cy, cz);
      mesh.castShadow = opts.castShadow !== false;
      mesh.receiveShadow = true;
      root.add(mesh);

      if (opts.collider !== false) {
        ctx.physics.addBox({
          position: [cx, cy, cz],
          halfExtents: [w * 0.5, h * 0.5, d * 0.5],
          isWall: Boolean(opts.isWall),
        });
      }
      return mesh;
    };

    // -------------------------------------------------------------------------
    // 1. КРУГОВОЕ ОСНОВАНИЕ АРЕНЫ, РАЗМЕТКА И КРУГОВОЙ ПАРАПЕТ
    // -------------------------------------------------------------------------
    const baseDisc = new THREE.Mesh(
      new THREE.CylinderGeometry(arenaRadiusM * s, arenaRadiusM * s, 0.04 * s, 64),
      matArenaFloor
    );
    baseDisc.position.set(0, groundY - 0.02 * s, 0);
    baseDisc.receiveShadow = true;
    root.add(baseDisc);

    // Концентрические кольца разметки (центральный круг спавна, беговая дорожка, внешний периметр)
    const ringRadiiM = [
      { rIn: 1.75, rOut: 1.88, mat: matAccentLine },
      { rIn: 5.2, rOut: 6.8, mat: matTrackRing },
      { rIn: 12.6, rOut: 12.85, mat: matAccentLine },
    ];
    for (const rSpec of ringRadiiM) {
      const ringGeo = new THREE.RingGeometry(rSpec.rIn * s, rSpec.rOut * s, 64);
      ringGeo.rotateX(-Math.PI * 0.5);
      const ringMesh = new THREE.Mesh(ringGeo, rSpec.mat);
      ringMesh.position.set(0, groundY + 0.02 * s, 0);
      ringMesh.receiveShadow = true;
      root.add(ringMesh);
    }

    // Круговое ограждение арены из 24 сегментов с сигнальными столбиками
    const wallSegments = 24;
    const wallRadiusM = 13.05;
    const segArcLenM = (2 * Math.PI * wallRadiusM) / wallSegments;
    for (let i = 0; i < wallSegments; i++) {
      const angle = (i / wallSegments) * Math.PI * 2;
      const wxM = Math.sin(angle) * wallRadiusM;
      const wzM = Math.cos(angle) * wallRadiusM;

      const curbMesh = new THREE.Mesh(
        new THREE.BoxGeometry(segArcLenM * 0.96 * s, 0.42 * s, 0.32 * s),
        i % 2 === 0 ? matConcrete : matPodiumTop
      );
      curbMesh.position.set(wxM * s, groundY + 0.21 * s, wzM * s);
      curbMesh.rotation.y = angle;
      curbMesh.castShadow = true;
      curbMesh.receiveShadow = true;
      root.add(curbMesh);

      // Светящаяся верхняя полоса на каждом четвёртом сегменте
      if (i % 3 === 0) {
        const cap = new THREE.Mesh(
          new THREE.BoxGeometry(segArcLenM * 0.65 * s, 0.05 * s, 0.34 * s),
          i % 6 === 0 ? matAccentLine : matWarmAccent
        );
        cap.position.set(wxM * s, groundY + 0.445 * s, wzM * s);
        cap.rotation.y = angle;
        root.add(cap);
      }

      // Физический бокс-ограждение точно по видимому сегменту парапета
      // (повёрнут на угол сегмента): раньше здесь был осевой квадрат
      // 1.1×1.1 м, выпиравший внутрь арены невидимой стеной.
      ctx.physics.addBox({
        position: [wxM * s, groundY + 0.21 * s, wzM * s],
        halfExtents: [segArcLenM * 0.96 * 0.5 * s, 0.21 * s, 0.16 * s],
        rotationY: angle,
        isWall: true,
      });
    }

    // -------------------------------------------------------------------------
    // 2. СЕВЕРНЫЙ СЕКТОР (-Z): КАСКАДНЫЙ 3-УРОВНЕВЫЙ ПОДИУМ И КОЛОННАДА ОККЛЮЗИИ
    // -------------------------------------------------------------------------
    // Уровень 1 (высота 0.16 м), Уровень 2 (высота 0.32 м), Уровень 3 (высота 0.48 м)
    addBoxMeters(0, 0, -4.8, 5.2, 0.16, 3.6, matConcrete);
    addBoxMeters(0, 0, -5.2, 3.6, 0.32, 2.4, matPodiumTop);
    addBoxMeters(0, 0, -5.5, 2.0, 0.48, 1.4, matConcrete);

    // Светодиодная окантовка вершины подиума
    addBoxMeters(0, 0.48, -5.5, 2.04, 0.02, 1.44, matAccentLine, { collider: false, castShadow: false });

    // Четыре массивные колонны с верхней балкой (идеально для проверки белого силуэта окклюзии)
    const northPillarsM = [
      [-2.9, -4.6, 0.26, 2.6],
      [2.9, -4.6, 0.26, 2.6],
      [-2.2, -7.2, 0.28, 2.9],
      [2.2, -7.2, 0.28, 2.9],
    ];
    for (const [pxM, pzM, rM, hM] of northPillarsM) {
      const col = new THREE.Mesh(
        new THREE.CylinderGeometry(rM * s, rM * 1.08 * s, hM * s, 24),
        matConcrete
      );
      col.position.set(pxM * s, groundY + hM * 0.5 * s, pzM * s);
      col.castShadow = true;
      col.receiveShadow = true;
      root.add(col);
      ctx.physics.addCylinder({ xM: pxM, zM: pzM, radiusM: rM, heightM: hM });
    }
    // Верхняя перекладина арки над подиумом
    addBoxMeters(0, 2.6, -7.2, 5.2, 0.28, 0.42, matPodiumTop, { collider: false });

    // -------------------------------------------------------------------------
    // 3. ЮЖНЫЙ СЕКТОР (+Z): ДВУХСТОРОННЯЯ НАКЛОННАЯ ГОРКА-ЭСТАКАДА И БАРЬЕРЫ
    //    Позволяет взбежать по наклонному пандусу на мост (h = 0.56 м) и спуститься
    //    вниз по склону, проверяя анатомический вынос ног вперёд при спуске!
    // -------------------------------------------------------------------------
    const rampCenterX = 0;
    const rampWidthM = 2.6;
    const rampTopH = 0.56;

    // Северный склон горки: подъём с z = 2.5 м (h = 0) до z = 5.3 м (h = 0.56 м)
    const upStartZ = 2.5;
    const upEndZ = 5.3;
    const upSpanZ = upEndZ - upStartZ;
    const upLen = Math.hypot(upSpanZ, rampTopH);
    const upAngle = Math.atan2(rampTopH, upSpanZ);

    const upRampMesh = new THREE.Mesh(
      new THREE.BoxGeometry(rampWidthM * s, 0.12 * s, upLen * s),
      matRampSurface
    );
    upRampMesh.position.set(
      rampCenterX * s,
      groundY + (rampTopH * 0.5 - 0.04) * s,
      ((upStartZ + upEndZ) * 0.5) * s
    );
    upRampMesh.rotation.x = -upAngle;
    upRampMesh.castShadow = true;
    upRampMesh.receiveShadow = true;
    root.add(upRampMesh);

    ctx.physics.addRamp({
      minXM: rampCenterX - rampWidthM * 0.5,
      maxXM: rampCenterX + rampWidthM * 0.5,
      minZM: upStartZ,
      maxZM: upEndZ,
      axis: 'z',
      hStartM: 0,
      hEndM: rampTopH,
    });

    // Плоская вершина эстакады: z = 5.3 м .. 6.7 м (высота 0.56 м)
    addBoxMeters(rampCenterX, 0, 6.0, rampWidthM, rampTopH, 1.4, matPodiumTop);
    addBoxMeters(rampCenterX - rampWidthM * 0.48, rampTopH, 6.0, 0.08, 0.04, 1.4, matWarmAccent, {
      collider: false,
      castShadow: false,
    });
    addBoxMeters(rampCenterX + rampWidthM * 0.48, rampTopH, 6.0, 0.08, 0.04, 1.4, matWarmAccent, {
      collider: false,
      castShadow: false,
    });

    // Южный склон горки: спуск с z = 6.7 м (h = 0.56 м) до z = 9.7 м (h = 0)
    const downStartZ = 6.7;
    const downEndZ = 9.7;
    const downSpanZ = downEndZ - downStartZ;
    const downLen = Math.hypot(downSpanZ, rampTopH);
    const downAngle = Math.atan2(rampTopH, downSpanZ);

    const downRampMesh = new THREE.Mesh(
      new THREE.BoxGeometry(rampWidthM * s, 0.12 * s, downLen * s),
      matRampSurface
    );
    downRampMesh.position.set(
      rampCenterX * s,
      groundY + (rampTopH * 0.5 - 0.04) * s,
      ((downStartZ + downEndZ) * 0.5) * s
    );
    downRampMesh.rotation.x = downAngle;
    downRampMesh.castShadow = true;
    downRampMesh.receiveShadow = true;
    root.add(downRampMesh);

    ctx.physics.addRamp({
      minXM: rampCenterX - rampWidthM * 0.5,
      maxXM: rampCenterX + rampWidthM * 0.5,
      minZM: downStartZ,
      maxZM: downEndZ,
      axis: 'z',
      hStartM: rampTopH,
      hEndM: 0,
    });

    // Боковая наклонная горка справа от эстакады (по оси X: x = 1.3 м .. 3.9 м, z = 5.3 .. 6.7 м)
    const sideStartX = 1.3;
    const sideEndX = 3.9;
    const sideSpanX = sideEndX - sideStartX;
    const sideLen = Math.hypot(sideSpanX, rampTopH);
    const sideAngle = Math.atan2(rampTopH, sideSpanX);
    const sideRampMesh = new THREE.Mesh(
      new THREE.BoxGeometry(sideLen * s, 0.12 * s, 1.4 * s),
      matRampSurface
    );
    sideRampMesh.position.set(
      ((sideStartX + sideEndX) * 0.5) * s,
      groundY + (rampTopH * 0.5 - 0.04) * s,
      6.0 * s
    );
    sideRampMesh.rotation.z = -sideAngle;
    sideRampMesh.castShadow = true;
    sideRampMesh.receiveShadow = true;
    root.add(sideRampMesh);

    ctx.physics.addRamp({
      minXM: sideStartX,
      maxXM: sideEndX,
      minZM: 5.3,
      maxZM: 6.7,
      axis: 'x',
      hStartM: rampTopH,
      hEndM: 0,
    });

    // Слаломные столбы и барьеры рядом с горкой
    const slalomColsM = [
      [-2.5, 4.2, 0.20, 1.6],
      [-2.5, 6.2, 0.20, 1.6],
      [-2.5, 8.2, 0.20, 1.6],
    ];
    for (const [cxM, czM, rM, hM] of slalomColsM) {
      const post = new THREE.Mesh(
        new THREE.CylinderGeometry(rM * s, rM * s, hM * s, 20),
        matWarmAccent
      );
      post.position.set(cxM * s, groundY + hM * 0.5 * s, czM * s);
      post.castShadow = true;
      post.receiveShadow = true;
      root.add(post);
      ctx.physics.addCylinder({ xM: cxM, zM: czM, radiusM: rM, heightM: hM });
    }

    // -------------------------------------------------------------------------
    // 4. ВОСТОЧНЫЙ СЕКТОР (+X): ДВА БАССЕЙНА
    //    4А. Водный бассейн с анимированной водой, плавучестью и водными мячами
    //    4Б. Сухой бассейн (Ball Pit) с 14 физическими шарами и мягкими кубами
    // -------------------------------------------------------------------------
    const buildPoolBasin = (cxM, czM, halfW, halfD, wallH, wallMat, floorMat) => {
      const wallThick = 0.24;
      // Дно чаши бассейна
      const floorTile = new THREE.Mesh(
        new THREE.BoxGeometry(halfW * 2 * s, 0.02 * s, halfD * 2 * s),
        floorMat
      );
      floorTile.position.set(cxM * s, groundY + 0.01 * s, czM * s);
      floorTile.receiveShadow = true;
      root.add(floorTile);

      // 4 невысоких перешагиваемых бортика (высота 0.18..0.20 м — персонаж свободно переступает в чашу!)
      addBoxMeters(cxM, 0, czM - halfD, halfW * 2 + wallThick, wallH, wallThick, wallMat);
      addBoxMeters(cxM, 0, czM + halfD, halfW * 2 + wallThick, wallH, wallThick, wallMat);
      addBoxMeters(cxM - halfW, 0, czM, wallThick, wallH, halfD * 2 - wallThick, wallMat);
      addBoxMeters(cxM + halfW, 0, czM, wallThick, wallH, halfD * 2 - wallThick, wallMat);
    };

    // 4А. Водный бассейн (центр x = +5.6 м, z = -2.8 м)
    const waterPoolX = 5.6;
    const waterPoolZ = -2.8;
    const waterHalf = 1.75;
    buildPoolBasin(waterPoolX, waterPoolZ, waterHalf, waterHalf, 0.18, matPoolWall, matWaterTile);

    const waterGeo = new THREE.PlaneGeometry((waterHalf * 2 - 0.22) * s, (waterHalf * 2 - 0.22) * s, 20, 20);
    waterGeo.rotateX(-Math.PI * 0.5);
    const waterBaseY = new Float32Array(waterGeo.attributes.position.count);
    for (let i = 0; i < waterBaseY.length; i++) {
      waterBaseY[i] = waterGeo.attributes.position.getY(i);
    }
    const matWaterSurface = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 0.28,
      roughness: 0.12,
      metalness: 0.15,
      transparent: true,
      opacity: 0.68,
    });
    const waterMesh = new THREE.Mesh(waterGeo, matWaterSurface);
    waterMesh.position.set(waterPoolX * s, groundY + 0.145 * s, waterPoolZ * s);
    waterMesh.receiveShadow = true;
    root.add(waterMesh);
    gymRuntime.waterMesh = waterMesh;
    gymRuntime.waterBaseY = waterBaseY;
    gymRuntime.waterTime = 0;

    ctx.physics.addPool({
      xM: waterPoolX,
      zM: waterPoolZ,
      halfXM: waterHalf,
      halfZM: waterHalf,
      waterLevelM: 0.30,
      type: 'water',
    });

    // 4Б. Сухой бассейн с физическими шарами (Ball Pit, центр x = +5.6 м, z = +2.8 м)
    const ballPitX = 5.6;
    const ballPitZ = 2.8;
    const ballPitHalf = 1.75;
    buildPoolBasin(ballPitX, ballPitZ, ballPitHalf, ballPitHalf, 0.20, matBallPitPad, matTrackRing);

    ctx.physics.addPool({
      xM: ballPitX,
      zM: ballPitZ,
      halfXM: ballPitHalf,
      halfZM: ballPitHalf,
      waterLevelM: 0.22,
      type: 'ball-pit',
    });

    // -------------------------------------------------------------------------
    // 5. ЗАПАДНЫЙ СЕКТОР (-X): ЗОНА ИНТЕРАКТИВНЫХ ПРОПСОВ
    //    Стойка подвесной боксёрской груши, постамент для пирамиды ящиков и фитболов
    // -------------------------------------------------------------------------
    // П-образная стальная рама для подвесной боксёрской груши (x = -4.6 м, z = -2.2 м)
    const bagX = -4.6;
    const bagZ = -2.2;
    const postLeftX = bagX;
    const postLeftZ = bagZ - 1.1;
    const framePost = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11 * s, 0.13 * s, 2.55 * s, 18),
      matSteel
    );
    framePost.position.set(postLeftX * s, groundY + 1.275 * s, postLeftZ * s);
    framePost.castShadow = true;
    framePost.receiveShadow = true;
    root.add(framePost);
    ctx.physics.addCylinder({ xM: postLeftX, zM: postLeftZ, radiusM: 0.13, heightM: 2.55 });

    // Консольная перекладина к точке подвеса груши (anchor = [-4.6, 2.45, -2.2])
    addBoxMeters(bagX, 2.42, bagZ - 0.52, 0.18, 0.14, 1.25, matSteel, { collider: false });

    // Напольная разметка зоны пирамиды ящиков (x = -4.8 м, z = +2.2 м)
    addBoxMeters(-4.8, 0, 2.2, 2.4, 0.02, 2.4, matTrackRing, { collider: false, castShadow: false });

    ctx.add(root);

    // Освещение секторов круговой арены
    const lights = [
      { color: 0x38bdf8, intensity: 1.1, dist: 9.2, pos: [waterPoolX * s, groundY + 2, waterPoolZ * s] },
      { color: 0xa855f7, intensity: 0.95, dist: 9.2, pos: [ballPitX * s, groundY + 2, ballPitZ * s] },
      { color: 0xf59e0b, intensity: 0.95, dist: 9.2, pos: [bagX * s, groundY + 2.4, 0] },
      { color: 0x60a5fa, intensity: 0.90, dist: 10, pos: [0, groundY + 2.6, -5.2 * s] },
    ];
    for (const l of lights) {
      const pt = new THREE.PointLight(l.color, l.intensity, l.dist);
      pt.position.set(l.pos[0], l.pos[1], l.pos[2]);
      ctx.add(pt);
    }

    // Спавним интерактивные физические пропсы карты (шары в бассейнах, грушу, пирамиду ящиков, фитболы)
    gymRuntime.propsSpawned = false;
    if (settings.props) spawnArenaProps(gymRuntime, ctx);

    ctx.toast?.(
      'Зал: физические предметы и груша. Shift + левая кнопка мыши — взять и перетащить предмет'
    );
}

export function update(dt, ctx) {
  const gymRuntime=runtimeFor(ctx), settings=gymRuntime.settings;

  // Анимация волн в водном бассейне
  if (settings.waves && gymRuntime.waterMesh && gymRuntime.waterBaseY) {
    gymRuntime.waterTime = (gymRuntime.waterTime || 0) + dt * 2.6;
    const posAttr = gymRuntime.waterMesh.geometry.attributes.position;
    const s = 1;
    const amp = 0.014 * s;
    for (let i = 0; i < posAttr.count; i++) {
      const vx = posAttr.getX(i) / s;
      const vz = posAttr.getZ(i) / s;
      const wave =
        Math.sin(vx * 3.2 + gymRuntime.waterTime) * 0.6 +
        Math.cos(vz * 2.8 - gymRuntime.waterTime * 1.15) * 0.4;
      posAttr.setY(i, gymRuntime.waterBaseY[i] + wave * amp);
    }
    posAttr.needsUpdate = true;
  }
}

export function dispose(ctx) {
  if(ctx)runtimes.delete(ctx);
}

export default {
  id,
  label,
  description,
  shortcut,
  spawnPoints,
  npcSpawns,
  mount,
  update,
  dispose,
};

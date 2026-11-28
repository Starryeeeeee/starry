/* ============================================================
   星野 · 首页 3D 背景（Three.js 单文件渲染器）
   ------------------------------------------------------------
   语言（DESIGN.md「3D 层」裁定）：
   - 米灰纸面上的黏土星球 + 柔光星尘：哑光、低饱和、站内色板取色
   - 慢：自转 / 呼吸 / 视差全部 ease 长尾，永不突变
   - 可关闭：tab 隐藏即暂停；减少动态时 index.astro 根本不会加载本模块
   - 相机随滚动漂移：板块经过时星球在两侧留白间穿行

   门槛由 index.astro 把守（WebGL 检测 / 减少动态 / 加载时机），
   本模块假定自己被允许渲染。
   ============================================================ */

import * as THREE from '../vendor/three.module.min.js';
import { GLTFLoader } from '../vendor/GLTFLoader.js';

/* ---------- 站内色板（与 tokens.css 同源，这里必须是字面量：模块拿不到 CSS 变量） ---------- */
const C = {
  bg: 0xfdfdf6,
  cream: 0xfffdf6,
  ink: 0x37322a,
  leaf: 0x5a8f5a,
  leafInk: 0x3f6b3f,
  leafLight: 0x8fb98f,
  leafSoft: 0xd2e2cd,
  clay: 0x8b7355,
  clayInk: 0x6f5a42,
  honey: 0xf5d76e,
  honeySoft: 0xf9e9b0,
  blossom: 0xb44a6b,
};

/* ---------- 确定性噪声（ Clay 凹凸与陆地色块都用它，刷新不变化） ---------- */
const hash = (x, y, z) => {
  const s = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453;
  return s - Math.floor(s);
};
const lowNoise = (x, y, z) =>
  (hash(x * 0.42, y * 0.42, z * 0.42) + hash(x * 0.9 + 7.3, y * 0.9 + 1.1, z * 0.9 + 3.7)) / 2;

/** 星尘的柔光圆点贴图（画布生成，避免外链图片） */
function makeDotTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 30);
  g.addColorStop(0, 'rgba(255,250,235,1)');
  g.addColorStop(0.4, 'rgba(255,250,235,0.55)');
  g.addColorStop(1, 'rgba(255,250,235,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 黏土星球：Icosahedron 顶点抖动 + 逐面配色（奶油底 / 草绿陆地 / 少量陶土） */
function buildPlanet() {
  const geo = new THREE.IcosahedronGeometry(1.05, 4).toNonIndexed();
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const cream = new THREE.Color(C.cream);
  const leaf = new THREE.Color(C.leaf);
  const leafLight = new THREE.Color(C.leafLight);
  const clay = new THREE.Color(C.clay);

  for (let i = 0; i < pos.count; i += 3) {
    // 逐面处理：面的质心决定高度与颜色（flatShading 下就是干净的黏土切面）
    let cx = 0, cy = 0, cz = 0;
    for (let k = 0; k < 3; k++) {
      const vi = i + k;
      cx += pos.getX(vi) / 3; cy += pos.getY(vi) / 3; cz += pos.getZ(vi) / 3;
    }
    const len = Math.hypot(cx, cy, cz) || 1;
    const bump = (hash(cx * 6.1, cy * 6.1, cz * 6.1) - 0.5) * 0.09;
    const scale = 1 + bump / len;
    const n = lowNoise(cx, cy, cz);
    let col = cream;
    if (n > 0.66) col = leaf;
    else if (n > 0.56) col = leafLight;
    else if (n < 0.14) col = clay;
    for (let k = 0; k < 3; k++) {
      const vi = i + k;
      pos.setXYZ(vi, pos.getX(vi) * scale, pos.getY(vi) * scale, pos.getZ(vi) * scale);
      colors[vi * 3] = col.r; colors[vi * 3 + 1] = col.g; colors[vi * 3 + 2] = col.b;
    }
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({
    flatShading: true, vertexColors: true, roughness: 0.92, metalness: 0,
  });
  return new THREE.Mesh(geo, mat);
}

export function mountHomeScene(canvas, opts = {}) {
  const mobile = !!opts.mobile;
  const reduceCaps = { dpr: mobile ? 1.5 : 1.75, fps: mobile ? 30 : 60 };

  const renderer = new THREE.WebGLRenderer({
    canvas, alpha: true, antialias: true, powerPreference: 'low-power',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, reduceCaps.dpr));
  renderer.setSize(window.innerWidth, window.innerHeight);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, window.innerWidth / window.innerHeight, 0.1, 60);
  camera.position.set(0, 0.08, 7);

  // 光：暖环境 + 左上柔主光 + 微弱补光——纸上打光，不照出硬阴影
  scene.add(new THREE.HemisphereLight(0xfff9ea, 0xe6dcc4, 1.05));
  const key = new THREE.DirectionalLight(0xffffff, 1.5);
  key.position.set(4, 6, 6);
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xf5ecd8, 0.5);
  fill.position.set(-5, -2, 4);
  scene.add(fill);

  /* ---- 星球 ---- */
  const planet = new THREE.Group();
  const bodyMesh = buildPlanet();
  planet.add(bodyMesh);

  const ringA = new THREE.Mesh(
    new THREE.RingGeometry(1.5, 1.86, 72),
    new THREE.MeshBasicMaterial({ color: C.honey, transparent: true, opacity: 0.5, side: THREE.DoubleSide }),
  );
  const ringB = new THREE.Mesh(
    new THREE.RingGeometry(1.92, 2.14, 72),
    new THREE.MeshBasicMaterial({ color: C.leafSoft, transparent: true, opacity: 0.35, side: THREE.DoubleSide }),
  );
  ringA.rotation.x = -1.22; ringA.rotation.y = 0.18;
  ringB.rotation.x = -1.22; ringB.rotation.y = 0.18;
  planet.add(ringA, ringB);

  const moon = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.14, 1),
    new THREE.MeshStandardMaterial({ color: C.clay, flatShading: true, roughness: 1 }),
  );
  planet.add(moon);
  scene.add(planet);

  /* ---- Blender 精雕版：GLB 就绪后替换程序化星球（失败则保留程序化兜底） ---- */
  let moonRef = moon;
  new GLTFLoader().load('../models/planet.glb', (gltf) => {
    planet.remove(bodyMesh, ringA, ringB, moon);
    const baked = gltf.scene.getObjectByName('Moon');
    if (baked) moonRef = baked;
    gltf.scene.traverse((o) => {
      o.frustumCulled = false;
      if (o.material) o.material.transparent = true;
    });
    planet.add(gltf.scene);
  }, undefined, () => { /* GLB 不可用：程序化星球继续顶班 */ });

  /* ---- 星尘：两层视差（远层慢、近层快），柔光圆点不是方块 ---- */
  const dotTex = makeDotTexture();
  function makeStars(count, spread, size, opacity) {
    const g = new THREE.BufferGeometry();
    const arr = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const palette = [new THREE.Color(0xfff6dd), new THREE.Color(C.honey), new THREE.Color(C.leafLight)];
    for (let i = 0; i < count; i++) {
      arr[i * 3] = (hash(i * 3.1, 1.7, 9.2) - 0.5) * spread.w;
      arr[i * 3 + 1] = (hash(i * 5.7, 8.3, 2.1) - 0.5) * spread.h;
      arr[i * 3 + 2] = -2 - hash(i, i * 1.3, 4.4) * spread.d;
      const c = palette[Math.floor(hash(i * 9.7, 3.3, 6.1) * palette.length) % palette.length];
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    }
    g.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const m = new THREE.PointsMaterial({
      map: dotTex, transparent: true, opacity, depthWrite: false,
      vertexColors: true, size, sizeAttenuation: true,
    });
    return new THREE.Points(g, m);
  }
  const starsFar = makeStars(mobile ? 60 : 110, { w: 16, h: 9, d: 8 }, mobile ? 0.22 : 0.26, 0.55);
  const starsNear = makeStars(mobile ? 30 : 50, { w: 13, h: 7.5, d: 5 }, mobile ? 0.34 : 0.42, 0.7);
  scene.add(starsFar, starsNear);

  /* ---- 编排 ---- */
  let scrollP = 0;        // 平滑后的滚动进度 0..1
  let scrollTarget = 0;
  let mx = 0, my = 0;     // 鼠标视差（-1..1）
  let mxT = 0, myT = 0;
  let running = true;
  const clock = new THREE.Clock();
  let acc = 0;

  const readScroll = () => {
    const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    scrollTarget = Math.min(1, Math.max(0, window.scrollY / max));
  };
  readScroll();
  window.addEventListener('scroll', readScroll, { passive: true });

  const onPointer = (e) => {
    mxT = (e.clientX / window.innerWidth) * 2 - 1;
    myT = (e.clientY / window.innerHeight) * 2 - 1;
  };
  if (!mobile) window.addEventListener('pointermove', onPointer, { passive: true });

  const onResize = () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  };
  window.addEventListener('resize', onResize);

  document.addEventListener('visibilitychange', () => {
    running = !document.hidden;
    if (running) { clock.getDelta(); tick(); }
  });

  /* 视口世界尺寸（星球停驻位随窗口宽度变化，永远待在留白里） */
  const viewSize = (z = 0) => {
    const dist = camera.position.z - z;
    const h = 2 * Math.tan((camera.fov * Math.PI) / 360) * dist;
    return { h, w: h * camera.aspect };
  };

  function choreograph(t) {
    const p = scrollP;
    const { w, h } = viewSize(0);
    const halfW = w / 2;
    const isNarrow = window.innerWidth <= 760;

    // 星球走位：hero 右侧 → 标语左侧 → 板块期退居右缘并后退 → 收尾淡出
    let px, py, pz, s, fade;
    if (isNarrow) {
      px = w * 0.16; py = h * 0.26; pz = -0.6; s = 0.7;
      fade = p < 0.32 ? 1 : Math.max(0, 1 - (p - 0.32) / 0.18);
    } else {
      const left = -halfW * 0.62, right = halfW * 0.62;
      if (p < 0.16) { const k = p / 0.16; px = right; py = h * 0.16; pz = -0.4; s = 0.78; }
      else if (p < 0.34) { const k = (p - 0.16) / 0.18; px = right + (left - right) * k; py = h * (0.16 - 0.12 * k); pz = -0.4 - 1.0 * k; s = 0.78 - 0.16 * k; }
      else { px = left + (right - left) * 0.5 * (0.5 + 0.5 * Math.sin((p - 0.34) * 5.2)); py = h * 0.08 * Math.sin((p - 0.34) * 3.1); pz = -1.4 - (p - 0.34) * 2.4; s = 0.62; }
      fade = p > 0.9 ? Math.max(0.25, 1 - (p - 0.9) / 0.1) : 1;
    }
    planet.position.set(
      planet.position.x + (px - planet.position.x) * 0.045,
      planet.position.y + (py - planet.position.y) * 0.045,
      pz,
    );
    const targetScale = s * (mobile ? 0.85 : 1);
    planet.scale.setScalar(planet.scale.x + (targetScale - planet.scale.x) * 0.04);
    planet.traverse((o) => {
      if (o.material) { o.material.transparent = true; o.material.opacity = fade; }
    });
    planet.visible = fade > 0.02;

    // 相机随鼠标轻视差 + 滚动轻微下沉
    camera.position.x += (mx * 0.18 - camera.position.x) * 0.04;
    camera.position.y += (0.08 + my * -0.12 - camera.position.y) * 0.04;

    // 星尘视差：滚动时远层慢、近层快；鼠标反向轻移
    starsFar.position.y = scrollP * 1.1 + my * -0.15;
    starsFar.position.x = mx * -0.2;
    starsNear.position.y = scrollP * 2.1 + my * -0.3;
    starsNear.position.x = mx * -0.35;

    // 自转 / 呼吸 / 卫星
    bodyMesh.rotation.y += 0.0016;
    moonRef.position.set(
      Math.cos(t * 0.35) * 1.7, Math.sin(t * 0.35) * 0.34, Math.sin(t * 0.35) * 1.2,
    );
    moonRef.rotation.y += 0.004;
    starsFar.material.opacity = 0.5 + Math.sin(t * 0.8) * 0.06;
    starsNear.material.opacity = 0.66 + Math.sin(t * 1.1 + 2) * 0.08;
  }

  function tick() {
    if (!running) return;
    requestAnimationFrame(tick);
    const dt = Math.min(0.05, clock.getDelta());
    acc += dt;
    if (mobile && acc < 1 / 32) return; // 移动端 ~30fps 降档
    acc = 0;
    scrollP += (scrollTarget - scrollP) * 0.06;
    mx += (mxT - mx) * 0.05;
    my += (myT - my) * 0.05;
    choreograph(clock.elapsedTime);
    renderer.render(scene, camera);
  }

  onResize();
  tick();

  return {
    /** 强制渲染一帧（供验证与特殊场景使用） */
    render() {
      renderer.render(scene, camera);
    },
    destroy() {
      window.removeEventListener('scroll', readScroll);
      window.removeEventListener('resize', onResize);
      if (!mobile) window.removeEventListener('pointermove', onPointer);
      renderer.dispose();
    },
  };
}

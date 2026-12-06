import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { HorrorShader } from './horror-shader.js?v=5';

// ───────────────────────── Utilidades ─────────────────────────
const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
// map(): convierte un valor de un rango a otro (la misma función de la clase)
function map(valor, inMin, inMax, outMin, outMax) {
  const t = (valor - inMin) / (inMax - inMin);
  return outMin + t * (outMax - outMin);
}
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const damp = (a, b, lambda, dt) => a + (b - a) * (1 - Math.exp(-lambda * dt));
const rand = (a, b) => a + Math.random() * (b - a);

function mulberry32(seed) {
  return function () {
    seed |= 0; seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

// ───────────────────────── Renderer y escena ─────────────────────────
const canvas = document.getElementById('scene');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
} catch (err) {
  document.getElementById('fallback').style.display = 'flex';
  throw err;
}
// Resolución: máximo 1.5 (en retina, 2 = 4× píxeles). Se ajusta sola si va lento (ver adaptQuality).
const MAX_DPR = Math.min(window.devicePixelRatio, 1.5);
let dpr = MAX_DPR;
renderer.setPixelRatio(dpr);
renderer.setSize(window.innerWidth, window.innerHeight, false);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.setClearColor(0x000000, 0); // fondo transparente: el color de fondo lo pone el CSS

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0x0a0a0d, 15, 29);

const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.45;

const CAM_Z = 16;
const camera = new THREE.PerspectiveCamera(35, window.innerWidth / window.innerHeight, 0.1, 100);
camera.position.set(0, 0, CAM_Z);

// Luz principal (genera el brillo húmedo en los ojos), contraluz para recortar párpados, relleno suave
const keyLight = new THREE.DirectionalLight(0xffffff, 2.4);
keyLight.position.set(-5, 6, 10);
scene.add(keyLight);

const rimLight = new THREE.DirectionalLight(0x9a9ad0, 1.8);
rimLight.position.set(2, 5, -8);
scene.add(rimLight);

scene.add(new THREE.HemisphereLight(0xffffff, 0x0a0a0d, 0.35));

// ───────────────────────── Texturas procedurales ─────────────────────────
const IRIS_ANGLE = 0.55;          // tamaño angular del iris (radianes)
const TEX_PX_PER_RAD = 1024 / TAU; // resolución de la textura equirectangular

function makeScleraTexture() {
  const W = 1024, H = 512;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  const rnd = mulberry32(7);

  // Base: blanco al frente, un poco más cálido hacia atrás
  g.fillStyle = '#e9e2e0';
  g.fillRect(0, 0, W, H);
  const cx = W * 0.25, cy = H * 0.5; // centro frontal del ojo en coordenadas UV
  let grd = g.createRadialGradient(cx, cy, 0, cx, cy, W * 0.3);
  grd.addColorStop(0, '#ffffff');
  grd.addColorStop(0.55, '#fcfafa');
  grd.addColorStop(1, 'rgba(233,226,224,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, W, H);

  // Venitas: nacen en la periferia y se adelgazan hacia el iris
  g.lineCap = 'round';
  for (let i = 0; i < 80; i++) {
    const ang = rnd() * TAU;
    const startR = 135 + rnd() * 150;
    let x = cx + Math.cos(ang) * startR;
    let y = cy + Math.sin(ang) * startR * 0.9;
    let dir = ang + Math.PI + (rnd() - 0.5) * 0.9;
    const len = 25 + rnd() * 85;
    const w = 1.4 + rnd() * 1.6;
    g.strokeStyle = `rgba(${(170 + rnd() * 40) | 0},${(28 + rnd() * 30) | 0},${(38 + rnd() * 20) | 0},${0.14 + rnd() * 0.22})`;
    for (let s = 0; s < len; s += 3) {
      const nx = x + Math.cos(dir) * 3;
      const ny = y + Math.sin(dir) * 3;
      g.lineWidth = w * (1 - s / len) + 0.3;
      g.beginPath(); g.moveTo(x, y); g.lineTo(nx, ny); g.stroke();
      x = nx; y = ny;
      dir += (rnd() - 0.5) * 0.55;
    }
  }

  // Sombra suave alrededor del iris (anillo limbal)
  const ir = IRIS_ANGLE * TEX_PX_PER_RAD;
  grd = g.createRadialGradient(cx, cy, ir * 0.85, cx, cy, ir * 1.32);
  grd.addColorStop(0, 'rgba(18,16,22,0.9)');
  grd.addColorStop(0.3, 'rgba(40,30,38,0.35)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd;
  g.beginPath(); g.arc(cx, cy, ir * 1.32, 0, TAU); g.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return tex;
}

// Iris en coordenadas polares: eje X = ángulo, eje Y = radio (arriba = centro)
const PUPIL = 0.34;
function makeIrisTexture() {
  const W = 512, H = 256;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  const img = g.createImageData(W, H);
  const d = img.data;
  const rnd = mulberry32(42);

  // Fibras radiales periódicas (sin costura)
  const waves = [5, 9, 14, 23, 31, 47, 61, 83, 109, 151, 197].map(k => ({
    k, p: rnd() * TAU, a: (0.6 + rnd() * 0.8) / Math.sqrt(k)
  }));
  const fib = new Float32Array(W);
  let mx = 0;
  for (let x = 0; x < W; x++) {
    let s = 0;
    for (const w of waves) s += w.a * Math.sin(TAU * w.k * x / W + w.p);
    fib[x] = s; mx = Math.max(mx, Math.abs(s));
  }
  for (let x = 0; x < W; x++) fib[x] /= mx;

  for (let y = 0; y < H; y++) {
    const r = y / (H - 1);
    const twist = Math.round(r * 18);
    for (let x = 0; x < W; x++) {
      const f = fib[(x + twist) % W];
      let l = 30 + 15 * f;
      const coll = Math.exp(-((r - (PUPIL + 0.13)) ** 2) / 0.0025); // collarete
      l += 24 * coll * (0.6 + 0.4 * f);
      l *= 1 - 0.6 * smooth(0.72, 1.0, r);
      const t = smooth(PUPIL - 0.012, PUPIL + 0.018, r);
      l = 4 * (1 - t) + l * t;
      const i = (y * W + x) * 4;
      d[i] = l * 0.9; d[i + 1] = l * 0.95; d[i + 2] = l * 1.12; d[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return tex;
}

// ───────────────────────── Geometría y materiales compartidos ─────────────────────────
// Menos segmentos: los ojos se ven pequeños, no se nota la diferencia y son ~4× menos triángulos
const scleraGeo = new THREE.SphereGeometry(1, 32, 22);

const irisGeo = new THREE.SphereGeometry(1.004, 40, 8, 0, TAU, 0, IRIS_ANGLE);
irisGeo.rotateX(Math.PI / 2); // el polo apunta hacia +Z (al frente)

const LID_R = 1.075, LIP = 0.085;
function makeLidGeo(upper) {
  const shell = new THREE.SphereGeometry(LID_R, 32, 10, 0, TAU, upper ? 0 : Math.PI / 2, Math.PI / 2);
  const lip = new THREE.TorusGeometry(LID_R, LIP, 8, 32, Math.PI);
  lip.rotateX(Math.PI / 2); // medio anillo al frente: el borde grueso del párpado
  return mergeGeometries([shell, lip]);
}
const upperLidGeo = makeLidGeo(true);
const lowerLidGeo = makeLidGeo(false);

const WHITE = new THREE.Color(0xffffff);
const FRENZY_TINT = new THREE.Color(0xffc2c2);

// Standard en vez de Physical+clearcoat: mucho más barato por píxel, rugosidad baja para que siga brillando
const scleraMat = new THREE.MeshStandardMaterial({
  map: makeScleraTexture(),
  roughness: 0.16
});

const irisTexBase = makeIrisTexture();
const irisMatBase = new THREE.MeshPhysicalMaterial({
  roughness: 0.5,
  clearcoat: 1,
  clearcoatRoughness: 0.03
});

const lidMat = new THREE.MeshStandardMaterial({
  color: 0x181822,
  roughness: 0.6,
  metalness: 0,
  side: THREE.DoubleSide
});

// Formas: apertura del párpado superior / inferior (radianes)
const SHAPES = [
  { up: 0.62, down: 0.42 }, // almendrado
  { up: 0.80, down: 0.62 }, // redondeado
  { up: 0.50, down: 0.58 }, // inquietante
  { up: 0.38, down: 0.30 }  // entrecerrado
];

// ───────────────────────── Ojo ─────────────────────────

class Eye {
  constructor(index) {
    this.shape = SHAPES[index % SHAPES.length];

    this.group = new THREE.Group();
    this.ball = new THREE.Group();
    this.ball.rotation.order = 'YXZ';

    const sclera = new THREE.Mesh(scleraGeo, scleraMat);

    this.irisTex = irisTexBase.clone();
    this.irisTex.needsUpdate = true;
    const irisMat = irisMatBase.clone();
    irisMat.map = this.irisTex;
    const iris = new THREE.Mesh(irisGeo, irisMat);

    this.ball.add(sclera, iris);

    this.upperLid = new THREE.Mesh(upperLidGeo, lidMat);
    this.lowerLid = new THREE.Mesh(lowerLidGeo, lidMat);
    this.upperLid.rotation.x = 0;
    this.lowerLid.rotation.x = 0;

    this.group.add(this.ball, this.upperLid, this.lowerLid);

    // Posición en pantalla (se calcula una vez por frame)
    this.sx = 0;
    this.sy = 0;

    // Estado animado
    this.scale = 0.8;
    this.yaw = 0;
    this.pitch = 0;
    this.headYaw = 0;
    this.headPitch = 0;
    this.offX = 0;
    this.offY = 0;
    this.dilation = 0.82;
    this.squint = 0;
    this.blinkStart = -10;
    this.nextBlink = rand(1.8, 5.8);
    this.saccade = new THREE.Vector3();
    this.nextSaccade = rand(0.3, 2);
    this.frenzyTarget = new THREE.Vector3();
    this.frenzyScale = 1;
    this.introDelay = 0;
  }
}

// ───────────────────────── Distribución ─────────────────────────
const eyes = [];
const TOTAL = window.innerWidth < 700 ? 55 : 100;

function halfHeightAt(z) {
  return (CAM_Z - z) * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
}

function buildEyes() {
  const aspect = window.innerWidth / window.innerHeight;
  const rows = Math.max(1, Math.round(Math.sqrt(TOTAL / aspect)));
  const cols = Math.max(1, Math.round(TOTAL / rows));

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const eye = new Eye(eyes.length);
      // Posición normalizada con dispersión amplia (igual que el original)
      eye.nx = ((c + 0.5 + (Math.random() - 0.5) * 0.85) / cols) * 2 - 1;
      eye.ny = ((r + 0.5 + (Math.random() - 0.5) * 0.85) / rows) * 2 - 1;
      eye.z = rand(-4.5, 2);
      eye.sizeRand = 0.45 + Math.random() * 0.95;

      eye.group.rotation.set(rand(-0.15, 0.15), rand(-0.25, 0.25), THREE.MathUtils.degToRad(rand(-35, 35)));
      eye.baseRot = eye.group.rotation.clone();
      eye.introDelay = 0.25 + Math.hypot(eye.nx, eye.ny) * 0.8 + Math.random() * 0.35;

      scene.add(eye.group);
      eyes.push(eye);
    }
  }
  layoutEyes();
}

function layoutEyes() {
  const aspect = window.innerWidth / window.innerHeight;
  const rows = Math.max(1, Math.round(Math.sqrt(TOTAL / aspect)));
  const cols = Math.max(1, Math.round(TOTAL / rows));
  const halfW0 = halfHeightAt(0) * aspect;
  const cell = Math.min((2 * halfW0) / cols, (2 * halfHeightAt(0)) / rows);

  for (const eye of eyes) {
    const hh = halfHeightAt(eye.z) * 1.06;
    eye.basePos = new THREE.Vector3(eye.nx * hh * aspect, eye.ny * hh, eye.z);
    eye.group.position.copy(eye.basePos);
    eye.base = cell * 0.36 * eye.sizeRand;
  }
}

buildEyes();

// ───────────────────────── Interacción ─────────────────────────
const pointerTarget = new THREE.Vector2(0, 0);
const pointer = new THREE.Vector2(0, 0);
let pointerActive = false;
let isMouse = false;
let lastMove = -100;
let frenzyT = 0;
let frenzyAmt = 0;
let clock = 0;

const hint = document.getElementById('hint');
let hintTimer = null;
function hideHintSoon(delay) {
  if (hintTimer) return;
  hintTimer = setTimeout(() => hint.classList.add('hide'), delay);
}

function setPointer(e) {
  pointerTarget.set(
    (e.clientX / window.innerWidth) * 2 - 1,
    -(e.clientY / window.innerHeight) * 2 + 1
  );
  pointerActive = true;
  isMouse = e.pointerType === 'mouse';
  lastMove = clock;
}

window.addEventListener('pointermove', (e) => { setPointer(e); hideHintSoon(2500); });
window.addEventListener('pointerdown', setPointer);
document.documentElement.addEventListener('pointerleave', () => { pointerActive = false; });

// ───────────────────────── Personalidades ─────────────────────────
// El mismo personaje, otros números. Tímido = rangos negativos: aparta la mirada y se hace chiquito.
const PERSONALITIES = [
  {
    name: 'CURIOSO', phrase: 'te estamos viendo',
    gaze: 1,          // pupilas: hacia el cursor
    head: 0.35,       // el ojo completo gira hacia el cursor
    lean: 0.18,       // se acerca un poco al cursor
    nearScale: 1.35, farScale: 0.72,  // crece cuando el cursor está cerca
    nearSquint: 0
  },
  {
    name: 'TÍMIDO', phrase: 'no me miren así',
    gaze: -1,         // rango negativo: las pupilas se van al lado contrario
    head: -0.45,      // el ojo completo se voltea
    lean: -0.3,       // se aleja del cursor
    nearScale: 0.6, farScale: 1.0,    // se encoge cuando el cursor se acerca
    nearSquint: 0.55  // entrecierra los párpados de cerca
  }
];
let personalityIndex = 0;
let P = PERSONALITIES[0];

const personaBtn = document.getElementById('persona');
const phraseEl = document.getElementById('phrase');
function togglePersonality() {
  personalityIndex = (personalityIndex + 1) % PERSONALITIES.length;
  P = PERSONALITIES[personalityIndex];
  personaBtn.textContent = `personalidad: ${P.name} · P`;
  phraseEl.textContent = P.phrase;
  for (const eye of eyes) eye.blinkStart = clock + Math.random() * 0.2; // parpadean al cambiar
}
personaBtn.addEventListener('click', (e) => { e.stopPropagation(); togglePersonality(); });
window.addEventListener('keydown', (e) => {
  if (e.key === 'p' || e.key === 'P') togglePersonality();
});

window.addEventListener('click', () => {
  frenzyT = 1.5;
  document.body.classList.add('frenzy');
  setTimeout(() => document.body.classList.remove('frenzy'), 1500);
  hideHintSoon(0);
  for (const eye of eyes) eye.blinkStart = clock + Math.random() * 0.15;
});

// ───────────────────────── Postproceso (filtro de terror) ─────────────────────────
// Escena → tono/color (OutputPass) → filtro VHS/película (horror-shader.js) → pantalla
const composerTarget = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
const composer = new EffectComposer(renderer, composerTarget);
composer.addPass(new RenderPass(scene, camera));
composer.addPass(new OutputPass());
const horrorPass = new ShaderPass(HorrorShader);
horrorPass.uniforms.uRes.value = new THREE.Vector2(window.innerWidth, window.innerHeight);
composer.addPass(horrorPass);
composer.setPixelRatio(dpr);
composer.setSize(window.innerWidth, window.innerHeight);

let glitch = 0;

window.addEventListener('resize', () => {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  composer.setSize(w, h);
  horrorPass.uniforms.uRes.value.set(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  layoutEyes();
});

// ───────────────────────── Bucle de animación ─────────────────────────
const proj = new THREE.Vector3();

// Tabla de map() de la mirada:
//   distancia en pantalla del cursor al ojo  -GAZE_REACH … GAZE_REACH  →  yaw   -MAX_YAW … MAX_YAW
//                                                                     →  pitch -MAX_PITCH … MAX_PITCH
const GAZE_REACH = 1.2;   // a esta distancia (en unidades normalizadas) el ojo ya mira de lado del todo
const MAX_YAW = 0.8;      // ≈ 46°: más y el iris se esconde detrás del párpado
const MAX_PITCH = 0.5;    // ≈ 29°: vertical más corto, como un ojo real

// Parallax por profundidad: dos map()
//   z del ojo  -4.5 (lejos) … 2 (cerca)  →  rango  PAR_FAR … PAR_NEAR
//   mouse      -1 … 1                     →  -rango … rango  (al revés: se siente como mover la cabeza)
const Z_FAR = -4.5, Z_NEAR = 2;
const PAR_FAR = 0.12, PAR_NEAR = 0.85;

// Follow-through: cada parte llega a su tiempo (número más alto = llega antes).
// damp() es la interpolación de clase (actual += (destino - actual) * cof) pero igual a cualquier fps.
const PUPIL_COF = 14;  // 1º las pupilas
const HEAD_COF = 5;    // 2º el ojo completo (la "cabeza")
const BODY_COF = 2.2;  // 3º la posición (el "cuerpo": se acerca o se aleja)
const BLINK_DUR = 0.18;

function blinkValue(eye) {
  const t = (clock - eye.blinkStart) / BLINK_DUR;
  if (t < 0 || t > 1) return 0;
  // cierre rápido, apertura más lenta
  return t < 0.38 ? smooth(0, 0.38, t) : 1 - smooth(0.38, 1, t);
}

let last = performance.now();

function frame(now) {
  const dt = clamp((now - last) / 1000, 0, 0.05); // nunca negativo (rompe la animación)
  last = now;
  clock += dt;

  const frenzy = frenzyT > 0;
  if (frenzy) frenzyT -= dt;
  frenzyAmt = damp(frenzyAmt, frenzy ? 1 : 0, frenzy ? 14 : 3, dt);
  scleraMat.color.lerpColors(WHITE, FRENZY_TINT, frenzyAmt);

  // Sin cursor (o celular sin tocar): la mirada deambula sola
  const idle = !pointerActive || clock - lastMove > 5;
  if (idle) {
    pointerTarget.set(Math.sin(clock * 0.37) * 0.6, Math.sin(clock * 0.53 + 1.3) * 0.45);
  }
  pointer.x = damp(pointer.x, pointerTarget.x, idle ? 2 : 16, dt);
  pointer.y = damp(pointer.y, pointerTarget.y, idle ? 2 : 16, dt);

  // Temblor de cámara en frenesí (la cámara ya no hace el parallax: lo hace cada ojo)
  const shake = frenzy ? 0.07 : 0;
  camera.position.x = damp(camera.position.x, 0, 6, dt) + rand(-shake, shake);
  camera.position.y = damp(camera.position.y, 0, 6, dt) + rand(-shake, shake);
  camera.lookAt(0, 0, -1);
  camera.updateMatrixWorld();

  const aspect = camera.aspect;
  const maxD = Math.hypot(0.8 * aspect, 0.8);
  const tanHalf = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const checkHover = pointerActive && isMouse && !idle;

  // Proyectar cada ojo a pantalla una sola vez, y de paso detectar el ojo bajo el cursor.
  // (Antes: raycast contra 400 mallas de miles de triángulos cada frame → muy caro)
  let hovered = null;
  let hoveredZ = -Infinity;
  for (const eye of eyes) {
    // Extensión 1: parallax. La profundidad decide el rango; el mouse, cuánto de ese rango se usa
    // + la personalidad lo acerca (curioso) o lo aleja (tímido) del cursor
    const range = map(eye.z, Z_FAR, Z_NEAR, PAR_FAR, PAR_NEAR);
    const cx = clamp((pointer.x - eye.sx) * aspect, -GAZE_REACH, GAZE_REACH);
    const cy = clamp(pointer.y - eye.sy, -GAZE_REACH, GAZE_REACH);
    const targetOffX = map(pointer.x, -1, 1, range, -range) + map(cx, -GAZE_REACH, GAZE_REACH, -P.lean, P.lean);
    const targetOffY = map(pointer.y, -1, 1, range * 0.6, -range * 0.6) + map(cy, -GAZE_REACH, GAZE_REACH, -P.lean, P.lean);
    eye.offX = damp(eye.offX, targetOffX, BODY_COF, dt);
    eye.offY = damp(eye.offY, targetOffY, BODY_COF, dt);
    eye.group.position.set(eye.basePos.x + eye.offX, eye.basePos.y + eye.offY, eye.basePos.z);

    proj.copy(eye.group.position).project(camera);
    eye.sx = proj.x;
    eye.sy = proj.y;
    if (checkHover) {
      const r = (eye.base * eye.scale * LID_R) / ((camera.position.z - eye.z) * tanHalf);
      if (Math.hypot((eye.sx - pointer.x) * aspect, eye.sy - pointer.y) < r && eye.z > hoveredZ) {
        hovered = eye;
        hoveredZ = eye.z;
      }
    }
  }

  for (const eye of eyes) {
    // Micro-movimientos (sacadas) para que se sientan vivos
    if (clock > eye.nextSaccade) {
      eye.saccade.set(rand(-0.05, 0.05), rand(-0.035, 0.035), 0);
      eye.nextSaccade = clock + rand(0.6, 2.6);
    }

    // Proximidad: cerca → grande, lejos → pequeño
    const d = Math.hypot((eye.sx - pointer.x) * aspect, eye.sy - pointer.y);
    let targetScale = map(clamp(d, 0, maxD), 0, maxD, P.nearScale, P.farScale);
    let targetDil = map(clamp(d, 0, maxD), 0, maxD, 0.68, 0.86);

    // ¿Dónde está el cursor respecto a este ojo? (en pantalla, ya suavizado)
    let gx = (pointer.x - eye.sx) * aspect + eye.saccade.x;
    let gy = (pointer.y - eye.sy) + eye.saccade.y;
    if (frenzy) {
      if (Math.random() < 0.2) {
        eye.frenzyTarget.set(rand(-GAZE_REACH, GAZE_REACH), rand(-GAZE_REACH, GAZE_REACH), 0);
        eye.frenzyScale = rand(0.6, 1.55);
      }
      if (Math.random() < 0.16 * dt * 60 && clock - eye.blinkStart > BLINK_DUR) eye.blinkStart = clock;
      gx = eye.frenzyTarget.x;
      gy = eye.frenzyTarget.y;
      targetScale = eye.frenzyScale;
      targetDil = 1.0;
    }

    const isHovered = eye === hovered;
    if (isHovered) { targetScale *= 0.88; targetDil = 1.0; }

    eye.scale = damp(eye.scale, targetScale, frenzy ? 18 : 8, dt);
    eye.group.scale.setScalar(eye.base * eye.scale);

    // Mirada con map(): el ojo está girado (roll), así que primero se endereza la dirección
    const roll = -eye.group.rotation.z;
    const lx = gx * Math.cos(roll) - gy * Math.sin(roll);
    const ly = gx * Math.sin(roll) + gy * Math.cos(roll);
    // 1º Pupilas (en frenesí siempre miran a lo loco, sin importar la personalidad)
    const g = frenzy ? 1 : P.gaze;
    const yaw = map(clamp(lx, -GAZE_REACH, GAZE_REACH), -GAZE_REACH, GAZE_REACH, -MAX_YAW * g, MAX_YAW * g);
    const pitch = map(clamp(ly, -GAZE_REACH, GAZE_REACH), -GAZE_REACH, GAZE_REACH, -MAX_PITCH * g, MAX_PITCH * g);
    const gazeSpeed = frenzy ? 30 : PUPIL_COF;
    eye.yaw = damp(eye.yaw, yaw, gazeSpeed, dt);
    eye.pitch = damp(eye.pitch, pitch, gazeSpeed, dt);
    eye.ball.rotation.set(-eye.pitch, eye.yaw, 0);

    // 2º Cabeza: el ojo completo (con párpados) gira, más lento y con su propio rango
    const headYaw = map(clamp(gx, -GAZE_REACH, GAZE_REACH), -GAZE_REACH, GAZE_REACH, -P.head, P.head);
    const headPitch = map(clamp(gy, -GAZE_REACH, GAZE_REACH), -GAZE_REACH, GAZE_REACH, -P.head * 0.6, P.head * 0.6);
    eye.headYaw = damp(eye.headYaw, headYaw, HEAD_COF, dt);
    eye.headPitch = damp(eye.headPitch, headPitch, HEAD_COF, dt);
    eye.group.rotation.x = eye.baseRot.x - eye.headPitch;
    eye.group.rotation.y = eye.baseRot.y + eye.headYaw;

    // Pupila: se dilata de cerca, se contrae con el susto
    eye.dilation = damp(eye.dilation, targetDil, 6, dt);
    eye.irisTex.repeat.y = eye.dilation;
    eye.irisTex.offset.y = 1 - eye.dilation;

    // Parpadeo natural
    if (!frenzy && clock > eye.nextBlink) {
      eye.blinkStart = clock;
      eye.nextBlink = clock + (Math.random() < 0.15 ? 0.32 : rand(2.2, 7.2));
    }
    const blink = blinkValue(eye);

    // Tímido: entrecierra los ojos cuando el cursor se le acerca
    const shySquint = map(clamp(d, 0, 0.6), 0, 0.6, P.nearSquint, 0);
    const squintTarget = isHovered ? 0.72 : frenzy ? Math.random() * 0.35 : shySquint;
    eye.squint = damp(eye.squint, squintTarget, isHovered ? 12 : 6, dt);

    const opened = smooth(eye.introDelay, eye.introDelay + 0.7, clock);
    const close = Math.max(blink, eye.squint, 1 - opened);

    // Los párpados acompañan la mirada vertical
    const up = Math.max(0, (eye.shape.up + eye.pitch * 0.35) * (1 - close));
    const down = Math.max(0, (eye.shape.down - eye.pitch * 0.25) * (1 - close));
    eye.upperLid.rotation.x = -up;
    eye.lowerLid.rotation.x = down;
  }

  // Fallas aleatorias de vez en cuando; constantes durante el frenesí
  if (Math.random() < dt * 0.15) glitch = rand(0.35, 1);
  glitch = damp(glitch, frenzy ? 0.7 : 0, frenzy ? 10 : 5, dt);
  horrorPass.uniforms.uTime.value = clock;
  horrorPass.uniforms.uFrenzy.value = frenzyAmt;
  horrorPass.uniforms.uGlitch.value = glitch;

  composer.render(dt);
  adaptQuality(dt);
  requestAnimationFrame(frame);
}

// Calidad adaptativa: si va por debajo de ~45 fps, baja la resolución; si sobra, la sube.
let perfTime = 0, perfFrames = 0;
function adaptQuality(dt) {
  perfTime += dt;
  perfFrames++;
  if (perfTime < 1.5) return;
  const fps = perfFrames / perfTime;
  perfTime = 0; perfFrames = 0;
  let next = dpr;
  if (fps < 45) next = Math.max(0.6, dpr - 0.2);
  else if (fps > 58) next = Math.min(MAX_DPR, dpr + 0.1);
  if (Math.abs(next - dpr) > 0.01) {
    dpr = next;
    renderer.setPixelRatio(dpr);
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    composer.setPixelRatio(dpr);
    composer.setSize(window.innerWidth, window.innerHeight);
  }
}

requestAnimationFrame(frame);

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const canvas = document.getElementById('c');
const statusEl = document.getElementById('status');
const loadingEl = document.getElementById('loading');

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
const isTouch = window.matchMedia('(pointer: coarse)').matches;
renderer.setPixelRatio(Math.min(window.devicePixelRatio, isTouch ? 1.5 : 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x87b7e8);
scene.fog = new THREE.Fog(0x87b7e8, 25, 60);

const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 200);

/* إضاءة بسيطة */
scene.add(new THREE.AmbientLight(0xffffff, 1.0));
scene.add(new THREE.HemisphereLight(0xffffff, 0x8899bb, 0.5));
const sun = new THREE.DirectionalLight(0xfff1e0, 1.8);
sun.position.set(6, 14, 8);
scene.add(sun);

/* عالم فارغ: أرضية فقط */
const ground = new THREE.Mesh(
  new THREE.CircleGeometry(30, 64),
  new THREE.MeshStandardMaterial({ color: 0x8fce7a, roughness: 0.95 })
);
ground.rotation.x = -Math.PI / 2;
scene.add(ground);
const grid = new THREE.GridHelper(40, 40, 0xffffff, 0xffffff);
grid.material.transparent = true;
grid.material.opacity = 0.25;
grid.position.y = 0.01;
scene.add(grid);

/* اللاعب */
const player = new THREE.Group();
scene.add(player);
let mixer = null;
let actions = {};   // { idle, walk, jog }
let currentAction = null;
let modelReady = false;

function pickAction(clips, needle) {
  return clips.find(c => c.name.toLowerCase().includes(needle)) || null;
}
function playAction(name) {
  if (!mixer || !actions[name] || currentAction === name) return;
  const next = actions[name];
  if (currentAction && actions[currentAction]) {
    actions[currentAction].fadeOut(0.25);
  }
  next.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).fadeIn(0.25).play();
  currentAction = name;
  statusEl.textContent = name === 'idle' ? 'خمول 💤' : name === 'walk' ? 'مشي 🚶' : 'جري 🏃';
  document.querySelectorAll('#btns button').forEach(b => b.classList.remove('active'));
  const btn = name === 'idle' ? 'bIdle' : name === 'walk' ? 'bWalk' : 'bJog';
  document.getElementById(btn)?.classList.add('active');
}

/* تحميل المجسم */
const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);
loader.load('assets/models/jasser-animated.glb?v=2026121004', (gltf) => {
  const model = gltf.scene;

  // المجسم كما هو: لا نغيّر حجمه ولا أبعاده، فقط نرفع قدميه لمستوى الأرضية
  const box = new THREE.Box3().setFromObject(model);
  model.position.y -= box.min.y;

  player.add(model);

  mixer = new THREE.AnimationMixer(model);
  const clips = gltf.animations || [];
  console.log('Animations:', clips.map(c => c.name));
  const idleClip = pickAction(clips, 'idle') || clips[0];
  const walkClip = pickAction(clips, 'walk');
  const jogClip = pickAction(clips, 'jog') || pickAction(clips, 'run');
  if (idleClip) actions.idle = mixer.clipAction(idleClip);
  if (walkClip) actions.walk = mixer.clipAction(walkClip);
  if (jogClip) actions.jog = mixer.clipAction(jogClip);
  for (const a of Object.values(actions)) {
    a.setLoop(THREE.LoopRepeat, Infinity);
    a.stop();
  }
  modelReady = true;
  playAction('idle');
  loadingEl.style.display = 'none';
}, undefined, (e) => {
  console.error(e);
  loadingEl.textContent = 'تعذر تحميل المجسم — افتح صفحات الكونسول للمزيد';
});

/* أزرار تجربة الأنمات مباشرة — الضغط مرة ثانية يلغي الوضع المفروض ويرجع للتحكم التلقائي */
let forcedMode = null; // null = تلقائي حسب الحركة
function setForced(mode) {
  forcedMode = (forcedMode === mode) ? null : mode;
  if (forcedMode) playAction(forcedMode);
}
function clearForced() {
  forcedMode = null;
}
document.getElementById('bIdle').addEventListener('click', () => setForced('idle'));
document.getElementById('bWalk').addEventListener('click', () => setForced('walk'));
document.getElementById('bJog').addEventListener('click', () => setForced('jog'));

/* المدخلات: كيبورد — نستعمل e.code (مواضع فيزيائية) حتى تعمل WASD بلوحة عربية أيضاً */
const keys = {};
const MOVE_CODES = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
window.addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  keys[e.code] = true;
  if (MOVE_CODES.includes(e.code)) clearForced();
});
window.addEventListener('keyup', (e) => {
  keys[e.code] = false;
});
window.addEventListener('blur', () => {
  for (const k in keys) keys[k] = false;
  joy.x = 0; joy.y = 0; joy.active = false;
  stickEl.style.transform = 'translate(0px,0px)';
});

/* عصا تحكم لمسية (نصف أيسر) */
const joyEl = document.getElementById('joy');
const stickEl = document.getElementById('stick');
const joy = { x: 0, y: 0, active: false, id: null, cx: 0, cy: 0 };
canvas.addEventListener('pointerdown', (e) => {
  if (e.clientX < window.innerWidth * 0.5 && isTouch) {
    joy.active = true; joy.id = e.pointerId; joy.cx = e.clientX; joy.cy = e.clientY;
    joyEl.style.left = e.clientX + 'px'; joyEl.style.top = e.clientY + 'px';
    joyEl.style.bottom = 'auto'; joyEl.style.transform = 'translate(-50%,-50%)';
    stickEl.style.transform = 'translate(0px,0px)';
    try { canvas.setPointerCapture(e.pointerId); } catch {}
  } else {
    camDrag.active = true; camDrag.id = e.pointerId; camDrag.x = e.clientX; camDrag.y = e.clientY;
    try { canvas.setPointerCapture(e.pointerId); } catch {}
  }
});
canvas.addEventListener('pointermove', (e) => {
  if (joy.active && e.pointerId === joy.id) {
    let dx = e.clientX - joy.cx, dy = e.clientY - joy.cy;
    const len = Math.hypot(dx, dy), max = 52;
    if (len > max) { dx = dx / len * max; dy = dy / len * max; }
    stickEl.style.transform = `translate(${dx}px,${dy}px)`;
    joy.x = dx / max; joy.y = dy / max;
    if (Math.hypot(joy.x, joy.y) > 0.25) clearForced();
  } else if (camDrag.active && e.pointerId === camDrag.id) {
    camYaw -= (e.clientX - camDrag.x) * 0.006;
    camPitch = THREE.MathUtils.clamp(camPitch + (e.clientY - camDrag.y) * 0.004, -0.9, 1.1);
    camDrag.x = e.clientX; camDrag.y = e.clientY;
  }
});
function endPointer(e) {
  if (e.pointerId === joy.id) {
    joy.active = false; joy.id = null; joy.x = 0; joy.y = 0;
    stickEl.style.transform = 'translate(0px,0px)';
    joyEl.style.left = ''; joyEl.style.top = ''; joyEl.style.bottom = ''; joyEl.style.transform = '';
  }
  if (e.pointerId === camDrag.id) { camDrag.active = false; camDrag.id = null; }
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

/* الكاميرا — منظور شخص ثالث */
let camYaw = Math.PI;
let camPitch = 0.35;
const camDrag = { active: false, id: null, x: 0, y: 0 };
const camPos = new THREE.Vector3(0, 3, 6);
const tmpTarget = new THREE.Vector3();
const tmpRight = new THREE.Vector3();
const vel = new THREE.Vector3();

function dampAngle(current, target, lambda, dt) {
  const diff = ((((target - current + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) - Math.PI;
  return current + diff * (1 - Math.exp(-lambda * dt));
}

const clock = new THREE.Clock();
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);

  let ix = joy.x, iz = joy.y;
  if (keys['KeyW'] || keys['ArrowUp']) iz -= 1;
  if (keys['KeyS'] || keys['ArrowDown']) iz += 1;
  if (keys['KeyA'] || keys['ArrowLeft']) ix -= 1;
  if (keys['KeyD'] || keys['ArrowRight']) ix += 1;
  const len = Math.hypot(ix, iz);
  if (len > 1) { ix /= len; iz /= len; }

  // سرعات تناسب حجم المجسم الأصلي (طوله وحدة واحدة)
  const running = keys['ShiftLeft'] || keys['ShiftRight'] || Math.hypot(joy.x, joy.y) > 0.85;
  const speed = running ? 1.6 : 0.8;

  /* الحركة نسبة لاتجاه الكاميرا:
     أمام الكاميرا = (-sin(yaw), -cos(yaw)) ، ويمينها = (cos(yaw), -sin(yaw))
     W يعني iz=-1 فيتحرك بعيداً عن الكاميرا للأمام */
  tmpTarget.set(
    Math.sin(camYaw) * iz + Math.cos(camYaw) * ix,
    0,
    Math.cos(camYaw) * iz - Math.sin(camYaw) * ix
  ).multiplyScalar(len > 0.05 ? speed : 0);

  const k = Math.min(1, dt * 10);
  vel.x += (tmpTarget.x - vel.x) * k;
  vel.z += (tmpTarget.z - vel.z) * k;
  player.position.x += vel.x * dt;
  player.position.z += vel.z * dt;

  // حدود العالم الفارغ
  const d = Math.hypot(player.position.x, player.position.z);
  if (d > 28) {
    player.position.x *= 28 / d;
    player.position.z *= 28 / d;
  }

  const curSpeed = Math.hypot(vel.x, vel.z);
  if (curSpeed > 0.15) {
    player.rotation.y = dampAngle(player.rotation.y, Math.atan2(vel.x, vel.z), 12, dt);
  }

  // اختيار الأنمة: تلقائي حسب السرعة، أو مفروض من الأزرار
  if (modelReady && mixer) {
    if (!forcedMode) {
      if (curSpeed > 1.1 && actions.jog) playAction('jog');
      else if (curSpeed > 0.25 && actions.walk) playAction('walk');
      else playAction('idle');
    }
    mixer.update(dt);
  }

  // الكاميرا خلف اللاعب (شخص ثالث) — المجسم طوله وحدة واحدة كما هو في الملف
  const dist = 2.4;
  const tx = player.position.x + Math.sin(camYaw) * Math.cos(camPitch) * dist;
  const tz = player.position.z + Math.cos(camYaw) * Math.cos(camPitch) * dist;
  const ty = player.position.y + 0.7 + Math.sin(camPitch) * dist;
  tmpRight.set(tx, ty, tz);
  camera.position.lerp(tmpRight, 1 - Math.pow(0.0001, dt));
  camera.lookAt(player.position.x, player.position.y + 0.55, player.position.z);

  renderer.render(scene, camera);
}
animate();

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

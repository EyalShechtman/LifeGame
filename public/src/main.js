import { openFlag } from './flag.js?v=1';
import { parquet, wallpaper, fireBed, clockFace } from './interior.js';
import { fitFace, rigTail, rigArms, restoreArms, cue, perform } from './performance.js?v=4';
import { skyline } from './skyline.js?v=2';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { toCreasedNormals, mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { PLAYERS, DEALER_LOOK, DOG_LOOK, CHAPTERS } from './content.js?v=23';
import { openStories, closeStories, storiesOpen } from './stories.js?v=23';
import { Chess } from './chess-engine.js';

/* the room's canvas textures (name tags, signs, book spines) are drawn once at load, so wait for the web fonts first (capped so a slow font never blocks the room) */
await Promise.race([
  Promise.all(['800 40px "Plus Jakarta Sans"', '700 40px Inter', '400 16px Inter'].map(f => document.fonts.load(f))).catch(() => {}),
  new Promise(r => setTimeout(r, 2500)),
]);

/* ---------------- content ---------------- */
const TOTAL = 4 + PLAYERS.length + 1 + 1 + 3; // flag, soccer, piano, guitar, players, sat down, contact, bar, library, chess
const found = new Set();
function mark(id){ found.add(id); coach.seen.add(id); document.getElementById('chipNum').textContent = String(found.size).padStart(2,'0') + '/' + TOTAL; }
mark; document.getElementById('chipNum').textContent = '00/' + TOTAL;

/* ---------------- renderer ---------------- */
const stage = document.getElementById('stage');
/* phones and tablets get a lighter renderer: native-ish resolution, no bloom pass, simpler shadows, 30 fps.
   That is most of the GPU work, so the phone stays cool. Desktop keeps the full look. */
const COARSE = matchMedia('(pointer:coarse)').matches;
const LITE = COARSE || navigator.deviceMemory <= 4 || navigator.hardwareConcurrency <= 4;
function renderRatio(){
  const budget = LITE ? 1050000 : 2100000;
  return Math.min(window.devicePixelRatio, LITE ? 1.25 : 1.5, Math.sqrt(budget/Math.max(1,innerWidth*innerHeight)));
}
const renderer = new THREE.WebGLRenderer({ antialias:true, powerPreference:LITE ? 'default' : 'high-performance' });
renderer.setPixelRatio(renderRatio());
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = LITE ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = .87;
stage.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color('#0d0805');
scene.fog = new THREE.Fog('#0d0805', 9, 20);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(renderer), 0.04).texture;

const camera = new THREE.PerspectiveCamera(52, window.innerWidth / window.innerHeight, 0.05, 60);
let composer = null;
if (!LITE){
  composer = new EffectComposer(renderer);
  if (renderer.capabilities.isWebGL2 && renderer.getPixelRatio() < 1.5)
    composer.renderTarget1.samples = composer.renderTarget2.samples = Math.min(2,renderer.capabilities.maxSamples);
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), .16, .38, 1.18));
  composer.addPass(new OutputPass());
}

/* ---------------- helpers ---------------- */
function canvasTex(w, h, draw, repeat){
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = Math.min(LITE ? 4 : 16, renderer.capabilities.getMaxAnisotropy());
  if (repeat){ t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return t;
}
/* a painting from assets/art: sRGB, sharp at an angle */
function artTex(src){ const t = new THREE.TextureLoader().load(src); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = Math.min(LITE ? 4 : 16, renderer.capabilities.getMaxAnisotropy()); return t; }
function std(opts){ const m = new THREE.MeshStandardMaterial(opts); m.envMapIntensity = opts.envMapIntensity ?? 0.35; return m; }
const rnd = (a, b) => a + Math.random() * (b - a);
function add(mesh, x, y, z, cast = true, receive = true){ mesh.position.set(x, y, z); mesh.castShadow = cast; mesh.receiveShadow = receive; scene.add(mesh); return mesh; }

/* ---------------- room ---------------- */
/* A members-only salon. Static decor is baked into a few merged meshes (one draw call per material) so phones stay smooth. */
const RW = 10, RD = 9, RH = 3.3, WAIN_H = 1.05;
const ENV_COLLIDERS = []; // circles {x,z,r}; joined into COLLIDERS once the page has finished setting up (see queueMicrotask below)
const _km = new THREE.Matrix4(), _kq = new THREE.Quaternion(), _ke = new THREE.Euler(), _kp = new THREE.Vector3(), _ks = new THREE.Vector3();
/* kit: collect many primitives that share one material, then merge them into a single mesh */
function kit(mat, cast = false){
  const parts = [];
  const k = {
    at:null, // optional Matrix4: the wall (or object) the next pieces are placed on
    put(geo, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1){
      _km.compose(_kp.set(x, y, z), _kq.setFromEuler(_ke.set(rx, ry, rz)), _ks.set(sx, sy, sz));
      if (k.at) _km.premultiply(k.at);
      parts.push((geo.index ? geo.toNonIndexed() : geo.clone()).applyMatrix4(_km)); return k;
    },
    box(w, h, d, x, y, z, ry = 0){ return k.put(new THREE.BoxGeometry(w, h, d), x, y, z, 0, ry, 0); },
    done(){
      let n = 0; parts.forEach(p => n += p.attributes.position.count);
      const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2); let o = 0;
      parts.forEach(p => { const c = p.attributes.position.count; pos.set(p.attributes.position.array, o * 3); nor.set(p.attributes.normal.array, o * 3); if (p.attributes.uv) uv.set(p.attributes.uv.array, o * 2); o += c; p.dispose(); });
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      const m = new THREE.Mesh(g, mat); m.castShadow = cast; m.receiveShadow = true; scene.add(m); return m;
    }
  };
  return k;
}
/* wall frames: local x runs along the wall, y up, z out into the room */
const WALLS = {
  back:new THREE.Matrix4().compose(new THREE.Vector3(0, 0, -RD / 2), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, 0)), new THREE.Vector3(1, 1, 1)),
  front:new THREE.Matrix4().compose(new THREE.Vector3(0, 0, RD / 2), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI, 0)), new THREE.Vector3(1, 1, 1)),
  left:new THREE.Matrix4().compose(new THREE.Vector3(-RW / 2, 0, 0), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI / 2, 0)), new THREE.Vector3(1, 1, 1)),
  right:new THREE.Matrix4().compose(new THREE.Vector3(RW / 2, 0, 0), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -Math.PI / 2, 0)), new THREE.Vector3(1, 1, 1))
};

/* shared materials */
const gildM = std({ color:'#b58c50', metalness:.87, roughness:.35, envMapIntensity:.86 });
const walnutGrain = canvasTex(256,256,(g,w,h)=>{
  g.fillStyle='#f2dcca';g.fillRect(0,0,w,h);
  for(let i=0;i<540;i++){
    const y=rnd(-3,h+3);
    g.strokeStyle = 'rgba(52,13,1,' + rnd(.03,.22) + ')';
    g.beginPath();g.moveTo(0,y);
    g.bezierCurveTo(70,y+Math.sin(y*.13)*5,145,y+rnd(-3,3),w,y);
    g.stroke();
  }
});
const woodDkM = std({ map:walnutGrain, color:'#482716', roughness:.44, envMapIntensity:.32 });
const velvetM = std({ color:'#5c0f1c', roughness:.82, envMapIntensity:.25 });
const glowTex = canvasTex(128, 128, (g, w, h) => { const gr = g.createRadialGradient(w/2, h/2, 0, w/2, h/2, w/2); gr.addColorStop(0, 'rgba(255,190,110,.85)'); gr.addColorStop(.35, 'rgba(255,160,80,.28)'); gr.addColorStop(1, 'rgba(255,140,60,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); });
const glowM = new THREE.MeshBasicMaterial({ map:glowTex, transparent:true, blending:THREE.AdditiveBlending, depthWrite:false, toneMapped:false, opacity:.9 });
const K = { wood:kit(woodDkM), gilt:kit(gildM), velvet:kit(velvetM), glow:kit(glowM) };
const plane = new THREE.PlaneGeometry(1, 1);
/* a pool of lamp light painted on a wall (cheap stand-in for a real light) */
function wallGlow(at, x, y, w, h, z = .012){ K.glow.at = at; K.glow.put(plane, x, y, z, 0, 0, 0, w, h, 1); K.glow.at = null; }
function floorGlow(x, z, w, d){ K.glow.put(plane, x, .008, z, -Math.PI / 2, 0, 0, w, d, 1); }

/* floor: chevron (point de Hongrie) parquet in dark oiled oak */
const floorTex = canvasTex(1024, 1024, (g, w, h) => {
  g.fillStyle = '#1a0c05'; g.fillRect(0, 0, w, h);
  const cw = 128, pw = 32, sl = cw * .58;
  for (let c = 0; c < w / cw; c++){
    const x0 = c * cw, dir = c % 2 ? 1 : -1;
    for (let y = -cw; y < h + cw; y += pw){
      const l = rnd(15, 23), hue = rnd(20, 28);
      const y0 = dir > 0 ? y : y + sl, y1 = dir > 0 ? y + sl : y;
      g.fillStyle = `hsl(${hue} 48% ${l}%)`;
      g.beginPath(); g.moveTo(x0, y0); g.lineTo(x0 + cw, y1); g.lineTo(x0 + cw, y1 + pw - 1.5); g.lineTo(x0, y0 + pw - 1.5); g.closePath(); g.fill();
      for (let k = 0; k < 5; k++){ const t = rnd(2, pw - 3); g.strokeStyle = `rgba(0,0,0,${rnd(.08,.2)})`; g.lineWidth = rnd(.5, 1.3); g.beginPath(); g.moveTo(x0, y0 + t); g.lineTo(x0 + cw, y1 + t + rnd(-1, 1)); g.stroke(); }
      g.strokeStyle = 'rgba(255,220,170,.05)'; g.lineWidth = 1; g.beginPath(); g.moveTo(x0, y0 + 1); g.lineTo(x0 + cw, y1 + 1); g.stroke();
    }
    g.fillStyle = 'rgba(0,0,0,.6)'; g.fillRect(x0, 0, 1.5, h);
  }
}, [4, 4]);
add(new THREE.Mesh(parquet(RW, RD), std({ vertexColors:true, map:floorTex, bumpMap:LITE ? null : floorTex, bumpScale:.009, roughness:.53, metalness:0, envMapIntensity:.23 })), 0, 0, 0, false).rotation.x = -Math.PI / 2;

/* walls: claret silk damask above walnut raised-panel wainscoting */
const damaskTex = canvasTex(256, 320, (g, w, h) => {
  g.fillStyle = '#4a1019'; g.fillRect(0, 0, w, h);
  for (let x = 0; x < w; x += 4){ g.fillStyle = `rgba(255,${rnd(140,190)},150,${rnd(.0,.035)})`; g.fillRect(x, 0, 2, h); } // silk weave
  const motif = (cx, cy) => {
    g.save(); g.translate(cx, cy);
    for (const s of [-1, 1]){
      g.beginPath(); g.moveTo(0, -120); g.bezierCurveTo(s * 40, -95, s * 70, -55, s * 54, -12); g.bezierCurveTo(s * 42, 22, s * 70, 52, s * 38, 92); g.bezierCurveTo(s * 22, 112, s * 8, 108, 0, 124);
      g.lineTo(0, 96); g.bezierCurveTo(s * 18, 80, s * 34, 54, s * 20, 22); g.bezierCurveTo(s * 8, -4, s * 40, -40, s * 18, -78); g.closePath(); g.fill();
      g.beginPath(); g.moveTo(0, -40); g.bezierCurveTo(s * 22, -30, s * 26, -8, s * 10, 6); g.bezierCurveTo(s * 18, 22, s * 12, 44, 0, 54); g.closePath(); g.fill();
      g.beginPath(); g.ellipse(s * 62, -70, 7, 16, s * .6, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.ellipse(s * 60, 66, 6, 14, -s * .6, 0, Math.PI * 2); g.fill();
    }
    g.beginPath(); g.arc(0, -96, 7, 0, Math.PI * 2); g.fill();
    g.restore();
  };
  g.fillStyle = 'rgba(214,150,96,.108)';
  motif(w / 2, h / 2); motif(0, 0); motif(w, 0); motif(0, h); motif(w, h);
  g.fillStyle = 'rgba(230,180,110,.07)'; g.strokeStyle = 'rgba(230,180,110,.09)'; g.lineWidth = 2;
  for (const [x, y] of [[0, h / 2], [w, h / 2], [w / 2, 0], [w / 2, h]]){ g.beginPath(); g.moveTo(x, y - 22); g.lineTo(x + 12, y); g.lineTo(x, y + 22); g.lineTo(x - 12, y); g.closePath(); g.fill(); }
});
const wainTex = canvasTex(256, 512, (g, w, h) => {
  const grain = (x, y, ww, hh, base) => { g.fillStyle = base; g.fillRect(x, y, ww, hh); for (let i = 0; i < 40; i++){ g.strokeStyle = `rgba(0,0,0,${rnd(.05,.16)})`; g.lineWidth = rnd(.5, 1.5); const yy = rnd(0, ww); g.beginPath(); g.moveTo(x + yy, y); g.bezierCurveTo(x + yy + rnd(-6,6), y + hh * .3, x + yy + rnd(-6,6), y + hh * .7, x + yy + rnd(-4,4), y + hh); g.stroke(); } };
  grain(0, 0, w, h, '#3a1b0d');
  const px = 30, py = 52, pw2 = w - 60, ph = h - 104, b = 16;
  g.fillStyle = 'rgba(0,0,0,.45)'; g.fillRect(px - 6, py - 6, pw2 + 12, ph + 12);            // recess shadow
  g.fillStyle = 'rgba(255,214,150,.13)'; g.beginPath(); g.moveTo(px, py); g.lineTo(px + pw2, py); g.lineTo(px + pw2 - b, py + b); g.lineTo(px + b, py + b); g.lineTo(px + b, py + ph - b); g.lineTo(px, py + ph); g.closePath(); g.fill(); // lit bevels
  g.fillStyle = 'rgba(0,0,0,.35)'; g.beginPath(); g.moveTo(px + pw2, py); g.lineTo(px + pw2, py + ph); g.lineTo(px, py + ph); g.lineTo(px + b, py + ph - b); g.lineTo(px + pw2 - b, py + ph - b); g.lineTo(px + pw2 - b, py + b); g.closePath(); g.fill();
  g.strokeStyle = 'rgba(214,170,90,.35)'; g.lineWidth = 2; g.strokeRect(px - 8, py - 8, pw2 + 16, ph + 16); // gilt bead
});
function wall(w, at){
  const paper = damaskTex.clone(); paper.needsUpdate = true; paper.wrapS = paper.wrapT = THREE.RepeatWrapping; paper.repeat.set(Math.round(w / .62), RH / .78);
  const pan = wainTex.clone(); pan.needsUpdate = true; pan.wrapS = pan.wrapT = THREE.RepeatWrapping; pan.repeat.set(Math.round(w / .58), 1);
  const g = new THREE.Group();
  const p = new THREE.Mesh(wallpaper(w, RH), std({ vertexColors:true, map:paper, roughness:.62, metalness:.05, envMapIntensity:.4 })); p.position.y = RH / 2; p.receiveShadow = true; g.add(p);
  const wn = new THREE.Mesh(new THREE.BoxGeometry(w, WAIN_H, .04), [0,0,0,0, std({ map:pan, bumpMap:LITE ? null : pan, bumpScale:.006, roughness:.43, envMapIntensity:.55 }), 0].map(m => m || woodDkM)); wn.position.set(0, WAIN_H / 2, .02); wn.receiveShadow = true; g.add(wn);
  g.applyMatrix4(at); scene.add(g);
  /* mouldings, in wall space */
  K.wood.at = at; K.gilt.at = at;
  K.wood.box(w, .16, .06, 0, .08, .07);                       // skirting
  K.gilt.box(w, .012, .065, 0, .165, .072);                    // skirting bead
  K.wood.box(w, .07, .09, 0, WAIN_H + .02, .05);               // chair rail
  K.gilt.box(w, .014, .095, 0, WAIN_H - .02, .055);
  K.gilt.box(w, .02, .03, 0, 2.62, .015);                      // picture rail
  K.wood.box(w, .2, .07, 0, RH - .1, .035);                    // crown: frieze
  K.wood.box(w, .08, .14, 0, RH - .2, .07);                    //        cornice step
  K.wood.box(w, .05, .2, 0, RH - .025, .1);                    //        top step
  K.gilt.box(w, .018, .145, 0, RH - .245, .075);               //        gilt bead
  /* dentils under the cornice */
  const dentil = new THREE.BoxGeometry(.035, .045, .05);
  for (let x = -w / 2 + .06; x < w / 2 - .04; x += .085) K.gilt.put(dentil, x, RH - .275, .03);
  K.wood.at = K.gilt.at = null;
}
wall(RW, WALLS.back); wall(RW, WALLS.front); wall(RD, WALLS.left); wall(RD, WALLS.right);

/* coffered ceiling: 5 × 5 coffers, painted panels with a gilt rosette, walnut beams on the cell lines */
const cofferTex = canvasTex(512, 512, (g, w, h) => {
  g.fillStyle = '#1c0c08'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 4; i++){ const m = 28 + i * 18; g.fillStyle = ['#2a130c', '#3a1a10', '#2d140d', '#4a1b1c'][i]; g.fillRect(m, m, w - 2 * m, h - 2 * m); }
  g.strokeStyle = 'rgba(214,170,90,.55)'; g.lineWidth = 3; g.strokeRect(100, 100, w - 200, h - 200);
  const cx = w / 2, cy = h / 2;
  g.fillStyle = 'rgba(214,168,80,.55)';
  for (let k = 0; k < 12; k++){ g.save(); g.translate(cx, cy); g.rotate(k * Math.PI / 6); g.beginPath(); g.ellipse(0, -38, 10, 28, 0, 0, Math.PI * 2); g.fill(); g.restore(); }
  g.fillStyle = 'rgba(240,200,120,.7)'; g.beginPath(); g.arc(cx, cy, 14, 0, Math.PI * 2); g.fill();
  g.strokeStyle = 'rgba(214,168,80,.4)'; g.lineWidth = 2; g.beginPath(); g.arc(cx, cy, 78, 0, Math.PI * 2); g.stroke();
}, [5, 5]);
add(new THREE.Mesh(new THREE.PlaneGeometry(RW, RD), std({ map:cofferTex, roughness:.55, metalness:.1, envMapIntensity:.4 })), 0, RH, 0, false).rotation.x = Math.PI / 2;
for (let i = 1; i < 5; i++){
  const x = -RW / 2 + i * RW / 5, z = -RD / 2 + i * RD / 5;
  K.wood.box(.16, .16, RD, x, RH - .08, 0); K.gilt.box(.17, .012, RD, x, RH - .16, 0);
  K.wood.box(RW, .16, .16, 0, RH - .08, z); K.gilt.box(RW, .012, .17, 0, RH - .162, z);
}

/* rug under the table: an original medallion carpet, indigo and madder with a fringe */
const rugTex = artTex('assets/tabriz.webp');
const rug = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 4.2), std({ map:rugTex, bumpMap:LITE ? null : rugTex, bumpScale:.0018, roughness:1, envMapIntensity:.1 }));
add(rug, 0, .004, .1, false).rotation.x = -Math.PI / 2;

/* ---------------- poker table ---------------- */
const TABLE_Y = 0.4, TRX = 1.0, TRZ = 0.62;
const stackSpots=[[-.18,.2],[0,.26],[.2,.18],[.39,-.13]];
const feltTex = canvasTex(256, 256, (g, w, h) => {
  // A short brushed nap crossing the diagonal twill.
  g.fillStyle = '#124738'; g.fillRect(0, 0, w, h);
  for (let i=-h; i<w; i+=4){
    g.strokeStyle = '#bfdab810'; g.beginPath(); g.moveTo(i,0); g.lineTo(i+h,h); g.stroke();
  }
  for (let i=0; i<11000; i++){
    g.fillStyle = i%2 ? '#00000025' : '#cddbab15';
    g.fillRect(rnd(0,w),rnd(0,h),2,1);
  }
}, [7,4]);
const feltMarks = canvasTex(1024, 640, (g, w, h) => {
  g.translate(w/2,h/2);
  // Darken the felt where it disappears beneath the padded lip.
  g.save();
  g.scale(1,h/w);
  const shade = g.createRadialGradient(0,0,0,0,0,w/2);
  shade.addColorStop(0,'#02030000'); shade.addColorStop(.81,'#02030005');
  shade.addColorStop(.91,'#0203002b'); shade.addColorStop(.99,'#020300c0');
  g.fillStyle=shade; g.beginPath(); g.arc(0,0,w/2,0,Math.PI*2); g.fill();
  g.restore();
  for (const d of [0,6]){
    g.strokeStyle = d ? '#e5c38384' : '#e5c383b3'; g.lineWidth = d ? 1.2 : 2.6;
    g.beginPath(); g.ellipse(0,0,405-d,237-d,0,0,Math.PI*2); g.stroke();
  }
  g.fillStyle = '#e1bc7eab';
  for (const side of [-1,1]){
    g.save(); g.scale(side,1);
    for (const off of [-19,0,19]){
      g.save(); g.translate(435,off); g.rotate(Math.PI/4);
      const r = off ? 3 : 6; g.fillRect(-r,-r,r*2,r*2); g.restore();
    }
    g.restore();
  }
  // The light around each chip base falls off over a few millimetres.
  for (const [x,z] of stackSpots){
    const u=x*w/1.92, v=z*h/1.16;
    const shadow=g.createRadialGradient(u,v,10,u,v,28);
    shadow.addColorStop(0,'#000000af'); shadow.addColorStop(1,'#00000000');
    g.fillStyle=shadow; g.fillRect(u-28,v-28,56,56);
  }
});
const table = new THREE.Group(); scene.add(table);
function oval(rx, rz, y, hgt, mat, seg = 96){ const m = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, hgt, seg), mat); m.scale.set(rx, 1, rz); m.position.y = y; m.castShadow = true; m.receiveShadow = true; table.add(m); return m; }
oval(TRX + .028, TRZ + .028, TABLE_Y - .07, .1, std({ color:'#3b1f10', roughness:.35, metalness:.1 }));
oval(TRX - .04, TRZ - .04, TABLE_Y - .002, .03, std({ map:feltTex, bumpMap:LITE ? null : feltTex, bumpScale:.0009, roughness:.94, envMapIntensity:.1 }));
const marks = new THREE.Mesh(new THREE.PlaneGeometry(1.92,1.16), new THREE.MeshStandardMaterial({map:feltMarks,transparent:true,roughness:1,depthWrite:false}));
marks.rotation.x=-Math.PI/2; marks.position.y=TABLE_Y+.0136; marks.receiveShadow=true; table.add(marks);
const railLeather = canvasTex(512,256,(g,w,h) => {
  g.fillStyle='#2b1812'; g.fillRect(0,0,w,h);
  for(let i=0;i<16500;i++){
    g.fillStyle=i%2 ? '#12050139' : '#bb876c14';
    g.fillRect(rnd(0,w),rnd(0,h),2,1.4);
  }
  // Two rows of saddle stitching run around the rail's upper surface.
  for (const y of [33,95]){
    g.fillStyle='#140904'; g.fillRect(0,y-3,w,6);
    g.fillStyle='#ba8859'; for(let x=0;x<w;x+=8) g.fillRect(x+1,y-1,5,2);
  }
  const seam=g.createLinearGradient(0,0,8,0);
  seam.addColorStop(0,'#030100'); seam.addColorStop(1,'#04020000');
  g.fillStyle=seam; g.fillRect(0,0,8,h);
},[8,1]);
const railGeo = new THREE.TorusGeometry(1,1,24,144);
// Offset along the ellipse's normal so both ends have the same welt thickness.
{
  const p=railGeo.attributes.position, uv=railGeo.attributes.uv;
  for(let i=0;i<p.count;i++){
    const a=uv.getX(i)*Math.PI*2, b=uv.getY(i)*Math.PI*2;
    const x=Math.cos(a), y=Math.sin(a), len=Math.hypot(x/TRX,y/TRZ);
    const offset=.076*Math.cos(b)/len;
    p.setXYZ(i,x*(TRX+offset/TRX),y*(TRZ+offset/TRZ),.053*Math.sin(b));
    const radial=.053*Math.cos(b), rise=.076*Math.sin(b), n=Math.hypot(radial,rise);
    railGeo.attributes.normal.setXYZ(i,x*radial/(TRX*len*n),y*radial/(TRZ*len*n),rise/n);
  }
}
const rim=new THREE.Mesh(railGeo,std({map:railLeather,bumpMap:LITE ? null : railLeather,bumpScale:.00065,roughness:.42,envMapIntensity:.55}));
rim.rotation.x=Math.PI/2; rim.position.y=TABLE_Y+.008; rim.castShadow=rim.receiveShadow=true; table.add(rim);
const trimKit=kit(gildM);
for(const y of [-.058,-.103]){
  trimKit.put(new THREE.TorusGeometry(1,.004,6,112),0,TABLE_Y+y,0,Math.PI/2,0,0,TRX+.03,TRZ+.03,1);
}
for(const y of [.044,.09,.237]){
  const r=y<.05 ? .515 : .224-.26*y;
  trimKit.put(new THREE.CylinderGeometry(r,r,.009,36),0,y,0,0,0,0,1,1,y<.05?.7:1);
}
table.add(trimKit.done());
const ped = new THREE.Mesh(new THREE.CylinderGeometry(.14, .22, TABLE_Y - .12, 24), std({ color:'#2a1609', roughness:.4 })); ped.position.y = (TABLE_Y - .12) / 2; ped.castShadow = true; table.add(ped);
const base = new THREE.Mesh(new THREE.CylinderGeometry(.5, .55, .05, 32), std({ color:'#1d0f06', roughness:.4 })); base.scale.z = .7; base.position.y = .025; table.add(base);

/* chips + cards */
const chipCols = ['#b8323c', '#16110d', '#2f5d8a', '#e9e1cf'];
// One shared mesh for all the stacks. Edge inlays continue onto each face.
const chipMaterials = chipCols.map(color => std({color, roughness:.54}));
const chipInsert = std({color:'#f5e5bb',roughness:.56});
const stackHeights = [6,9,8,5];
const totalChips = stackHeights.reduce((sum,n) => sum+n,0);
const stack = new THREE.InstancedMesh(new THREE.CylinderGeometry(.03,.03,.009,40), std({roughness:.5}), totalChips);
const inserts = new THREE.InstancedMesh(new THREE.BoxGeometry(.009,.0092,.012), chipInsert, totalChips*8);
const stamp = new THREE.Object3D();
let chipCount = 0;
stackSpots.forEach(([x, z], s) => {
  const n = stackHeights[s];
  for (let i = 0; i < n; i++){
    const cx=x+rnd(-.001,.001), cz=z+rnd(-.001,.001), y=TABLE_Y+.019+i*.0093;
    stamp.position.set(cx,y,cz); stamp.rotation.y=0; stamp.updateMatrix();
    stack.setMatrixAt(chipCount,stamp.matrix);
    stack.setColorAt(chipCount,chipMaterials[s].color);
    const spin = rnd(0,Math.PI);
    for (let j=0;j<8;j++){
      const a=spin+j*Math.PI/4;
      stamp.rotation.y=a;
      stamp.position.set(cx+.024*Math.sin(a),y,cz+.024*Math.cos(a));
      stamp.updateMatrix();
      inserts.setMatrixAt(chipCount*8+j,stamp.matrix);
    }
    chipCount++;
  }
});
stack.castShadow=true;
table.add(stack,inserts);
// One inlay per stack, with a machined rim and printed clay centre.
stackSpots.forEach(([x,z],i)=>{
  const inlay=canvasTex(128,128,g=>{
    g.fillStyle=i===3 ? '#503329' : '#e8dcbf'; g.fillRect(0,0,128,128);
    g.translate(64,64); g.strokeStyle=chipCols[i]; g.fillStyle=chipCols[i];
    for (const r of [57,47]){
      g.lineWidth=r===57 ? 5 : 2;
      g.beginPath(); g.arc(0,0,r,0,2*Math.PI); g.stroke();
    }
    g.font='bold 45px Georgia, serif'; g.textAlign='center';
    g.fillText(['5','100','10','1'][i],0,15);
  });
  const coin=new THREE.Mesh(new THREE.CircleGeometry(.018,24),std({map:inlay,roughness:.47}));
  coin.rotation.x=-Math.PI/2;
  coin.position.set(x,TABLE_Y+.024+(stackHeights[i]-1)*.0093,z);
  table.add(coin);
});
const cardBack = canvasTex(192,268,(g,w,h)=>{
  g.fillStyle='#fffaf0'; g.fillRect(0,0,w,h);
  g.fillStyle='#78232b'; g.fillRect(9,9,w-18,h-18);
  g.strokeStyle='#ebc39b'; g.lineWidth=2; g.strokeRect(13,13,w-26,h-26);
  g.beginPath(); g.rect(16,16,w-32,h-32); g.clip();
  g.strokeStyle='#fff3d964'; g.lineWidth=1.4;
  for(let x=-h;x<w+h;x+=13){
    for(const s of [-1,1]){
      g.beginPath(); g.moveTo(x,0); g.lineTo(x+s*h,h); g.stroke();
    }
  }
  g.translate(w/2,h/2);
  for(let j=0;j<2;j++){
    g.rotate(Math.PI); g.save(); g.translate(0,53);
    g.strokeStyle='#f5d2a8'; g.lineWidth=2;
    for(let i=0;i<12;i++){
      g.rotate(Math.PI/6); g.beginPath(); g.ellipse(0,0,44,22,0,0,2*Math.PI); g.stroke();
    }
    g.beginPath(); g.arc(0,0,23,0,2*Math.PI); g.fill(); g.stroke();
    g.fillStyle='#fff5cd'; g.font='34px serif'; g.textAlign='center'; g.fillText('♠',0,10);
    g.restore();
  }
});
const RANKS = ['', '', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'], SUITS = ['♠', '♥', '♦', '♣'];
const faceCache = new Map();
function faceMat(c){
  const k=c.r*4+c.s;
  if(faceCache.has(k)) return faceCache.get(k);
  const col=c.s===1 || c.s===2 ? '#af1b2b' : '#191a20';
  const map=canvasTex(128,180,(g,w,h)=>{
    g.fillStyle='#fffaf0'; g.fillRect(0,0,w,h);
    g.fillStyle=col; g.textAlign='center'; g.textBaseline='middle';
    g.translate(w/2,h/2);
    for(let i=0;i<2;i++){
      g.rotate(Math.PI);
      g.font='bold 29px Georgia, serif'; g.fillText(RANKS[c.r],-47,-69,27);
      g.font='24px serif'; g.fillText(SUITS[c.s],-47,-44);
    }
    const pip=(x,y,size)=>{
      g.save(); g.translate(x,y); if(y>0) g.rotate(Math.PI);
      g.font=size+'px serif'; g.fillText(SUITS[c.s],0,0); g.restore();
    };
    if (c.r===14) pip(0,0,84);
    else if (c.r>=11){
      g.fillStyle='#c49545';
      g.fillRect(-29,-67,58,134); g.fillStyle='#ffedcd'; g.fillRect(-27,-65,54,130);
      for(let i=0;i<2;i++){
        g.rotate(Math.PI); g.fillStyle=col; g.font='bold 42px Georgia, serif';
        g.fillText(RANKS[c.r],0,-25); g.fillStyle='#ad7822'; g.font='26px serif'; g.fillText('♛',0,-52);
      }
      g.fillStyle=col; pip(0,0,21);
    }else{
      const rows=c.r<=3?[-51,51]:c.r<=5?[-52,52]:c.r<=8?[-54,0,54]:[-57,-19,19,57];
      for(const y of rows){
        if(c.r<=3) pip(0,y,38);
        else for(const x of [-19,19]) pip(x,y,29);
      }
      if([3,5,9].includes(c.r)) pip(0,0,28);
      if(c.r===7 || c.r===8) pip(0,-27,25);
      if(c.r===8) pip(0,27,25);
      if(c.r===10) for(const y of [-38,38]) pip(0,y,24);
    }
  });
  const mat=std({map,roughness:.63}); faceCache.set(k,mat); return mat;
}
// One rounded die for every card. The front and back use the same UV layout,
// and all edge faces share a single draw group.
const cardGeo = (()=>{
  const outline=new THREE.Shape(), w=.075, h=.105, r=.004;
  outline.moveTo(r,0); outline.lineTo(w-r,0); outline.quadraticCurveTo(w,0,w,r);
  outline.lineTo(w,h-r); outline.quadraticCurveTo(w,h,w-r,h);
  outline.lineTo(r,h); outline.quadraticCurveTo(0,h,0,h-r);
  outline.lineTo(0,r); outline.quadraticCurveTo(0,0,r,0);
  const geo=new THREE.ExtrudeGeometry(outline,{depth:.0018,bevelEnabled:false,curveSegments:3});
  const {position,uv}=geo.attributes, count=geo.groups[0].count;
  for(let i=0;i<count;i++) uv.setXY(i,position.getX(i)/w,position.getY(i)/h);
  geo.clearGroups(); geo.addGroup(0,count/2,2); geo.addGroup(count/2,count/2,1);
  geo.addGroup(count,position.count-count,0);
  return geo.translate(-w/2,-h/2,-.0009);
})();
const edgeM=std({color:'#efe6d2'}), backM=std({map:cardBack,roughness:.6});
const boardDecor=[];
for(let i=0;i<5;i++){
  const c=new THREE.Mesh(cardGeo,[edgeM,faceMat({r:10+i,s:0}),backM]);
  c.rotation.x=-Math.PI/2; c.rotation.z=rnd(-.045,.045);
  c.position.set((i-2)*.096,TABLE_Y+.015,-.18); c.castShadow=true; table.add(c); boardDecor.push(c);
}

/* lamp over the table */
const lampY = 2.65;
/* the shade, cord, bulb and light cone are gone: just the light on the felt */
const spot = new THREE.SpotLight('#ffdfb8', 17, 6, .82, .6, 1.85);
spot.position.set(-.27, lampY - .05, .2); spot.target.position.set(0, 0, 0);
spot.castShadow = true; spot.shadow.mapSize.setScalar(LITE ? 1024 : 2048); spot.shadow.normalBias = .002; spot.shadow.bias = -.00015; spot.shadow.radius = 4; spot.shadow.camera.near = .2; spot.shadow.camera.far = 6;
scene.add(spot, spot.target);


scene.add(new THREE.HemisphereLight('#adc8eb', '#63382b', .34));
const fill = new THREE.PointLight('#ffbf91', 3.3, 10, 1.6); fill.position.set(0, 2.6, 3.6); scene.add(fill);

/* ---------------- back wall: flag, neon, sconces, wanted poster ---------------- */
/* (now: the flag in a gilt shadow box, brass candle sconces, the house portrait of the dog, a draped window) */
const flagTex = canvasTex(880, 640, (g, w, h) => {
  const s = h / 160;
  g.fillStyle = '#f5f2ea'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#0038b8'; g.fillRect(0, 15 * s, w, 25 * s); g.fillRect(0, 120 * s, w, 25 * s);
  g.strokeStyle = '#0038b8'; g.lineWidth = 5.5 * s; g.lineJoin = 'miter';
  const cx = w / 2, cy = h / 2, r = 32 * s;
  const tri = (up) => { g.beginPath(); for (let k = 0; k < 3; k++){ const a = (up ? -Math.PI / 2 : Math.PI / 2) + k * 2 * Math.PI / 3; const px = cx + r * Math.cos(a), py = cy + r * Math.sin(a); k ? g.lineTo(px, py) : g.moveTo(px, py); } g.closePath(); g.stroke(); };
  tri(true); tri(false);
  for (let i = 0; i < 3000; i++){ g.fillStyle = `rgba(0,0,0,${rnd(0,.03)})`; g.fillRect(rnd(0,w), rnd(0,h), 2, 2); }
});
const flagGeo = new THREE.PlaneGeometry(1.7, 1.24, 40, 24);
const flagBase = flagGeo.attributes.position.array.slice();
const flag = new THREE.Mesh(flagGeo, std({ map:flagTex, roughness:.85, side:THREE.DoubleSide }));
const flagX = 3.65;
flag.scale.setScalar(.81);
add(flag, flagX, 2.05, -RD / 2 + .12, true, true); flag.userData.act = 'projects';
add(new THREE.Mesh(new THREE.CylinderGeometry(.018, .018, 1.6, 16), gildM), flagX, 2.58, -RD / 2 + .12, false, false).rotation.z = Math.PI / 2;
[-1, 1].forEach(sx => { const k = new THREE.Mesh(new THREE.SphereGeometry(.035, 16, 12), gildM); add(k, flagX + sx * .8, 2.58, -RD / 2 + .12, false, false); });
/* gilt shadow box around the flag, dark velvet behind it */
K.velvet.at = K.gilt.at = K.wood.at = WALLS.back;
K.wood.box(1.74, 1.28, .03, flagX, 2.05, .015);
const ornateFrame = (k, w, h, x, y, z, t = .09, d = .07) => {   // two-step moulding with corner blocks
  k.box(w, t, d, x, y + h / 2 - t / 2, z); k.box(w, t, d, x, y - h / 2 + t / 2, z);
  k.box(t, h - 2 * t, d, x - w / 2 + t / 2, y, z); k.box(t, h - 2 * t, d, x + w / 2 - t / 2, y, z);
  const i = t * .45; k.box(w - 2 * t, i * .5, d * .6, x, y + h / 2 - t - i * .25, z - d * .1); k.box(w - 2 * t, i * .5, d * .6, x, y - h / 2 + t + i * .25, z - d * .1);
  k.box(i * .5, h - 2 * t, d * .6, x - w / 2 + t + i * .25, y, z - d * .1); k.box(i * .5, h - 2 * t, d * .6, x + w / 2 - t - i * .25, y, z - d * .1);
  const knob = new THREE.SphereGeometry(t * .42, 10, 8);
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) k.put(knob, x + sx * (w / 2 - t / 2), y + sy * (h / 2 - t / 2), z + d / 2, 0, 0, 0, 1, 1, .6);
  k.put(new THREE.SphereGeometry(t * .7, 12, 8), x, y + h / 2 + t * .15, z + d * .2, 0, 0, 0, 1.6, .9, .5); // cartouche on top
};
ornateFrame(K.gilt, 1.84, 1.38, flagX, 2.05, .05, .11, .1);
/* picture light above the flag */
const picLight = (at, x, y, w, spread = 1.3) => {
  K.gilt.at = at; K.gilt.box(w, .045, .06, x, y, .2); K.gilt.box(.025, .025, .18, x, y + .03, .1); K.gilt.put(new THREE.CylinderGeometry(.035, .035, .015, 16), x, y + .03, .01, Math.PI / 2);
  glowBit(at, x, y - .03, .2, w * .9, .012, .02);
  wallGlow(at, x, y - .55 * spread, w * 1.5, 1.3 * spread); K.gilt.at = null;
};
const envBulbs = []; // matrices of small glowing elements (candle flames, picture-light tubes), drawn as one instanced mesh
function glowBit(at, x, y, z, sx, sy, sz){ const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion(), new THREE.Vector3(sx, sy, sz)); if (at) m.premultiply(at); envBulbs.push(m); }
picLight(WALLS.back, flagX, 2.87, .9);
function plaque(text, w = 1.2){
  const t = canvasTex(512, 96, (g, W, H) => { g.fillStyle = '#c99a3e'; g.fillRect(0, 0, W, H); g.strokeStyle = '#7a5a1c'; g.lineWidth = 4; g.strokeRect(8, 8, W - 16, H - 16); g.fillStyle = '#1c120b'; g.font = '700 40px Inter, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, W/2, H/2 + 2, W-40); });
  return new THREE.Mesh(new THREE.BoxGeometry(w, w * 96 / 512, .015), [0,0,0,0, std({ map:t, metalness:.6, roughness:.35, envMapIntensity:1 }), 0].map(m => m || std({ color:'#a37b2c', metalness:.8, roughness:.3 })));
}
const flagPlaque = plaque('PROJECTS FOR THE MOSSAD', 1.56);
flagPlaque.scale.y = .71;
flagPlaque.userData.act = 'projects';
add(flagPlaque, flagX, 1.225, -RD / 2 + .045, false, false);

/* brass candle sconces: two arms, silk shades, a pool of light on the damask */
const shadeM = std({ color:'#f1dcb4', emissive:'#ffb45a', emissiveIntensity:.85, roughness:.9, envMapIntensity:.1 });
K.shade = kit(shadeM);
const candleM = std({ color:'#f4ecdc', roughness:.6, emissive:'#5a3a18', emissiveIntensity:.3 });
K.candle = kit(candleM);
function sconce(at, x, y){
  K.gilt.at = K.shade.at = K.candle.at = at;
  K.gilt.put(new THREE.CylinderGeometry(.07, .07, .02, 20), x, y, .01, Math.PI / 2);                  // back plate
  K.gilt.put(new THREE.SphereGeometry(.03, 12, 8), x, y - .1, .03);
  K.gilt.box(.025, .2, .025, x, y - .02, .03);
  for (const s of [-1, 1]){
    K.gilt.put(new THREE.TorusGeometry(.09, .008, 6, 14, Math.PI), x + s * .09, y - .06, .07, 0, 0, s > 0 ? Math.PI : 0);
    K.gilt.put(new THREE.CylinderGeometry(.03, .022, .02, 14), x + s * .18, y - .05, .07);          // drip pan
    K.candle.put(new THREE.CylinderGeometry(.011, .011, .08, 10), x + s * .18, y, .07);
    K.shade.put(new THREE.CylinderGeometry(.045, .075, .09, 18, 1, true), x + s * .18, y + .07, .07);
    glowBit(at, x + s * .18, y + .05, .07, .014, .022, .014);
  }
  wallGlow(at, x, y + .12, .95, 1.25);
  K.gilt.at = K.shade.at = K.candle.at = null;
}
[-2.59, 2.59].forEach(x => {
  sconce(WALLS.back, x, 2.05);
  const l = new THREE.PointLight('#ffb268', 2.4, 4.5, 1.6); l.position.set(x, 2.1, -RD / 2 + .35); scene.add(l);
});

/* the house portrait: the real dog, oil-on-canvas look, heavy gilt frame */
const portraitTex = canvasTex(512, 660, (g, w, h) => {
  const gr = g.createRadialGradient(w * .5, h * .42, 20, w * .5, h * .5, h * .7);
  gr.addColorStop(0, '#6a4a2a'); gr.addColorStop(.55, '#2e1c10'); gr.addColorStop(1, '#0e0805'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 2200; i++){ g.strokeStyle = `rgba(${Math.random() < .5 ? '0,0,0' : '255,210,150'},${rnd(0,.05)})`; g.lineWidth = rnd(1, 3); const x = rnd(0, w), y = rnd(0, h); g.beginPath(); g.moveTo(x, y); g.lineTo(x + rnd(-14, 14), y + rnd(-6, 6)); g.stroke(); }
  g.fillStyle = 'rgba(80,20,20,.55)'; g.beginPath(); g.moveTo(0, h); g.lineTo(0, h * .62); g.quadraticCurveTo(w * .25, h * .55, w * .3, h); g.fill(); // a drape painted behind the sitter
});
const portrait = add(new THREE.Mesh(new THREE.PlaneGeometry(.86, 1.11), std({ map:portraitTex, roughness:.55, envMapIntensity:.3 })), -3.65, 1.92, -RD / 2 + .05, false, true);
{ const img = new Image(); img.onload = () => {
  const g = portraitTex.image.getContext('2d'), w = 512, h = 660;
  g.drawImage(img, 120, 0, 800, 1010, 46, 110, 420, 530);                 // head and shoulders
  const v = g.createRadialGradient(w / 2, h * .42, h * .25, w / 2, h * .5, h * .72); v.addColorStop(0, 'rgba(10,5,2,0)'); v.addColorStop(1, 'rgba(10,5,2,.75)');
  g.fillStyle = v; g.fillRect(0, 0, w, h); g.fillStyle = 'rgba(120,70,20,.12)'; g.fillRect(0, 0, w, h); // varnish
  portraitTex.needsUpdate = true;
}; img.src = 'assets/dog.webp'; }
K.gilt.at = WALLS.back; ornateFrame(K.gilt, 1.12, 1.37, -3.65, 1.92, .05, .12, .09);
picLight(WALLS.back, -3.65, 2.72, .6, .9);
add(plaque('TOFEE', .7), -3.65, 1.15, -RD / 2 + .045, false, false);

/* Picture window overlooking Seattle. The frame projects beyond the wainscot. */
const glassPane = skyline(4.12,2.04,LITE);
{
  const WX=0, WY=1.88, WW=4.12, WH=2.04;
  add(glassPane, WX, WY, -RD/2+.14, false, false);
  const sky = new THREE.SpotLight('#92bbff', 26, 9, .99, .65, 1.75);
  sky.position.set(0,2.42,-4.24);
  sky.target.position.set(.15,.38,-.55);
  scene.add(sky,sky.target);
  K.wood.at = K.gilt.at = K.velvet.at = WALLS.back;
  ornateFrame(K.wood,WW+.18,WH+.16,WX,WY,.14,.09,.12);
  for (const sign of [-1,1]){
    K.wood.box(.038,WH,.045,sign*1.47,WY,.17);
    K.gilt.box(.006,WH,.006,sign*1.47,WY,.195);
    K.gilt.box(WW,.012,.023,0,WY+sign*(WH/2-.012),.16);
  }
  K.wood.box(WW,.035,.045,WX,2.66,.17);
  K.wood.box(WW+.28,.065,.34,WX,.78,.17);
  K.gilt.box(WW+.28,.009,.012,WX,.78,.342);
  K.gilt.put(new THREE.CylinderGeometry(.018,.018,WW+.9,12),WX,3.04,.24,0,0,Math.PI/2);
  /* drapes: pleated planes, gathered with a tassel tie-back */
  for (const s of [-1, 1]){
    const dg = new THREE.PlaneGeometry(.6, 3.0, 48, 30), pa = dg.attributes.position;
    for (let i = 0; i < pa.count; i++){
      const u = pa.getX(i) / .6 + .5, v = pa.getY(i) / 3 + .5;           // u across, v up
      const gather = 1-.52*Math.exp(-(((v-.42)/.16)**2));   // narrowed at the tie-back
      const x = (u - .5) * .6 * gather;
      pa.setX(i, x + (s < 0 ? -1 : 1) * (1 - gather) * .1); pa.setZ(i, Math.sin(u * Math.PI * 9 + v*.6) * .043 * (1.2 - v * .4) + .1);
    }
    dg.computeVertexNormals();
    K.velvet.put(dg, WX + s * (WW / 2 + .2), 1.5, .18);
    K.gilt.put(new THREE.TorusGeometry(.16, .012, 6, 24), WX + s * (WW / 2 + .25), 1.25, .28, Math.PI / 2, 0, 0, 1, .44, 1);
    K.gilt.put(new THREE.ConeGeometry(.03, .12, 10), WX + s * (WW / 2 + .26), 1.12, .28);
  }
  K.velvet.box(WW + .7, .18, .06, WX, 2.99, .33);                // pelmet
  K.gilt.box(WW + .72, .025, .07, WX, 2.9, .33);
  K.wood.at = K.gilt.at = K.velvet.at = null;
}
K.velvet.at = K.gilt.at = K.wood.at = null;

/* ---------------- salon: crystal chandelier over the table ---------------- */
{
  const Y = 2.62; // the arms' level; the table lamp's cord runs up through the stem
  K.gilt.put(new THREE.CylinderGeometry(.34, .36, .03, 40), 0, RH - .015, 0);                 // ceiling medallion
  K.gilt.put(new THREE.TorusGeometry(.3, .02, 8, 40), 0, RH - .035, 0, Math.PI / 2);
  K.gilt.put(new THREE.CylinderGeometry(.022, .022, RH - Y - .05, 12), 0, (RH + Y) / 2 + .02, 0);
  const knobPts = [[0,0],[.05,.01],[.08,.05],[.06,.1],[.03,.13],[.045,.17],[.02,.2],[0,.21]].map(([r, y]) => new THREE.Vector2(r, y));
  K.gilt.put(new THREE.LatheGeometry(knobPts, 18), 0, Y + .3, 0);
  const bowlPts = [[0,-.16],[.04,-.15],[.1,-.1],[.14,-.03],[.13,.02],[.06,.05],[.03,.08],[0,.09]].map(([r, y]) => new THREE.Vector2(r, y));
  K.gilt.put(new THREE.LatheGeometry(bowlPts, 24), 0, Y, 0);
  K.gilt.put(new THREE.TorusGeometry(.3, .01, 6, 40), 0, Y - .06, 0, Math.PI / 2);
  const N = 8, R = .44, tips = [];
  for (let i = 0; i < N; i++){
    const a = i / N * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    const curve = new THREE.CatmullRomCurve3([[.06, 0], [.2, -.1], [.36, -.08], [R, .02], [R, .07]].map(([r, y]) => new THREE.Vector3(c * r, Y + y, s * r)));
    K.gilt.put(new THREE.TubeGeometry(curve, 16, .011, 6), 0, 0, 0);
    K.gilt.put(new THREE.CylinderGeometry(.045, .03, .02, 14), c * R, Y + .08, s * R);       // bobeche
    K.candle.put(new THREE.CylinderGeometry(.013, .013, .09, 10), c * R, Y + .13, s * R);
    glowBit(null, c * R, Y + .2, s * R, .016, .028, .016);
    tips.push(new THREE.Vector3(c * R, Y + .07, s * R));
  }
  /* crystals: festoons between the arms, drops under each cup, a ring of prisms under the bowl */
  const pts = [];
  for (let i = 0; i < N; i++){
    const p0 = tips[i], p1 = tips[(i + 1) % N];
    for (let k = 1; k < 8; k++){ const t = k / 8, p = p0.clone().lerp(p1, t); p.multiplyScalar(1); p.y -= Math.sin(t * Math.PI) * .12; pts.push([p, .8]); }
    for (let k = 0; k < 3; k++) pts.push([p0.clone().setY(p0.y - .05 - k * .045), k === 2 ? 1.6 : 1]);
    const a = (i + .5) / N * Math.PI * 2; for (let k = 0; k < 4; k++) pts.push([new THREE.Vector3(Math.cos(a) * .18, Y - .17 - k * .05, Math.sin(a) * .18), k === 3 ? 1.5 : .9]);
  }
  for (let i = 0; i < 16; i++){ const a = i / 16 * Math.PI * 2; pts.push([new THREE.Vector3(Math.cos(a) * .3, Y - .1, Math.sin(a) * .3), 1.1]); }
  const crystal = new THREE.InstancedMesh(new THREE.OctahedronGeometry(.016), std({ color:'#fff6e8', metalness:.3, roughness:.05, emissive:'#ffdca0', emissiveIntensity:.35, envMapIntensity:2.4 }), pts.length);
  const m4 = new THREE.Matrix4();
  pts.forEach(([p, s], i) => { crystal.setMatrixAt(i, m4.compose(p, new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rnd(0, 3), 0)), new THREE.Vector3(s, s * 1.5, s))); });
  scene.add(crystal);
  const chand = new THREE.PointLight('#ffcf8f', 3, 8, 1.5); chand.position.set(0, Y + .05, 0); scene.add(chand);
}

/* ---------------- salon: the bar (left wall) ---------------- */
const marbleTex = (base, vein, n) => canvasTex(512, 512, (g, w, h) => {
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 2500; i++){ g.fillStyle = `rgba(${Math.random() < .5 ? '0,0,0' : '255,255,255'},${rnd(0,.04)})`; g.beginPath(); g.arc(rnd(0,w), rnd(0,h), rnd(2, 12), 0, Math.PI * 2); g.fill(); }
  for (let i = 0; i < n; i++){ g.strokeStyle = vein; g.globalAlpha = rnd(.25, .7); g.lineWidth = rnd(.6, 2.4); let x = rnd(-50, w), y = rnd(0, h); g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 14; k++){ x += rnd(10, 50); y += rnd(-30, 30); g.lineTo(x, y); } g.stroke(); }
  g.globalAlpha = 1;
});
const tapHandles = [], tapOffset = .23;
const darkMarbleM = std({ map:marbleTex('#0f1512', '#c9a24a', 14), roughness:.24, envMapIntensity:.7 });
const creamMarbleM = std({ map:marbleTex('#d9cfbf', '#8a7a6a', 18), roughness:.22, envMapIntensity:.6 });
const clubLeatherM = std({ color:'#4a1a0e', roughness:.5, envMapIntensity:.55 });
K.marble = kit(darkMarbleM); K.cream = kit(creamMarbleM); K.leather = kit(clubLeatherM);
const glassM = std({ color:'#e8f0ff', roughness:.05, metalness:.1, transparent:true, opacity:.28, envMapIntensity:1.6, depthWrite:false });
K.glass = kit(glassM);
const greenGlassM = std({ color:'#1f5a3a', emissive:'#2f8a50', emissiveIntensity:.9, roughness:.25, metalness:.2 });
K.green = kit(greenGlassM);
{
  const at = WALLS.left; K.wood.at = K.gilt.at = K.marble.at = K.glass.at = K.green.at = K.leather.at = at;
  const BX = -2.1, BL = 3.2;              // wall-space centre and length (world z 0.5 … 3.7)
  /* back bar: cabinet, smoked mirror, shelves, cornice */
  K.wood.box(BL, .55, .32, BX, .275, .16);
  for (let i = 0; i < 6; i++){ const x = BX - BL / 2 + BL / 12 + i * BL / 6; K.gilt.box(BL / 6 - .1, .012, .005, x, .47, .322); K.gilt.box(BL / 6 - .1, .012, .005, x, .08, .322); }
  K.marble.box(BL + .04, .03, .34, BX, .565, .17);
  // A ribbed bronze-glass lightbox in each bay. Bake the strip lighting and
  // contact shadows into one repeated map rather than adding 16 point lights.
  const bronze = canvasTex(384,192,(g,w,h)=>{
    const light = g.createLinearGradient(0,0,0,h);
    for (const [at,colour] of [[0,'#53250e'],[.07,'#d9934f'],[.25,'#88512d'],[.58,'#42251a'],[.86,'#b57336'],[.98,'#ffd27e'],[1,'#482007']])
      light.addColorStop(at,colour);
    g.fillStyle=light; g.fillRect(0,0,w,h);
    for(let x=0;x<w;x+=8){
      g.fillStyle='rgba(17,7,2,.32)'; g.fillRect(x,0,2,h);
      g.fillStyle='rgba(255,200,124,.11)'; g.fillRect(x+3,0,1,h);
    }
    const edge=g.createLinearGradient(0,0,w,0);
    for(const [at,alpha] of [[0,.95],[.12,.25],[.48,0],[.88,.25],[1,.95]])
      edge.addColorStop(at,'rgba(16,6,2,'+alpha+')');
    g.fillStyle=edge; g.fillRect(0,0,w,h);
  });
  const panels=kit(new THREE.MeshBasicMaterial({map:bronze, color:0xe3be9a}));
  panels.at=at;
  const shelfRows = [.58,.965,1.365,1.765];
  for(let i=0;i<4;i++) {
    const x=BX + (i-1.5)*.8;
    for(const y of shelfRows){
      const h=y>1.7?.27:.395;
      panels.put(plane,x,y+h/2,.032,0,0,0,.78,h,1);
      K.gilt.put(new THREE.CylinderGeometry(.0035,.0035,.75,7),x,y+.043,.207,0,0,Math.PI/2);
      for(const side of [-1,1]){
        K.gilt.put(new THREE.CylinderGeometry(.005,.006,.048,7),x+side*.32,y+.024,.207);
        K.gilt.put(new THREE.SphereGeometry(.007,8,5),x+side*.32,y+.048,.207);
      }
    }
  }
  panels.done();
  for(const sy of [.95,1.35,1.75]){
    K.wood.box(BL,.03,.22,BX,sy,.11);
    K.gilt.box(BL,.008,.009,BX,sy-.008,.222);
    glowBit(at,BX,sy-.016,.176,BL*.48,.002,.004);
  }
  const column = new THREE.CylinderGeometry(.028,.031,1.31,12);
  for (let i=0;i<=4;i++){
    const x=BX-BL/2+i*BL/4;
    K.wood.box(.062,1.5,.235,x,1.32,.12);
    K.wood.put(column,x,1.30,.232);
    for(const y of [.61,.93,1.33,1.73,1.99]){
      K.gilt.put(new THREE.CylinderGeometry(.034,.036,.016,12),x,y,.232);
      K.wood.box(.08,.049,.079,x,y-.033,.224);
    }
  }
  K.wood.box(BL+.15,.14,.3,BX,2.1,.15);
  K.gilt.box(BL+.16,.012,.31,BX,2.035,.155);
  K.wood.box(BL+.23,.042,.36,BX,2.19,.18);
  K.gilt.box(BL+.25,.008,.36,BX,2.215,.18);
  for(let i=0;i<40;i++) K.wood.box(.051,.046,.042,BX+(i-19.5)*.082,2.14,.316);
  // Inverted wine glasses resting on two brass racks in the outer bays.
  const bowl = new THREE.LatheGeometry([[0,.068],[.02,.072],[.032,.089],[.034,.106],[.026,.145]].map(([r,y])=>new THREE.Vector2(r,y)),12);
  for(const x of [BX-1.2,BX+1.2]){
    for(const z of [.117,.143]) K.gilt.box(.64,.006,.012,x,1.318,z);
    for(const sign of [-1,1]) K.gilt.box(.014,.021,.054,x+sign*.314,1.326,.13);
    for(let i=0;i<6;i++){
      const u=x+(i-2.5)*.096;
      K.glass.put(new THREE.CylinderGeometry(.027,.026,.004,12),u,1.325,.13);
      K.glass.put(new THREE.CylinderGeometry(.0025,.0025,.067,8),u,1.29,.13);
      K.glass.put(bowl,u,1.325,.13,Math.PI);
      K.glass.put(new THREE.TorusGeometry(.026,.0014,5,12),u,1.18,.13,Math.PI/2);
    }
  }
  /* bottles */
  const bottlePts = [[0,0],[.028,0],[.03,.01],[.03,.11],[.026,.13],[.012,.15],[.01,.2],[.012,.205],[0,.21]].map(([r, y]) => new THREE.Vector2(r, y));
  /* real bottles on the back bar: each one a brand, labelled from one atlas, all labels merged into one mesh */
  const BRANDS = [
    ['JAMESON', 'IRISH WHISKEY', '#2f4a2a', '#efe6cf', '#1d3a20'], ['JOHNNIE WALKER', 'BLACK LABEL', '#2a1c10', '#141210', '#d6b25e'],
    ['THE MACALLAN', 'SHERRY OAK · 12', '#7a4410', '#f4efe4', '#5a2a10'], ['HENDRICK’S', 'GIN', '#1c1410', '#efe6cf', '#141414'],
    ['BOMBAY', 'SAPPHIRE', '#2b5db0', '#d7e6f7', '#123a7a'], ['TANQUERAY', 'LONDON DRY GIN', '#1f5a30', '#ece4cc', '#9c1b1b'],
    ['CAMPARI', 'MILANO', '#a0101c', '#f2efe8', '#a0101c'], ['APEROL', 'APERITIVO', '#e8641a', '#f7f1e2', '#c43c12'],
    ['GREY GOOSE', 'VODKA', '#dfe6ea', '#2a4d7a', '#ffffff'], ['DON JULIO', 'BLANCO', '#e3dfd2', '#1d1d1d', '#d8c48a'],
    ['MAKER’S MARK', 'BOURBON', '#6a3010', '#efe2c4', '#1d1d1d'], ['TAYLOR’S', 'TAWNY PORT · 10', '#2a0c10', '#f0e6d0', '#7a1020'],
  ];
  const AC = 4, AR = 3, CW = 256, CH = 160;
  const atlas = canvasTex(AC * CW, AR * CH, (g) => BRANDS.forEach(([name, sub, , bg, ink], i) => {
    const x = (i % AC) * CW, y = Math.floor(i / AC) * CH;
    g.fillStyle = bg; g.fillRect(x, y, CW, CH); g.strokeStyle = ink; g.lineWidth = 3; g.strokeRect(x + 10, y + 10, CW - 20, CH - 20);
    g.fillStyle = ink; g.textAlign = 'center'; g.textBaseline = 'middle';
    let fs = 40; g.font = `800 ${fs}px "Plus Jakarta Sans", system-ui, sans-serif`; while (g.measureText(name).width > CW - 44 && fs > 18){ fs -= 2; g.font = `800 ${fs}px "Plus Jakarta Sans", system-ui, sans-serif`; }
    g.fillText(name, x + CW / 2, y + CH / 2 - 10); g.font = '600 17px Inter, system-ui, sans-serif'; g.fillText(sub, x + CW / 2, y + CH / 2 + 28);
  }));
  const spots=[];
  shelfRows.forEach((y,row)=>{
    for(let bay=0;bay<4;bay++){
      const x=BX+(bay-1.5)*.8;
      const count=row===1 && (bay===0 || bay===3) ? 0 : [6,7,5,7][(bay+row)%4];
      for(let n=0;n<count;n++){
        const brand=(bay*3+row+Math.floor(n/2))%BRANDS.length;
        spots.push([x+(n-(count-1)/2)*.093, y, .119+rnd(-.022,.022),brand]);
      }
    }
  });
  const bottles = new THREE.InstancedMesh(new THREE.LatheGeometry(bottlePts, 14), std({color:'#ffffff',roughness:.18,metalness:.15,envMapIntensity:.9,emissive:'#391800',emissiveIntensity:.19}), spots.length);
  const closures = new THREE.InstancedMesh(new THREE.CylinderGeometry(.0128,.0128,.026,10), std({metalness:.65,roughness:.28}), spots.length);
  const m4 = new THREE.Matrix4(), col = new THREE.Color(), labels = [];
  spots.forEach(([x,y,z,b],i)=>{
    const h=[1.03,1.14,1.06,.88,1.14,1.1,1.05,1,1.19,.86,1,1.1][b];
    const r=[1.14,.94,1.02,1.26,.93,1,1,1,.85,1.24,1.14,.97][b];
    m4.compose(new THREE.Vector3(x,y,z),new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),rnd(-.23,.23)),new THREE.Vector3(r,h,r)).premultiply(at);
    bottles.setMatrixAt(i,m4);
    bottles.setColorAt(i,col.set(BRANDS[b][2]));
    closures.setMatrixAt(i,m4.clone().multiply(new THREE.Matrix4().makeTranslation(0,.201,0)));
    closures.setColorAt(i,col.set(['#b58a42','#35211c','#973318','#d6b777'][b%4]));
    const lg = new THREE.CylinderGeometry(.0306, .0306, .058, 16, 1, true, -Math.PI * .42, Math.PI * .84); lg.translate(0, .066, 0);
    const uv = lg.attributes.uv, cx = b % AC, cy = Math.floor(b / AC);
    for (let k = 0; k < uv.count; k++) uv.setXY(k, (cx + uv.getX(k)) / AC, 1 - (cy + 1) / AR + uv.getY(k) / AR);
    lg.applyMatrix4(m4); labels.push(lg);
  });
  scene.add(bottles,closures);
  scene.add(new THREE.Mesh(mergeGeometries(labels), std({ map:atlas, roughness:.65, envMapIntensity:.3 })));
  /* the beer taps: a brass T-bar on the counter with a Guinness and a Super Bock handle */
  const tapBadge = (bg, ink, text, star) => canvasTex(64, 256, (g, w, h) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h); g.strokeStyle = ink; g.lineWidth = 3; g.strokeRect(5, 5, w - 10, h - 10);
    g.save(); g.translate(w / 2, h / 2); g.rotate(-Math.PI / 2); g.fillStyle = ink; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '800 30px "Plus Jakarta Sans", system-ui, sans-serif'; g.fillText(text, 0, 2); g.restore();
    if (star){ g.fillStyle = '#e8c45a'; g.beginPath(); for (let k = 0; k < 10; k++){ const r = k % 2 ? 6 : 14, a = -Math.PI / 2 + k * Math.PI / 5; g.lineTo(w / 2 + Math.cos(a) * r, 28 + Math.sin(a) * r); } g.fill(); }
  });
  const brass = std({ color:'#c9a24a', metalness:1, roughness:.25 }), black = std({ color:'#0d0b0a', roughness:.4 });
  const TX = -4.20, TY = .6;
  const tapG = new THREE.Group(); tapG.position.z = -tapOffset; scene.add(tapG);
  const tp = (geo, m, x, y, z, rx = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.x = rx; tapG.add(o); return o; };
  tp(new THREE.CylinderGeometry(.03, .036, .02, 20), brass, TX, TY + .01, 2.1);
  tp(new THREE.CylinderGeometry(.016, .016, .26, 14), brass, TX, TY + .14, 2.1);
  tp(new THREE.CylinderGeometry(.014, .014, .3, 14), brass, TX, TY + .27, 2.1, Math.PI / 2);
  for (const [z, bg, ink, text, star] of [[1.98, '#0d0b0a', '#efe2c4', 'GUINNESS', false], [2.22, '#c8102e', '#ffffff', 'SUPER BOCK', true]]){
    tp(new THREE.CylinderGeometry(.007, .006, .06, 10), brass, TX + .03, TY + .24, z);
    tp(new THREE.BoxGeometry(.05, .012, .012), brass, TX + .015, TY + .27, z);
    const h = new THREE.Mesh(new THREE.BoxGeometry(.02, .13, .026), [std({ map:tapBadge(bg, ink, text, star), roughness:.35 }), black, black, black, black, black]);
    const lever = new THREE.Group(); lever.position.set(TX,TY+.27,z);
    h.position.y=.08; lever.add(h); tapG.add(lever); tapHandles.push(lever);
    tp(new THREE.CylinderGeometry(.012,.012,.012,12),brass,TX+.03,TY+.214,z);
  }
  /* the counter: panelled walnut, black-and-gold marble top, brass foot rail */
  const CZ = .92;
  K.wood.box(BL, .56, .36, BX, .28, CZ);
  for (let i = 0; i < 6; i++){ const x = BX - BL / 2 + BL / 12 + i * BL / 6; K.wood.box(BL / 6 - .12, .36, .02, x, .3, CZ + .19); K.gilt.box(BL / 6 - .1, .01, .025, x, .49, CZ + .19); K.gilt.box(BL / 6 - .1, .01, .025, x, .11, CZ + .19); }
  for(let panel=0;panel<6;panel++){
    const x=BX+(panel-2.5)*BL/6;
    for(let rib=-6;rib<=6;rib++)
      K.wood.put(new THREE.CylinderGeometry(.013,.013,.344,8),x+rib*.03,.3,CZ+.203);
    for(const s of [-1,1]) K.gilt.box(.007,.39,.007,x+s*.214,.30,CZ+.204);
  }
  K.wood.box(BL+.04,.045,.412,BX,.536,CZ+.014);
  K.gilt.box(BL+.05,.01,.42,BX,.557,CZ+.014);
  K.marble.put(new RoundedBoxGeometry(BL+.1,.04,.46,2,.009),BX,.58,CZ+.03);
  K.gilt.box(BL+.08,.005,.008,BX,.574,CZ+.258);
  // Slatted spill tray below both tap outlets and round leather coasters.
  K.wood.box(.4,.003,.14,BX+tapOffset,.601,.843);
  for(let i=-14;i<=14;i++) K.gilt.box(.004,.003,.128,BX+tapOffset+i*.013,.603,.843);
  for(const x of [BX,BX-.55,BX+.56]){
    K.leather.put(new THREE.CylinderGeometry(.062,.062,.004,32),x,.602,1.07);
    K.gilt.put(new THREE.TorusGeometry(.056,.0016,5,32),x,.604,1.07,Math.PI/2);
  }
  K.gilt.put(new THREE.CylinderGeometry(.012, .012, BL, 10), BX, .08, CZ + .3, 0, 0, Math.PI / 2);
  for (let i = 0; i <= 5; i++) K.gilt.box(.012, .07, .1, BX - BL / 2 + .1 + i * (BL - .2) / 5, .06, CZ + .24);
  /* on the counter: brass bar lamps with green shades, glasses, a decanter */
  for (const x of [BX - 1.05, BX + 1.05]){
    K.gilt.put(new THREE.CylinderGeometry(.05, .06, .015, 16), x, .608, CZ - .05); K.gilt.box(.012, .2, .012, x, .71, CZ - .05);
    K.green.put(new THREE.SphereGeometry(.09, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2), x, .79, CZ - .05, 0, 0, 0, 1, .55, .6);
    K.gilt.put(new THREE.TorusGeometry(.09,.003,6,24),x,.79,CZ-.05,Math.PI/2,0,0,1,.6,1);
    K.gilt.put(new THREE.SphereGeometry(.009,10,6),x,.84,CZ-.05);
    K.gilt.put(new THREE.CylinderGeometry(.016,.027,.038,10),x,.63,CZ-.05);
    glowBit(at, x, .78, CZ - .05, .03, .012, .02);
    K.glow.at=at; K.glow.put(plane,x,.601,CZ+.012,-Math.PI/2,0,0,.61,.32,1); K.glow.at=null;
    wallGlow(at,x,.795,.33,.19,CZ+.008);
    floorGlow(...(() => { const p = new THREE.Vector3(x, 0, CZ + .5).applyMatrix4(at); return [p.x, p.z]; })(), 1.1, 1.1);
  }
  const tumbler = new THREE.CylinderGeometry(.022, .019, .045, 12);
  for (const [x, z] of [[-1.4, .04], [-.5, .1], [-.42, .02], [.6, .08]]) K.glass.put(tumbler, BX + x, .623, CZ + z);
  const decPts = [[0,0],[.04,0],[.05,.04],[.045,.08],[.016,.1],[.014,.14],[.022,.15],[0,.16]].map(([r, y]) => new THREE.Vector2(r, y));
  const spirits=kit(std({color:'#a94b0b',roughness:.18,metalness:.08}));
  spirits.at=at;
  const decX=BX-.72;
  K.glass.put(new THREE.LatheGeometry(decPts, 12),decX,.6,CZ);
  K.glass.put(new THREE.OctahedronGeometry(.024),decX,.771,CZ);
  spirits.put(new THREE.CylinderGeometry(.042,.038,.062,12),decX,.636,CZ);
  K.gilt.put(new THREE.CylinderGeometry(.016,.016,.009,12),decX,.728,CZ);
  for(const x of [-1.4,-.5,-.42,.6]) spirits.put(new THREE.CylinderGeometry(.018,.017,.017,12),BX+x,.613,CZ+(x===-1.4?.04:x===-.5?.1:x===-.42?.02:.08));
  spirits.done();
  K.marble.at = null;
  K.wood.at = K.gilt.at = K.glass.at = K.green.at = K.leather.at = null;
  /* bar stools */
  for (const z of [1.0, 2.1, 3.2]){
    const x = -3.56;
    K.gilt.put(new THREE.CylinderGeometry(.11, .13, .02, 18), x, .01, z); K.gilt.put(new THREE.CylinderGeometry(.018, .02, .32, 10), x, .17, z);
    K.gilt.put(new THREE.TorusGeometry(.09, .008, 6, 20), x, .14, z, Math.PI / 2);
    K.wood.put(new THREE.CylinderGeometry(.141,.13,.024,24),x,.321,z);
    K.leather.put(new THREE.LatheGeometry([[0,0],[.136,0],[.143,.01],[.143,.037],[.134,.051],[.114,.057],[0,.06]].map(([r,y])=>new THREE.Vector2(r,y)),28),x,.33,z);
    K.gilt.put(new THREE.TorusGeometry(.141,.003,6,28),x,.34,z,Math.PI/2);
    for(let i=0;i<16;i++){
      const a=i*Math.PI/8;
      K.gilt.put(new THREE.SphereGeometry(.004,6,4),x+.143*Math.sin(a),.349,z+.143*Math.cos(a));
    }
    ENV_COLLIDERS.push({ x, z, r:.2 });
  }
  for (let z = .6; z <= 3.61; z += .3){ ENV_COLLIDERS.push({ x:-4.08, z, r:.3 }, { x:-4.5, z, r:.3 }); }
  const barLight = new THREE.PointLight('#ffd0a0', 1.75, 3.3, 1.7); barLight.position.set(-3.95, 1.51, 2.28); scene.add(barLight);
  wallGlow(at, BX, 1.35, BL * 1.05, 1.6, .02);
}

/* ---------------- salon: fireplace and club chairs (right wall) ---------------- */
{
  const at = WALLS.right, FX = 1.9;     // wall-space x = world z
  K.cream.at = K.marble.at = K.gilt.at = K.wood.at = at;
  for (const s of [-1, 1]){ K.cream.box(.26, .86, .26, FX + s * .62, .43, .13); K.cream.box(.3, .06, .3, FX + s * .62, .86, .14); K.cream.box(.3, .05, .3, FX + s * .62, .025, .14); }
  K.cream.box(1.5, .18, .26, FX, .95, .13);                       // frieze
  K.gilt.put(new THREE.SphereGeometry(.06, 14, 10), FX, .95, .26, 0, 0, 0, 1.6, 1, .4); // cartouche
  K.cream.box(1.72, .05, .38, FX, 1.065, .19);                     // mantel shelf
  K.cream.box(1.62, .03, .34, FX, 1.03, .17);
  K.marble.box(1.8, .03, .6, FX, .015, .3);                         // hearth
  // Bring the brick lining forward of the continuous walnut wainscot.
  const brick = canvasTex(512,384,(ctx,w,h)=>{
    ctx.fillStyle='#100d0b';ctx.fillRect(0,0,w,h);
    for(let row=0;row<12;row++) for(let col=-1;col<6;col++){
      const x=col*96+row%2*48,y=row*32;
      ctx.fillStyle='hsl(16,28%,'+rnd(8,16)+'%)';
      ctx.fillRect(x+1,y+1,94,30);
      ctx.fillStyle='#df9b571c';ctx.fillRect(x+1,y+1,94,1);
    }
    const soot=ctx.createRadialGradient(256,382,60,256,382,378);
    soot.addColorStop(0,'#08070720');soot.addColorStop(1,'#080707e0');
    ctx.fillStyle=soot;ctx.fillRect(0,0,w,h);
  });
  const lining=new THREE.Mesh(new THREE.PlaneGeometry(.985,.815),std({map:brick,roughness:1,envMapIntensity:.05}));
  lining.applyMatrix4(new THREE.Matrix4().makeTranslation(FX,.435,.085).premultiply(at));
  scene.add(lining);
  for(const x of [-.35,-.2,-.05,.1,.25,.4]) K.marble.box(.024,.115,.32,FX+x,.084,.285);
  K.marble.box(.9,.028,.028,FX,.135,.44);
  for(const sign of [-1,1]){
    for(let k=0;k<4;k++) K.cream.box(.022,.69,.045,FX+sign*(.55+k*.045),.435,.268);
    K.cream.box(.285,.036,.29,FX+sign*.62,.79,.145);
    K.cream.box(.285,.036,.29,FX+sign*.62,.092,.145);
  }
  for (const s of [-1, 1]) K.wood.box(.02, .8, .25, FX + s * .48, .43, .12);
  K.gilt.put(new THREE.CylinderGeometry(.012, .012, 1.2, 10), FX, .14, .52, 0, 0, Math.PI / 2); // fender
  K.gilt.box(1.2, .1, .01, FX, .07, .52); for (const s of [-1, 1]) K.gilt.put(new THREE.SphereGeometry(.03, 10, 8), FX + s * .6, .15, .52);
  K.gilt.put(new THREE.CylinderGeometry(.03, .04, .3, 12), FX - .36, .17, .3); K.gilt.put(new THREE.CylinderGeometry(.03, .04, .3, 12), FX + .36, .17, .3); // andirons
  /* mantel clock and candlesticks */
  K.wood.box(.22, .2, .1, FX, 1.19, .2); K.gilt.put(new THREE.CylinderGeometry(.06, .06, .012, 20), FX, 1.2, .256, Math.PI / 2);
  for (const s of [-1, 1]){ K.gilt.put(new THREE.CylinderGeometry(.025, .04, .14, 12), FX + s * .62, 1.16, .2); K.candle.at = at; K.candle.put(new THREE.CylinderGeometry(.011, .011, .08, 10), FX + s * .62, 1.27, .2); K.candle.at = null; glowBit(at, FX + s * .62, 1.33, .2, .012, .022, .012); }
  K.cream.at = K.marble.at = K.gilt.at = K.wood.at = null;
  /* logs + fire */
  const emberM = std({ color:'#1a0c06', emissive:'#a22f0b', emissiveIntensity:.39, roughness:1 });
  const logs = new THREE.Group();
  for (const [x, rz, ry] of [[-.12, 1.45, .2], [.12, 1.7, -.25], [0, 1.57, 0]]){ const l = new THREE.Mesh(new THREE.CylinderGeometry(.05, .055, .55, 10), emberM); l.rotation.set(0, ry, rz); l.position.set(x, .17 + (x === 0 ? .07 : 0), .23); logs.add(l); }
  const flames = fireBed();
  logs.add(flames.bed);
  const dial = clockFace();
  dial.position.set(0,1.2,.264);
  logs.add(dial);
  logs.applyMatrix4(new THREE.Matrix4().makeTranslation(FX, 0, 0).premultiply(at)); scene.add(logs);
  const fireLight = new THREE.PointLight('#ff7a2a', 3, 4.5, 1.6); fireLight.position.copy(new THREE.Vector3(FX, .45, .6).applyMatrix4(at)); scene.add(fireLight);
  flames.bed.children[0].onBeforeRender = () => {
    const t = reducedMotion.matches ? 0 : clock.elapsedTime;
    flames.time.value=t;
    fireLight.intensity=1.82+.18*Math.sin(t*8)+.13*Math.sin(t*19);
    emberM.emissiveIntensity=.29+.06*Math.sin(t*5);
  };
  floorGlow(...(() => { const p = new THREE.Vector3(FX, 0, .9).applyMatrix4(at); return [p.x, p.z]; })(), 1.6, 1.6);
  /* overmantel painting: an original evening landscape */
  const scapeTex = artTex('assets/art/monet-sunrise.webp');   // Monet, Impression, Sunrise (1872)
  const scape = new THREE.Mesh(new THREE.PlaneGeometry(1.16, .87), std({ map:scapeTex, roughness:.55, envMapIntensity:.3 }));
  scape.applyMatrix4(new THREE.Matrix4().makeTranslation(FX, 1.85, .04).premultiply(at)); scene.add(scape);
  K.gilt.at = at; ornateFrame(K.gilt, 1.4, 1.11, FX, 1.85, .05, .12, .09); K.gilt.at = null;
  picLight(at, FX, 2.55, .6, .8);
  /* hearth rug, club chairs, a wine table, a standard lamp */
  const hr = add(new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.9), std({ map:rugTex, bumpMap:LITE ? null : rugTex, bumpScale:.0018, roughness:1, envMapIntensity:.1 })), 3.85, .006, FX, false); hr.rotation.set(-Math.PI / 2, 0, Math.PI / 2);
  const clubChair = (x, z, ry) => {
    K.leather.at = K.wood.at = K.gilt.at = new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0)), new THREE.Vector3(1, 1, 1));
    K.leather.put(new RoundedBoxGeometry(.62, .16, .58, 4, .05), 0, .12, 0);         // base
    K.leather.put(new RoundedBoxGeometry(.44, .08, .46, 4, .035), 0, .23, .04);      // seat cushion
    K.leather.put(new RoundedBoxGeometry(.6, .36, .14, 4, .06), 0, .36, -.23, -.12); // rolled back
    for (const s of [-1, 1]) K.leather.put(new RoundedBoxGeometry(.11, .26, .56, 4, .05), s * .27, .27, 0);
    for (const s of [-1, 1]) for (const t of [-1, 1]) K.wood.put(new THREE.CylinderGeometry(.022, .016, .05, 8), s * .26, .025, t * .24);
    const stud = new THREE.SphereGeometry(.008, 6, 4);
    for (let i = 0; i < 14; i++){ for (const s of [-1, 1]) K.gilt.put(stud, s * .33, .36, -.25 + i * .038); }
    K.leather.at = K.wood.at = K.gilt.at = null;
    ENV_COLLIDERS.push({ x, z, r:.36 });
  };
  clubChair(3.72, .95, Math.atan2(.6, 1)); clubChair(3.72, 2.85, Math.atan2(.6, -1));
  K.wood.put(new THREE.CylinderGeometry(.17, .17, .025, 24), 3.3, .3, FX); K.wood.put(new THREE.CylinderGeometry(.025, .03, .28, 10), 3.3, .15, FX); K.wood.put(new THREE.CylinderGeometry(.11, .13, .02, 18), 3.3, .01, FX);
  K.wood.box(.12, .04, .08, 3.28, .332, FX - .04); K.glass.put(new THREE.CylinderGeometry(.022, .019, .045, 12), 3.36, .335, FX + .06);
  ENV_COLLIDERS.push({ x:3.3, z:FX, r:.22 }, { x:4.6, z:FX - .35, r:.35 }, { x:4.6, z:FX + .35, r:.35 });
  wallGlow(WALLS.front, -4.45, 1.35, 1.2, 1.5);
}

/* ---------------- salon: entrance doors and paintings (front wall), palms in the far corners ---------------- */
{
  const at = WALLS.front; K.wood.at = K.gilt.at = K.velvet.at = at;
  const DW = 1.5, DH = 2.45;
  K.wood.box(DW, DH, .04, 0, DH / 2, .02);
  for (const s of [-1, 1]){
    const cx = s * DW / 4;
    for (const [y, h] of [[.55, .7], [1.55, 1.1], [2.25, .26]]){ K.wood.box(DW / 2 - .2, h, .03, cx, y, .05); K.gilt.box(DW / 2 - .18, .012, .035, cx, y + h / 2, .05); K.gilt.box(DW / 2 - .18, .012, .035, cx, y - h / 2, .05); }
    K.gilt.box(.02, .22, .03, s * .06, 1.05, .07); K.gilt.put(new THREE.SphereGeometry(.03, 10, 8), s * .06, 1.05, .1);
  }
  K.wood.box(.02, DH, .06, 0, DH / 2, .05);
  for (const s of [-1, 1]) K.wood.box(.14, DH + .1, .08, s * (DW / 2 + .07), (DH + .1) / 2, .04);
  K.wood.box(DW + .5, .18, .12, 0, DH + .14, .06); K.gilt.box(DW + .52, .02, .13, 0, DH + .05, .065); K.wood.box(DW + .64, .05, .18, 0, DH + .25, .09);
  K.gilt.put(new THREE.SphereGeometry(.1, 16, 10), 0, DH + .38, .08, 0, 0, 0, 1.8, 1, .4);
  /* portière drapes */
  K.gilt.put(new THREE.CylinderGeometry(.016, .016, DW + 1.1, 12), 0, 2.85, .22, 0, 0, Math.PI / 2);
  for (const s of [-1, 1]){
    const dg = new THREE.PlaneGeometry(.55, 2.85, 22, 28), pa = dg.attributes.position;
    for (let i = 0; i < pa.count; i++){ const u = pa.getX(i) / .55 + .5, v = pa.getY(i) / 2.85 + .5; const gather = v > .32 && v < .48 ? .5 + Math.abs(v - .4) * 3 : 1; pa.setX(i, (u - .5) * .55 * gather + s * (1 - gather) * .12); pa.setZ(i, Math.sin(u * Math.PI * 9 + v*.6) * .043 + .12); }
    dg.computeVertexNormals(); K.velvet.put(dg, s * (DW / 2 + .32), 1.425, .06);
    K.gilt.put(new THREE.ConeGeometry(.03, .12, 10), s * (DW / 2 + .4), 1.05, .2);
  }
  K.wood.at = K.gilt.at = K.velvet.at = null;
  sconce(at, -1.75, 2.0); sconce(at, 1.75, 2.0);
  const painting = (x, draw) => {
    const t = typeof draw === 'string' ? artTex(draw) : canvasTex(480, 600, draw), m = new THREE.Mesh(new THREE.PlaneGeometry(.8, 1.0), std({ map:t, roughness:.55, envMapIntensity:.3 }));
    m.applyMatrix4(new THREE.Matrix4().makeTranslation(x, 1.9, .04).premultiply(at)); scene.add(m);
    K.gilt.at = at; ornateFrame(K.gilt, 1.02, 1.22, x, 1.9, .05, .11, .08); K.gilt.at = null; picLight(at, x, 2.62, .5, .8);
  };
  painting(-3.1, 'assets/art/monet-parasol.webp');   // Monet, Woman with a Parasol (1875)
  painting(3.1, 'assets/art/monet-rouen.webp');      // Monet, Rouen Cathedral, sunset (1892–94)
}
{
  /* potted palms in the far corners: one instanced frond mesh, brass jardinières */
  const frondTex = canvasTex(128, 512, (g, w, h) => {
    g.clearRect(0, 0, w, h); g.strokeStyle = '#2f4a1e'; g.lineWidth = 5; g.beginPath(); g.moveTo(w / 2, h); g.lineTo(w / 2, 0); g.stroke();
    for (let y = 20; y < h - 30; y += 9){ const L = (w / 2 - 4) * Math.sin(Math.PI * (1 - y / h) * .95 + .1); for (const s of [-1, 1]){ g.strokeStyle = `hsl(${rnd(95,120)} 45% ${rnd(18,30)}%)`; g.lineWidth = 4; g.beginPath(); g.moveTo(w / 2, y + 8); g.quadraticCurveTo(w / 2 + s * L * .5, y, w / 2 + s * L, y - 10); g.stroke(); } }
  });
  const fg = new THREE.PlaneGeometry(.36, 1.0, 1, 10); fg.translate(0, .5, 0);
  const pa = fg.attributes.position; for (let i = 0; i < pa.count; i++){ const v = pa.getY(i); pa.setZ(i, v * v * .55); }
  fg.computeVertexNormals();
  const centres = [[-4.5, -4.0], [4.5, -4.0]], per = 11;
  const fronds = new THREE.InstancedMesh(fg, std({ map:frondTex, alphaTest:.45, side:THREE.DoubleSide, roughness:.7, envMapIntensity:.2 }), centres.length * per);
  const m4 = new THREE.Matrix4(); let n = 0;
  for (const [x, z] of centres){
    const jar = [[0,0],[.13,0],[.16,.06],[.2,.2],[.19,.34],[.22,.38],[.2,.4],[0,.4]].map(([r, y]) => new THREE.Vector2(r, y));
    K.gilt.put(new THREE.LatheGeometry(jar, 20), x, 0, z);
    for (let i = 0; i < per; i++){ const a = i / per * Math.PI * 2 + rnd(-.2, .2), tilt = rnd(.25, .9), s = rnd(.42, .54); m4.compose(new THREE.Vector3(x, .38, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(-tilt, a, 0, 'YXZ')), new THREE.Vector3(s, s * 1.1, s)); fronds.setMatrixAt(n++, m4); }
    ENV_COLLIDERS.push({ x, z, r:.35 });
  }
  scene.add(fronds);
  /* side-wall sconces flanking the soccer frame and the music corner (glow only, no extra lights) */
  for (const w of [WALLS.left, WALLS.right]) for (const x of [-3.1, -.1]) if (!(w === WALLS.left && x === -3.1)) sconce(w, w === WALLS.left ? -x : x, 2.0); // the soccer TVs hang where the left one would be
}

/* ---------------- side walls: soccer + the music corner ---------------- */
/* museum-style: deep gilt frames with a linen mat and a brass picture light; every mesh in the group keeps its act id */
const FRAME_Y = 2.0; // high enough that the brass plaque clears the chair rail
function framedPicture(draw, label, x, z, ry, act){
  const g = new THREE.Group();
  const pic = canvasTex(600, 520, draw);
  const back = new THREE.Mesh(new THREE.BoxGeometry(1.36, 1.2, .05), std({ color:'#e6dcc6', roughness:.9 })); back.position.z = .005; g.add(back); // linen mat
  const bar = (w, h, px, py, d = .09) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), gildM); m.position.set(px, py, .03); g.add(m); return m; };
  bar(1.56, .12, 0, .66); bar(1.56, .12, 0, -.66); bar(.12, 1.2, -.72, 0); bar(.12, 1.2, .72, 0);
  bar(1.36, .025, 0, .6, .1); bar(1.36, .025, 0, -.6, .1); bar(.025, 1.2, -.66, 0, .1); bar(.025, 1.2, .66, 0, .1);
  const crest = new THREE.Mesh(new THREE.SphereGeometry(.09, 16, 10), gildM); crest.scale.set(1.8, 1, .45); crest.position.set(0, .74, .06); g.add(crest);
  const p = new THREE.Mesh(new THREE.PlaneGeometry(1.05, .91), std({ map:pic, roughness:.6 })); p.position.z = .037; g.add(p); g.userData.pic = p;
  const pl = plaque(label, .95); pl.position.set(0, -.84, .01); g.add(pl);
  /* picture light */
  const arm = new THREE.Mesh(new THREE.BoxGeometry(.02, .02, .2), gildM); arm.position.set(0, .86, .1); g.add(arm);
  const hood = new THREE.Mesh(new THREE.CylinderGeometry(.04, .04, .8, 14, 1, false, 0, Math.PI), gildM); hood.rotation.z = Math.PI / 2; hood.position.set(0, .84, .2); g.add(hood);
  g.position.set(x, FRAME_Y, z); g.rotation.y = ry; scene.add(g);
  g.traverse(o => { if (o.isMesh) o.userData.act = act; });
  g.updateMatrixWorld(true);
  glowBit(g.matrixWorld, 0, .82, .2, .36, .01, .02);
  const at = new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z).add(new THREE.Vector3(Math.sin(ry), 0, Math.cos(ry)).multiplyScalar(-.05)), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0)), new THREE.Vector3(1, 1, 1));
  wallGlow(at, 0, FRAME_Y + .1, 1.6, 1.7);
  return g;
}
const soccerFrame = framedPicture((g, w, h) => {
  g.fillStyle = '#e9dcc4'; g.fillRect(0, 0, w, h);
  g.save(); g.translate(w/2 - 280, 20); g.scale(4, 3.7);
  g.fillStyle = '#1d3a5f'; g.strokeStyle = '#10213a'; g.lineWidth = 1.2; const p = new Path2D('M30 20 L52 9 Q70 24 88 9 L110 20 L132 46 L113 60 L105 52 L105 122 L35 122 L35 52 L27 60 L8 46 Z'); g.fill(p); g.stroke(p);
  g.strokeStyle = '#e0b84a'; g.lineWidth = 3; g.stroke(new Path2D('M52 9 Q70 24 88 9'));
  g.restore();
  g.fillStyle = '#f6ecd9'; g.textAlign = 'center'; g.font = '700 40px Inter, system-ui, sans-serif'; g.fillText('BELLEVUE', w/2, 245); g.fillStyle = '#e0b84a'; g.font = '700 26px Inter, system-ui, sans-serif'; g.fillText('ATHLETIC', w/2, 280);
  g.fillStyle = '#f6ecd9'; g.font = '800 90px "Plus Jakarta Sans", system-ui, sans-serif'; g.fillText('[#]', w/2, 410);
}, 'PICTURES', -RW / 2 + .05, -1.6, Math.PI / 2, 'soccer');
framedPicture((g, w, h) => {
  /* a page of sheet music: five staves of notes on old cream paper */
  g.fillStyle = '#efe4cc'; g.fillRect(0, 0, w, h);
  g.strokeStyle = '#3a2a1a'; g.fillStyle = '#2a1d12'; g.lineWidth = 2;
  for (let st = 0; st < 5; st++){
    const y0 = 50 + st * 92;
    for (let l = 0; l < 5; l++){ g.beginPath(); g.moveTo(30, y0 + l * 11); g.lineTo(w - 30, y0 + l * 11); g.stroke(); }
    g.font = '64px serif'; g.fillText(st % 2 ? '𝄢' : '𝄞', 34, y0 + 46);
    for (let x = 110; x < w - 50; x += 38 + (st * 7 + x) % 17){
      const ny = y0 + 44 - ((x * 7 + st * 13) % 9) * 5.5;
      g.beginPath(); g.ellipse(x, ny, 7, 5, -.4, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.moveTo(x + 6, ny); g.lineTo(x + 6, ny - 34); g.stroke();
    }
  }
}, 'THE MUSIC CORNER', RW / 2 - .05, -1.6, -Math.PI / 2, 'piano');

/* the match ball on a little walnut plinth under its frame */
const ballTex = canvasTex(512, 256, (g, w, h) => {
  g.fillStyle = '#f4f1ea'; g.fillRect(0, 0, w, h); g.fillStyle = '#141414';
  for (let i = 0; i < 12; i++){ const x = (i % 6) * w / 6 + (i < 6 ? 0 : w / 12), y = i < 6 ? h * .3 : h * .7; g.beginPath(); for (let k = 0; k < 5; k++){ const a = k * 2 * Math.PI / 5 - Math.PI / 2; g.lineTo(x + 24 * Math.cos(a), y + 30 * Math.sin(a)); } g.closePath(); g.fill(); }
});
K.wood.put(new THREE.CylinderGeometry(.16, .18, .32, 20), -4.35, .16, -1.6); K.gilt.put(new THREE.CylinderGeometry(.165, .165, .015, 20), -4.35, .32, -1.6); ENV_COLLIDERS.push({ x:-4.35, z:-1.6, r:.24 });
add(new THREE.Mesh(new THREE.SphereGeometry(.11, 40, 24), std({ map:ballTex, roughness:.5 })), -4.35, .44, -1.6);

/* ---------------- the music corner: a black grand piano under the sheet-music frame ---------------- */
/* local frame: keys run along x (bass at -x), the player sits at +z, the body reaches back along -z; the group turns so the tail meets the wall */
const PN = { x0:3.54, z:-1.6, W:.86, L:1.18, bot:.3, keyY:.4, face:Math.PI / 2 };
PN.seat = new THREE.Vector3(PN.x0 - .42, 0, PN.z);
const pianoG = new THREE.Group(); pianoG.position.set(PN.x0, 0, PN.z); pianoG.rotation.y = -Math.PI / 2; scene.add(pianoG);
const PK = { idx:{}, rev:new Map(), white:null, black:null, m4:new THREE.Matrix4(), cW:new THREE.Color('#f4eee0'), cB:new THREE.Color('#141317'), cOnW:new THREE.Color('#f0b941'), cOnB:new THREE.Color('#c8932e') };
{
  const { W, L, bot } = PN, seg = LITE ? 10 : 28, bev = LITE ? 0 : .008;
  const lacquer = LITE ? std({ color:'#0b0a0c', roughness:.22, envMapIntensity:.6 }) : new THREE.MeshPhysicalMaterial({ color:'#0a090b', roughness:.3, clearcoat:1, clearcoatRoughness:.1, envMapIntensity:.55 });
  /* the grand's outline from above: straight bass side, S-curved bentside, rounded tail (shape y = depth into the body) */
  const outline = () => { const s = new THREE.Shape(); s.moveTo(-W / 2, 0); s.lineTo(W / 2, 0); s.lineTo(W / 2, .26); s.bezierCurveTo(W / 2, .5, .04, .56, -.02, .86); s.bezierCurveTo(-.06, 1.06, -.18, L, -.28, L); s.quadraticCurveTo(-W / 2, L, -W / 2, L - .14); s.lineTo(-W / 2, 0); return s; };
  const inset = (s, k) => new THREE.Path(s.getPoints(seg).map(p => new THREE.Vector2(-.06 + (p.x + .06) * (1 - k / W * 2), .5 + (p.y - .5) * (1 - k / L * 2))));
  const extrude = (shape, depth, y, b = bev) => { const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled:b > 0, bevelThickness:b, bevelSize:b, bevelSegments:2, curveSegments:seg }); g.rotateX(-Math.PI / 2); g.translate(0, y, 0); return g; };
  const part = (geo, mat, x = 0, y = 0, z = 0, cast = !LITE) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = cast; m.receiveShadow = true; pianoG.add(m); return m; };
  /* case: a solid lower body, then a rim with the inside cut out so the plate and strings sit below its edge */
  part(extrude(outline(), .15, bot), lacquer);
  const rimS = outline(); rimS.holes.push(inset(rimS, .035));
  part(extrude(rimS, .05, bot + .15), lacquer);
  const top = bot + .2 + bev;
  /* inside: spruce soundboard, the gold iron plate and the strings, all painted on one texture */
  const inner = canvasTex(256, 512, (g, w, h) => {
    g.fillStyle = '#b98a4e'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#c9a24a'; g.fillRect(0, h * .78, w, h * .22); g.fillRect(0, 0, w * .12, h); g.fillRect(w * .1, h * .3, w * .5, 10); g.fillRect(w * .25, h * .55, w * .55, 10);
    g.fillStyle = '#8f6c2c'; for (let i = 0; i < 7; i++){ g.beginPath(); g.ellipse(w * (.22 + i * .1), h * .88, 9, 22, 0, 0, Math.PI * 2); g.fill(); }
    g.strokeStyle = 'rgba(235,228,214,.75)'; g.lineWidth = 1;
    for (let x = 8; x < w - 4; x += 3){ const len = 1 - Math.pow(x / w, .8) * .72; g.beginPath(); g.moveTo(x, h * .97); g.lineTo(x - 6, h * (1 - len * .97)); g.stroke(); }
  });
  inner.repeat.set(1 / W, 1 / L); inner.offset.set(.5, 0);
  const boardS = new THREE.Shape(inset(outline(), .035).getPoints());
  const board = new THREE.ShapeGeometry(boardS); board.rotateX(-Math.PI / 2);
  part(board, std({ map:inner, roughness:.5, metalness:.15 }), 0, bot + .152, 0, false);
  /* the lid: hinged on the straight side, propped open on a stick */
  const lidHinge = new THREE.Group(); lidHinge.position.set(-W / 2, top + .002, 0); lidHinge.rotation.z = .55; pianoG.add(lidHinge);
  const lid = new THREE.Mesh(extrude(outline(), .012, 0, 0), lacquer); lid.position.x = W / 2; lid.castShadow = !LITE; lidHinge.add(lid);
  const B = new THREE.Vector3(W / 2 - .1, top, -.42), T = new THREE.Vector3(-W / 2 + .74 * Math.cos(.55), top + .74 * Math.sin(.55) - .004, -.42);
  const stick = part(new THREE.CylinderGeometry(.006, .006, B.distanceTo(T), 8), lacquer); stick.position.copy(B).add(T).multiplyScalar(.5);
  stick.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), T.clone().sub(B).normalize());
  /* legs on brass casters, and the pedal lyre */
  for (const [x, z] of [[-W / 2 + .07, -.07], [W / 2 - .07, -.07], [-.24, -L + .16]]){
    part(new THREE.CylinderGeometry(.032, .022, bot - .02, LITE ? 8 : 16), lacquer, x, (bot - .02) / 2 + .02, z);
    part(new THREE.CylinderGeometry(.036, .036, .012, LITE ? 8 : 16), gildM, x, bot - .02, z, false);
    part(new THREE.SphereGeometry(.018, 10, 8), gildM, x, .018, z, false);
  }
  for (const sx of [-1, 1]) part(new THREE.BoxGeometry(.014, bot - .06, .02), lacquer, sx * .045, (bot - .06) / 2 + .06, -.05);
  part(new THREE.BoxGeometry(.14, .035, .06), lacquer, 0, .05, -.05);
  for (const x of [-.035, 0, .035]) part(new THREE.BoxGeometry(.014, .006, .05), gildM, x, .06, -.005, false);
  /* keyboard: key bed, cheek blocks, fallboard, and all 88 keys as two instanced meshes */
  const KW = .76, wk = KW / 52, kz = .15;
  part(new THREE.BoxGeometry(KW + .13, .05, kz + .02), lacquer, 0, PN.keyY - .035, kz / 2);
  for (const sx of [-1, 1]) part(new RoundedBoxGeometry(.06, .07, kz + .02, 2, .012), lacquer, sx * (KW / 2 + .035), PN.keyY + .005, kz / 2);
  part(new THREE.BoxGeometry(KW + .01, .06, .03), lacquer, 0, PN.keyY + .03, -.012);
  PK.white = new THREE.InstancedMesh(new THREE.BoxGeometry(wk * .9, .014, kz), std({ color:'#ffffff', roughness:.32, envMapIntensity:.5 }), 52);
  PK.black = new THREE.InstancedMesh(new THREE.BoxGeometry(wk * .56, .016, kz * .6), std({ color:'#ffffff', roughness:.25, envMapIntensity:.6 }), 36);
  PK.rev.set(PK.white, []); PK.rev.set(PK.black, []);
  let wi = 0, bi = 0;
  for (let m = 21; m <= 108; m++){
    const black = [1, 3, 6, 8, 10].includes(m % 12);
    PK.idx[m] = black ? { mesh:PK.black, i:bi++, x:-KW / 2 + wi * wk, y:PN.keyY + .011, z:kz * .3, black } : { mesh:PK.white, i:wi, x:-KW / 2 + (wi++ + .5) * wk, y:PN.keyY, z:kz / 2, black };
    PK.rev.get(PK.idx[m].mesh)[PK.idx[m].i] = m; pianoKey3D(m, false);
  }
  for (const k of [PK.white, PK.black]){ k.receiveShadow = true; pianoG.add(k); }
  /* music desk with a page on it */
  const desk = part(new THREE.BoxGeometry(.48, .13, .012), lacquer, 0, top + .075, -.1); desk.rotation.x = -.22;
  const page = canvasTex(256, 96, (g, w, h) => { g.fillStyle = '#f1e8d2'; g.fillRect(0, 0, w, h); g.strokeStyle = '#3a2a1a'; g.lineWidth = 1; for (const y0 of [14, 54]) for (let l = 0; l < 5; l++){ g.beginPath(); g.moveTo(8, y0 + l * 6); g.lineTo(w - 8, y0 + l * 6); g.stroke(); } g.fillStyle = '#2a1d12'; for (let x = 30; x < w - 10; x += 19){ for (const y0 of [14, 54]){ g.beginPath(); g.ellipse(x, y0 + 4 + (x * 3 % 5) * 4, 3.5, 2.6, -.4, 0, Math.PI * 2); g.fill(); } } });
  const sheet = part(new THREE.PlaneGeometry(.34, .12), std({ map:page, roughness:.8 }), 0, top + .08, -.093, false); sheet.rotation.x = -.22;
  /* the bench: lacquered frame, black leather top, at the same height as the room's armchairs */
  const bench = new THREE.Group(); bench.position.set(0, 0, PN.x0 - PN.seat.x); pianoG.add(bench);
  const bAdd = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = !LITE; m.receiveShadow = true; bench.add(m); };
  bAdd(new RoundedBoxGeometry(.52, .03, .22, 2, .01), lacquer, 0, .09, 0);
  bAdd(new RoundedBoxGeometry(.48, .03, .19, 3, .012), std({ color:'#141214', roughness:.5, envMapIntensity:.4 }), 0, .117, 0);
  for (const [x, z] of [[-.23, -.08], [.23, -.08], [-.23, .08], [.23, .08]]) bAdd(new THREE.CylinderGeometry(.012, .009, .075, 8), lacquer, x, .0375, z);
  pianoG.traverse(o => { if (o.isMesh) o.userData.act = 'piano'; });
  ENV_COLLIDERS.push({ x:PN.x0 + .25, z:PN.z, r:.42 }, { x:PN.x0 + .65, z:PN.z - .12, r:.36 }, { x:PN.x0 + .98, z:PN.z - .22, r:.22 }, { x:PN.seat.x, z:PN.z - .15, r:.15 }, { x:PN.seat.x, z:PN.z + .15, r:.15 });
}
function pianoKey3D(m, down){
  const k = PK.idx[m]; if (!k) return;
  PK.m4.makeRotationX(down ? .06 : 0).setPosition(k.x, k.y - (down ? .004 : 0), k.z);
  k.mesh.setMatrixAt(k.i, PK.m4); k.mesh.instanceMatrix.needsUpdate = true;
  k.mesh.setColorAt(k.i, k.black ? (down ? PK.cOnB : PK.cB) : (down ? PK.cOnW : PK.cW)); k.mesh.instanceColor.needsUpdate = true;
}
/* ---------------- the music corner: an acoustic guitar on its stand, and a stool to play it from ---------------- */
/* outer group: on the floor, front facing into the room; inner group: the guitar itself, leaning back on the stand (front is +z, neck is +y, low E at -x) */
const GT = { x:4.5, z:-2.8, S:1.2, lean:-.2, face:Math.PI / 2, topZ:.0035 };
GT.seat = new THREE.Vector3(GT.x - .55, 0, GT.z);
const gtG = new THREE.Group(); gtG.position.set(GT.x, 0, GT.z); gtG.rotation.y = -Math.PI / 2; scene.add(gtG);
const gtIn = new THREE.Group(); gtIn.position.set(0, .07, 0); gtIn.rotation.x = GT.lean; gtIn.scale.setScalar(GT.S); gtG.add(gtIn);
const GTS = { strings:[], dots:[], xb:i => -.025 + i * .01, xn:i => -.0165 + i * .0066, yb:.088, yn:.577, fret:n => .577 - .489 * (1 - Math.pow(2, -n / 12)) };
{
  const seg = LITE ? 12 : 32, bev = LITE ? 0 : .0035, top = GT.topZ;
  const rosewood = std({ color:'#4a2212', roughness:.32, envMapIntensity:.6 }), ebony = std({ color:'#17100b', roughness:.45 });
  const nickel = std({ color:'#d9d4c8', metalness:1, roughness:.3 }), bone = std({ color:'#efe7d4', roughness:.5 });
  const add = (geo, mat, x, y, z, parent = gtIn, cast = !LITE) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = cast; m.receiveShadow = true; parent.add(m); return m; };
  /* the body: a lower bout, a waist and an upper bout, mirrored */
  const outline = () => {
    const s = new THREE.Shape(), R = [[.09, 0, .125, .04, .125, .1], [.125, .16, .075, .17, .075, .2], [.075, .23, .102, .24, .1, .275], [.098, .31, .05, .32, 0, .32]];
    s.moveTo(0, 0); for (const c of R) s.bezierCurveTo(...c);
    for (const c of R.slice().reverse()){ const p = R.indexOf(c), from = p ? R[p - 1] : [0, 0, 0, 0, 0, 0]; s.bezierCurveTo(-c[2], c[3], -c[0], c[1], -from[4], from[5]); }
    return s;
  };
  const body = new THREE.ExtrudeGeometry(outline(), { depth:.05, bevelEnabled:bev > 0, bevelThickness:bev, bevelSize:bev, bevelSegments:2, curveSegments:seg }); body.translate(0, 0, -.05);
  add(body, rosewood, 0, 0, 0);
  /* spruce top with the soundhole cut out, rosette, pickguard, bridge and pins */
  const spruce = canvasTex(128, 256, (g, w, h) => { g.fillStyle = '#d8b273'; g.fillRect(0, 0, w, h); for (let x = 0; x < w; x += 2){ g.fillStyle = `rgba(120,80,30,${(Math.sin(x * 1.7) * .5 + .5) * .16})`; g.fillRect(x, 0, 1, h); } });
  spruce.repeat.set(1 / .25, 1 / .32); spruce.offset.set(.5, 0);
  const topS = outline(); topS.holes.push(new THREE.Path().absarc(0, .2, .031, 0, Math.PI * 2, true));
  add(new THREE.ShapeGeometry(topS, seg), std({ map:spruce, roughness:.4, envMapIntensity:.5 }), 0, 0, top + .0006, gtIn, false);
  add(new THREE.CircleGeometry(.031, 32), new THREE.MeshBasicMaterial({ color:'#0a0604' }), 0, .2, top + .0002, gtIn, false);
  add(new THREE.RingGeometry(.032, .039, 48), std({ color:'#2b1a0e', roughness:.5 }), 0, .2, top + .0009, gtIn, false);
  add(new THREE.RingGeometry(.0345, .0365, 48), gildM, 0, .2, top + .001, gtIn, false);
  const guard = add(new THREE.CircleGeometry(.03, 24), std({ color:'#5a2c16', roughness:.35 }), .042, .158, top + .0009, gtIn, false); guard.scale.set(.62, 1.05, 1); guard.rotation.z = -.5;
  add(new THREE.BoxGeometry(.075, .016, .005), ebony, 0, .084, top + .003);
  add(new THREE.BoxGeometry(.054, .002, .004), bone, 0, GTS.yb, top + .0065, gtIn, false);
  for (let i = 0; i < 6; i++) add(new THREE.SphereGeometry(.0022, 8, 6), bone, GTS.xb(i), .077, top + .0055, gtIn, false);
  /* neck, fretboard with nickel frets and pearl dots, bone nut, headstock with tuners */
  add(new THREE.BoxGeometry(.04, .3, .02), rosewood, 0, .44, top - .012);
  add(new THREE.BoxGeometry(.043, .332, .005), ebony, 0, .411, top + .0025);
  for (let n = 1; n <= 14; n++) add(new THREE.BoxGeometry(.043, .0016, .0024), nickel, 0, GTS.fret(n), top + .0055, gtIn, false);
  for (const n of [3, 5, 7, 9, 12]) for (const dx of n === 12 ? [-.009, .009] : [0]) add(new THREE.CircleGeometry(.0028, 12), bone, dx, (GTS.fret(n) + GTS.fret(n - 1)) / 2, top + .0051, gtIn, false);
  add(new THREE.BoxGeometry(.043, .004, .006), bone, 0, GTS.yn, top + .006, gtIn, false);
  const head = new THREE.Group(); head.position.set(0, .582, top - .004); head.rotation.x = -.18; gtIn.add(head);
  add(new THREE.BoxGeometry(.05, .085, .013), rosewood, 0, .044, 0, head);
  for (let i = 0; i < 3; i++) for (const s of [-1, 1]){
    add(new THREE.CylinderGeometry(.003, .003, .022, 8), nickel, s * .033, .018 + i * .025, -.002, head, false).rotation.z = Math.PI / 2;
    add(new THREE.BoxGeometry(.008, .011, .004), bone, s * .046, .018 + i * .025, -.002, head, false);
  }
  /* six strings: phosphor-bronze wound basses, plain trebles; each keeps its own material so it can glow while it rings */
  for (let i = 0; i < 6; i++){
    const a = new THREE.Vector3(GTS.xb(i), GTS.yb, top + .0095), b = new THREE.Vector3(GTS.xn(i), GTS.yn, top + .0082);
    const mat = std({ color:i < 4 ? '#c09050' : '#e4e1da', metalness:1, roughness:.28, emissive:'#ffc860', emissiveIntensity:0 });
    const st = add(new THREE.CylinderGeometry(.00115 - i * .00011, .00115 - i * .00011, a.distanceTo(b), 6), mat, 0, 0, 0, gtIn, false);
    st.position.copy(a).add(b).multiplyScalar(.5); st.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    st.userData.base = st.position.clone(); GTS.strings.push(st);
  }
  /* finger dots for the chosen chord, hidden until you sit down */
  const dotM = new THREE.MeshBasicMaterial({ color:new THREE.Color(2.2, 1.6, .55), toneMapped:false });
  for (let i = 0; i < 6; i++){ const d = add(new THREE.SphereGeometry(.0042, 12, 8), dotM, 0, 0, top + .0105, gtIn, false); d.visible = false; GTS.dots.push(d); }
  /* the stand: a black tubular A-frame with a padded cradle and a neck yoke */
  const tubeM = std({ color:'#141416', roughness:.5, metalness:.6 });
  const tube = (ax, ay, az, bx, by, bz, r = .007) => { const a = new THREE.Vector3(ax, ay, az), b = new THREE.Vector3(bx, by, bz); const m = add(new THREE.CylinderGeometry(r, r, a.distanceTo(b), 8), tubeM, 0, 0, 0, gtG); m.position.copy(a).add(b).multiplyScalar(.5); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.sub(a).normalize()); };
  for (const s of [-1, 1]){ tube(s * .11, 0, .13, s * .065, .07, .035); tube(s * .065, .07, .035, s * .065, .095, .045, .006); }
  tube(-.075, .068, .035, .075, .068, .035, .009);
  tube(0, 0, -.32, 0, .66, -.16); tube(0, .03, .1, 0, .03, -.3); tube(-.022, .66, -.155, .022, .66, -.155, .008);
  /* a round leather stool at chair height */
  const stool = new THREE.Group(); stool.position.copy(GT.seat); scene.add(stool);
  add(new THREE.CylinderGeometry(.13, .12, .035, LITE ? 16 : 32), std({ color:'#5c1a22', roughness:.55 }), 0, .113, 0, stool);
  for (let i = 0; i < 3; i++){ const a = i / 3 * Math.PI * 2; const l = add(new THREE.CylinderGeometry(.01, .008, .1, 8), woodDkM, Math.cos(a) * .08, .048, Math.sin(a) * .08, stool); l.rotation.set(Math.sin(a) * .2, 0, -Math.cos(a) * .2); }
  add(new THREE.TorusGeometry(.075, .005, 6, 24), gildM, 0, .04, 0, stool, false).rotation.x = Math.PI / 2;
  for (const g of [gtG, stool]) g.traverse(o => { if (o.isMesh) o.userData.act = 'guitar'; });
  ENV_COLLIDERS.push({ x:GT.x, z:GT.z, r:.26 }, { x:GT.x + .2, z:GT.z, r:.18 }, { x:GT.seat.x, z:GT.z, r:.15 });
}


/* finish the salon: bake every kit into one mesh each, draw all the little lit bulbs as one instanced mesh */
Object.values(K).forEach(k => k.done());
{
  const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), new THREE.MeshBasicMaterial({ color:new THREE.Color(3, 2.2, 1.3), toneMapped:false }), envBulbs.length);
  envBulbs.forEach((m, i) => bulbs.setMatrixAt(i, m));
  scene.add(bulbs);
}
/* furniture is solid: COLLIDERS is declared further down, so join it once the module has finished running */


/* ---------------- the empty chair (your seat) ---------------- */
const SEAT = new THREE.Vector3(0, 0, TRZ + .38);
const chair = new THREE.Group();
// Three merged materials per chair, shared by every seat in the room.
{
  const hide = canvasTex(384,288,(g,w,h)=>{
    g.fillStyle='#561f1c'; g.fillRect(0,0,w,h);
    for (let i=0;i<14000;i++){
      g.fillStyle=i%2 ? '#19050326' : '#d6815316';
      g.fillRect(rnd(0,w),rnd(0,h),2,1);
    }
    g.lineWidth=2; g.strokeStyle='#23070980';
    for (let i=-4;i<8;i++) for(const side of [-1,1]){
      g.beginPath(); g.moveTo(i*96+48,0); g.lineTo(i*96+48+side*h,h); g.stroke();
    }
    for(let y=0;y<=6;y++) for(let x=(y+1)%2;x<=8;x+=2){
      const u=x*48,v=y*48, shade=g.createRadialGradient(u,v,0,u,v,36);
      shade.addColorStop(0,'#090100e5'); shade.addColorStop(.23,'#1d050496'); shade.addColorStop(1,'#25040000');
      g.fillStyle=shade; g.fillRect(u-36,v-36,72,72);
    }
    for(const d of [10,14]){
      g.strokeStyle=d===10 ? '#2e0e08' : '#be76565e'; g.strokeRect(d,d,w-d*2,h-d*2);
    }
  });
  const timber=canvasTex(256,64,(g,w,h)=>{
    g.fillStyle='#452310'; g.fillRect(0,0,w,h);
    for(let i=0;i<90;i++){
      const y=rnd(0,h);
      g.strokeStyle=i%2 ? '#18080345' : '#ad643126';
      g.beginPath(); g.moveTo(0,y); g.bezierCurveTo(90,y+3,150,y-3,w,y); g.stroke();
    }
  });
  const walnut=kit(std({map:timber,roughness:.36,envMapIntensity:.58}),true);
  const leather=kit(std({map:hide,bumpMap:LITE ? null : hide,bumpScale:.0018,roughness:.53,envMapIntensity:.4}),true);
  const hardware=kit(gildM);
  const stud=new THREE.SphereGeometry(.006,6,4);
  walnut.put(new RoundedBoxGeometry(.68,.045,.28,2,.013),0,.064,.075);
  leather.put(new RoundedBoxGeometry(.56,.067,.265,3,.03),0,.098,.07);
  // Upholstered front and back panels curve around the sitter. The perimeter rolls
  // into the walnut frame and the button pulls gather the two quilted surfaces.
  const bow=x=>-.033*(x/.28)**2;
  for(const side of [-1,1]){
    const panel=new THREE.PlaneGeometry(.56,.42,LITE?32:48,LITE?24:36);
    const p=panel.attributes.position;
    for(let i=0;i<p.count;i++){
      const x=p.getX(i),y=p.getY(i);
      const edge=Math.min(.28-Math.abs(x),.21-Math.abs(y));
      const folds=(Math.cos(x*Math.PI/.07)*Math.cos(y*Math.PI/.07)+1)*.5;
      const depth=.037+.007*(1-folds)-.012*folds**6-.021*(1-THREE.MathUtils.smoothstep(edge,0,.03));
      p.setXYZ(i,x,y,depth+side*(bow(x)+.065*y));
    }
    panel.computeVertexNormals();
    leather.put(panel,0,.34,.2,0,side<0?Math.PI:0);
    for(let j=-2;j<=2;j++) for(let i=-3;i<=3;i++){
      if((i+j)%2) continue;
      const x=i*.07, y=j*.07;
      hardware.put(stud,x,.34+y,.2+bow(x)+y*.065+.026*side,0,0,0,1.22,1.22,.68);
    }
  }
  walnut.put(new RoundedBoxGeometry(.59,.039,.086,3,.014),0,.55,.192,.065);
  walnut.put(new RoundedBoxGeometry(.56,.05,.074,2,.013),0,.14,.187);
  for(const sx of [-1,1]){
    walnut.put(new RoundedBoxGeometry(.036,.48,.074,2,.012),sx*.28,.325,.168,.065);
    walnut.put(new RoundedBoxGeometry(.06,.035,.255,3,.015),sx*.307,.27,.066);
    walnut.put(new THREE.CylinderGeometry(.015,.019,.18,12),sx*.307,.17,-.015);
    hardware.put(new THREE.CylinderGeometry(.021,.021,.009,12),sx*.307,.237,-.015);
    for(let i=0;i<10;i++) hardware.put(stud,sx*.28,.16+i*.04,.194+i*.0026);
  }
  const legs=new THREE.LatheGeometry([[0,0],[.023,0],[.022,.012],[.017,.024],[.026,.036],[.026,.045],[0,.045]].map(([r,y])=>new THREE.Vector2(r,y)),12);
  for(const x of [-.29,.29]) for(const z of [-.035,.17]){
    walnut.put(legs,x,0,z);
    hardware.put(new THREE.CylinderGeometry(.024,.024,.01,12),x,.011,z);
  }
  for(let i=0;i<17;i++) hardware.put(stud,-.24+i*.03,.066,-.066);
  chair.add(walnut.done(),leather.done(),hardware.done());
}
chair.traverse(o => { if (o.isMesh){ o.castShadow = true; o.receiveShadow = true; o.userData.act = 'sit'; } });
chair.position.copy(SEAT); scene.add(chair);
const seatRing = new THREE.Mesh(new THREE.RingGeometry(.432, .455, 64), new THREE.MeshBasicMaterial({ color:new THREE.Color(1.85, 1.12, .4), transparent:true, opacity:.8, toneMapped:false, depthWrite:false }));
seatRing.rotation.x = -Math.PI / 2; seatRing.position.set(SEAT.x, .01, SEAT.z + .05); scene.add(seatRing);

/* ---------------- interactables ---------------- */
const SPOTS = [
  { id:'projects', pos:new THREE.Vector3(flagX, 0, -RD / 2 + .9), r:1.3, label:'unlock Projects for the Mossad' },
  { id:'soccer', pos:new THREE.Vector3(-RW / 2 + .9, 0, -1.6), r:1.3, label:'see soccer photos' },
  { id:'piano', pos:new THREE.Vector3(PN.seat.x - .55, 0, PN.z), r:.8, label:'play the piano', dot:'#8be08b' },
  { id:'sit', pos:SEAT.clone().add(new THREE.Vector3(0, 0, .5)), r:.85, label:'join the table' }
];
const COLLIDERS = []; COLLIDERS.push(...ENV_COLLIDERS);
const COLLIDERS_LATE = COLLIDERS;
/* chairs are solid: a rectangle matching the armchair's footprint, turned with the chair */
const CHAIR_HX = .34, CHAIR_HZ = .2, CHAIR_CZ = .06, DOG_R = .14; // footprint, centred a little behind the chair origin
const chairBox = (x, z, rot) => COLLIDERS.push({ box:true, x:x + Math.sin(rot) * CHAIR_CZ, z:z + Math.cos(rot) * CHAIR_CZ, c:Math.cos(rot), s:Math.sin(rot) });
chairBox(SEAT.x, SEAT.z, 0);

/* ---------------- blob shadow + labels ---------------- */
const blobTex = canvasTex(128, 128, (g, w, h) => { const gr = g.createRadialGradient(w/2, h/2, 0, w/2, h/2, w/2); gr.addColorStop(0, 'rgba(0,0,0,.65)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); });
function blob(size){ const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshBasicMaterial({ map:blobTex, transparent:true, depthWrite:false })); m.rotation.x = -Math.PI / 2; m.position.y = .006; return m; }
const nameTags = [];
// Broad occlusion where the furniture blocks indirect light.
function contact(x,z,w,d,y=.007){
  const patch=blob(1);
  patch.scale.set(w,d,1);
  patch.position.set(x,y,z);
  scene.add(patch);
}
contact(0,0,3.1,2.05);
contact(-4.38,2.1,1.8,4);
for (const z of [.95,2.85]) contact(3.72,z,1.16,1.12,.009);
contact(3.3,1.9,.5,.5,.009);
contact(3.92,-2.56,2.05,2.3);
for(const x of [-4.5,4.5]) contact(x,-4,.82,.82);
contact(SEAT.x,SEAT.z,.95,.85);
function label(text){
  const c = document.createElement('canvas'); c.width = 512; c.height = 128; const g = c.getContext('2d');
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map:tex, depthWrite:false, transparent:true, toneMapped:false, fog:false }));
  s.scale.set(.72, .18, 1); nameTags.push(s);
  s.userData.draw = (hot) => { g.clearRect(0, 0, 512, 128); g.font = '700 44px Inter, system-ui, sans-serif'; const tw = g.measureText(text).width + 40; g.fillStyle = '#000'; g.beginPath(); g.roundRect(256 - tw/2, 20, tw, 70, 10); g.fill(); g.strokeStyle = hot ? '#fff' : 'rgba(255,255,255,.35)'; g.lineWidth = 5; g.stroke(); g.fillStyle = hot ? '#ffd75a' : '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 256, 57); g.fillStyle = hot ? '#ffd75a' : 'rgba(255,255,255,.6)'; g.beginPath(); g.moveTo(240, 92); g.lineTo(272, 92); g.lineTo(256, 112); g.fill(); tex.needsUpdate = true; };
  s.userData.draw(false);
  return s;
}

/* ---------------- characters ---------------- */
/* one rigged model (Mixamo skeleton), cloned per character, each with its own animation mixer */
let baseScene = null, clips = {}, charScale = 1, headGeo = null, headMat = null;
const headShift = new THREE.Vector3(), HEAD_SCALE = 1;
const charOffset = new THREE.Vector3(), chars = [];
/* a dog paw for each hand bone (bone +Y runs along the fingers, +Z is the palm side); the right one wears the watch */
const furMat = std({ color:'#e2c89a', roughness:.92, envMapIntensity:.3 }), padMat = std({ color:'#3b2620', roughness:.6 });
const goldMat = std({ color:'#d4a94e', metalness:1, roughness:.28 }), strapMat = std({ color:'#4a2a16', roughness:.7 }), dialMat = std({ color:'#f3ead6', roughness:.35 });
const sph = new THREE.SphereGeometry(1, 20, 14);
function makePaw(right, look, cast){
  const g = new THREE.Group(), fur = look ? furMat.clone() : furMat; if (look) fur.color.set(look.fur).lerp(new THREE.Color('#f3e6cf'), .25);
  const add = (geo, mat, x, y, z, sx, sy, sz) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.scale.set(sx, sy, sz); m.castShadow = cast; g.add(m); return m; };
  const cuff = new THREE.Mesh(new THREE.CylinderGeometry(PAW.wrist * 1.05, PAW.wrist * 1.15, PAW.len * .5, 18), fur); cuff.position.y = -PAW.len * .05; cuff.castShadow = cast; g.add(cuff); // fur cuff over the cut wrist
  add(sph, fur, 0, PAW.len * .38, 0, PAW.w * .5, PAW.len * .46, PAW.t * .52);                        // paw
  for (let k = 0; k < 4; k++){ const x = (k - 1.5) * PAW.w * .25, y = PAW.len * (k === 0 || k === 3 ? .74 : .8);
    add(sph, fur, x, y, PAW.t * .08, PAW.w * .15, PAW.w * .19, PAW.t * .4);                           // toes
    add(sph, padMat, x, y + PAW.w * .02, PAW.t * .38, PAW.w * .085, PAW.w * .1, PAW.t * .09); }       // toe beans
  add(sph, padMat, 0, PAW.len * .46, PAW.t * .42, PAW.w * .23, PAW.w * .18, PAW.t * .09);             // main pad
  if (right){                                                                                          // wristwatch, as in the picture
    const wy = -PAW.len * .02;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(PAW.wrist * 1.16, PAW.wrist * .2, 10, 32), strapMat); ring.rotation.x = Math.PI / 2; ring.position.y = wy; ring.scale.set(1, 1, 1.9); g.add(ring);
    const caseM = new THREE.Mesh(new THREE.CylinderGeometry(PAW.wrist * .62, PAW.wrist * .62, PAW.wrist * .3, 28), goldMat); caseM.rotation.x = Math.PI / 2; caseM.position.set(0, wy, -PAW.wrist * 1.3); g.add(caseM);
    const dial = new THREE.Mesh(new THREE.CircleGeometry(PAW.wrist * .5, 28), dialMat); dial.rotation.x = Math.PI; dial.position.set(0, wy, -PAW.wrist * 1.46); g.add(dial);
  }
  g.userData.paw = true; return g;
}
const PAW = { len:.08, w:.066, t:.044, wrist:.03 }; // in character units (the character is 1 tall)

/* each player's own outfit: the textures are recoloured by region (suit, shirt, fur, hat) keeping the original shading */
const recolorCache = new Map();
function recolor(tex, look, key){
  const id = key + JSON.stringify(look); if (recolorCache.has(id)) return recolorCache.get(id);
  const N = LITE || key === 'body' ? 512 : 768, cv = document.createElement('canvas'); cv.width = cv.height = N; const g = cv.getContext('2d');
  g.drawImage(tex.image, 0, 0, N, N); const im = g.getImageData(0, 0, N, N), d = im.data;
  const C = h => [1, 3, 5].map(k => parseInt(h.slice(k, k + 2), 16) / 255);
  const suit = C(look.vest), shirt = C(look.shirt), fur = C(look.fur), hat = C(look.hat);
  const put = (i, t, L, ref, w) => { for (let k = 0; k < 3; k++){ const nv = Math.min(1, t[k] * L / ref) * 255; d[i + k] = d[i + k] * (1 - w) + nv * w; } };
  for (let i = 0; i < d.length; i += 4){
    const r = d[i] / 255, gg = d[i + 1] / 255, b = d[i + 2] / 255, mx = Math.max(r, gg, b), mn = Math.min(r, gg, b), dl = mx - mn || 1e-6;
    const s = mx ? (mx - mn) / mx : 0, v = mx, L = .2126 * r + .7152 * gg + .0722 * b;
    let h = mx === r ? ((gg - b) / dl) % 6 : mx === gg ? (b - r) / dl + 2 : (r - gg) / dl + 4; h *= 60; if (h < 0) h += 360;
    if (key === 'body'){ // no fur below the collar: dark leather, suit cloth, then shirt
      if (h < 40 && v < .36 && s > .35) put(i, hat, L, .15, .7);
      else if (h >= 12 && h <= 100 && s > .15 && v < .5 && v > .06) put(i, suit, L, .22, 1);
      else if (v > .45) put(i, shirt, L, .7, .85);
      continue;
    }
    if (h >= 42 && h <= 100 && s > .12 && s < .6 && v < .62 && v > .08) put(i, suit, L, .25, 1);
    else if (h >= 12 && h < 42 && s > .28 && v > .42) put(i, fur, L, .5, 1);
    else if (h < 45 && v < .42 && s > .25) put(i, hat, L, .2, .75);
    else if (s < .22 && v > .72) put(i, shirt, L, .77, .85);
  }
  g.putImageData(im, 0, 0);
  const t = new THREE.CanvasTexture(cv); t.flipY = tex.flipY; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.wrapS = tex.wrapS; t.wrapT = tex.wrapT;
  recolorCache.set(id, t); return t;
}
/* sleeves and sides of the shirt become the jacket cloth: bright, unsaturated texels inside the jacket area take the suit colour */
function dressJacket(mat, hex, pantsHex){
  const suit = new THREE.Color(hex).multiplyScalar(.67), pants = new THREE.Color(pantsHex);
  mat.customProgramCacheKey = () => 'jacket';
  mat.onBeforeCompile = sh => {
    sh.uniforms.uSuit = { value:suit }; sh.uniforms.uPants = { value:pants };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float jacket;\nvarying float vJacket;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvJacket = jacket;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uSuit, uPants;\nvarying float vJacket;').replace('#include <map_fragment>', `#include <map_fragment>
      { float L = dot(diffuseColor.rgb, vec3(.2126, .7152, .0722)); float mx = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)), mn = min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
        float sat = (mx - mn) / max(mx, 1e-4); float k = smoothstep(.4, .6, vJacket) * smoothstep(.12, .22, L) * (1. - smoothstep(.3, .45, sat));
        diffuseColor.rgb = mix(diffuseColor.rgb, uSuit * clamp(L / .45, .35, 1.4), k * (1. - step(1.5, vJacket)));
        float kl = smoothstep(1.4, 1.6, vJacket) * (1. - smoothstep(2.4, 2.6, vJacket)) * smoothstep(.03, .08, L); diffuseColor.rgb = mix(diffuseColor.rgb, uPants * clamp(L / .3, .4, 1.5), kl);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.012, .011, .012) * clamp(L / .4, .6, 2.5), smoothstep(2.4, 2.6, vJacket)); }`);
  };
}
const collarFold = new THREE.TorusGeometry(.089,.013,10,32);
function makeCharacter(look, cast, tint, id){
  const model = SkeletonUtils.clone(baseScene);
  model.scale.setScalar(charScale); model.position.copy(charOffset);
  const meshes = [];
  model.traverse(o => { if (o.isMesh){ o.castShadow = cast; o.receiveShadow = true; o.frustumCulled = false; meshes.push(o);
    if (tint){ o.material = o.material.clone(); if (o.material.map) o.material.map = recolor(o.material.map, look, 'body'); if (o.isSkinnedMesh) dressJacket(o.material, look.vest, look.pants); } } });
  const body = new THREE.Group(); body.add(model);
  /* the sharp, high-detail head rides on the head bone */
  const hm = new THREE.Mesh(headGeo, tint ? headMat.clone() : headMat); if (tint) hm.material.map = recolor(headMat.map, look, 'head');
  hm.castShadow = cast; hm.receiveShadow = true; hm.frustumCulled = true; meshes.push(hm);
  hm.position.copy(headShift); hm.scale.setScalar(HEAD_SCALE); body.add(hm); body.updateMatrixWorld(true);
  let hb = null; model.traverse(o => { if (o.isBone && /head$/i.test(o.name)) hb = o; }); hb.attach(hm);
  // A rolled collar bridges the gap between the separately rigged head and jacket.
  const collar = new THREE.Mesh(sph, std({color:look?.vest || '#3a3526',roughness:.86}));
  collar.position.set(0,.653,0);
  collar.scale.set(.1,.061,.095);
  hm.add(collar);
  const fold = new THREE.Mesh(collarFold, collar.material);
  fold.position.set(0,.647,0);
  fold.rotation.x = Math.PI/2;
  hm.add(fold);
  model.traverse(o => { if (o.isBone && /(left|right)hand$/i.test(o.name)){ const right = /right/i.test(o.name); const pw = makePaw(right, tint ? look : null, cast); pw.scale.setScalar(1 / o.getWorldScale(new THREE.Vector3()).x); o.add(pw); pw.traverse(m => { if (m.isMesh) meshes.push(m); }); } });
  const g = new THREE.Group(); g.add(body); g.add(blob(.9));
  const mixer = new THREE.AnimationMixer(model), acts = {}, w = {};
  for (const k in clips){ const a = mixer.clipAction(clips[k]); a.enabled = true; a.setEffectiveWeight(0); a.play(); acts[k] = a; w[k] = 0; }
  const bone = re => { let b = null; model.traverse(o => { if (!b && o.isBone && re.test(o.name)) b = o; }); return b; };
  const c = { group:g, body, model, head:hm, meshes, mixer, acts, w, want:{ idle:1 }, rate:6,
    aim:[[bone(/spine2$/i), .2], [bone(/neck$/i), .35], [hb, .45]], headBone:hb, lookAt:null, yaw:0, pitch:0, yv:0, pv:0, glance:rnd(1, 4), glanceAt:null };
  w.idle = 1; acts.idle.setEffectiveWeight(1);
  fitFace(c,look,id);
  if(id==='tofee') rigTail(c);
  else if(id!=='bar' && id!=='chess') rigArms(c);
  // Give animated bodies a conservative local bound encompassing all poses.
  // This also allows the shadow and camera passes to cull them independently.
  g.updateMatrixWorld(true);
  for(const mesh of meshes){
    if(!mesh.isSkinnedMesh) continue;
    mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0,.52,0),1.12)
      .applyMatrix4(mesh.matrixWorld.clone().invert());
    mesh.frustumCulled = true;
  }
  chars.push(c); g.userData.char = c;
  return g;
}
/* who looks where: the speaker's audience looks at the speaker; otherwise players notice the dog walking by, or glance round the table */
const headOf = c => c.headBone.getWorldPosition(new THREE.Vector3());
const dogHead = () => dogChar ? headOf(dogChar) : new THREE.Vector3(SEAT.x, .6, SEAT.z);
function aimHead(c, forced, dt, g){
  if (forced){ c.lookAt = forced; return; }
  const dh = dogHead(), dx = dh.x - g.position.x, dz = dh.z - g.position.z, dist = Math.hypot(dx, dz);
  const fwd = Math.atan2(dx, dz) - g.rotation.y, ang = Math.abs(Math.atan2(Math.sin(fwd), Math.cos(fwd)));
  const lim = c.watching ? [3, 2.1] : [2.6, 1.6];
  c.watching = c !== dogChar && (mode === 'walk' || mode === 'modal') && dist < lim[0] && ang < lim[1];
  if (c.watching){ c.lookAt = dh; c.glance = rnd(1.5, 3); return; }
  c.glance -= dt;
  if (c.glance <= 0){
    c.glance = rnd(2.5, 6);
    const r = Math.random(), others = chars.filter(o => o !== c && o !== dogChar);
    c.glanceAt = r < .35 ? null : r < .55 ? new THREE.Vector3(rnd(-.3, .3), TABLE_Y, rnd(-.2, .2)) : headOf(others[Math.floor(Math.random() * others.length)]);
  }
  c.lookAt = c.glanceAt;
}
/* blend toward a set of action weights; one-shots restart from frame 0 */
function pose(c, want, rate = 6){ c.want = want; c.rate = rate; }
function once(c, name, speed = 1){ const a = c.acts[name]; a.reset(); a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; a.timeScale = speed; a.play(); pose(c, { [name]:1 }, 7); return a; }
function snap(c, name){ for (const k in c.w) c.w[k] = 0; c.w[name] = 1; c.want = { [name]:1 }; }
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion(), _up = new THREE.Vector3(0, 1, 0), _ax = new THREE.Vector3();
function tickChar(c, dt){
  for (const k in c.acts){ const tgt = c.want[k] || 0; c.w[k] += (tgt - c.w[k]) * Math.min(1, dt * c.rate); c.acts[k].setEffectiveWeight(c.w[k]); }
  /* undo last frame's head turn first: bones the clips don't key would otherwise keep adding it up and spin */
  for (const [bn] of c.aim) if (bn && bn.userData.pre) bn.quaternion.copy(bn.userData.pre);
  restoreArms(c);
  c.mixer.update(dt);
  for (const [bn] of c.aim) if (bn) (bn.userData.pre || (bn.userData.pre = new THREE.Quaternion())).copy(bn.quaternion);
  /* head turns: spine, neck and head share the turn toward whatever the character is looking at */
  let ty = 0, tp = 0;
  if (c.lookAt){
    // World-space getters refresh their ancestor path. Avoid traversing the entire rig.
    c.headBone.getWorldPosition(_v1); c.group.worldToLocal(_v1); _v2.copy(c.lookAt); c.group.worldToLocal(_v2); _v2.sub(_v1);
    const angle = Math.atan2(_v2.x, _v2.z);
    // Release the gaze if a target moves behind the shoulder instead of
    // snapping the head from one side of the neck to the other.
    ty = THREE.MathUtils.clamp(angle, -1.08, 1.08) * (1 - THREE.MathUtils.smoothstep(Math.abs(angle),1.92,2.82));
    tp = THREE.MathUtils.clamp(Math.atan2(_v2.y, Math.hypot(_v2.x, _v2.z)), -.45, .35);
  }
  const reaction=c.performance;
  if (reaction.beat && !reducedMotion.matches){
    const phase=1-reaction.beat/reaction.life;
    tp-=Math.sin(phase*Math.PI)*.18;
    ty+=Math.sin(phase*2*Math.PI)*.055;
  }
  // A listening tilt as Tofee greets the camera or a guest acknowledges a turn.
  const greet = c === dogChar && mode === 'walk' && greeting > 0;
  const tilt = greet ? .115 * THREE.MathUtils.smoothstep(greeting,1.8,2.8)
    : reaction.kind === 'nod' && reaction.beat ? .08 * Math.sin(Math.PI*reaction.beat/reaction.life) : 0;
  reaction.roll = THREE.MathUtils.damp(reaction.roll || 0,reducedMotion.matches ? 0 : tilt,6,dt);
  /* critically damped spring: quick to start, no drift, no overshoot */
  const W = 10, h = Math.min(dt, .033);
  c.yv += (W * W * (ty - c.yaw) - 2 * W * c.yv) * h; c.yaw += c.yv * h;
  c.pv += (W * W * (tp - c.pitch) - 2 * W * c.pv) * h; c.pitch += c.pv * h;
  if (Math.abs(c.yaw) < .002 && Math.abs(c.pitch) < .002 && Math.abs(reaction.roll) < .002) return;
  c.group.getWorldQuaternion(_q3); _ax.set(1, 0, 0).applyQuaternion(_q3).applyAxisAngle(_up, c.yaw);
  for (const [b, f] of c.aim){
    if (!b) continue;
    _q1.setFromAxisAngle(_up, c.yaw * f).multiply(_q2.setFromAxisAngle(_ax, -c.pitch * f));
    b.getWorldQuaternion(_q2); _q1.multiply(_q2);                     // new world rotation
    b.parent.getWorldQuaternion(_q2).invert(); b.quaternion.multiplyQuaternions(_q2,_q1);
    if (b === c.headBone && reaction.roll){
      _ax.set(0,0,1).applyQuaternion(_q3).applyAxisAngle(_up,c.yaw);
      _ax.applyQuaternion(_q2); // parent inverse was computed above
      b.quaternion.premultiply(_q1.setFromAxisAngle(_ax,reaction.roll));
    }
  }
}

const dog = new THREE.Group(); dog.position.set(0, 0, 2.78); dog.rotation.y = Math.PI; scene.add(dog);
let dogChar = null, emberMark = null;
const players = []; let dealer = null;
// A crust of ash breaks up the ember at close range.
const coal = canvasTex(64,32,(g,w,h)=>{
  g.fillStyle='#8b2b18'; g.fillRect(0,0,w,h);
  for(let i=0;i<480;i++){
    g.fillStyle=['#3f342d','#ff7225','#d44816','#b4947a'][i%4];
    g.fillRect(Math.random()*w,Math.random()*h,1+Math.random()*3,1+Math.random()*2);
  }
});
const ember = new THREE.Mesh(new THREE.IcosahedronGeometry(.0095,1),
  new THREE.MeshBasicMaterial({map:coal,toneMapped:false}));
ember.visible = false; scene.add(ember);
const EMBER_AT = new THREE.Vector3(.176, .687, .116); // cigarette tip in the head model's own coordinates
/* measured from the clips: sitting down carries the hips back, standing up carries them forward; the dog's origin is snapped by the same amount at each handoff */
const SIT_FWD = .166, SIT_BACK = .177, STAND_FWD = .173;

/* smoke */
const smokeTex = canvasTex(64, 64, (g, w, h) => { const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(235,235,235,.7)'); gr.addColorStop(1, 'rgba(235,235,235,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); });
const puffs = []; for (let i = 0; i < 26; i++){ const s = new THREE.Sprite(new THREE.SpriteMaterial({ map:smokeTex, transparent:true, depthWrite:false, opacity:0 })); s.visible = false; scene.add(s); puffs.push({ s, life:0, v:new THREE.Vector3() }); }
let puffT = 0, puffI = 0;
function spawnPuff(at){ const p = puffs[puffI++ % puffs.length]; p.s.position.copy(at); p.life = 1; p.v.set(rnd(-.02,.02), rnd(.12,.18), rnd(-.02,.02)); p.s.visible = true; p.s.scale.setScalar(.03); }

const loader = new GLTFLoader();
const startBtn = document.getElementById('startBtn');
// The two GLBs are gzip streams with WebP textures. Decode before GLTFLoader
// without building base64 strings or copying the decoded model byte by byte.
let loadGot = 0, loadTotal = 0;
async function loadGlb(url){
  const response = await fetch(url);
  if (!response.ok) throw new Error(response.status);
  loadTotal += Number(response.headers.get('content-length')) || 0;
  const reader = response.body.getReader();
  const chunks = [];
  while (true){
    const {done,value} = await reader.read();
    if (done) break;
    chunks.push(value);
    loadGot += value.byteLength;
    if (loadTotal) startBtn.style.setProperty('--progress', Math.min(98,100*loadGot/loadTotal)+'%');
  }
  const packed = new Blob(chunks);
  let buffer;
  if ('DecompressionStream' in window){
    buffer = await new Response(packed.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  } else {
    const {gunzipSync} = await import('three/addons/libs/fflate.module.js');
    buffer = gunzipSync(new Uint8Array(await packed.arrayBuffer())).buffer;
  }
  return loader.parseAsync(buffer,'');
}
Promise.all([loadGlb('assets/dog_rigged.glbz'),loadGlb('assets/dog_head.glbz')])
.then(([gltf, headGltf]) => {
  baseScene = gltf.scene;
  gltf.animations.forEach(a => clips[a.name] = a);
  /* the clips measure hip height from a different origin than the mesh: line idle's hips up with the rest pose */
  let hipsBone = null; baseScene.traverse(o => { if (o.isBone && /hips$/i.test(o.name)) hipsBone = o; });
  const hipsTrack = c => c.tracks.find(t => /hips\.position$/i.test(t.name));
  const lift = hipsTrack(clips.idle).values[1] - hipsBone.position.y;
  for (const k in clips){ const tr = hipsTrack(clips[k]); if (tr) for (let i = 1; i < tr.values.length; i += 3) tr.values[i] -= lift; }
  baseScene.traverse(o => { if (o.isMesh){ const m = o.material; m.color.setScalar(.82); m.metalness = 0; m.roughness = .83; m.envMapIntensity = .35; if (m.map){ m.map.colorSpace = THREE.SRGBColorSpace; m.map.anisotropy = 8; } } });
  /* scale the rest pose to 1 unit tall, feet on the floor, centred */
  baseScene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(baseScene), size = box.getSize(new THREE.Vector3()), mid = box.getCenter(new THREE.Vector3());
  charScale = 1 / size.y; charOffset.set(-mid.x * charScale, -box.min.y * charScale, -mid.z * charScale);
  /* drop the rigged mesh's own (blurry) head: triangles whose vertices all follow the head bones */
  let skinned = null; baseScene.traverse(o => { if (o.isSkinnedMesh) skinned = o; });
  const sg = skinned.geometry, si = sg.attributes.skinIndex, sw = sg.attributes.skinWeight, sp = sg.attributes.position;
  const headIdx = new Set(skinned.skeleton.bones.map((b, i) => /head(top.*)?$/i.test(b.name) ? i : -1).filter(i => i >= 0));
  const handIdx = new Set(skinned.skeleton.bones.map((b, i) => /hand/i.test(b.name) ? i : -1).filter(i => i >= 0));
  const isHead = new Uint8Array(sp.count), hv = new THREE.Vector3(), headBox = new THREE.Box3();
  for (let i = 0; i < sp.count; i++){ let best = 0, bi = -1; for (let k = 0; k < 4; k++){ const wk = sw.getComponent(i, k); if (wk > best){ best = wk; bi = si.getComponent(i, k); } }
    if (handIdx.has(bi)) isHead[i] = 1; // mitten hands go too: real paws replace them
    if (headIdx.has(bi)){ isHead[i] = 1; skinned.getVertexPosition(i, hv); hv.applyMatrix4(skinned.matrixWorld).multiplyScalar(charScale).add(charOffset); headBox.expandByPoint(hv); } }
  const oi = sg.index.array, ni = [];
  for (let t = 0; t < oi.length; t += 3) if (!(isHead[oi[t]] && isHead[oi[t + 1]] && isHead[oi[t + 2]])) ni.push(oi[t], oi[t + 1], oi[t + 2]);
  sg.setIndex(ni);
  /* smooth shading across the body (the rig came in flat-shaded, which showed every polygon) */
  skinned.geometry = toCreasedNormals(sg, Math.PI / 2.6);
  /* where a dinner jacket goes: sleeves and torso, leaving the shirt front between the lapels (mesh space: front is -z) */
  { const g = skinned.geometry, P = g.attributes.position; g.computeBoundingBox(); const bb = g.boundingBox;
    const H = bb.max.y - bb.min.y, cx = (bb.min.x + bb.max.x) / 2, jk = new Float32Array(P.count);
    let zs = 0, zn = 0; for (let i = 0; i < P.count; i++){ const ry = (P.getY(i) - bb.min.y) / H; if (ry > .65 && ry < .8 && Math.abs(P.getX(i) - cx) / H < .05){ zs += P.getZ(i); zn++; } }
    const cz = zs / Math.max(1, zn);
    for (let i = 0; i < P.count; i++){
      const rx = Math.abs(P.getX(i) - cx) / H, ry = (P.getY(i) - bb.min.y) / H, rz = (P.getZ(i) - cz) / H;
      const torso = ry > .46 && ry < .92, bib = rx < .045 && rz < -.02 && ry > .6;
      jk[i] = (torso && !bib) || (rx > .075 && ry > .78) ? 1 : (ry > .07 && ry <= .46) ? 2 : ry <= .07 ? 3 : 0; // 1 jacket, 2 trousers, 3 shoes
    }
    g.setAttribute('jacket', new THREE.BufferAttribute(jk, 1)); }
  /* line the new head up with the old one: same crown, same centre */
  let hsrc = null; headGltf.scene.traverse(o => { if (o.isMesh) hsrc = o; });
  headGeo = toCreasedNormals(hsrc.geometry, Math.PI / 2.3); headMat = hsrc.material; headMat.map.colorSpace = THREE.SRGBColorSpace; headMat.map.anisotropy = 8; headMat.color.setScalar(.83); headMat.roughness = .86; headMat.metalness = 0; headMat.envMapIntensity = .35;
  headGeo.computeBoundingBox(); const nb = headGeo.boundingBox;
  headShift.set((headBox.min.x + headBox.max.x) / 2 - (nb.min.x + nb.max.x) / 2 * HEAD_SCALE, headBox.max.y - nb.max.y * HEAD_SCALE, (headBox.min.z + headBox.max.z) / 2 - (nb.min.z + nb.max.z) / 2 * HEAD_SCALE);
  const d = makeCharacter(DOG_LOOK, true, false, 'tofee'); dogChar = d.userData.char; dog.add(d);
  emberMark = new THREE.Object3D(); emberMark.position.copy(EMBER_AT); dogChar.head.add(emberMark);
  /* The dog, the dealer and seven guests. */
  const SLOTS = 9, DEALER_SLOT = 3, slotAngle = k => Math.PI / 2 + (k + 1) * (2 * Math.PI / SLOTS);
  const seatAt = k => {
    const a = slotAngle(k), x = Math.cos(a) * (TRX + .38), z = Math.sin(a) * (TRZ + .38);
    const ch = chair.clone(); ch.traverse(o => { if (o.isMesh) o.userData.act = null; });
    ch.position.set(x, 0, z); ch.rotation.y = Math.atan2(-x, -z) + Math.PI; scene.add(ch); chairBox(x, z, ch.rotation.y); contact(x,z,.95,.85);
    return { x, z };
  };
  { const { x, z } = seatAt(DEALER_SLOT);
    const c = makeCharacter(DEALER_LOOK, !LITE, true, 'dealer'), dc = c.userData.char;
    c.position.set(x, 0, z); c.rotation.y = Math.atan2(-x, -z); scene.add(c);
    pose(dc, { sitidle:1 }); dc.w.idle = 0; dc.w.sitidle = 1; dc.acts.sitidle.timeScale = .8;
    const lb = label('Dealer'); lb.position.set(x, 1.2, z); scene.add(lb);
    /* the deck in front of the dealer */
    const deck = new THREE.Mesh(new RoundedBoxGeometry(.065, .022, .09, 2, .006), std({ color:'#f4efe4', roughness:.6 }));
    deck.position.set(x * .45 + .09, TABLE_Y + .02, z * .45); deck.rotation.y = .2; deck.castShadow = true; scene.add(deck);
    const back = new THREE.Mesh(new THREE.PlaneGeometry(.058, .083), std({ color:'#8e2630', roughness:.5 }));
    back.rotation.x = -Math.PI / 2; back.position.set(0, .0115, 0); deck.add(back);
    dealer = { group:c, char:dc }; }
  const PLAYER_SLOTS = [0, 1, 2, 4, 5, 6, 7];
  PLAYERS.forEach((p, i) => {
    const a = slotAngle(PLAYER_SLOTS[i] ?? 0);
    const x = Math.cos(a) * (TRX + .38), z = Math.sin(a) * (TRZ + .38);
    const c = makeCharacter(p.look, !LITE, true, p.id), pc = c.userData.char;
    c.position.set(x, 0, z); c.rotation.y = Math.atan2(-x, -z); scene.add(c);
    pose(pc, { sitidle:1 }); pc.w.idle = 0; pc.w.sitidle = 1; pc.acts.sitidle.time = Math.random() * clips.sitidle.duration;
    pc.acts.sitidle.timeScale = .85 + Math.random() * .3;
    const ch = chair.clone(); ch.traverse(o => { if (o.isMesh) o.userData.act = null; });
    ch.position.set(x, 0, z); ch.rotation.y = c.rotation.y + Math.PI; scene.add(ch); chairBox(x, z, ch.rotation.y); contact(x,z,.95,.85);
    const lb = label(p.name); lb.position.set(x, 1.2 + (i % 2) * .16, z); scene.add(lb); // staggered so neighbours' labels don't overlap
    pc.meshes.forEach(m => m.userData.act = 'player:' + i);
    players.push({ ...p, group:c, label:lb, base:c.rotation.y, idx:i });
  });
  READY.forEach(f => f());
  startBtn.disabled = skylineBtn.disabled = document.getElementById('wander').disabled = false;
  startBtn.textContent = 'Join the table';
  if(location.hash === '#seattle') skylineBtn.click();
  if(location.hash === '#walk') start(false);
  if(location.hash === '#flag'){
    start(false);
    greeting=0;
    dog.position.set(flagX,0,-RD/2+1.25);
    dog.rotation.y=Math.PI;
    camPos.set(flagX+.38,1.35,-.9);
    camLook.set(flagX,1.73,-RD/2);
    doAct('projects');
  }
  if(location.hash === '#bar'){
    start(false); greeting=0; dog.position.set(-3.1,0,2.1); dog.rotation.y=-Math.PI/2;
    camPos.set(-2.18,1.27,2.68);camLook.set(-4.6,1.03,2.1);
    enterStation('bar');
  }
  if(location.hash === '#soccer'){ start(false); greeting=0; dog.rotation.y=Math.PI; enterSoccer(); }
}).catch(e => { console.error(e); startBtn.textContent = 'The dog model did not load. Reload the page.'; });

/* ---------------- input ---------------- */
const keys = {};
let yaw = 0, pitch = .19, pov = false, mode = 'title'; // title | walk | seated | modal
let dragging = false, stickVec = { x:0, y:0 };
addEventListener('keydown', e => {
  if (portraitGate.matches || storiesOpen()) return;   /* the phone's stories home, or the stories viewer, owns the keys */
  const k = e.key.toLowerCase();
  if (mode === 'sheet' || ((k === 'enter' || k === ' ') && e.target.closest && e.target.closest('#contactBar'))) return;
  /* Preserve native keyboard activation on links and secondary actions. */
  if (mode === 'title'){ const f = document.activeElement; if (k === 'tab' || (f && f !== startBtn && f.closest && f.closest('a,button'))) return; if (k === 'enter' || k === ' ') start(); else if (['w','a','s','d'].includes(k)) start(false); return; }
  if (mode === 'station'){ if (k === 'm') Music.toggle(); else if (station) station.key(k, e); if (k !== 'tab') e.preventDefault(); return; }
  if (mode === 'seated' && seatKey(k, e)) return;
  if (k === 'escape'){ if (mode === 'modal') closeCard(); else if (mode === 'seated') standUp(); else if (mode === 'soccer') soccerKey('back'); return; }
  if (mode === 'soccer'){
    if (k === 'tab' || (['enter',' '].includes(k) && e.target.closest?.('button,a'))) return;
    if (k === 'arrowleft' || k === 'a') soccerKey('prev'); else if (k === 'arrowright' || k === 'd') soccerKey('next'); else if (k === 'enter' || k === 'e') soccerKey('watch'); else if (k === '1' || k === '2') soccerKey('watch' + (+k - 1)); else if (k === 'm') Music.toggle(); e.preventDefault(); return; }
  if (mode === 'modal') return;
  if (['w','a','s','d','arrowup','arrowdown','arrowleft','arrowright','shift'].includes(k)){ keys[k] = true; e.preventDefault(); }
  if (k === 'v' && (mode === 'walk' || mode === 'seated')) togglePov();
  if (k === 'e') interact();
  if (k === 'm') Music.toggle();
  if (k === 'h' && (mode === 'walk' || mode === 'seated')) replayHelp();
});
addEventListener('keyup', e => { keys[e.key.toLowerCase()] = false; if (mode === 'station' && station && station.keyup) station.keyup(e.key.toLowerCase(), e); });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; pnAllOff(); gt.ptr.clear(); });
const cvs = renderer.domElement;
/* mouse: drag to look, click to pick what's under the cursor (no pointer lock, so the cursor is always where you aim) */
let downX = 0, downY = 0, dragMoved = 0;
cvs.addEventListener('mousedown', e => { dragging = true; downX = e.clientX; downY = e.clientY; dragMoved = 0; });
addEventListener('mouseup', () => { dragging = false; if (mode === 'walk') cvs.style.cursor = ''; });
/* the instruments are played right on the canvas: pointers go to the station you're at */
for (const [ev, t] of [['pointerdown', 'down'], ['pointermove', 'move'], ['pointerup', 'up'], ['pointercancel', 'up']])
  (t === 'down' ? cvs : window).addEventListener(ev, e => { if (mode === 'station' && station && station.ptr){ if (t === 'down'){ e.preventDefault(); try { cvs.setPointerCapture(e.pointerId); } catch (_) {} } station.ptr(t, e); } });
addEventListener('mousemove', e => {
  if (mode === 'seated'){ hoverSeat(e); return; }
  if (mode !== 'walk'){ hoverAt(null); return; }
  if (dragging){
    dragMoved = Math.max(dragMoved, Math.hypot(e.clientX - downX, e.clientY - downY));
    if (dragMoved > 5){ yaw -= e.movementX * .0026; pitch = THREE.MathUtils.clamp(pitch + e.movementY * .002, -.35, .7); cvs.style.cursor = 'grabbing'; hoverAt(null); }
    return;
  }
  hoverAt(e);
});
cvs.addEventListener('mouseleave', () => hoverAt(null));
cvs.addEventListener('click', e => {
  if (mode === 'station' && station && station.click){ station.click(e); return; }
  if (mode === 'seated'){ const act = pickAt(e.clientX, e.clientY); if (act && act.startsWith('player:')) roomStories(+act.split(':')[1]); return; }
  if (mode !== 'walk' || dragMoved > 5) return;   // a drag to look around is not a click
  const act = pickAt(e.clientX, e.clientY);
  if (act){ hoverAt(null); doAct(act); }
});
/* picking: only the first solid surface under the pointer counts, so walls and furniture block what's behind them;
   light cones, glows, decals, shadows and name tags are see-through; it has to be within reach of the dog */
const PICK_REACH = 3.2, _pickRay = new THREE.Raycaster(), _pickM = new THREE.Vector2();
const seeThrough = o => o.isSprite || !o.visible || [].concat(o.material || []).every(m => m.transparent && m.depthWrite === false);
function pickAt(x, y){
  _pickM.set(x / innerWidth * 2 - 1, -(y / innerHeight) * 2 + 1); _pickRay.setFromCamera(_pickM, camera);
  const hit = _pickRay.intersectObjects(scene.children, true).find(h => !seeThrough(h.object) && h.object !== ember);
  const act = hit && hit.object.userData.act;
  if (!act) return null;
  if (act === 'seattle' || act === 'projects' || act.startsWith('tv:')) return act;
  if (Math.hypot(hit.point.x - dog.position.x, hit.point.z - dog.position.z) > PICK_REACH) return null;
  return act;
}
/* hover: hand cursor plus a tag saying what a click does */
const hoverTag = document.createElement('div'); hoverTag.id = 'hoverTag'; hoverTag.className = 'hud'; hoverTag.hidden = true; document.body.append(hoverTag);
const actLabel = act => { if (act.startsWith('tv:')) return 'play ' + VIDEOS[+act.slice(3)].name + ' highlights'; const s = SPOTS.find(s => s.id === act); if (s) return s.label; if (act.startsWith('player:')){ const p = players[+act.split(':')[1]]; return p ? 'meet ' + p.name : ''; } if (act === 'guitar') return 'play the guitar'; return CHAPTERS[act] ? 'open ' + CHAPTERS[act].title : 'take a look'; };
let hoverPending = null, seatHover = null;
/* seated: a hand cursor over the players you can ask */
function hoverSeat(e){ if (!seatHover) requestAnimationFrame(() => { const p = seatHover; seatHover = null; if (!p || mode !== 'seated') return; const a = pickAt(p.x, p.y); cvs.style.cursor = a && a.startsWith('player:') ? 'pointer' : ''; }); seatHover = { x:e.clientX, y:e.clientY }; }
function hoverAt(e){
  if (!e){ hoverPending = null; hoverTag.hidden = true; if (mode === 'walk' && !dragging) cvs.style.cursor = ''; return; }
  if (!hoverPending) requestAnimationFrame(() => {   // at most one raycast per frame
    const p = hoverPending; hoverPending = null; if (!p || mode !== 'walk' || dragging) return;
    const act = pickAt(p.x, p.y), label = act && actLabel(act);
    cvs.style.cursor = act ? 'pointer' : '';
    hoverTag.hidden = !label;
    if (label){ hoverTag.textContent = 'Click to ' + label; hoverTag.style.left = p.x + 'px'; hoverTag.style.top = p.y + 'px'; }
  });
  hoverPending = { x:e.clientX, y:e.clientY };
}
/* touch: left half = a stick that appears under your thumb, right half = look; a quick tap on the right picks what you tapped */
const stick = document.getElementById('stick'), knob = document.getElementById('knob');
let stickId = null, lookId = null, lookX = 0, lookY = 0, sx = 0, sy = 0, tap = null;
const touchLayer = document.getElementById('touch');
function tapPick(x, y){ const act = pickAt(x, y); if (mode === 'seated'){ if (act && act.startsWith('player:')) roomStories(+act.split(':')[1]); return; } if (act) doAct(act); else interact(); }
touchLayer.addEventListener('touchstart', e => { for (const t of e.changedTouches){
  if (t.clientX < innerWidth * .45 && stickId === null){
    stickId = t.identifier; sx = Math.max(70, t.clientX); sy = Math.min(innerHeight - 70, Math.max(70, t.clientY));
    stick.style.left = (sx - 60) + 'px'; stick.style.top = (sy - 60) + 'px'; stick.style.bottom = 'auto'; stick.classList.add('on');
  } else if (lookId === null){ lookId = t.identifier; lookX = t.clientX; lookY = t.clientY; tap = { x:t.clientX, y:t.clientY, t:performance.now() }; }
} }, { passive:true });
touchLayer.addEventListener('touchmove', e => { for (const t of e.changedTouches){
  if (t.identifier === stickId){ let dx = (t.clientX - sx) / 50, dy = (t.clientY - sy) / 50; const L = Math.hypot(dx, dy); if (L > 1){ dx /= L; dy /= L; } stickVec = { x:dx, y:dy }; knob.style.transform = `translate(${dx * 35}px,${dy * 35}px)`; }
  if (t.identifier === lookId){
    if (tap && Math.hypot(t.clientX - tap.x, t.clientY - tap.y) > 12) tap = null;
    if (mode === 'walk'){ yaw -= (t.clientX - lookX) * .006; pitch = THREE.MathUtils.clamp(pitch + (t.clientY - lookY) * .004, -.35, .7); }
    lookX = t.clientX; lookY = t.clientY;
  }
} }, { passive:true });
const touchEnd = e => { for (const t of e.changedTouches){
  if (t.identifier === stickId){ stickId = null; stickVec = { x:0, y:0 }; knob.style.transform = ''; stick.style.left = stick.style.top = stick.style.bottom = ''; stick.classList.remove('on'); }
  if (t.identifier === lookId){ lookId = null; if (e.type === 'touchend' && tap && performance.now() - tap.t < 300 && (mode === 'walk' || mode === 'seated')) tapPick(tap.x, tap.y); tap = null; }
} };
touchLayer.addEventListener('touchend', touchEnd); touchLayer.addEventListener('touchcancel', touchEnd);
document.getElementById('prompt').addEventListener('click', () => interact());
/* swipe to turn pages in a book */
{ let rx = null; const rd = document.getElementById('reader');
  rd.addEventListener('touchstart', e => { rx = e.touches.length === 1 ? e.touches[0].clientX : null; }, { passive:true });
  rd.addEventListener('touchend', e => { if (rx === null) return; const dx = e.changedTouches[0].clientX - rx; rx = null; if (Math.abs(dx) > 50) document.getElementById(dx < 0 ? 'rdNext' : 'rdPrev').click(); }); }
/* on phones, go full screen and hold landscape where the browser allows it (Android; iPhone Safari ignores both) */
function phoneLandscape(){
  if (!COARSE) return;
  const el = document.documentElement, fs = el.requestFullscreen || el.webkitRequestFullscreen;
  const lock = () => { try { const r = screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape'); if (r && r.catch) r.catch(() => {}); } catch (_) {} };
  try { const r = fs && fs.call(el, { navigationUI:'hide' }); if (r && r.then) r.then(lock, () => {}); else lock(); } catch (_) { lock(); }
}
/* when a panel sits on the right edge (short landscape screens), slide the 3D view left so the subject stays in the open area */
const shortLand = matchMedia('(max-height:500px) and (orientation:landscape)');
const sidePanels = [document.getElementById('stUI')];
let viewShift = 0;
function updateViewShift(dt){
  let w = 0;
  /* phones only: the station panels sit on the right edge there */
  for (const el of sidePanels) if (!el.hidden && shortLand.matches){ w = el.offsetWidth + 10; break; }
  document.body.classList.toggle('side', w > 0 && shortLand.matches);
  const tgt = w / 2;
  if (viewShift === tgt) return;
  viewShift += (tgt - viewShift) * Math.min(1, dt * 7); if (Math.abs(tgt - viewShift) < .5) viewShift = tgt;
  if (viewShift > .5) camera.setViewOffset(innerWidth, innerHeight, viewShift, 0, innerWidth, innerHeight); else camera.clearViewOffset();
}
document.getElementById('tE').addEventListener('click', () => interact());
document.getElementById('tV').addEventListener('click', () => { if (mode === 'walk' || mode === 'seated') togglePov(); });

/* ---------------- music: original lounge jazz, generated live ---------------- */
/* one AudioContext for the page: the jazz fallback and the piano share it */
let AC = null; const audioCtx = () => AC || (AC = new (window.AudioContext || window.webkitAudioContext)());
const Synth = (() => {
  let ctx = null, master, verb, dry, on = false, timer = null, step = 0, nextT = 0, noiseBuf;
  const BPM = 100, EIGHTH = 60 / BPM / 2, SWING = .64;
  // 16-bar minor-key form (D minor), two chords per bar where needed: [root midi, quality]
  const FORM = [
    [52,'m7b5'],[57,'7b9'],[50,'m9'],[50,'m9'],
    [55,'m9'],[48,'13'],[53,'maj9'],[46,'maj9'],
    [52,'m7b5'],[57,'7b9'],[50,'m9'],[55,'13'],
    [43,'m9'],[45,'7b9'],[50,'m6'],[45,'7b9']
  ];
  const Q = { m7b5:[0,3,6,10,14], '7b9':[0,4,7,10,13], m9:[0,3,7,10,14], '13':[0,4,10,14,21], maj9:[0,4,7,11,14], m6:[0,3,7,9,14] };
  const SCALE = { m7b5:[0,3,5,6,8,10], '7b9':[0,1,4,7,8,10], m9:[0,2,3,5,7,10], '13':[0,2,4,7,9,10], maj9:[0,2,4,7,9,11], m6:[0,2,3,5,7,9] };
  const hz = m => 440 * Math.pow(2, (m - 69) / 12);
  const env = (g, t, a, peak, dec) => { g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(.0001, t + a + dec); };
  function out(node, wet){ node.connect(dry); const s = ctx.createGain(); s.gain.value = wet; node.connect(s); s.connect(verb); }
  function init(){
    ctx = audioCtx();
    master = ctx.createGain(); master.gain.value = 0; master.connect(ctx.destination);
    const warm = ctx.createBiquadFilter(); warm.type = 'lowpass'; warm.frequency.value = 5200; warm.connect(master);
    dry = ctx.createGain(); dry.connect(warm);
    verb = ctx.createConvolver();
    const len = ctx.sampleRate * 2.6, ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++){ const d = ir.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2); }
    verb.buffer = ir; const vg = ctx.createGain(); vg.gain.value = .55; verb.connect(vg); vg.connect(warm);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const nd = noiseBuf.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
  }
  function bass(m, t, dur){
    const o = ctx.createOscillator(), o2 = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    o.type = 'triangle'; o2.type = 'sine'; o.frequency.value = hz(m); o2.frequency.value = hz(m);
    f.type = 'lowpass'; f.frequency.setValueAtTime(900, t); f.frequency.exponentialRampToValueAtTime(260, t + .25);
    o.connect(f); o2.connect(f); f.connect(g); env(g, t, .012, .5, dur * 1.6); out(g, .08);
    o.start(t); o2.start(t); o.stop(t + dur * 2); o2.stop(t + dur * 2);
  }
  function keysNote(m, t, vel){ // soft electric-piano tone: sine + bell partial
    const o = ctx.createOscillator(), b = ctx.createOscillator(), g = ctx.createGain(), bg = ctx.createGain(), p = ctx.createStereoPanner();
    o.type = 'sine'; b.type = 'sine'; o.frequency.value = hz(m); b.frequency.value = hz(m) * 4.01;
    bg.gain.setValueAtTime(.18 * vel, t); bg.gain.exponentialRampToValueAtTime(.0001, t + .35);
    o.connect(g); b.connect(bg); bg.connect(g); p.pan.value = (m - 62) / 30; g.connect(p);
    env(g, t, .008, .075 * vel, 1.8); out(p, .35);
    o.start(t); b.start(t); o.stop(t + 2.2); b.stop(t + .5);
  }
  function vibe(m, t, dur){
    const o = ctx.createOscillator(), g = ctx.createGain(), tr = ctx.createOscillator(), tg = ctx.createGain(), p = ctx.createStereoPanner();
    o.type = 'sine'; o.frequency.value = hz(m); tr.frequency.value = 5.2; tg.gain.value = .35;
    const amp = ctx.createGain(); amp.gain.value = 1; tr.connect(tg); tg.connect(amp.gain);
    o.connect(amp); amp.connect(g); p.pan.value = .3; g.connect(p);
    env(g, t, .005, .07, Math.max(.6, dur * 2.2)); out(p, .5);
    o.start(t); tr.start(t); o.stop(t + 3); tr.stop(t + 3);
  }
  function noise(t, type, freq, q, peak, dec, pan){
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), p = ctx.createStereoPanner();
    s.buffer = noiseBuf; s.playbackRate.value = .8 + Math.random() * .4;
    f.type = type; f.frequency.value = freq; f.Q.value = q; p.pan.value = pan;
    s.connect(f); f.connect(g); g.connect(p); env(g, t, .004, peak, dec); out(p, .2);
    s.start(t, Math.random() * .5); s.stop(t + dec + .05);
  }
  let lastBass = 38, phrase = 0, lastVibe = 69;
  const chordAt = s => FORM[Math.floor(s / 8) % FORM.length];
  function play(s, t){
    const e = s % 8, [root, q] = chordAt(s), beat = e / 2;
    // drums: brush swish on every quarter, slap on 2 and 4, ride skip
    if (e % 2 === 0){
      noise(t, 'bandpass', 2600, .7, .045, .22, -.25);
      noise(t, 'highpass', 7500, .5, .03, .25, .35);
      if (beat === 1 || beat === 3) noise(t, 'bandpass', 1800, 1.2, .09, .12, -.1);
    } else if (e === 5 || e === 1) noise(t, 'highpass', 7500, .5, .02, .12, .35);
    // walking bass on quarters
    if (e % 2 === 0){
      const next = chordAt(s + 8)[0];
      let m;
      if (beat === 0) m = root - 12;
      else if (beat === 3) m = next - 12 + (Math.random() < .5 ? 1 : -1);
      else m = root - 12 + Q[q][beat === 1 ? (Math.random() < .5 ? 1 : 2) : 2];
      while (m - lastBass > 7) m -= 12; while (lastBass - m > 7) m += 12;
      if (m < 31) m += 12; if (m > 50) m -= 12;
      lastBass = m; bass(m, t, EIGHTH * 2);
    }
    // piano comping: rootless voicing on a few swung off-beats
    if ((e === 0 && Math.random() < .35) || (e === 3 && Math.random() < .55) || (e === 6 && Math.random() < .3) || (e === 7 && Math.random() < .3)){
      const v = Q[q].slice(1), vel = .7 + Math.random() * .4;
      v.forEach((iv, k) => { let n = root + iv; while (n < 57) n += 12; while (n > 74) n -= 12; keysNote(n, t + k * .008, vel); });
    }
    // vibes: phrases of a few bars, then space
    if (s % 32 === 0) phrase = Math.random() < .7 ? 1 : 0;
    if (phrase && Math.random() < (e % 2 ? .38 : .5)){
      const sc = SCALE[q]; let best = lastVibe, bd = 99;
      for (let o = 60; o < 86; o += 12) for (const iv of sc){ const n = (root % 12) + o + iv - (root % 12 > 6 ? 12 : 0); const d = Math.abs(n - lastVibe) + Math.random() * 5; if (n >= 64 && n <= 84 && d < bd && n !== lastVibe){ bd = d; best = n; } }
      lastVibe = best; vibe(best, t, EIGHTH);
    }
  }
  function tick(){
    while (nextT < ctx.currentTime + .15){
      const t = nextT + (step % 2 ? (SWING - .5) * 2 * EIGHTH : 0);
      play(step, t);
      step++; nextT += EIGHTH;
    }
  }
  function set(v){
    if (v && !ctx) init();
    if (!ctx) return;
    on = v;
    const t = ctx.currentTime;
    master.gain.cancelScheduledValues(t); master.gain.setValueAtTime(master.gain.value, t);
    if (on){
      ctx.resume();
      master.gain.linearRampToValueAtTime(.32, t + 1.5);
      if (!timer){ nextT = ctx.currentTime + .1; timer = setInterval(tick, 25); }
    } else {
      master.gain.linearRampToValueAtTime(0, t + .4);
      setTimeout(() => { if (!on){ clearInterval(timer); timer = null; if (!(station && (station.id === 'piano' || station.id === 'guitar'))) ctx.suspend(); } }, 500);
    }
    const b = document.getElementById('musicBtn');
    if (b){ b.setAttribute('aria-pressed', on); b.setAttribute('aria-label', on ? 'Mute music' : 'Play music'); }
  }
  return { set, toggle: () => set(!on), get on(){ return on; }, get ctx(){ return ctx; } };
})();
/* the song: plays the track on loop; falls back to the generated jazz if it can't load */
const Music = (() => {
  const song = new Audio('assets/autumn-leaves.mp3'); song.loop = true; song.preload = 'none'; song.volume = 0;
  let on = false, broken = false, fade = null;
  song.addEventListener('error', () => { broken = true; if (on) Synth.set(true); });
  const ramp = to => { clearInterval(fade); fade = setInterval(() => { const v = song.volume + Math.sign(to - song.volume) * .03; song.volume = Math.min(1, Math.max(0, Math.abs(to - v) < .03 ? to : v)); if (song.volume === to){ clearInterval(fade); if (!to) song.pause(); } }, 40); };
  function set(v){
    on = v;
    if (broken) Synth.set(v);
    else if (v) song.play().then(() => { if (on) ramp(.55); else song.pause(); }).catch(err => { if (err.name === "NotAllowedError") return; broken = true; Synth.set(true); });
    else ramp(0);
    const b = document.getElementById('musicBtn');
    if (b){ b.setAttribute('aria-pressed', on); b.setAttribute('aria-label', on ? 'Mute music' : 'Play music'); }
  }
  return { set, toggle: () => set(!on), get on(){ return on; }, song };
})();
document.getElementById('musicBtn').addEventListener('click', e => { e.currentTarget.blur(); Music.toggle(); });

function togglePov(){ pov = !pov; document.getElementById('viewLbl').textContent = pov ? 'TOFEE’S VIEW' : 'VIEW · CHASE CAM'; }

/* ---------------- the page never zooms or scrolls: no pinch, no double-tap, no ctrl+wheel or ctrl +/- ---------------- */
for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(ev, e => e.preventDefault(), { passive:false });
document.addEventListener('touchmove', e => { if (e.touches.length > 1) e.preventDefault(); }, { passive:false });
addEventListener('wheel', e => { if (e.ctrlKey || e.metaKey) e.preventDefault(); }, { passive:false });
addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && ['+', '-', '=', '_', '0'].includes(e.key)) e.preventDefault(); }, true);
addEventListener('scroll', () => { if (scrollX || scrollY) scrollTo(0, 0); });

/* ---------------- contact bar, first-visit tour ---------------- */
const EMAIL = 'eyal.shechtman@gmail.com';
const tour = document.getElementById('tour'), toastEl = document.getElementById('toast');
let toastT = 0, modeBeforeSheet = null;
function toast(msg){ toastEl.textContent = msg; toastEl.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => toastEl.classList.remove('on'), 1800); }
const contactToggle = document.getElementById('contactToggle');
const contactLinks = document.getElementById('contactLinks');
function toggleContacts(open){
  contactLinks.hidden = !open;
  contactToggle.setAttribute('aria-expanded',String(open));
}
contactToggle.onclick = () => toggleContacts(contactLinks.hidden);
document.addEventListener('pointerdown',e=>{
  if (!contactLinks.hidden && !e.target.closest('#contactBar')) toggleContacts(false);
});
document.addEventListener('keydown',e=>{
  if (e.key === 'Escape' && !contactLinks.hidden){
    toggleContacts(false);
    contactToggle.focus();
    e.stopPropagation();
  }
},true);
function copyEmail(){
  const done = () => toast('Email copied: ' + EMAIL);
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(EMAIL).then(done, () => toast(EMAIL));
  else toast(EMAIL);
}
function openSheet(el){
  if (document.pointerLockElement) document.exitPointerLock();
  if (modeBeforeSheet === null){ modeBeforeSheet = mode; mode = 'sheet'; }
  for (const k in keys) keys[k] = false;
  el.hidden = false; el.scrollTop = 0;
  const f = el.querySelector('[data-next]') || el.querySelector('[data-close]'); if (f && !COARSE) f.focus({ preventScroll:true });
}
function closeSheets(){
  tour.hidden = true;
  if (modeBeforeSheet !== null){ mode = modeBeforeSheet; modeBeforeSheet = null; }
  try { localStorage.setItem('cr_toured', '1'); } catch (_) {}
}
function tourStep(i){ tour.querySelectorAll('[data-step]').forEach(d => d.hidden = +d.dataset.step !== i); tour.scrollTop = 0; }
function openTour(){ tourStep(0); openSheet(tour); }
document.getElementById('cbCopy').addEventListener('click', copyEmail);
tour.addEventListener('click', e => { if (e.target === tour || e.target.closest('[data-close]')) closeSheets(); });
tour.addEventListener('keydown', e => e.stopPropagation());
tour.querySelectorAll('[data-next]').forEach(b => b.addEventListener('click', () => tourStep(+b.closest('[data-step]').dataset.step + 1)));
addEventListener('keydown', e => { if (modeBeforeSheet !== null && e.key === 'Escape') closeSheets(); }, true);
/* The direct route follows the same walk and sit animation as choosing the chair. */
document.getElementById('wander').addEventListener('click', () => start(false));
let greeting = 0;
function start(takeSeat = true){
  if (mode !== 'title' || startBtn.disabled) return;
  phoneLandscape(); document.getElementById('title').hidden = true; mode = 'walk'; document.getElementById('tbtns').hidden = false;
  camPos.set(.66,1.24,4.1); camLook.set(0,.7,.35);
  coachStart();
  if (takeSeat) sitDown();
  else if (!reducedMotion.matches){
    greeting = 3.6;
    dog.rotation.y = .25;
    camPos.set(.17,.81,3.52);
    camLook.set(0,.74,2.78);
  }
  requestAnimationFrame(frame);
}

/* ---------------- first-hand guide: a step-by-step coach with a 3D marker and an edge arrow ---------------- */
const coachEl = document.getElementById('coach'), coachArrow = document.getElementById('coachArrow');
const EXPLORE = ['chess', 'library', 'bar', 'soccer'];
const spotPos = id => { const s = SPOTS.find(o => o.id === id); return s && s.pos; };
const nearestUnfound = () => { let best = null, bd = 1e9; for (const id of EXPLORE){ const p = spotPos(id); if (!p || found.has(id)) continue; const d = Math.hypot(p.x - dog.position.x, p.z - dog.position.z); if (d < bd){ bd = d; best = p; } } return best; };
const COACH = [
  { title:'Walk around', text:() => COARSE ? 'Drag left to walk and right to look. Tap the empty chair to sit.' : 'Walk with WASD and drag to look. Click the empty chair to join the game.', target:() => SEAT, done:c => c.seen.size > 0 },
  { title:'Explore the room', text:() => 'Follow the marker to the nearest activity, or walk up to anything that interests you.', target:nearestUnfound, done:c => EXPLORE.some(id => c.seen.has(id)) }
];
const coach = { seen:new Set(), step:-1, shown:-1 };
const beacon = new THREE.Group();
{ const m = new THREE.MeshBasicMaterial({ color:new THREE.Color(2.6, 1.9, .55), toneMapped:false });
  const cone = new THREE.Mesh(new THREE.ConeGeometry(.11, .22, 4), m); cone.rotation.x = Math.PI; beacon.add(cone);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(.13, .018, 6, 24), m); ring.rotation.x = Math.PI / 2; ring.position.y = .2; beacon.add(ring); }
beacon.visible = false; scene.add(beacon);
function coachSave(v){ try { localStorage.setItem('cr_coach', String(v)); } catch (_) {} }
function coachStart(force){
  let saved = null; try { saved = localStorage.getItem('cr_coach'); } catch (_) {}
  if (!force && saved === 'done') return;
  coach.step = force ? 0 : Math.max(0, Math.min(COACH.length - 1, +saved || 0));
  coach.seen.clear(); coach.shown = -1;
  document.body.classList.add('coaching');
}
function coachEnd(skipped){
  coach.step = -1; coachEl.hidden = true; coachArrow.hidden = true; beacon.visible = false;
  document.body.classList.remove('coaching'); coachSave('done');
  if (!skipped) toast('You can keep exploring. There are ' + TOTAL + ' chips.');
}
document.getElementById('coachSkip').addEventListener('click', () => coachEnd(true));
function replayHelp(){ coachStart(true); openTour(); }
document.getElementById('cbHelp').addEventListener('click', replayHelp);
function coachTick(){
  if (coach.step < 0) return;
  const live = mode === 'walk' && !greeting;
  while (coach.step >= 0 && COACH[coach.step].done(coach)){
    coach.step++;
    if (coach.step >= COACH.length) return coachEnd(false);
    coachSave(coach.step);
  }
  const S = COACH[coach.step];
  coachEl.hidden = !live;
  const txt = S.text();
  if (coach.shown !== coach.step || coachEl.dataset.txt !== txt){
    const first = coach.shown !== coach.step; coach.shown = coach.step; coachEl.dataset.txt = txt;
    document.getElementById('coachStep').textContent = 'GUIDE · ' + (coach.step + 1) + ' OF ' + COACH.length;
    document.getElementById('coachTitle').textContent = S.title;
    document.getElementById('coachText').innerHTML = txt;
    document.getElementById('coachFill').style.width = (coach.step / COACH.length * 100) + '%';
    if (first){ coachEl.classList.remove('pop'); void coachEl.offsetWidth; coachEl.classList.add('pop'); }
  }
  /* the marker floats over the target; when it is off-screen an arrow on the edge points the way */
  const tgt = mode === 'walk' && S.target ? S.target() : null;
  beacon.visible = live && !!tgt && tgt !== SEAT; coachArrow.hidden = true;
  if (!live || !tgt) return;
  const t = clock.elapsedTime;
  beacon.position.set(tgt.x, 1.05 + Math.sin(t * 3) * .07, tgt.z); beacon.rotation.y = t * 1.6;
  const dx = tgt.x - dog.position.x, dz = tgt.z - dog.position.z;
  if (Math.hypot(dx, dz) < 1.1){ beacon.visible = false; return; }
  /* angle of the target off the camera's facing (positive = to the right) */
  const lx = dx * Math.cos(yaw) - dz * Math.sin(yaw), lz = -dx * Math.sin(yaw) - dz * Math.cos(yaw), ang = Math.atan2(lx, lz);
  const half = Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect);
  if (Math.abs(ang) < half * .75) return;
  const right = ang > 0, W = innerWidth, H = innerHeight;
  coachArrow.style.transform = `translate(${right ? W - 44 : 44}px,${H * .64}px) rotate(${right ? 0 : Math.PI}rad)`;
  coachArrow.hidden = false;
}
startBtn.addEventListener('click', () => start());

/* ---------------- interactions ---------------- */
let nearSpot = null;
function interact(){ if (mode === 'walk' && nearSpot) doAct(nearSpot.id); }
const flagDialog = document.getElementById('flagStory');
function doAct(act){
  if (act === 'projects'){
    if (document.pointerLockElement) document.exitPointerLock();
    for(const key in keys) keys[key]=false;
    return openFlag(()=>mark('projects'));
  }
  if (act === 'sit') return sitDown();
  if (act.startsWith('tv:')) { enterSoccer(); return soccerKey('watch' + act.slice(3)); }
  if (act === 'soccer') return enterSoccer();
  if (STATIONS[act]) return enterStation(act);
  if (act.startsWith('player:')) return roomStories(+act.split(':')[1]);
  openCard(CHAPTERS[act], act);
}
const modal = document.getElementById('modal');
/* a fact's value: plain text, or a link when it is a URL */
function factVal(v){
  if (/^mailto:/.test(v)){ const a = document.createElement('a'); a.href = v; a.textContent = v.slice(7); return a; }
  if (!/^https?:\/\//.test(v)) { const sp = document.createElement('span'); sp.textContent = v; return sp; }
  const a = document.createElement('a'); a.href = v; a.target = '_blank'; a.rel = 'noopener';
  a.textContent = v.replace(/^https?:\/\/(www\.)?/, '').replace(/\?.*$/, '').replace(/\/$/, '') + ' ↗'; return a;
}
function openCard(c, id){
  if (document.pointerLockElement) document.exitPointerLock();
  document.getElementById('cardIdx').innerHTML = `<span>${c.rank}</span><span>${c.suit}</span>`;
  document.getElementById('cardIdx').style.color = (c.suit === '♥' || c.suit === '♦') ? '#b8323c' : '#1c120b';
  document.getElementById('cardKick').textContent = c.kick;
  document.getElementById('cardTitle').textContent = c.title;
  document.getElementById('cardBody').textContent = c.body;
  const grid = document.getElementById('cardGrid'); grid.innerHTML = '';
  c.grid.forEach(([k, v]) => { const d = document.createElement('div'); const s = document.createElement('small'); s.textContent = k; d.append(s, factVal(v)); grid.append(d); });
  document.getElementById('cardClose').textContent = mode === 'seated' ? 'Back to the table' : 'Back to the room';
  modal.hidden = false; modal.dataset.prev = mode; mode = 'modal'; mark(id);
  document.getElementById('cardClose').focus();
}
function closeCard(){ modal.hidden = true; mode = modal.dataset.prev === 'seated' ? 'seated' : modal.dataset.prev === 'soccer' ? 'soccer' : 'walk'; for (const k in keys) keys[k] = false; }
document.getElementById('cardClose').addEventListener('click', closeCard);

/* The table offers a short route and individual projects. */
const $id = id => document.getElementById(id);
const tableTalk = $id('tableTalk');
const topics = {
  arkero:'Operations and sponsorships at football clubs',
  chewy:'Data engineering and order routing',
  hackathons:'BeamBell, Dress2Impress and OpenStylist',
  pictur:'Photo editing for web and iPhone',
  panenka:'A daily football quiz',
  esec:'A student group at the University of Washington',
  vid:'Searching video by scene'
};
let guestIndex = 0;
function selectGuest(i){
  guestIndex = (i + players.length) % players.length;
  speaker = players[guestIndex];
  cue(speaker.group.userData.char,.82);
  $id('guest').textContent = speaker.rank + speaker.suit + '   ' + speaker.name;
  $id('question').textContent = topics[speaker.id] || speaker.short;
}
$id('prevGuest').onclick = () => selectGuest(guestIndex-1);
$id('nextGuest').onclick = () => selectGuest(guestIndex+1);
const dealCta = $id('dealCta'), seatBack = $id('seatBack');
const handLog = $id('handLog');
let speaker = null;
function sitDown(){
  if (Math.hypot(dog.position.x - SEAT.x, dog.position.z - SEAT.z) > 2.4){ toast('Walk up to the empty chair first.'); return; }
  if (document.pointerLockElement) document.exitPointerLock();
  greeting=0; mode = 'sitting'; mark('sat');
  seatRing.visible = false; for (const k in keys) keys[k] = false;
  /* walk round the side of the chair to stand in front of it, then sit back into it */
  const side = dog.position.x < SEAT.x ? -1 : 1, front = SEAT.clone().add(new THREE.Vector3(0, 0, -SIT_FWD));
  const path = dog.position.z > SEAT.z - .1 ? [new THREE.Vector3(SEAT.x + side * .46, 0, SEAT.z + .05), new THREE.Vector3(SEAT.x + side * .3, 0, front.z), front] : [front];
  anim = { kind:'sit', phase:'walk', path, t:0 };
  toast('Pulling up a chair…');
}
function finishSit(){ mode = 'seated'; document.body.classList.add('seated'); handStart(); handLog.hidden = false; seatLobby(); }
function seatLobby(){
  tableTalk.hidden = false; seatBack.hidden = false;
  $id('seatBackLbl').textContent = 'Stand up';
  selectGuest(guestIndex);
}
/* the stories over the room: the room pauses behind them (mode 'modal'); each profile shown earns its player's chip,
   the end slide earns the contact chip, and the player whose story is up looks at the dog */
$id('shortTour').addEventListener('click', () => roomStories(0,true));
function roomStories(i, guided = false){
  if (mode !== 'seated' && mode !== 'walk') return;
  if (document.pointerLockElement) document.exitPointerLock();
  for (const k in keys) keys[k] = false;
  const prev = mode; modal.dataset.prev = prev; mode = 'modal';
  tableTalk.hidden = seatBack.hidden = true;
  let musicWas = null;
  openStories({ start:i, from:'room', guided, returnAfterProfile:prev === 'seated',
    onRoom:() => { closeStories(); if (prev === 'seated') standUp(); },
    onProfile:k => { const p = players[k]; if (!p) return; mark('p-' + p.id); if (prev === 'seated'){ guestIndex = (k+1) % players.length; } },
    onEnd:() => mark('contact'),
    onSound:on => { if (on && Music.on){ musicWas = true; Music.set(false); } else if (!on && musicWas){ musicWas = null; Music.set(true); } },
    onClose:() => { if (musicWas){ Music.set(true); musicWas = null; } mode = prev; for (const k in keys) keys[k] = false; if (prev === 'seated') seatLobby(); }
  });
}
/* keys while seated; true when the key was used */
function seatKey(k, e){
  if (k === 'escape'){ standUp(); return true; }
  if (k === 'enter' && !e.target.closest?.('button,a')){ roomStories(guestIndex); return true; }
  if (k === 'arrowleft' || k === 'arrowright'){ selectGuest(guestIndex + (k === 'arrowleft' ? -1 : 1)); e.preventDefault(); return true; }
  return ['arrowup', 'arrowdown', 'w', 'a', 's', 'd'].includes(k);
}
dealCta.addEventListener('click', () => roomStories(guestIndex));
seatBack.addEventListener('click', e => { e.currentTarget.blur(); standUp(); });
for (const el of [dealCta, seatBack]) el.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') e.stopPropagation(); });
function standUp(){
  if (mode !== 'seated') return;
  handStop(); handLog.hidden = true; tableTalk.hidden = true; seatBack.hidden = true; document.body.classList.remove('seated'); speaker = null;
  mode = 'standing'; once(dogChar, 'standup', STAND_SPEED); anim = { kind:'stand', phase:'up', t:0 };
}

/* ---------------- the live hand: real hold'em dealt round the table while you talk ---------------- */
const chipGeo = new THREE.CylinderGeometry(.022, .022, .007, 20), chipMs = chipMaterials;
const FACE_UP = -Math.PI / 2, FACE_DOWN = Math.PI / 2, CARD_Y = TABLE_Y + .02;
const H = { on:false, gen:null, wait:0, tw:[], things:[], seats:[], board:[], pot:[], deck:[] };
function tw(obj, to, { dur = .4, lift = .04, rx = null, done = null } = {}){
  H.tw = H.tw.filter(t => t.obj !== obj);
  H.tw.push({ obj, from:obj.position.clone(), to:to.clone(), rx0:obj.rotation.x, rx1:rx ?? obj.rotation.x, dur, lift, t:0, done });
}
const deckAt = () => dealer ? new THREE.Vector3(dealer.group.position.x * .45 + .09, CARD_Y + .02, dealer.group.position.z * .45) : new THREE.Vector3(0, CARD_Y, -.4);
const towards = (x, z, k) => new THREE.Vector3(x * k, CARD_Y, z * k);
function makeCard(c){ const m = new THREE.Mesh(cardGeo, [edgeM,faceMat(c),backM]); m.position.copy(deckAt()); m.rotation.set(FACE_DOWN, 0, 0); m.castShadow = true; scene.add(m); H.things.push(m); return m; }
const handLine = t => { handLog.textContent = t; };
function* betting(street){
  for (const s of H.seats){
    if (!s.in || H.seats.filter(x => x.in).length < 2) continue;
    if (s.you){ handLine(street + ' · You check'); yield .55; continue; }
    const sc = score(s.cards.concat(H.board)), pre = !H.board.length;
    const strong = pre ? (s.cards[0].r === s.cards[1].r || Math.max(s.cards[0].r, s.cards[1].r) >= 12) : sc[0] >= 1;
    const others = H.seats.filter(x => x.in && !x.you && x !== s).length;
    if (!strong && others > 0 && s.p !== speaker && Math.random() < (pre ? .4 : .3)){
      cue(s.p.group.userData.char,.76,'fold');
      s.in = false; const mk = towards(deckAt().x, deckAt().z, .7);
      s.meshes.forEach((m, i) => tw(m, mk.clone().setY(CARD_Y + .002 * i), { dur:.45, done:() => { m.visible = false; } }));
      handLine(street + ' · ' + s.p.name + ' folds');
    } else if (strong && Math.random() < .6){
      cue(s.p.group.userData.char,.74,'bet');
      for (let i = 0; i < 2; i++){ const ch = new THREE.Mesh(chipGeo, chipMs[(i + s.k) % chipMs.length]); ch.position.copy(towards(s.x, s.z, .46)).setY(CARD_Y + i * .008); scene.add(ch); H.things.push(ch); H.pot.push(ch);
        const n = H.pot.length; tw(ch, new THREE.Vector3(.06 + (n % 3) * .05, CARD_Y + Math.floor(n / 3) * .0075, .14), { dur:.5, lift:.06 }); }
      handLine(street + ' · ' + s.p.name + (pre ? ' raises' : ' bets'));
    } else {
      cue(s.p.group.userData.char,.62,'bet');
      handLine(street + ' · ' + s.p.name + (pre ? ' calls' : ' checks'));
    }
    yield .7 + Math.random() * .5;
  }
}
function* handScript(){
  const deck = []; for (let s = 0; s < 4; s++) for (let r = 2; r <= 14; r++) deck.push({ r, s });
  for (let i = deck.length - 1; i > 0; i--){ const j = Math.floor(Math.random() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
  H.seats = players.map((p, k) => ({ p, k, x:p.group.position.x, z:p.group.position.z, cards:[], meshes:[], in:true }));
  H.seats.push({ you:true, k:7, x:SEAT.x, z:SEAT.z, cards:[], meshes:[], in:true });
  H.board = []; H.pot = [];
  handLine('New hand · the dealer shuffles'); yield .9;
  for (let round = 0; round < 2; round++) for (const s of H.seats){
    if(dealer) cue(dealer.char,.33,'deal');
    yield .12;
    const c = deck.pop(), m = makeCard(c); s.cards.push(c); s.meshes.push(m);
    const t = new THREE.Vector3(-s.z, 0, s.x).normalize().multiplyScalar(round ? .042 : -.042), to = towards(s.x, s.z, s.you ? .55 : .52).add(t);
    m.rotation.z = Math.atan2(s.x, s.z); tw(m, to, { dur:.35, lift:.05, rx:s.you ? FACE_UP : FACE_DOWN }); yield .22;
  }
  yield .6;
  yield* betting('PREFLOP');
  for (const [street, n] of [['FLOP', 3], ['TURN', 1], ['RIVER', 1]]){
    if (H.seats.filter(s => s.in).length < 2) break;
    deck.pop(); // burn
    for (let i = 0; i < n; i++){ const c = deck.pop(), m = makeCard(c), k = H.board.length; H.board.push(c); tw(m, new THREE.Vector3(-.24 + k * .12, CARD_Y, -.16), { dur:.4, lift:.06, rx:FACE_UP }); yield .22; }
    handLine(street + ' · ' + H.board.map(c => RANKS[c.r] + SUITS[c.s]).join(' ')); yield .9;
    yield* betting(street);
  }
  const live = H.seats.filter(s => s.in);
  let winners = live, how = '';
  if (live.length > 1){
    live.forEach(s => { if (!s.you) s.meshes.forEach(m => tw(m, m.position.clone(), { dur:.35, lift:.03, rx:FACE_UP })); });
    yield .8;
    const sc = live.map(s => ({ s, v:score(s.cards.concat(H.board)) })), best = sc.reduce((a, b) => cmpScore(b.v, a.v) > 0 ? b : a).v;
    winners = sc.filter(x => cmpScore(x.v, best) === 0).map(x => x.s); how = ' with ' + handName(best);
  }
  const nm = s => s.you ? 'You' : s.p.name;
  handLine(winners.length > 1 ? 'Split pot · ' + winners.map(nm).join(' and ') + how : nm(winners[0]) + (winners[0].you ? ' win' : ' wins') + (live.length > 1 ? how : ' · everyone else folded'));
  const w = winners[0]; H.pot.forEach((ch, i) => tw(ch, towards(w.x, w.z, w.you ? .5 : .44).setY(CARD_Y + i * .0075), { dur:.6, lift:.08 }));
  yield 3.6;
  const d = deckAt(); H.things.forEach(m => { if (m.visible) tw(m, d, { dur:.45, lift:.04, rx:FACE_DOWN }); });
  yield .7;
  H.things.forEach(m => scene.remove(m)); H.things = []; H.tw = [];
  yield .6;
}
/* best five of seven: [category, tiebreakers…] compared left to right */
function straightHigh(rs){ const u = [...new Set(rs)].sort((a, b) => b - a); if (u[0] === 14) u.push(1); let run = 1; for (let i = 1; i < u.length; i++){ if (u[i] === u[i - 1] - 1){ if (++run >= 5) return u[i] + 4; } else run = 1; } return 0; }
function score(cs){
  const rs = cs.map(c => c.r).sort((a, b) => b - a), suits = [[], [], [], []]; cs.forEach(c => suits[c.s].push(c.r));
  const fl = suits.find(x => x.length >= 5);
  if (fl){ const sf = straightHigh(fl); if (sf) return [8, sf]; }
  const cnt = {}; rs.forEach(r => cnt[r] = (cnt[r] || 0) + 1);
  const g = Object.entries(cnt).map(([r, n]) => [n, +r]).sort((a, b) => b[0] - a[0] || b[1] - a[1]);
  const kick = (ex, n) => rs.filter(r => !ex.includes(r)).slice(0, n);
  if (g[0][0] === 4) return [7, g[0][1], ...kick([g[0][1]], 1)];
  if (g[0][0] === 3 && g[1] && g[1][0] >= 2) return [6, g[0][1], g[1][1]];
  if (fl) return [5, ...fl.sort((a, b) => b - a).slice(0, 5)];
  const st = straightHigh(rs); if (st) return [4, st];
  if (g[0][0] === 3) return [3, g[0][1], ...kick([g[0][1]], 2)];
  if (g[0][0] === 2 && g[1] && g[1][0] === 2) return [2, g[0][1], g[1][1], ...kick([g[0][1], g[1][1]], 1)];
  if (g[0][0] === 2) return [1, g[0][1], ...kick([g[0][1]], 3)];
  return [0, ...rs.slice(0, 5)];
}
function cmpScore(a, b){ for (let i = 0; i < Math.max(a.length, b.length); i++){ const d = (a[i] || 0) - (b[i] || 0); if (d) return d; } return 0; }
const PLURAL = { 2:'twos', 3:'threes', 4:'fours', 5:'fives', 6:'sixes', 7:'sevens', 8:'eights', 9:'nines', 10:'tens', 11:'jacks', 12:'queens', 13:'kings', 14:'aces' };
function handName(v){
  const n = PLURAL, hi = r => ({ 11:'jack', 12:'queen', 13:'king', 14:'ace' })[r] || String(r);
  return [() => hi(v[1]) + ' high', () => 'a pair of ' + n[v[1]], () => 'two pair, ' + n[v[1]] + ' and ' + n[v[2]], () => 'three ' + n[v[1]], () => 'a straight, ' + hi(v[1]) + ' high',
    () => 'a flush', () => 'a full house, ' + n[v[1]] + ' over ' + n[v[2]], () => 'four ' + n[v[1]], () => v[1] === 14 ? 'a royal flush' : 'a straight flush'][v[0]]();
}
function handStart(){ if (H.on) return; H.on = true; H.gen = handScript(); H.wait = 0; boardDecor.forEach(m => m.visible = false); }
function handStop(){ H.on = false; H.gen = null; H.things.forEach(m => scene.remove(m)); H.things = []; H.tw = []; handLine(''); boardDecor.forEach(m => m.visible = true); }

function handTick(dt){
  if (!H.on) return;
  for (const t of H.tw.slice()){
    t.t += dt; const k = Math.min(1, t.t / t.dur), e = ease(k);
    t.obj.position.lerpVectors(t.from, t.to, e); t.obj.position.y += Math.sin(k * Math.PI) * t.lift; t.obj.rotation.x = t.rx0 + (t.rx1 - t.rx0) * e;
    if (k >= 1){ H.tw.splice(H.tw.indexOf(t), 1); if (t.done) t.done(); }
  }
  H.wait -= dt;
  while (H.on && H.wait <= 0){ const r = H.gen.next(); if (r.done){ H.gen = handScript(); continue; } H.wait += r.value; }
}
const SIT_SPEED = 1.15, STAND_SPEED = 1.25, WALK_NAT = .75; // WALK_NAT: ground speed the walk cycle matches at normal playback
function turnTo(goal, k){ let d = goal - dog.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d)); dog.rotation.y += d * Math.min(1, k); return Math.abs(d); }
/* walk the dog along a list of points; true once it arrives */
function followPath(path, dt){
  const p = path[0]; if (!p) return true;
  const dx = p.x - dog.position.x, dz = p.z - dog.position.z, L = Math.hypot(dx, dz), step = .9 * dt;
  if (L <= step){ dog.position.x = p.x; dog.position.z = p.z; path.shift(); return !path.length; }
  dog.position.x += dx / L * step; dog.position.z += dz / L * step;
  turnTo(Math.atan2(dx, dz), dt * 9);
  pose(dogChar, { walk:1 }, 8); dogChar.acts.walk.timeScale = .9 / WALK_NAT;
  return false;
}
function finishStand(){
  mode = 'walk'; seatRing.visible = true; yaw = 0; pitch = .08;

}
let anim = null;
const ease = x => x < .5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
function runAnim(dt){
  if (!anim || !dogChar) return;
  anim.t += dt;
  if (anim.kind === 'sit'){
    if (anim.phase === 'walk'){ if (followPath(anim.path, dt)){ anim.phase = 'turn'; pose(dogChar, { idle:1 }, 6); } }
    else if (anim.phase === 'turn'){ if (turnTo(Math.PI, dt * 7) < .04){ dog.rotation.y = Math.PI; once(dogChar, 'sitdown', SIT_SPEED); anim.phase = 'down'; anim.t = 0; } }
    else if (anim.t >= clips.sitdown.duration / SIT_SPEED){ snap(dogChar, 'sitidle'); dog.position.z += SIT_BACK; anim = null; finishSit(); }
  } else {
    if (anim.phase === 'up'){ if (anim.t >= clips.standup.duration / STAND_SPEED){ snap(dogChar, 'idle'); dog.position.z -= STAND_FWD; anim.phase = 'walk'; anim.path = [new THREE.Vector3(SEAT.x + .4, 0, SEAT.z - SIT_FWD), new THREE.Vector3(SEAT.x + .5, 0, SEAT.z + .55)]; } }
    else if (followPath(anim.path, dt)){ pose(dogChar, { idle:1 }, 5); anim = null; finishStand(); }
  }
}

/* ---------------- soccer corner: the photo album and the highlights TV ---------------- */
const SOCCER_PHOTOS = [
  { src:'assets/soccer/dribble.jpg', cap:'On the ball for Bellevue Athletic FC' },
  { src:'assets/soccer/card.jpg', cap:'A yellow card during a Bellevue Athletic match' },
  { src:'assets/soccer/trophy.jpg', cap:'After a 3–0 win for Bellevue' },
  { src:'assets/soccer/away.jpg', cap:'Number 12, away whites' },
  { src:'assets/soccer/ecnl.jpg', cap:'Playing for Crossfire in the ECNL' },
  { src:'assets/soccer/tackle.jpg', cap:'A sliding tackle' },
  { src:'assets/soccer/fifa.jpg', cap:'FIFA 20: #1,033 in the world, January (41 wins)' }
];
const VIDEOS = [
  { id:'PNwCJ091ctc', name:'High school', title:'HIGH SCHOOL', crest:'assets/soccer/highschool.webp', fit:.68 },
  { id:'uBo_WEquynA', external:true, name:'Bellevue Athletic', title:'BELLEVUE ATHLETIC FC', crest:'assets/soccer/crest.jpg', fit:1 }
];
/* the album: two planes over the frame's picture crossfade from photo to photo */
const albumTex = SOCCER_PHOTOS.map(() => null);
const albumCanvas = img => {
  const W = LITE ? 512 : 768, H = Math.round(W*.866), cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d');
  const cover = Math.max(W / img.width, H / img.height), contain = Math.min(W / img.width, H / img.height);
  g.filter = 'blur(22px) brightness(.55)'; g.drawImage(img, (W - img.width * cover) / 2, (H - img.height * cover) / 2, img.width * cover, img.height * cover); g.filter = 'none';
  g.drawImage(img, (W - img.width * contain) / 2, (H - img.height * contain) / 2, img.width * contain, img.height * contain);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
};
// Keep the current photo and its successor ready without fetching the album at entry.
const photoLoading = new Set();
function loadPhoto(i){
  if (albumTex[i] || photoLoading.has(i)) return;
  photoLoading.add(i);
  const im = new Image();
  im.onload = () => {
    photoLoading.delete(i);
    albumTex[i] = albumCanvas(im);
    if (i === album.i) showPhoto(i,true);
  };
  im.onerror = () => photoLoading.delete(i);
  im.src = SOCCER_PHOTOS[i].src;
}
loadPhoto(0);
const albumPlanes = [0, 1].map(k => {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1.05, .91), new THREE.MeshStandardMaterial({ roughness:.55, transparent:true, opacity:k ? 0 : 1, envMapIntensity:.2 }));
  m.position.z = .038 + k * .001; m.userData.act = 'soccer'; m.visible = false; soccerFrame.add(m); return m;
});
const album = { i:0, t:0, fade:1, front:0, hold:4.5 };
function showPhoto(i, instant){
  album.i = (i + SOCCER_PHOTOS.length) % SOCCER_PHOTOS.length; album.t = 0;
  const tex = albumTex[album.i]; if (!tex){ loadPhoto(album.i); return; }
  if (instant || !albumPlanes[album.front].visible){ const a = albumPlanes[album.front]; a.material.map = tex; a.material.opacity = 1; a.material.needsUpdate = true; a.visible = true; album.fade = 1; }
  else { album.front ^= 1; const a = albumPlanes[album.front]; a.material.map = tex; a.material.opacity = 0; a.material.needsUpdate = true; a.visible = true; a.position.z = .039; albumPlanes[album.front ^ 1].position.z = .038; album.fade = 0; }
  document.getElementById('soccerUI').setAttribute('aria-label', SOCCER_PHOTOS[album.i].cap);
}
/* two TVs, one above the other on the same wall: high school on top, Bellevue Athletic below */
const TVW = 1.0, TVH = .5625;
const TVS = VIDEOS.map((v, k) => {
  const T = { x:-RW / 2 + .07, y:k === 0 ? 2.22 : 1.5, z:-3.2, w:TVW, h:TVH };
  const idleTex = crested => canvasTex(1024, 576, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, k ? '#0e1a12' : '#121626'); gr.addColorStop(1, '#050806'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(214,180,120,.22)'; g.lineWidth = 2; for (let x = -h; x < w; x += 46){ g.beginPath(); g.moveTo(x, h); g.lineTo(x + h, 0); g.stroke(); }
    const tx = crested ? w * .42 : w * .1;
    g.fillStyle = '#d8b878'; g.textAlign = 'left'; g.font = '700 30px Inter, system-ui, sans-serif'; g.fillText('HIGHLIGHTS', tx, h * .3);
    g.fillStyle = '#f3e9d8'; let tfs = v.title.length > 14 ? 54 : 80; g.font = `800 ${tfs}px "Plus Jakarta Sans", system-ui, sans-serif`; while (g.measureText(v.title).width > w - tx - 40 && tfs > 30){ tfs -= 2; g.font = `800 ${tfs}px "Plus Jakarta Sans", system-ui, sans-serif`; } g.fillText(v.title, tx, h * .3 + (v.title.length > 14 ? 90 : 120));
    const cx = tx + 44, cy = h * .78; g.beginPath(); g.arc(cx, cy, 53, 0, Math.PI * 2); g.fillStyle = 'rgba(216,184,120,.95)'; g.fill();
    g.fillStyle = '#101010'; g.beginPath(); g.moveTo(cx - 12, cy - 19); g.lineTo(cx + 21, cy); g.lineTo(cx - 12, cy + 19); g.fill();
    g.fillStyle = '#f3e9d8'; g.font = v.external ? '700 38px Inter, system-ui, sans-serif' : '700 44px Inter, system-ui, sans-serif'; g.fillText(v.external ? 'Play on YouTube ↗' : 'Play', cx + 80, cy + 14);
  });
  const grp = new THREE.Group(); grp.position.set(T.x, T.y, T.z); grp.rotation.y = Math.PI / 2; scene.add(grp);
  grp.add(new THREE.Mesh(new RoundedBoxGeometry(TVW + .05, TVH + .05, .045, 3, .012), std({ color:'#0b0b0c', roughness:.25, metalness:.4 })));
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(TVW, TVH), new THREE.MeshBasicMaterial({ map:idleTex(false), toneMapped:false })); screen.position.z = .024; screen.userData.act = 'tv:' + k; grp.add(screen);
  /* each TV wears its team's crest on a white disc once the image loads */
  new THREE.TextureLoader().load(v.crest, t => {
    t.colorSpace = THREE.SRGBColorSpace;
    const disc = new THREE.Mesh(new THREE.CircleGeometry(.17, 48), new THREE.MeshBasicMaterial({ color:'#d9d9d9', toneMapped:false })); disc.position.set(-TVW * .3, 0, .0255);
    const crest = new THREE.Mesh(v.fit < 1 ? new THREE.PlaneGeometry(.34 * v.fit, .34 * v.fit) : new THREE.CircleGeometry(.17, 48), new THREE.MeshBasicMaterial({ map:t, toneMapped:false, color:new THREE.Color(.85, .85, .85) })); crest.position.set(-TVW * .3, 0, .026);
    disc.userData.act = crest.userData.act = 'tv:' + k; grp.add(disc, crest);
    screen.material.map = idleTex(true); screen.material.needsUpdate = true;
  });
  grp.traverse(o => { if (o.isMesh) o.userData.act = 'tv:' + k; });
  T.button = document.querySelectorAll('.wallPlay')[k];
  T.button.onclick = () => soccerKey('watch' + k);
  T.grp = grp; return T;
});
const tvGlow = new THREE.PointLight('#9fc0ff', 0, 2.2, 2); scene.add(tvGlow);
COLLIDERS_LATE.push({ x:TVS[0].x + .2, z:TVS[0].z, r:.12 });
/* soccer mode: the camera walks up to the wall; the album keeps turning; Watch puts the video on the TV */
const soccerCam = { p:new THREE.Vector3(), l:new THREE.Vector3() };
const sUI = document.getElementById('soccerUI'), tvWrap = document.getElementById('tvWrap'), tvFrame = document.getElementById('tvFrame');
let musicWas = false;
function setSoccerView(v){
  for (const T of TVS) T.button.hidden = true;
  if (v === 'tv'){ const T = TVS[Math.max(0, playing)], d = Math.max(1.3, 1.15 * (4 / 3) / (innerWidth / innerHeight)); soccerCam.p.set(T.x + d, T.y - .05, T.z); soccerCam.l.set(T.x, T.y - .1, T.z); }
  else { const back = Math.max(2.28, 3.25 / camera.aspect); soccerCam.p.set(-RW / 2 + back, 1.78, -2.4); soccerCam.l.set(-RW / 2, 1.7, -2.4); }
}
function enterSoccer(){
  if (document.pointerLockElement) document.exitPointerLock();
  mode = 'soccer'; mark('soccer'); document.body.classList.add('soccer'); setSoccerView('album'); showPhoto(album.i, true);
  sUI.hidden = false; document.getElementById('prompt').hidden = true; document.getElementById('sBack').focus({preventScroll:true});
}
function stopVideo(){
  if (!tvWrap.hidden){ tvWrap.hidden = true; tvFrame.src = 'about:blank'; tvGlow.intensity = 0; if (musicWas) Music.set(true); }
  playing = -1;
}
let playing = -1;
const NO_EMBED = /claudeusercontent\.com$|claude\.ai$/.test(location.hostname);
function soccerKey(a){
  if (a === 'prev') showPhoto(album.i - 1);
  else if (a === 'next') showPhoto(album.i + 1);
  else if (a === 'watch' || a === 'watch0' || a === 'watch1'){
    const k = a === 'watch' ? (playing >= 0 ? playing : 0) : +a.slice(-1);
    // The club reel is available on its YouTube page but cannot play in an iframe.
    if (NO_EMBED || VIDEOS[k].external){
      if (playing >= 0){ stopVideo(); setSoccerView('album'); }
      window.open('https://www.youtube.com/watch?v=' + VIDEOS[k].id, '_blank', 'noopener');
      return;
    }
    if (playing === k){ stopVideo(); setSoccerView('album'); return; }
    if (tvWrap.hidden){ musicWas = Music.on; if (musicWas) Music.set(false); }
    playing = k; setSoccerView('tv'); tvWrap.style.opacity = 0;
    tvFrame.src = `https://www.youtube-nocookie.com/embed/${VIDEOS[k].id}?autoplay=1&rel=0&playsinline=1&modestbranding=1`;
    document.getElementById('tvOpen').href = 'https://youtu.be/' + VIDEOS[k].id;
    tvWrap.hidden = false; tvGlow.position.set(TVS[k].x + .3, TVS[k].y, TVS[k].z); tvGlow.intensity = .8; document.getElementById('sBack').focus({preventScroll:true});
  }
  else if (a === 'back'){
    if (!tvWrap.hidden){ stopVideo(); setSoccerView('album'); return; }
    sUI.hidden = true; mode = 'walk'; document.body.classList.remove('soccer'); for (const k in keys) keys[k] = false;
  }
}
document.getElementById('sBack').onclick = () => soccerKey('back');
const _c = new THREE.Vector3();
function soccerTick(dt){
  /* album turns on its own, slower while someone is looking at it */
  if (mode !== 'soccer' && (mode !== 'walk' || dog.position.x > -1.4)) return;
  if (playing >= 0) return;
  loadPhoto((album.i+1)%albumTex.length);
  album.t += dt;
  if (album.t > (mode === 'soccer' ? 6 : album.hold) && albumTex.some(Boolean)) showPhoto(album.i + 1);
  if (album.fade < 1){ album.fade = Math.min(1, album.fade + dt * 1.2); albumPlanes[album.front].material.opacity = album.fade; if (album.fade === 1) albumPlanes[album.front ^ 1].visible = false; }
}
// Project the same screen corners for each interactive button and its video.
function placeOnTV(T, element){
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const sx of [-1,1]) for (const sy of [-1,1]){
    _c.set(sx*T.w/2, sy*T.h/2, .025);
    T.grp.localToWorld(_c).project(camera);
    const x = (_c.x+1)*innerWidth/2, y = (1-_c.y)*innerHeight/2;
    left=Math.min(left,x); right=Math.max(right,x);
    top=Math.min(top,y); bottom=Math.max(bottom,y);
  }
  Object.assign(element.style,{left:left+'px',top:top+'px',width:(right-left)+'px',height:(bottom-top)+'px'});
}
function updateWall(dt){
  if (mode !== 'soccer') return;
  if (playing < 0){
    if (camera.position.distanceTo(soccerCam.p) > .45) return;
    for (const T of TVS){
      placeOnTV(T,T.button);
      T.button.hidden=false;
    }
  } else {
    placeOnTV(TVS[playing],tvWrap);
    const settled = camera.position.distanceTo(soccerCam.p) < .05;
    tvWrap.style.opacity = Math.min(1, (+tvWrap.style.opacity || 0) + (settled ? dt * 3 : 0));
  }
}

/* ---------------- stations: the bar, the library and the chess table ---------------- */
/* a station takes over the camera and the panel at the bottom of the screen; Esc always walks you back out */
const stUI = document.getElementById('stUI'), stWho = document.getElementById('stWho'), stSub = document.getElementById('stSub'), stText = document.getElementById('stText'), stActs = document.getElementById('stActs');
const STATIONS = {};
const skylineBtn = document.getElementById('viewSeattle');
const closeView = document.getElementById('closeSeattle');
SPOTS.push({id:'seattle',pos:new THREE.Vector3(0,0,-3.65),r:1.42,label:'look out over Seattle',dot:'#a6dfff'});
STATIONS.seattle = {
  chipLater:true, hideDog:true,
  cam:{p:new THREE.Vector3(0,1.83,-2.02),l:new THREE.Vector3(0,1.87,-4.5)},
  enter(){
    if(greeting){ greeting=0; dog.rotation.y=Math.PI; }
    document.body.classList.add('skyline');
    closeView.hidden=false;
    closeView.focus({preventScroll:true});
    camPos.copy(this.cam.p); camLook.copy(this.cam.l);
  },
  key(k,e){ if(k==='escape'||k==='e'||k==='enter'||k===' ') leaveStation(); },
  leave(done){
    closeView.hidden=true;
    document.body.classList.remove('skyline');
    // Avoid flying the camera through the table on the way back.
    camPos.copy(dog.position).add(new THREE.Vector3(.36,1.26,1.5));
    camPos.z=Math.min(4.22,camPos.z);
    camLook.copy(dog.position).add(new THREE.Vector3(0,.76,-.8));
    done();
  }
};
closeView.onclick = leaveStation;
skylineBtn.onclick = () => {
  if(mode==='title') start(false);
  if(mode==='walk') enterStation('seattle');
};
let station = null, stTyper = null;
function stSay(who, text, sub = ''){
  stUI.hidden = false; stWho.textContent = who; stSub.textContent = sub;
  clearInterval(stTyper); stText.textContent = ''; let i = 0;
  stTyper = setInterval(() => { stText.textContent = text.slice(0, ++i); if (i >= text.length) clearInterval(stTyper); }, 16);
}
function stButtons(list){
  stActs.innerHTML = '';
  list.forEach(([text, fn, ghost]) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn' + (ghost ? ' ghost' : ''); b.textContent = text; b.onclick = () => { b.blur(); fn(); }; stActs.append(b); });
  const first = stActs.querySelector('button'); if (first) setTimeout(() => first.focus({ preventScroll:true }), 30);
}
function enterStation(id){
  const st = STATIONS[id]; if (!st || !dogChar || station) return;
  if (document.pointerLockElement) document.exitPointerLock();
  for (const k in keys) keys[k] = false; speed = 0;
  station = st; mode = 'station'; document.body.classList.add('station'); document.body.dataset.station = id; if (!st.chipLater) mark(id); prompt.hidden = true;
  st.enter();
}
function leaveStation(){
  if (!station || station.leaving) return; const st = station; st.leaving = true;
  stUI.hidden = true; clearInterval(stTyper);
  st.leave(() => { st.leaving = false; station = null; mode = 'walk'; document.body.classList.remove('station'); delete document.body.dataset.station; if (st.exitYaw !== undefined) yaw = st.exitYaw; pitch = .08; for (const k in keys) keys[k] = false; });
}
/* sitting the dog on any seat: walk the path, face the way the seat faces, sit back into it; lift raises the hips onto a tall stool */
let perch = null;
function sitAt(path, face, lift, done){ perch = { phase:'walk', path, face, lift, t:0, done }; }
function standFrom(face, lift, path, done){ once(dogChar, 'standup', STAND_SPEED); perch = { phase:'up', face, lift, path, t:0, done }; }
function perchTick(dt){
  if (!perch) return; const P = perch; P.t += dt;
  const fx = Math.sin(P.face), fz = Math.cos(P.face);
  if (P.phase === 'walk'){ if (followPath(P.path, dt)){ P.phase = 'turn'; pose(dogChar, { idle:1 }, 6); } }
  else if (P.phase === 'turn'){ if (turnTo(P.face, dt * 7) < .04){ dog.rotation.y = P.face; once(dogChar, 'sitdown', SIT_SPEED); P.phase = 'down'; P.t = 0; } }
  else if (P.phase === 'down'){
    const D = clips.sitdown.duration / SIT_SPEED; dog.position.y = P.lift * ease(Math.min(1, P.t / D));
    if (P.t >= D){ snap(dogChar, 'sitidle'); dog.position.x -= fx * SIT_BACK; dog.position.z -= fz * SIT_BACK; perch = null; if (P.done) P.done(); }
  } else if (P.phase === 'up'){
    const D = clips.standup.duration / STAND_SPEED; dog.position.y = P.lift * (1 - ease(Math.min(1, P.t / D)));
    if (P.t >= D){ snap(dogChar, 'idle'); dog.position.y = 0; dog.position.x += fx * STAND_FWD; dog.position.z += fz * STAND_FWD; P.phase = 'away'; }
  } else if (P.phase === 'away'){ if (followPath(P.path, dt)){ pose(dogChar, { idle:1 }, 5); perch = null; if (P.done) P.done(); } }
}
const READY = []; // things that need the character model; run once it has loaded

/* ---------------- the bar: a bartender, a stool, and Eyal's two beers ---------------- */
const BAR = { stool:new THREE.Vector3(-3.56, 0, 2.1), face:-Math.PI / 2, lift:.26, counter:new THREE.Vector3(-3.93, .604, 2.1), tap:new THREE.Vector3(-4.17, .605, 1.98-tapOffset) };
const BARTENDER_LOOK = { fur:'#6b4a2e', hat:'#101010', vest:'#ece6d8', shirt:'#fbfaf6', pants:'#121214' };
const BEERS = {
  guinness:{ name:'Guinness', liquid:'#160b06', settle:'#7a5236', head:'#efe2c4', headH:.013,
    pour:'One Guinness. I’ll let it settle before I top it up.',
    sips:[
      'That’s the one. Roasted barley, a creamy head from the nitrogen, and lighter than it looks.',
      'You can see the foam settling around the edge of the glass.',
      'Eyal used to order this in England.',
      'Last sip. You can tell a good pour: the foam leaves rings down the glass, one for every sip.'
    ] },
  superbock:{ name:'Super Bock', liquid:'#d8961c', settle:'#f0c25a', head:'#fffaf0', headH:.008,
    pour:'One Super Bock. It’s a Portuguese lager.',
    sips:[
      'Super Bock is a pale lager.',
      'Order a beer on tap in Porto and you ask for a “fino”. In Lisbon it’s an “imperial”. Same beer, different city.',
      'This was Eyal’s usual order in Portugal.',
      'Last sip. Saúde.'
    ] }
};
const barGlass = (() => {
  const g = new THREE.Group(); g.visible = false; g.scale.setScalar(1.3); scene.add(g);
  const wall = [[0, 0], [.024, 0], [.025, .004], [.027, .075], [.031, .09], [.03, .1], [.031, .112]].map(([r, y]) => new THREE.Vector2(r, y));
  const gm = glassM.clone(); gm.side = THREE.DoubleSide; gm.opacity = .22; gm.envMapIntensity = .8;
  g.add(new THREE.Mesh(new THREE.LatheGeometry(wall, 24), gm));
  const edgeM=gm.clone(); edgeM.opacity=.45;
  for(const [y,r] of [[.112,.031],[.003,.024]]){
    const lip=new THREE.Mesh(new THREE.TorusGeometry(r,.0011,6,32),edgeM);
    lip.rotation.x=Math.PI/2; lip.position.y=y; g.add(lip);
  }
  const lg = new THREE.CylinderGeometry(.0265, .0228, .09, 24); lg.translate(0, .045, 0);
  const froth = canvasTex(128,128,(g,w,h)=>{
    g.fillStyle='#fff'; g.fillRect(0,0,w,h);
    for(let i=0;i<1500;i++){
      g.fillStyle='rgba(158,122,74,.23)';
      g.beginPath(); g.arc(rnd(0,w),rnd(0,h),rnd(.3,1.7),0,Math.PI*2); g.fill();
    }
  });
  const liquidM = std({ color:'#160b06', roughness:.21, envMapIntensity:.23 });
  const headM = std({ color:'#efe2c4', map:froth, bumpMap:froth, bumpScale:.0006, roughness:.85, envMapIntensity:.2 });
  const liquid = new THREE.Mesh(lg, liquidM); liquid.position.y = .004; g.add(liquid);
  const head = new THREE.Mesh(new THREE.CylinderGeometry(.028, .0275, 1, 24), headM); g.add(head);
  /* the brand printed on the glass */
  const print = (text, fill, stroke) => canvasTex(512, 64, (c, w, h) => { c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = '800 40px "Plus Jakarta Sans", system-ui, sans-serif';
    for (const off of [w * .25, w * .75]){ if (stroke){ c.lineWidth = 6; c.strokeStyle = stroke; c.strokeText(text, off, h / 2); } c.fillStyle = fill; c.fillText(text, off, h / 2); } });
  const prints = { Guinness:print('GUINNESS', '#e9d39a'), 'Super Bock':print('SUPER BOCK', '#c8102e', '#ffffff') };
  const bandM = new THREE.MeshStandardMaterial({ map:prints.Guinness, transparent:true, roughness:.3, depthWrite:false });
  const band = new THREE.Mesh(new THREE.CylinderGeometry(.0272, .0266, .022, 32, 1, true), bandM); band.position.y = .058; band.renderOrder = 2; g.add(band);
  const set = (level, beer, settle = 1) => {
    liquid.visible = head.visible = level > .02;
    liquid.scale.y = Math.max(.001, level);
    liquidM.color.set(beer.settle).lerp(new THREE.Color(beer.liquid), settle);
    headM.color.set(beer.head);
    if (prints[beer.name] && bandM.map !== prints[beer.name]){ bandM.map = prints[beer.name]; bandM.needsUpdate = true; }
    const hh = beer.headH * THREE.MathUtils.smoothstep(level,.02,.14)*(1+.6*(1-settle));
    head.scale.x=head.scale.z=.82+.18*level;
    head.scale.y = Math.max(.001, hh); head.position.y = .004 + .09 * level + hh / 2;
  };
  return { g, set };
})();
const bar = { beer:null, level:0, line:0, anim:null, barman:null, barmanG:null, talk:0 };
READY.push(() => {
  const g = makeCharacter(BARTENDER_LOOK, false, true, 'bar'); g.position.set(-4.47, 0, 2.23); g.rotation.y = Math.PI / 2; scene.add(g);
  bar.barmanG = g; bar.barman = g.userData.char;
  rigArms(bar.barman);
  bar.barman.arm = ['LeftArm','LeftForeArm','LeftHand'].map(name=>bar.barman.model.getObjectByName('mixamorig'+name));
  const lb = label('Bartender'); lb.position.set(-4.47, 1.22, 2.23); scene.add(lb);
});
function barSay(text){ bar.talk = Math.max(2.2, text.length * .045); stSay('Bartender', text); }
function barMenu(){
  const full = bar.beer && bar.level > .05;
  const list = [];
  if (full) list.push(['Take a sip', barSip]);
  else list.push(['A Guinness, please', () => barPour('guinness'), full], ['A Super Bock', () => barPour('superbock'), true]);
  list.push(['Stand up · Esc', leaveStation, true]);
  stButtons(list);
}
function barPour(id){
  if (bar.anim) return;
  if (bar.beer && bar.level > .05 && bar.beer !== BEERS[id]){ barSay('Finish that ' + bar.beer.name + ' first. I’ll have the next one ready.'); return; }
  if (bar.beer && bar.level > .05){ barSay('You still have a drink on the bar.'); return; }
  bar.beer = BEERS[id]; bar.level = 0; bar.line = 0;
  BAR.tap.z = (id === 'guinness' ? 1.98 : 2.22) - tapOffset;
  barGlass.g.visible = true; barGlass.g.position.copy(BAR.tap); barGlass.g.rotation.set(0, 0, 0); barGlass.set(0, bar.beer, 0);
  bar.anim = { kind:'pour', t:0 }; stActs.innerHTML = '';
  barSay(bar.beer.pour);
}
function barSip(){
  if (bar.anim || !bar.beer || bar.level <= .05) return;
  bar.anim = { kind:'sip', t:0 }; stActs.innerHTML = '';
}
const _mouth = new THREE.Vector3();
const draught = new THREE.Mesh(new THREE.CylinderGeometry(.0042,.0035,1,9),std({roughness:.18,envMapIntensity:.3}));
draught.visible=false;
scene.add(draught);
const handleGoal=new THREE.Vector3(), handDir=new THREE.Vector3(), goalDir=new THREE.Vector3();
const jointPos=new THREE.Vector3(), jointTurn=new THREE.Quaternion(), parentTurn=new THREE.Quaternion();
// Bring the paw to the handle in world space, starting from this frame's idle pose.
// The character mixer restores the two joints before evaluating the next frame.
function reachTap(c,target,weight){
  if(!weight || reducedMotion.matches) return;
  const [shoulder,elbow,hand]=c.arm;
  c.saved[0].copy(shoulder.quaternion); c.saved[1].copy(elbow.quaternion);
  c.armActive=true;
  for(const bone of [shoulder,elbow,shoulder]){
    bone.getWorldPosition(jointPos);
    hand.getWorldPosition(handDir).sub(jointPos).normalize();
    goalDir.copy(target).sub(jointPos).normalize();
    jointTurn.setFromUnitVectors(handDir,goalDir);
    bone.parent.getWorldQuaternion(parentTurn);
    jointTurn.multiply(parentTurn).premultiply(parentTurn.invert());
    bone.quaternion.premultiply(jointTurn);
  }
  shoulder.quaternion.slerp(c.saved[0],1-weight);
  elbow.quaternion.slerp(c.saved[1],1-weight);
}
function resetTaps(){
  draught.visible=false;
  for(const lever of tapHandles) lever.rotation.z=0;
  bar.barman.body.rotation.x=0;
  bar.barmanG.position.z=2.23;
}

function barTick(dt){
  const here = station === STATIONS.bar && !station.leaving;
  if (bar.barman){
    const serving=bar.anim?.kind==='pour';
    aimHead(bar.barman, serving ? barGlass.g.position : here ? dogHead() : null, dt, bar.barmanG);
    bar.talk -= dt; bar.barman.body.rotation.z = here && bar.talk > 0 ? Math.sin(performance.now() / 400) * .025 : 0;
  }
  const A = bar.anim; if (!A) return;
  A.t += dt;
  if (A.kind === 'pour'){
    /* a stout gets the two-part pour and a moment to settle; a lager just pours */
    const two = bar.beer === BEERS.guinness, T = two ? 3.2 : 1.6;
    const flowTime=Math.max(0,A.t-.42);
    const lever=tapHandles[two ? 0 : 1];
    const smooth=THREE.MathUtils.smoothstep;
    const opening=(start,end)=>smooth(flowTime,start,start+.11)*(1-smooth(flowTime,end-.09,end));
    const flow=two ? opening(0,1)+opening(2,2.5) : opening(0,1.1);
    const reach=smooth(A.t,0,.42)*(1-smooth(flowTime,T-.42,T));
    lever.rotation.z=.36*flow;
    bar.barman.body.rotation.x=.028*reach;
    bar.barmanG.position.z=2.23 - .11*reach;
    handleGoal.set(-4.20-.023*flow,.885,BAR.tap.z);
    reachTap(bar.barman,handleGoal,reach);
    let lv, settle;
    if(two){
      lv=flowTime<1 ? .75*flowTime : flowTime<2 ? .75 : Math.min(1,.75+(flowTime-2)*.5);
      settle=Math.min(1,flowTime/2.6);
    } else {
      lv=Math.min(1,flowTime/1.1);
      settle=Math.min(1,flowTime/1.3);
    }
    barGlass.set(lv,bar.beer,settle);
    draught.visible=flow>.01;
    if(draught.visible){
      const surface=BAR.tap.y+1.3*(.004+lv*.09);
      draught.position.set(BAR.tap.x,(.808+surface)*.5,BAR.tap.z);
      draught.scale.set(flow,.808-surface,flow);
      draught.material.color.set(bar.beer.settle);
    }
    if(flowTime>T){
      const k=Math.min(1,(flowTime-T)/.64);
      barGlass.g.position.lerpVectors(BAR.tap,BAR.counter,ease(k));
      barGlass.g.position.y+=.014*Math.sin(k*Math.PI);
      if(k>=1){ bar.level=1; bar.anim=null; resetTaps(); barMenu(); }
    }
  } else if (A.kind === 'sip'){
    /* lift to the mouth, tip, set it back down */
    const T = 2.2, k = A.t / T;
    /* the rim meets the mouth, by the cigarette: aim from the ember, a little toward the middle of the snout */
    _mouth.copy(ember.position).add(new THREE.Vector3(Math.sin(dog.rotation.y), 0, Math.cos(dog.rotation.y)).multiplyScalar(.17)).add(new THREE.Vector3(0, -.14, 0));
    _mouth.x += (dog.position.x - ember.position.x) * .1; _mouth.z += (dog.position.z - ember.position.z) * .45;
    const up = k < .35 ? ease(k / .35) : k < .65 ? 1 : 1 - ease((k - .65) / .35);
    barGlass.g.position.lerpVectors(BAR.counter, _mouth, up);
    barGlass.g.rotation.z = -1.05 * (k < .35 ? 0 : k < .65 ? Math.sin((k - .35) / .3 * Math.PI) : 0) - .25 * up;
    const lv = bar.level - (k > .35 && k < .65 ? .26 * (k - .35) / .3 : k >= .65 ? .26 : 0);
    barGlass.set(Math.max(0, lv), bar.beer);
    if (A.t >= T){
      bar.level = Math.max(0, bar.level - .26); barGlass.g.rotation.z = 0; barGlass.g.position.copy(BAR.counter); bar.anim = null;
      const lines = bar.beer.sips; barSay(lines[Math.min(bar.line++, lines.length - 1)]);
      if (bar.level <= .05){ bar.level = 0; barGlass.set(0, bar.beer); setTimeout(() => { if (station === STATIONS.bar){ barSay('Another round? Same again, or the other one?'); barMenu(); } }, 2600); }
      else barMenu();
    }
  }
}
STATIONS.bar = {
  id:'bar', hideDog:false, exitYaw:-Math.PI / 2,
  cam:{ p:new THREE.Vector3(-3.54, 1.06, 3.19), l:new THREE.Vector3(-4.03, .62, 2.06) },
  enter(){
    const front = BAR.stool.clone().add(new THREE.Vector3(Math.sin(BAR.face) * SIT_FWD, 0, Math.cos(BAR.face) * SIT_FWD));
    sitAt([new THREE.Vector3(-3.15, 0, 2.6), new THREE.Vector3(-3.72, 0, 2.5), front], BAR.face, BAR.lift, () => {
      barSay(bar.beer && bar.level > .05 ? 'Welcome back. Your ' + bar.beer.name + ' is right where you left it.' : 'We have Guinness and Super Bock on tap. What would you like?');
      barMenu();
    });
  },
  leave(done){
    resetTaps();
    if(bar.anim?.kind==='pour') barGlass.g.visible=false;
    bar.anim=null; if (bar.beer && bar.level > .05) barGlass.g.position.copy(BAR.counter), barGlass.g.rotation.z = 0, barGlass.set(bar.level, bar.beer);
    standFrom(BAR.face, BAR.lift, [new THREE.Vector3(-3.72, 0, 2.5), new THREE.Vector3(-3.05, 0, 2.55)], done); },
  key(k){ if (k === 'escape') leaveStation(); else if (k === 'e' || k === 'enter'){ const b = stActs.querySelector('button'); if (b) b.click(); } else if (k === '1') barPour('guinness'); else if (k === '2') barPour('superbock'); },
  tick:barTick
};
SPOTS.push({ id:'bar', pos:new THREE.Vector3(-3.1, 0, 2.1), r:.75, label:'take a seat at the bar', dot:'#ffb060' });

/* ---------------- the library: a bookcase right of the fireplace; pull a book, read it ---------------- */
/* essays live in essays/: add a markdown file and a line in essays/index.json and a new book appears on the shelf */
const BOOKS = [
  { title:'The Story So Far', sub:'Volume I', color:'#5b1620', builtin:true, body:`# The Story So Far

I grew up playing soccer around Bellevue. Today I work with the people who run football clubs.

## Seattle
At the University of Washington I studied Informatics and Economics. At the Information School, I helped build a browser extension that gives readers context for news headlines.

## Work
At **Chewy**, I worked on the data behind order fulfillment. I also led a team of three at an internal hackathon. We placed third and two teams adopted our Airflow tool for 11 reporting workflows.

I joined **Arkero** as the second engineering hire. I’ve built tools for matchday planning, stadium repairs and sponsorship sales. I spent time at Southend, Bolton and Cambridge United and now manage our European club accounts.

## Outside work
I started the UW chapter of TAMID, which became ESEC. We hosted about 20 talks with founders and executives. More than 250 people came to our two-day event, Zero to One.

I also trained EyalBot on 6,606 of my chess games. You can play against it at the chess table.` },
  { title:'Hackathon Nights', sub:'Volume II', color:'#1f3a5f', builtin:true, body:`# Hackathon Nights

Some of the best things on this shelf were built in a weekend.

## Google DeepMind × YC
**BeamBell** took first place. We built phone agents that gather competitive research and earned an interview with Y Combinator.

## OpenAI GPT-5 hackathon, San Francisco
**Dress2Impress.** Snap into an avatar with your webcam, shop real items against the clock, try them on and walk a generated runway. A GPT stylist plays against you and a multimodal judge picks the winner. We built it in 24 hours and placed fourth.

## Meta hackathon
**OpenStylist.** An open-source AI stylist: describe a vibe, get a moodboard, real products and a virtual try-on. We placed seventh and shared the project on Reddit.

## Chewy internal hackathon
An agentic Apache Airflow framework, built with ML and BI engineers. 3rd out of 200.

## DubHacks
**RoamRich.** Round up your spending and invest the change.

## AWS Hack Day
A multi-agent investing pipeline that reads sentiment, pulls market data and paper-trades.

I wrote about how we chose ideas and divided the work in **Hack the Hackathon**.` },
  { title:'Essays', sub:'Coming soon', color:'#2d4a2a', builtin:true, body:`# Essays

This shelf is where Eyal’s essays go.

They are on their way. Each one will get its own book, right here next to the fire.

Come back soon, and bring a drink from the bar.` }
];
const LIB = { CX:3.72, W:1.3, H:2.3, D:.32, shelves:[.08, .5, .92, 1.34, 1.76], featY:.92 };
const lib = new THREE.Group(); lib.applyMatrix4(WALLS.right); scene.add(lib);
const libBooks = []; let libSel = 0, libAnim = null;
function spineTex(b){
  return canvasTex(96, 560, (g, w, h) => {
    g.fillStyle = b.color; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 900; i++){ g.fillStyle = `rgba(${Math.random() < .5 ? '0,0,0' : '255,230,200'},${rnd(0,.06)})`; g.fillRect(rnd(0,w), rnd(0,h), 2, 2); }
    g.fillStyle = '#d6b25e'; for (const y of [30, 44, h - 44, h - 30]) g.fillRect(6, y, w - 12, 5);
    g.save(); g.translate(w / 2 + 2, h / 2); g.rotate(-Math.PI / 2);
    g.fillStyle = '#efd8a0'; g.textAlign = 'center'; g.textBaseline = 'middle';
    let fs = 34; g.font = `800 ${fs}px "Plus Jakarta Sans", system-ui, sans-serif`; while (g.measureText(b.title.toUpperCase()).width > h - 150 && fs > 18){ fs -= 2; g.font = `800 ${fs}px "Plus Jakarta Sans", system-ui, sans-serif`; }
    g.fillText(b.title.toUpperCase(), 0, -10); g.font = '700 17px Inter, system-ui, sans-serif'; g.fillStyle = 'rgba(239,216,160,.8)'; g.fillText((b.sub || '').toUpperCase(), 0, 26);
    g.restore();
  });
}
const libBookM = (b) => { const side = std({ color:b.color, roughness:.6 }); const pages = std({ color:'#efe4cc', roughness:.9 }); return [pages, side, pages, pages, std({ map:spineTex(b), roughness:.55 }), side]; };
function shelveBooks(){
  libBooks.forEach(m => lib.remove(m)); libBooks.length = 0;
  const n = BOOKS.length, gap = .052, x0 = LIB.CX - (n - 1) * gap / 2;
  BOOKS.forEach((b, i) => {
    const h = .27 + (i % 3) * .012, m = new THREE.Mesh(new THREE.BoxGeometry(.046, h, .2), libBookM(b));
    m.position.set(x0 + i * gap, LIB.featY + .074 + h / 2, LIB.D - .14); m.rotation.y = 0; m.castShadow = true; // .074 = top face of the shelf board
    m.userData = { book:i, home:m.position.clone(), act:'library' }; lib.add(m); libBooks.push(m);
  });
}
{
  const at = WALLS.right, { CX, W, H, D } = LIB, wood = woodDkM;
  const box = (w, h, d, x, y, z, m = wood) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); b.castShadow = b.receiveShadow = true; lib.add(b); return b; };
  box(W, H, .02, CX, H / 2, .012, std({ color:'#1a0b05', roughness:.7 }));                 // back
  for (const s of [-1, 1]){ box(.05, H + .06, D + .02, CX + s * (W / 2 + .025), (H + .06) / 2, D / 2); box(.012, H - .1, .01, CX + s * (W / 2 + .025), H / 2, D + .016, gildM); }
  box(W + .16, .07, D + .06, CX, H + .06, D / 2 + .01); box(W + .2, .035, D + .1, CX, H + .11, D / 2 + .02); box(W + .17, .012, D + .07, CX, H + .025, D / 2 + .012, gildM);
  box(W + .1, .1, D + .04, CX, .05, D / 2 + .01);
  LIB.shelves.forEach(y => { box(W, .028, D, CX, y + .06, D / 2); box(W, .008, .006, CX, y + .05, D + .002, gildM); });
  /* the collection: one instanced mesh of leather and cloth spines, a gap left in the middle of the reading shelf */
  const spots = [], cols = ['#4a1a12', '#1d2b45', '#2c3b22', '#6a4a20', '#3a1b30', '#5a2a1a', '#20201c', '#7a5a30', '#40281a', '#233a3a'];
  LIB.shelves.forEach((sy, si) => {
    let x = CX - W / 2 + .03;
    while (x < CX + W / 2 - .04){
      const t = rnd(.022, .05), h = rnd(.2, .33) * (si === 4 ? .9 : 1);
      if (si === 2 && Math.abs(x - CX) < BOOKS.length * .03 + .08){ x += .02; continue; }
      if (Math.random() < .06){ x += rnd(.04, .1); continue; }
      const lean = x > CX + W / 2 - .12 && Math.random() < .5 ? -.18 : 0;
      spots.push([x + t / 2, sy + .074 + h / 2, D - .14 + rnd(-.015, .015), t, h, rnd(.17, .21), lean, cols[Math.floor(rnd(0, cols.length))]]);
      x += t + rnd(0, .004);
    }
  });
  const coll = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), std({ color:'#ffffff', roughness:.7 }), spots.length);
  const m4 = new THREE.Matrix4(), c = new THREE.Color();
  spots.forEach(([x, y, z, t, h, d, lean, col], i) => { m4.compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, lean)), new THREE.Vector3(t, h, d)); coll.setMatrixAt(i, m4); coll.setColorAt(i, c.set(col).multiplyScalar(rnd(.7, 1.15))); });
  coll.castShadow = true; coll.receiveShadow = true; lib.add(coll);
  /* a brass library lamp on the reading shelf's top edge, and a plaque */
  const lampL = new THREE.PointLight('#ffcf90', 2.2, 2.6, 1.6); lampL.position.set(CX, 1.95, .9); lib.add(lampL);
  const pq = plaque('THE LIBRARY · ESSAYS', .9); pq.position.set(CX, 2.47, .02); lib.add(pq);
  lib.updateMatrixWorld(true);
  for (let z = CX - W / 2; z <= CX + W / 2 + .01; z += .3) COLLIDERS_LATE.push({ x:RW / 2 - .2, z, r:.3 });
  wallGlow(at, CX, 1.4, 1.9, 2.2, .005);
}
shelveBooks();
/* essays from essays/index.json join the shelf when present: [{ "file":"my-essay.md", "title":"…", "sub":"2026" }] */
fetch('assets/essays/index.json').then(r => r.ok ? r.json() : []).then(list => Promise.all((list || []).map(e => fetch('assets/essays/' + e.file).then(r => r.ok ? r.text() : '').then(body => ({ title:e.title, sub:e.sub || '', color:e.color || ['#4a2a12', '#26324a', '#3a2a40', '#2a4030'][BOOKS.length % 4], body })))))
  .then(found => { const real = found.filter(b => b.body); if (!real.length) return; const k = BOOKS.findIndex(b => b.title === 'Essays'); if (k >= 0) BOOKS.splice(k, 1); BOOKS.push(...real); shelveBooks(); }).catch(() => {});

/* reading: a two-page spread, flowed into columns and turned a spread at a time */
const reader = document.getElementById('reader'), rdFlow = document.getElementById('rdFlow'), rdPages = document.getElementById('rdPages'), rdNum = document.getElementById('rdNum');
let rdPage = 0, rdCount = 1;
function md(src){
  const esc = t => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const inline = t => esc(t).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\*(.+?)\*/g, '<em>$1</em>').replace(/\[(.+?)\]\((https?:\/\/[^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  return src.replace(/^(#{1,2} .*)$/gm, '\n$1\n').trim().split(/\n\s*\n/).map(b => b.trim()).filter(Boolean).map(b => {
    if (/^# /.test(b)) return '<h1>' + inline(b.slice(2)) + '</h1>';
    if (/^## /.test(b)) return '<h2>' + inline(b.slice(3)) + '</h2>';
    if (/^> /.test(b)) return '<blockquote>' + inline(b.replace(/^> /gm, '')) + '</blockquote>';
    if (/^- /.test(b)) return '<ul>' + b.split('\n').map(l => '<li>' + inline(l.replace(/^- /, '')) + '</li>').join('') + '</ul>';
    return '<p>' + b.split('\n').map(inline).join('<br>') + '</p>';
  }).join('');
}
function rdLayout(){
  const G = 64, W = rdPages.clientWidth, cols = innerWidth < 700 ? 1 : 2, cw = (W - G * (cols - 1)) / cols;
  rdFlow.style.columnWidth = cw + 'px'; rdFlow.style.columnGap = G + 'px'; rdFlow.style.columnCount = 'auto';
  const n = Math.max(1, Math.round((rdFlow.scrollWidth + G) / (cw + G)));
  rdCount = Math.ceil(n / cols); rdPage = Math.min(rdPage, rdCount - 1);
  rdFlow.style.transform = `translateX(${-rdPage * (W + G)}px)`;
  rdNum.textContent = rdCount > 1 ? `${rdPage + 1} / ${rdCount}` : '';
  document.getElementById('rdPrev').disabled = rdPage === 0; document.getElementById('rdNext').disabled = rdPage >= rdCount - 1;
}
function openBook(i){
  const b = BOOKS[i]; rdFlow.innerHTML = md(b.body); rdPage = 0;
  reader.hidden = false; rdLayout(); document.getElementById('rdNext').focus({ preventScroll:true });
}
function closeBook(){ reader.hidden = true; libAnim = { i:libSel, dir:-1, t:0 }; libMenu(); }
document.getElementById('rdPrev').onclick = () => { rdPage = Math.max(0, rdPage - 1); rdLayout(); };
document.getElementById('rdNext').onclick = () => { rdPage = Math.min(rdCount - 1, rdPage + 1); rdLayout(); };
document.getElementById('rdClose').onclick = () => closeBook();
addEventListener('resize', () => { if (!reader.hidden) rdLayout(); });
function libMenu(){
  const b = BOOKS[libSel];
  stSay('THE LIBRARY', `“${b.title}”${b.sub ? ' · ' + b.sub : ''}. Pick a book with the arrows, or click one on the shelf.`, `BOOK ${libSel + 1} OF ${BOOKS.length}`);
  stButtons([['Pull it out and read', () => libPull(libSel)], ['‹', () => libPick(libSel - 1), true], ['›', () => libPick(libSel + 1), true], ['Back · Esc', leaveStation, true]]);
}
function libPick(i){ if (libAnim || !reader.hidden) return; libSel = (i + BOOKS.length) % BOOKS.length; libMenu(); }
function libPull(i){ if (libAnim || !reader.hidden) return; libSel = i; libAnim = { i, dir:1, t:0 }; stActs.innerHTML = ''; }
const _ray = new THREE.Raycaster(), _m2 = new THREE.Vector2();
function libHit(e){ _m2.set(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1); _ray.setFromCamera(_m2, camera); const h = _ray.intersectObjects(libBooks, false)[0]; return h ? h.object.userData.book : -1; }
STATIONS.library = {
  id:'library', hideDog:true, exitYaw:Math.PI / 2,
  cam:{ p:new THREE.Vector3(RW / 2 - 1.38, 1.12, LIB.CX), l:new THREE.Vector3(RW / 2, 1.04, LIB.CX) },
  enter(){ libSel = Math.min(libSel, BOOKS.length - 1); libMenu(); },
  leave(done){ reader.hidden = true; libAnim = null; libBooks.forEach(m => m.position.copy(m.userData.home)); dog.position.set(RW / 2 - 1.05, 0, LIB.CX - .1); dog.rotation.y = -Math.PI / 2; done(); },
  key(k){
    if (!reader.hidden){ if (k === 'escape' || k === 'e') closeBook(); else if (k === 'arrowright' || k === 'd' || k === ' ') document.getElementById('rdNext').click(); else if (k === 'arrowleft' || k === 'a') document.getElementById('rdPrev').click(); return; }
    if (k === 'escape') leaveStation(); else if (k === 'arrowleft' || k === 'a') libPick(libSel - 1); else if (k === 'arrowright' || k === 'd') libPick(libSel + 1); else if (k === 'enter' || k === 'e') libPull(libSel);
  },
  click(e){ const i = libHit(e); if (i >= 0){ if (i === libSel) libPull(i); else libPick(i); } },
  tick(dt){
    const here = station === STATIONS.library;
    libBooks.forEach((m, i) => {
      const hot = here && i === libSel && reader.hidden;
      if (!libAnim || libAnim.i !== i){ const want = m.userData.home.z + (hot ? .03 : 0); m.position.z += (want - m.position.z) * Math.min(1, dt * 10); }
      m.material[4].emissive.set(hot ? '#3a2a10' : '#000000');
    });
    if (libAnim){
      const A = libAnim, m = libBooks[A.i]; A.t += dt; const k = Math.min(1, A.t / .45);
      const out = A.dir > 0 ? ease(k) : 1 - ease(k);
      m.position.z = m.userData.home.z + .03 + .17 * out; m.rotation.x = -.12 * out;
      if (k >= 1){ libAnim = null; if (A.dir > 0) openBook(A.i); }
    }
  }
};
lib.updateMatrixWorld(true);
SPOTS.push({ id:'library', pos:new THREE.Vector3(RW / 2 - 1.0, 0, LIB.CX), r:.8, label:'browse the library', dot:'#c9a0ff' });

/* ---------------- the chess table: back left, under the painting; sit down and play EyalBot ---------------- */
/* EyalBot is Maia-2 fine-tuned on Eyal's chess.com games (~/Documents/projects/chess-bot), exported to
   chess/bot.onnx (int8) and run right here in the browser with onnxruntime-web. It predicts the move Eyal
   would play; it does not search ahead. If the model can't load, a small built-in engine plays instead.
   CHESS_BOT_URL is an optional override: the page POSTs { fen, moves:['e2e4', …] } and expects { move:'e7e5' }. */
const CHESS_BOT_URL = '';
const MAIA = { ort:'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.17.3/dist/', elo:1660, temp:1.6, floor:.02 }; // elo: Eyal's blitz ~1360 on chess.com, +300 for the Lichess scale the model uses
let maiaP = null;
function maiaLoad(){
  if (maiaP) return maiaP;
  maiaP = (async () => {
    if (!window.ort) await new Promise((ok, no) => { const sc = document.createElement('script'); sc.src = MAIA.ort + 'ort.min.js'; sc.onload = ok; sc.onerror = no; document.head.append(sc); });
    ort.env.wasm.wasmPaths = MAIA.ort; ort.env.wasm.numThreads = 1;
    const [sess, moves] = await Promise.all([ort.InferenceSession.create('assets/chess/bot.onnx', { executionProviders:['wasm'] }), fetch('assets/chess/moves.json').then(r => r.json())]);
    return { sess, idx:new Map(moves.map((m, i) => [m, i])) };
  })();
  maiaP.catch(() => {});
  return maiaP;
}
/* the position as Maia sees it: always from the side to move, so Black's positions are mirrored */
function maiaMove(M, s){
  const blk = s.side === 8, mir = sq => blk ? sq ^ 56 : sq, legal = Chess.legal(s);
  const x = new Float32Array(18 * 64);
  s.b.forEach((pc, sq) => { if (!pc) return; const mine = ((pc & 8) === s.side); x[((mine ? 0 : 6) + (pc & 7) - 1) * 64 + mir(sq)] = 1; });
  x.fill(1, 12 * 64, 13 * 64);
  const [K, Q, k, q] = blk ? [4, 8, 1, 2] : [1, 2, 4, 8];
  [K, Q, k, q].forEach((bit, i) => { if (s.castle & bit) x.fill(1, (13 + i) * 64, (14 + i) * 64); });
  if (s.ep >= 0 && legal.some(m => m.flag === Chess.EP)) x[17 * 64 + mir(s.ep)] = 1; // the training FENs only carried a capturable en-passant square
  const cat = e => e < 1100 ? 0 : e >= 2000 ? 10 : Math.floor((e - 1100) / 100) + 1, c = BigInt(cat(MAIA.elo));
  return M.sess.run({ boards:new ort.Tensor('float32', x, [1, 18, 8, 8]), elo_self:new ort.Tensor('int64', BigInt64Array.from([c]), [1]), elo_oppo:new ort.Tensor('int64', BigInt64Array.from([c]), [1]) }).then(out => {
    const lg = out.logits.data, cand = [];
    for (const m of legal){
      const u = Chess.sqName(mir(m.from)) + Chess.sqName(mir(m.to)) + (m.promo ? ' pnbrqk'[m.promo & 7] : ''), i = M.idx.get(u);
      if (i !== undefined) cand.push([m, lg[i]]);
    }
    if (!cand.length) return null;
    /* softmax, drop the long tail, then sample a little warmer than the model so games vary like Eyal's do */
    const mx = Math.max(...cand.map(c => c[1])); let p = cand.map(([m, l]) => [m, Math.exp(l - mx)]); const z = p.reduce((a, c) => a + c[1], 0);
    p = p.map(([m, v]) => [m, v / z]).filter(c => c[1] >= MAIA.floor).map(([m, v]) => [m, Math.pow(v, 1 / MAIA.temp)]);
    let r = Math.random() * p.reduce((a, c) => a + c[1], 0); for (const [m, v] of p){ if ((r -= v) <= 0) return m; } return p[0][0];
  });
}
const CHESS_COM = 'https://www.chess.com/member/EyalShechtman12';

const CH = { cx:-2.7, cz:-3.15, top:.4, S:.058 };
CH.surf = CH.top + .016;
CH.seat = new THREE.Vector3(CH.cx, 0, CH.cz + .66); CH.botAt = new THREE.Vector3(CH.cx, 0, CH.cz - .66);
const chessG = new THREE.Group(); chessG.position.set(CH.cx, 0, CH.cz); scene.add(chessG);
/* the board: walnut and maple squares in a frame with the files and ranks inlaid in brass */
function boardTex(flip){
  return canvasTex(1024, 1024, (g, w) => {
    const bd = Math.round(w * .055 / (8 * CH.S + .11)), sq = (w - 2 * bd) / 8;
    g.fillStyle = '#2a1309'; g.fillRect(0, 0, w, w);
    for (let i = 0; i < 2600; i++){ g.fillStyle = `rgba(${Math.random() < .5 ? '0,0,0' : '255,210,160'},${rnd(0, .05)})`; g.fillRect(rnd(0, w), rnd(0, w), rnd(2, 30), 1.5); }
    for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++){
      const light = (f + r) % 2 === 1, x = bd + f * sq, y = bd + (7 - r) * sq;
      g.fillStyle = light ? '#e4cfa0' : '#6e3b1c'; g.fillRect(x, y, sq + .5, sq + .5);
      for (let k = 0; k < 18; k++){ g.fillStyle = light ? `rgba(150,100,40,${rnd(.04, .12)})` : `rgba(20,8,2,${rnd(.05, .18)})`; g.fillRect(x, y + rnd(0, sq), sq, rnd(1, 3)); }
    }
    g.strokeStyle = '#c9a24a'; g.lineWidth = 4; g.strokeRect(bd - 4, bd - 4, 8 * sq + 8, 8 * sq + 8);
    g.fillStyle = '#d6b25e'; g.font = `700 ${Math.round(bd * .5)}px Inter, system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let i = 0; i < 8; i++){
      const file = 'abcdefgh'[flip ? 7 - i : i], rank = String(flip ? i + 1 : 8 - i);
      g.fillText(file, bd + (i + .5) * sq, w - bd / 2); g.fillText(rank, bd / 2, bd + (i + .5) * sq);
    }
  });
}
const boardM = std({ map:boardTex(false), roughness:.32, envMapIntensity:.5 });
const boardTop = new THREE.Mesh(new THREE.PlaneGeometry(8 * CH.S + .11, 8 * CH.S + .11), boardM);
boardTop.rotation.x = -Math.PI / 2; boardTop.position.y = CH.surf + .0005; boardTop.receiveShadow = true; chessG.add(boardTop);
{
  const walnutM = std({ color:'#3a1d0c', roughness:.35, envMapIntensity:.6 }), W = 8 * CH.S + .11;
  const box = (w, h, d, x, y, z, m) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); b.castShadow = b.receiveShadow = true; chessG.add(b); return b; };
  box(W, .016, W, 0, CH.surf - .008, 0, walnutM);                                   // board body
  box(.74, .03, .74, 0, CH.top - .015, 0, woodDkM);                                   // table top
  box(.76, .012, .76, 0, CH.top - .034, 0, gildM);                                     // brass edge
  const leg = new THREE.Mesh(new THREE.LatheGeometry([[0, 0], [.2, 0], [.2, .02], [.12, .04], [.05, .07], [.04, .15], [.055, .22], [.035, .3], [.06, CH.top - .04], [0, CH.top - .04]].map(([r, y]) => new THREE.Vector2(r, y)), 28), walnutM);
  leg.castShadow = true; chessG.add(leg);
  /* a chess clock at the dog's right hand */
  const clk = new THREE.Group(); clk.position.set(.3, CH.top, -.27); clk.rotation.y = -Math.PI / 2; chessG.add(clk);
  const cb = new THREE.Mesh(new THREE.BoxGeometry(.16, .06, .05), woodDkM); cb.position.y = .03; cb.rotation.x = -.15; cb.castShadow = true; clk.add(cb);
  const face = canvasTex(256, 96, (g, w, h) => { g.fillStyle = '#efe4cc'; for (const x of [8, 136]){ g.beginPath(); g.arc(x + 56, h / 2, 40, 0, Math.PI * 2); g.fill(); } g.strokeStyle = '#1c120b'; g.lineWidth = 4; for (const [x, a] of [[64, -.6], [192, .9]]){ g.beginPath(); g.moveTo(x, h / 2); g.lineTo(x + Math.sin(a) * 30, h / 2 - Math.cos(a) * 30); g.stroke(); } });
  const fm = new THREE.Mesh(new THREE.PlaneGeometry(.15, .056), std({ map:face, roughness:.4 })); fm.position.set(0, .03, .0255); fm.rotation.x = -.15; clk.add(fm);
  for (const s of [-1, 1]){ const btn = new THREE.Mesh(new THREE.CylinderGeometry(.008, .008, .012, 12), gildM); btn.position.set(s * .045, .068, -.004); clk.add(btn); }
  const lamp = new THREE.PointLight('#ffd7a0', 2.4, 2.4, 1.6); lamp.position.set(0, 1.55, .1); chessG.add(lamp);
  COLLIDERS_LATE.push({ x:CH.cx, z:CH.cz, r:.44 });
}
/* the pieces: turned on a lathe, ivory and ebony */
const pieceGeo = (() => {
  const arc = (cy, rad, a0, a1, n = 8) => Array.from({ length:n + 1 }, (_, i) => { const a = (a0 + (a1 - a0) * i / n) * Math.PI / 180; return [Math.cos(a) * rad, cy + Math.sin(a) * rad]; });
  const BASE = [[0, 0], [.02, 0], [.02, .005], [.017, .008], [.013, .01]];
  const L = pts => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(Math.max(r, 0), y)), 28);
  const g = {};
  g[1] = [L([...BASE, [.008, .014], [.0055, .026], [.009, .028], [.0055, .03], ...arc(.0375, .0085, -60, 90)])];
  g[4] = [L([...BASE, [.012, .012], [.011, .034], [.0135, .036], [.0135, .048], [.0095, .048], [.0095, .044], [0, .044]])];
  g[3] = [L([...BASE, [.009, .014], [.006, .03], [.0095, .032], [.006, .034], ...arc(.045, .0095, -50, 65), [.003, .055], ...arc(.0585, .0035, -60, 90)])];
  g[5] = [L([...BASE, [.011, .013], [.0065, .04], [.011, .043], [.007, .046], [.012, .059], [.008, .06], ...arc(.062, .0045, -30, 90)])];
  g[6] = [L([...BASE, [.012, .013], [.007, .046], [.0115, .049], [.0075, .052], [.0125, .066], [.006, .068], [0, .068]]), new THREE.BoxGeometry(.004, .016, .004).translate(0, .076, 0), new THREE.BoxGeometry(.012, .004, .004).translate(0, .078, 0)];
  const head = new THREE.Shape([[-.01, .014], [.01, .014], [.008, .028], [.014, .04], [.013, .048], [.005, .058], [-.002, .06], [-.009, .054], [-.012, .044], [-.007, .034], [-.011, .024]].map(([x, y]) => new THREE.Vector2(x, y)));
  const hg = new THREE.ExtrudeGeometry(head, { depth:.011, bevelEnabled:true, bevelThickness:.002, bevelSize:.0015, bevelSegments:2 }); hg.translate(0, 0, -.0055);
  g[2] = [L([...BASE, [.012, .013], [.012, .016], [0, .016]]), hg];
  return g;
})();
const pieceM = [std({ color:'#efe2c6', roughness:.32, envMapIntensity:.5 }), std({ color:'#1d1411', roughness:.28, envMapIntensity:.7 })];
function makePiece(pc){
  const grp = new THREE.Group(), m = pieceM[pc & 8 ? 1 : 0];
  pieceGeo[pc & 7].forEach(geo => { const mesh = new THREE.Mesh(geo, m); mesh.castShadow = true; grp.add(mesh); });
  grp.scale.setScalar(1.3); grp.userData.pc = pc; chessG.add(grp); return grp;
}
/* square highlights: the selected piece, where it can go, the last move, a king in check */
const hiGeo = new THREE.PlaneGeometry(CH.S, CH.S).rotateX(-Math.PI / 2), dotGeo = new THREE.CircleGeometry(CH.S * .17, 20).rotateX(-Math.PI / 2), ringGeo = new THREE.RingGeometry(CH.S * .36, CH.S * .46, 28).rotateX(-Math.PI / 2);
const hiMat = c => new THREE.MeshBasicMaterial({ color:c, transparent:true, opacity:.45, depthWrite:false, polygonOffset:true, polygonOffsetFactor:-2 });
const hiSel = new THREE.Mesh(hiGeo, hiMat('#ffd060')), hiFrom = new THREE.Mesh(hiGeo, hiMat('#c9a24a')), hiTo = new THREE.Mesh(hiGeo, hiMat('#c9a24a')), hiChk = new THREE.Mesh(hiGeo, hiMat('#ff3030'));
hiFrom.material.opacity = hiTo.material.opacity = .3;
[hiSel, hiFrom, hiTo, hiChk].forEach(m => { m.visible = false; chessG.add(m); });
const dotM = hiMat('#1b1b1b'); dotM.opacity = .35;
const dots = Array.from({ length:28 }, () => { const m = new THREE.Mesh(dotGeo, dotM); m.visible = false; chessG.add(m); return m; });
const rings = Array.from({ length:12 }, () => { const m = new THREE.Mesh(ringGeo, dotM); m.visible = false; chessG.add(m); return m; });

const chess = { s:Chess.start(), past:[], log:[], you:0, flip:false, sel:-1, meshes:new Array(64).fill(null), tray:[[], []], tweens:[], thinking:false, over:null, seated:false, bot:null, botG:null, lean:0, met:false };
function sqPos(sq, y = CH.surf){ let f = sq & 7, r = sq >> 3; if (chess.flip){ f = 7 - f; r = 7 - r; } return new THREE.Vector3((f - 3.5) * CH.S, y, -(r - 3.5) * CH.S); }
/* captured pieces stand in a row beside the board: yours on your right, EyalBot's on your left */
function trayPos(side, i){ const x = side === 0 ? .325 : -.325; return new THREE.Vector3(x, CH.top, .25 - i * .028); }
function toTray(mesh, takerIsYou){ if (!mesh.parent) return; const t = takerIsYou ? 0 : 1; const i = chess.tray[t].length; chess.tray[t].push(mesh); tween(mesh, trayPos(t, i), .06, .5, .95); }
function tween(mesh, to, lift = .03, dur = .45, scale = null, done = null){
  chess.tweens = chess.tweens.filter(tw => tw.mesh !== mesh);
  chess.tweens.push({ mesh, from:mesh.position.clone(), to, lift, dur, t:0, s0:mesh.scale.x, s1:scale ?? mesh.scale.x, done });
}
function chLayout(){
  /* rebuild every piece from the position: new game, take-back, or switching sides */
  chess.tweens.length = 0;
  chess.meshes.forEach(m => m && chessG.remove(m)); chess.tray.flat().forEach(m => chessG.remove(m));
  chess.meshes = new Array(64).fill(null); chess.tray = [[], []];
  chess.s.b.forEach((pc, sq) => { if (!pc) return; const m = makePiece(pc); m.position.copy(sqPos(sq)); if ((pc & 7) === Chess.N) m.rotation.y = ((pc & 8) ? 1 : 0) ^ (chess.flip ? 1 : 0) ? -Math.PI / 2 : Math.PI / 2; chess.meshes[sq] = m; });
  /* what is missing from each side goes back on the trays */
  const start = { 1:8, 2:2, 3:2, 4:2, 5:1 };
  for (const color of [0, 8]){
    for (const t of [5, 4, 3, 2, 1]){
      const have = chess.s.b.filter(pc => pc === (t | color)).length;
      for (let k = have; k < start[t]; k++){ const m = makePiece(t | color), side = color === chess.you ? 1 : 0, i = chess.tray[side].length; m.position.copy(trayPos(side, i)); m.scale.setScalar(.95); chess.tray[side].push(m); }
    }
  }
  boardM.map = boardTex(chess.flip); boardM.needsUpdate = true;
  chHighlights();
}
function chHighlights(){
  const last = chess.log[chess.log.length - 1];
  hiFrom.visible = hiTo.visible = !!last; if (last){ hiFrom.position.copy(sqPos(last.m.from, CH.surf + .001)); hiTo.position.copy(sqPos(last.m.to, CH.surf + .001)); }
  const chk = Chess.inCheck(chess.s); hiChk.visible = chk; if (chk) hiChk.position.copy(sqPos(chess.s.b.indexOf(Chess.K | chess.s.side), CH.surf + .0015));
  hiSel.visible = chess.sel >= 0; if (chess.sel >= 0) hiSel.position.copy(sqPos(chess.sel, CH.surf + .002));
  dots.forEach(d => d.visible = false); rings.forEach(d => d.visible = false);
  if (chess.sel >= 0){
    let di = 0, ri = 0;
    Chess.legal(chess.s).filter(m => m.from === chess.sel).forEach(m => {
      const mk = m.cap ? rings[ri++] : dots[di++]; if (!mk) return; mk.visible = true; mk.position.copy(sqPos(m.to, CH.surf + .0025));
    });
  }
}
/* play a move on the board: slide (a knight hops), take, castle, promote */
function chPlay(m){
  const s = chess.s, me = s.side, isYou = me === chess.you;
  const sanStr = Chess.san(s, m);
  chess.past.push(s); chess.log.push({ m, san:sanStr });
  const mv = chess.meshes[m.from]; chess.meshes[m.from] = null;
  const capSq = m.flag === Chess.EP ? m.to + (me ? 8 : -8) : m.cap ? m.to : -1;
  if (capSq >= 0){ const cm = chess.meshes[capSq]; chess.meshes[capSq] = null; if (cm) setTimeout(() => toTray(cm, isYou), 260); }
  const knight = (s.b[m.from] & 7) === Chess.N;
  tween(mv, sqPos(m.to), knight ? .07 : .022, .5, null, m.promo ? () => { chessG.remove(mv); const q = makePiece(m.promo | me); q.position.copy(sqPos(m.to)); chess.meshes[m.to] = q; } : null);
  chess.meshes[m.to] = mv;
  if (m.flag === Chess.CASTLE){
    const rf = m.to > m.from ? m.from + 3 : m.from - 4, rt = m.to > m.from ? m.from + 1 : m.from - 1;
    const rk = chess.meshes[rf]; chess.meshes[rf] = null; chess.meshes[rt] = rk; if (rk) setTimeout(() => tween(rk, sqPos(rt), .05, .45), 200);
  }
  chess.s = Chess.make(s, m); chess.sel = -1; chHighlights();
  chess.over = Chess.status(chess.s);
  return sanStr;
}
function chSay(text){ stSay('EYALBOT', text, chMoveNo()); }
function chMoveNo(){ return chess.over ? 'GAME OVER' : `MOVE ${chess.s.full} · YOU PLAY ${chess.you ? 'BLACK' : 'WHITE'}`; }
function chOverText(){
  const o = chess.over, youMated = o === 'mate' && chess.s.side === chess.you;
  if (o === 'mate') return youMated ? 'Checkmate. EyalBot wins.' : 'Checkmate. You win.';
  if (o === 'stalemate') return 'Draw by stalemate.';
  if (o === 'fifty') return 'Fifty moves without a capture or a pawn move. That’s a draw.';
  return 'Not enough pieces left to mate. It’s a draw.';
}
function chMenu(){
  const list = [];
  /* the side you play is always one click away: White and Black before a game, Switch sides during one */
  if (!chess.log.length || chess.over) list.push([(chess.you === 0 && !chess.over ? '✓ ' : '') + 'Play White', () => chNew(0), chess.you !== 0 || !!chess.over], [(chess.you === 8 && !chess.over ? '✓ ' : '') + 'Play Black', () => chNew(8), chess.you !== 8 || !!chess.over]);
  else list.push(['Take back', chUndo, true], ['Resign', chResign, true], ['New game · ' + (chess.you ? 'play White' : 'play Black'), () => chNew(chess.you ? 0 : 8), true]);
  list.push(['Eyal on chess.com ↗', () => window.open(CHESS_COM, '_blank', 'noopener'), true], ['Stand up · Esc', leaveStation, true]);
  stButtons(list);
}
function chNew(color){
  chess.s = Chess.start(); chess.past = []; chess.log = []; chess.you = color; chess.flip = color === 8; chess.sel = -1; chess.over = null; chess.thinking = false;
  chLayout(); chMenu();
  if (color === 8){ chSay('You’ve got Black. I’ll open.'); setTimeout(chBotMove, 900); }
  else chSay('You’ve got White. Click a piece to move it, then click where it should go.');
}
function chUndo(){
  if (chess.thinking || !chess.past.length) return;
  let n = chess.s.side === chess.you ? 2 : 1; if (chess.past.length < n) n = chess.past.length;
  chess.s = chess.past[chess.past.length - n]; chess.past.length -= n; chess.log.length -= n; chess.over = null; chess.sel = -1;
  if (chess.s.side !== chess.you){ chLayout(); chMenu(); setTimeout(chBotMove, 600); return; }
  chLayout(); chMenu(); chSay('Move undone.');
}
function chResign(){ if (chess.over) return; chess.over = 'resign'; chSay('You resigned. Choose a side to start another game.'); stSub.textContent = 'GAME OVER'; chMenu(); }
function chAfterBot(san, m){
  chMenu();
  if (chess.over) return chSay(`I play ${san}. ` + chOverText());
  if (Chess.inCheck(chess.s)) return chSay(`${san}. Check.`);
  if (m.cap && (m.cap & 7) === Chess.Q) return chSay(`${san}. Queen captured.`);
  chSay(`I play ${san}. ` + 'Your move.');
}
async function chBotMove(){
  if (chess.over || chess.s.side === chess.you || chess.thinking) return;
  chess.thinking = true; chess.lean = 1;
  const s = chess.s; let m = null;
  if (CHESS_BOT_URL){
    try {
      const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 8000);
      const r = await fetch(CHESS_BOT_URL, { method:'POST', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify({ fen:Chess.fen(s), moves:chess.log.map(l => Chess.uci(l.m)) }), signal:ctl.signal });
      clearTimeout(timer);
      const want = ((await r.json()).move || '').slice(0, 4);
      m = Chess.legal(s).find(x => Chess.uci(x).slice(0, 4) === want) || null;
    } catch (_) { m = null; }
  }
  if (!m){ try { m = await maiaMove(await maiaLoad(), s); } catch (_) { m = null; } }
  await new Promise(r => setTimeout(r, 450));
  if (chess.s !== s || !chess.thinking){ chess.thinking = false; return; }
  if (!m) m = Chess.best(s, s.full < 4 ? 3 : 4);
  chess.thinking = false; chess.lean = 0;
  if (!m) return;
  chAfterBot(chPlay(m), m);
}
function chClick(sq){
  if (!chess.seated || chess.over || chess.thinking || chess.s.side !== chess.you || chess.tweens.length) return;
  const pc = chess.s.b[sq];
  if (chess.sel >= 0){
    const m = Chess.legal(chess.s).find(x => x.from === chess.sel && x.to === sq);
    if (m){
      const san = chPlay(m); chMenu();
      if (chess.over){ chSay(`${san}. ` + chOverText()); return; }
      if (m.cap && (m.cap & 7) === Chess.Q) chSay('Queen captured. Thinking…');
      else chSay(Chess.inCheck(chess.s) ? 'Check. Thinking…' : 'Let me think…');
      setTimeout(chBotMove, 650); return;
    }
  }
  if (pc && (pc & 8) === chess.you && Chess.legal(chess.s).some(x => x.from === sq)){ chess.sel = sq === chess.sel ? -1 : sq; chHighlights(); return; }
  chess.sel = -1; chHighlights();
}
const _cRay = new THREE.Raycaster(), _cM = new THREE.Vector2(), _cP = new THREE.Vector3();
function chPick(e){
  _cM.set(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1); _cRay.setFromCamera(_cM, camera);
  const h = _cRay.intersectObject(boardTop, false)[0]; if (!h) return -1;
  _cP.copy(h.point); chessG.worldToLocal(_cP);
  let f = Math.floor(_cP.x / CH.S + 4), r = Math.floor(-_cP.z / CH.S + 4);
  if (f < 0 || f > 7 || r < 0 || r > 7) return -1;
  if (chess.flip){ f = 7 - f; r = 7 - r; }
  return r * 8 + f;
}
READY.push(() => {
  /* the two chairs, and EyalBot in the far one */
  for (const [at, rot] of [[CH.seat, 0], [CH.botAt, Math.PI]]){ const ch = chair.clone(); ch.traverse(o => { if (o.isMesh) o.userData.act = null; }); ch.position.copy(at); ch.rotation.y = rot; scene.add(ch); chairBox(at.x, at.z, rot); }
  const g = makeCharacter({ fur:'#9aa1a8', hat:'#14161a', vest:'#1e2733', shirt:'#f3f1ec', pants:'#1e2733' }, false, true, 'chess'), c = g.userData.char;
  g.position.copy(CH.botAt); g.rotation.y = 0; scene.add(g);
  pose(c, { sitidle:1 }); c.w.idle = 0; c.w.sitidle = 1; c.acts.sitidle.timeScale = .7;
  const lb = label('EyalBot'); lb.position.set(CH.botAt.x, 1.2, CH.botAt.z); scene.add(lb);
  chess.bot = c; chess.botG = g;
  chLayout();
});
const _boardC = new THREE.Vector3(CH.cx, CH.surf, CH.cz);
STATIONS.chess = {
  id:'chess', hideDog:false, exitYaw:0,
  cam:{ p:new THREE.Vector3(CH.cx + .04, 1.5, CH.cz + .74), l:new THREE.Vector3(CH.cx, .3, CH.cz - .04) },
  enter(){
    maiaLoad(); // start fetching EyalBot's model while the dog sits down
    const C = CH.seat, front = C.clone().add(new THREE.Vector3(0, 0, -SIT_FWD)), side = dog.position.x < C.x ? -1 : 1;
    sitAt([new THREE.Vector3(C.x + side * .46, 0, C.z + .05), new THREE.Vector3(C.x + side * .3, 0, front.z), front], Math.PI, 0, () => {
      chess.seated = true; chMenu();
      if (!chess.met){ chess.met = true; chSay('EyalBot learned from 6,606 of Eyal’s games. You have White. Select a piece and then its destination.'); }
      else if (chess.over || !chess.log.length) chSay('Choose White or Black.');
      else { chSay(chess.s.side === chess.you ? 'Your move.' : 'My move.'); if (chess.s.side !== chess.you) setTimeout(chBotMove, 700); }
    });
  },
  leave(done){
    chess.seated = false; chess.sel = -1; chHighlights();
    const C = CH.seat;
    standFrom(Math.PI, 0, [new THREE.Vector3(C.x + .4, 0, C.z - SIT_FWD), new THREE.Vector3(C.x + .5, 0, C.z + .4)], done);
  },
  key(k){ if (k === 'escape') leaveStation(); else if (k === 'n' && (chess.over || !chess.log.length)) chNew(chess.you); else if (k === 'u' || k === 'backspace') chUndo(); },
  click(e){ const sq = chPick(e); if (sq >= 0) chClick(sq); },
  tick(dt){
    for (const tw of chess.tweens.slice()){
      tw.t += dt; const k = Math.min(1, tw.t / tw.dur), e = ease(k);
      tw.mesh.position.lerpVectors(tw.from, tw.to, e); tw.mesh.position.y += Math.sin(k * Math.PI) * tw.lift;
      tw.mesh.scale.setScalar(tw.s0 + (tw.s1 - tw.s0) * e);
      if (k >= 1){ chess.tweens.splice(chess.tweens.indexOf(tw), 1); if (tw.done) tw.done(); }
    }
    if (chess.bot){
      const here = station === STATIONS.chess && chess.seated;
      aimHead(chess.bot, here ? (chess.thinking || chess.s.side !== chess.you ? _boardC : dogHead()) : null, dt, chess.botG);
      chess.bot.body.rotation.x += ((chess.thinking ? .1 : 0) - chess.bot.body.rotation.x) * Math.min(1, dt * 4);
    }
  }
};
SPOTS.push({ id:'chess', pos:new THREE.Vector3(CH.cx + .1, 0, CH.cz + 1.3), r:.7, label:'play EyalBot at chess', dot:'#7fd1ff' });

/* ---------------- the music corner: the grand piano and the guitar, played right on the instruments ---------------- */
/* shared by both: one room reverb, the song fading out on your first note, and a small pill with the controls */
const jamEl = document.getElementById('jam'), jamHint = document.getElementById('jamHint');
const jam = { paused:false, musicWas:false, room:null };
function jamRoom(){
  if (!jam.room){
    const ctx = audioCtx(), len = ctx.sampleRate * 1.8 | 0, ir = ctx.createBuffer(2, len, ctx.sampleRate), g = ctx.createGain();
    for (let c = 0; c < 2; c++){ const d = ir.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.4); }
    jam.room = ctx.createConvolver(); jam.room.buffer = ir; g.gain.value = .2; jam.room.connect(g); g.connect(ctx.destination);
  }
  if (AC.state !== 'running') AC.resume();
  return jam.room;
}
function jamStart(){ if (!jam.paused){ jam.paused = true; jam.musicWas = Music.on; if (Music.on) Music.set(false); } }
/* if you switch the music back on while playing, that's your call: don't switch it on again on the way out */
function jamEnd(){ if (jam.musicWas && !Music.on) Music.set(true); jam.paused = jam.musicWas = false; setTimeout(() => { if (AC && !Synth.on && !station && AC.state === 'running') AC.suspend(); }, 2500); }
function jamTick(){ if (jam.paused && jam.musicWas && Music.on) jam.musicWas = false; }
function jamShow(kind, hint){ jamEl.className = kind; document.getElementById('jamWho').textContent = 'THE MUSIC CORNER · ' + kind.toUpperCase(); jamHint.innerHTML = hint; jamEl.hidden = false; document.body.classList.add('jam'); }
function jamHide(){ jamEl.hidden = true; document.body.classList.remove('jam'); }
const _jr = new THREE.Raycaster(), _jm = new THREE.Vector2();
function jamRay(e){ _jm.set(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1); _jr.setFromCamera(_jm, camera); return _jr; }
/* frame a w × h patch of an instrument (in its own local space) from along direction n */
function fitCam(cam, group, c, n, w, h){
  const t = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)), d = Math.max(h / 2 / t, w / 2 / (t * camera.aspect)) * 1.05;
  cam.l.copy(c); group.localToWorld(cam.l); cam.p.copy(n).normalize().multiplyScalar(d).add(c); group.localToWorld(cam.p);
}
const letterTex = (L, ink, w = 64) => canvasTex(w, 64, (g, W, H) => { g.font = '700 46px Inter, system-ui, sans-serif'; g.fillStyle = ink; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(L, W / 2, H / 2 + 2); });

/* ---- the piano: a top-down view of the keys; the computer-key letters sit on the ivories, keys light up gold as they play ---- */
/* computer keys by position (e.code), so other layouts work too: the home row is the white keys, the row above the black ones */
const PN_CODES = { KeyA:0, KeyW:1, KeyS:2, KeyE:3, KeyD:4, KeyF:5, KeyT:6, KeyG:7, KeyY:8, KeyH:9, KeyU:10, KeyJ:11, KeyK:12, KeyO:13, KeyL:14, KeyP:15, Semicolon:16, Quote:17 };
const PN_LETTER = ['A', 'W', 'S', 'E', 'D', 'F', 'T', 'G', 'Y', 'H', 'U', 'J', 'K', 'O', 'L', 'P', ';', '\''];
/* Salamander Grand Piano (Yamaha C5), sampled by Alexander Holm, CC BY 3.0; one sample every minor third, pitched to the notes between */
const PN_SAMPLES = 'https://cdn.jsdelivr.net/gh/Tonejs/audio@efd8296360f9526e379bfbe5c1698ff54d6a1d34/salamander/';
const pn = { live:false, lo:48, notes:0, voices:new Map(), count:new Map(), held:new Map(), ptr:new Map(), bus:null, wave:null, buf:{}, loading:false, labG:null, labs:[], auto:false, songT:0, songI:0, songOn:[], songKeys:new Map() };
const pnName = m => ['C', 'Ds', 'Fs', 'A'][(m % 12) / 3] + (Math.floor(m / 12) - 1);
function pnLoad(){
  if (pn.loading) return; pn.loading = true;
  const ctx = audioCtx(), list = []; for (let m = 21; m <= 108; m += 3) list.push(m);
  list.sort((a, b) => Math.abs(a - pn.lo - 9) - Math.abs(b - pn.lo - 9)); // the octaves on screen first
  for (const m of list) fetch(PN_SAMPLES + pnName(m) + '.mp3').then(r => r.ok ? r.arrayBuffer() : Promise.reject(r.status)).then(a => new Promise((ok, no) => ctx.decodeAudioData(a, ok, no))).then(b => { pn.buf[m] = b; }).catch(() => {});
}
function pnAudio(){
  const ctx = audioCtx();
  if (!pn.bus){
    pn.bus = ctx.createGain(); pn.bus.gain.value = .9; pn.bus.connect(ctx.destination);
    const send = ctx.createGain(); send.gain.value = .5; pn.bus.connect(send); send.connect(jamRoom());
    /* fallback tone while the samples load (or if they can't): falling harmonics, a little detuned */
    const n = 14, re = new Float32Array(n), im = new Float32Array(n);
    for (let i = 1; i < n; i++) im[i] = Math.pow(.62, i - 1) * (i % 2 ? 1 : .75);
    pn.wave = ctx.createPeriodicWave(re, im);
  }
  if (ctx.state !== 'running') ctx.resume();
  return ctx;
}
function pnOn(m, v){
  const ctx = pnAudio(), t = ctx.currentTime, vel = v || .78 + Math.random() * .08;
  pnOff(m, true);
  if (pn.voices.size >= 24) pnOff(pn.voices.keys().next().value, true); // steal the oldest voice
  const g = ctx.createGain(); g.connect(pn.bus);
  let s = null; for (let d = 0; d <= 3 && s === null; d++){ if (pn.buf[m - d]) s = m - d; else if (pn.buf[m + d]) s = m + d; }
  if (s !== null){
    const src = ctx.createBufferSource(); src.buffer = pn.buf[s]; src.playbackRate.value = Math.pow(2, (m - s) / 12);
    g.gain.value = vel; src.connect(g); src.start(t); pn.voices.set(m, { g, srcs:[src] }); return;
  }
  const f = 440 * Math.pow(2, (m - 69) / 12), lp = ctx.createBiquadFilter(), srcs = [];
  lp.type = 'lowpass'; lp.frequency.setValueAtTime(Math.min(12000, f * 9 + 1500), t); lp.frequency.setTargetAtTime(Math.min(5000, f * 2.5 + 400), t, .4);
  for (const d of [-3.5, 3.5]){ const o = ctx.createOscillator(); o.setPeriodicWave(pn.wave); o.frequency.value = f; o.detune.value = d; o.connect(lp); o.start(t); srcs.push(o); }
  const peak = .2 * Math.min(1.25, Math.max(.6, 1.15 - (m - 60) / 80)), ring = Math.max(.7, 3.4 - (m - 36) / 18);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak, t + .005); g.gain.setTargetAtTime(peak * .38, t + .005, .14); g.gain.setTargetAtTime(0, t + .4, ring);
  lp.connect(g); pn.voices.set(m, { g, srcs });
}
function pnOff(m, quick){
  const v = pn.voices.get(m); if (!v) return; pn.voices.delete(m);
  const t = AC.currentTime, tau = quick ? .015 : .11, gn = v.g.gain; // the damper settles onto the string
  if (gn.cancelAndHoldAtTime) gn.cancelAndHoldAtTime(t); else { gn.cancelScheduledValues(t); gn.setValueAtTime(gn.value, t); }
  gn.setTargetAtTime(0, t, tau); v.srcs.forEach(o => o.stop(t + tau * 8 + .02));
}
/* the letters, laid on the keys of the playable range */
function pnLabels(){
  if (!pn.labG){
    pn.labG = new THREE.Group(); pianoG.add(pn.labG);
    PN_LETTER.forEach((L, i) => {
      const black = [1, 3, 6, 8, 10, 13, 15].includes(i), s = black ? .0082 : .0128;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(s, s), new THREE.MeshBasicMaterial({ map:letterTex(L, black ? '#f3e2b8' : '#3b2a18'), transparent:true, depthWrite:false, toneMapped:false }));
      m.rotation.x = -Math.PI / 2; m.renderOrder = 2; pn.labG.add(m); pn.labs.push(m);
    });
  }
  pn.labs.forEach((lab, i) => { const k = PK.idx[pn.lo + i]; lab.position.set(k.x, k.black ? PN.keyY + .0196 : PN.keyY + .0076, k.black ? .064 : .121); lab.userData.y = lab.position.y; });
  document.getElementById('pnOct').textContent = 'C' + (pn.lo / 12 - 1) + '–F' + (pn.lo / 12);
}
function pnLabelDrop(m, down){ const lab = pn.labs[m - pn.lo]; if (lab) lab.position.y = lab.userData.y - (down ? .004 : 0); }
function pnPress(m){
  if (!pn.live || !PK.idx[m]) return;
  const c = (pn.count.get(m) || 0) + 1; pn.count.set(m, c);
  pnOn(m); pianoKey3D(m, true); pnLabelDrop(m, true); jamStart();
  if (++pn.notes === 8 && !found.has('piano')){ mark('piano'); jamHint.textContent = 'Chip found. Keep playing, or stand up when you’re done.'; }
}
function pnRelease(m){
  const c = (pn.count.get(m) || 0) - 1;
  if (c > 0){ pn.count.set(m, c); return; }
  pn.count.delete(m); pnOff(m); pianoKey3D(m, false); pnLabelDrop(m, false);
}
function pnAllOff(){ if (pn.auto) pnSong(false); for (const m of [...pn.count.keys()]){ pn.count.set(m, 1); pnRelease(m); } pn.held.clear(); pn.ptr.clear(); }
function pnOct(d){ if (pn.auto) return; const lo = Math.max(24, Math.min(84, pn.lo + d)); if (lo === pn.lo) return; pnAllOff(); pn.lo = lo; pnLabels(); }
/* Eyal's favourite: Mozart's Rondo alla Turca (Piano Sonata K. 331, 3rd movement), the A-minor theme, both hands.
   Notes are name+octave with durations in sixteenths; '+' makes a chord, r is a rest. Each half is played twice, as written. */
const SONG = (() => {
  const P = 'B4.1 A4.1 G#4.1 A4.1', R13 = 'C5.2 r.2 D5.1 C5.1 B4.1 C5.1 E5.2 r.2 F5.1 E5.1 D#5.1 E5.1 B5.1 A5.1 G#5.1 A5.1 B5.1 A5.1 G#5.1 A5.1';
  const R1 = `${R13} C6.4 A5.2 C6.2 B5.2 A5.2 G5.2 A5.2 B5.2 A5.2 G5.2 A5.2 B5.2 A5.2 G5.2 F#5.2 E5.4 ${P}`;
  const R2 = `${R13} C6.4 A5.2 B5.2 C6.2 B5.2 A5.2 G#5.2 A5.2 E5.2 F5.2 D5.2 C5.4 B4.4`;
  const L13 = 'A3.2 C4+E4.2 C4+E4.2 C4+E4.2 A3.2 C4+E4.2 C4+E4.2 C4+E4.2 A3.2 C4+E4.2 A3.2 C4+E4.2';
  const L1 = `${L13} A3.2 C4+E4.2 A3.2 C4+E4.2 E3.2 G3+B3.2 G3+B3.2 G3+B3.2 E3.2 G3+B3.2 G3+B3.2 G3+B3.2 B2.2 D#3+A3.2 B2.2 D#3+A3.2 E3.2 G3+B3.2 E3.2 r.2`;
  const L2 = `${L13} A3.2 C4+E4.2 A3.2 C4+E4.2 A3.2 C4+E4.2 E3.2 G#3+D4.2 A3.2 C4+E4.2 D3.2 D4+F4.2 E3.2 C4+E4.2 E3.2 G#3+B3+D4.2`;
  const RH = `${P} ${R1} ${R2} A4.4 ${P} ${R1} ${R2} A4.8`, LH = `r.4 ${L1} ${L2} A2.2 A3+C4+E4.2 r.4 ${L1} ${L2} A2.2 A3+C4+E4.2 r.4`;
  const SIX = 60 / 126 / 4, ev = [], midi = n => { const [, l, sh, o] = /([A-G])(#?)(\d)/.exec(n); return 12 * (+o + 1) + { C:0, D:2, E:4, F:5, G:7, A:9, B:11 }[l] + (sh ? 1 : 0); };
  for (const [track, vel, hold] of [[RH, .8, .85], [LH, .5, .75]]){
    let t = 0;
    for (const tok of track.split(' ')){
      const [n, d] = tok.split('.'), dur = +d * SIX;
      if (n !== 'r') for (const x of n.split('+')) ev.push({ t, m:midi(x), d:dur * hold, v:vel * (.95 + Math.random() * .1) });
      t += dur;
    }
  }
  return ev.sort((a, b) => a.t - b.t);
})();
const pnSongBtn = document.getElementById('pnSong');
function songKey(m, down){ const c = (pn.songKeys.get(m) || 0) + (down ? 1 : -1); pn.songKeys.set(m, c); if (c === (down ? 1 : 0)) pianoKey3D(m, down); }
function pnSong(on){
  if (on === pn.auto || (on && !pn.live)) return;
  if (on){ pnAllOff(); pn.auto = true; pn.songT = -.6; pn.songI = 0; jamStart(); pnLoad(); }
  else { pn.auto = false; for (const a of pn.songOn){ pnOff(a.m); songKey(a.m, false); } pn.songOn = []; }
  if (pn.labG) pn.labG.visible = !on && !COARSE;
  pnSongBtn.innerHTML = on ? '■ Stop' : '▶ Eyal’s favourite';
  jamHint.innerHTML = on ? 'Mozart, <i>Rondo alla Turca</i>. Eyal’s favourite.' : COARSE ? 'Tap the keys. Use several fingers for chords.' : 'Type the letters on the keys, or click them. <kbd>Z</kbd> <kbd>X</kbd> octave';
}
function songTick(dt){
  const T = pn.songT += dt;
  while (pn.songI < SONG.length && SONG[pn.songI].t <= T){ const e = SONG[pn.songI++]; pnOn(e.m, e.v); songKey(e.m, true); pn.songOn.push({ m:e.m, off:e.t + e.d }); }
  pn.songOn = pn.songOn.filter(a => { if (a.off > T) return true; if (!pn.songOn.some(b => b !== a && b.m === a.m && b.off > T)) pnOff(a.m); songKey(a.m, false); return false; });
  if (pn.songI >= SONG.length && !pn.songOn.length) pnSong(false);
}
pnSongBtn.addEventListener('click', e => { e.currentTarget.blur(); pnSong(!pn.auto); });
function pnPick(e){ const h = jamRay(e).intersectObjects([PK.black, PK.white], false)[0]; return h ? PK.rev.get(h.object)[h.instanceId] : null; }
document.getElementById('pnDown').addEventListener('click', e => { e.currentTarget.blur(); pnOct(-12); });
document.getElementById('pnUp').addEventListener('click', e => { e.currentTarget.blur(); pnOct(12); });
document.getElementById('jamExit').addEventListener('click', e => { e.currentTarget.blur(); leaveStation(); });
jamEl.addEventListener('contextmenu', e => e.preventDefault());
const _pc = new THREE.Vector3(), _pn = new THREE.Vector3(0, Math.cos(.42), Math.sin(.42));
STATIONS.piano = {
  id:'piano', hideDog:true, exitYaw:-Math.PI / 2, chipLater:true,
  cam:{ p:new THREE.Vector3(), l:new THREE.Vector3() },
  enter(){
    pnLoad(); pnLabels(); this.tick(0); pn.labG.visible = !COARSE;
    const S = PN.seat, front = S.clone().add(new THREE.Vector3(SIT_FWD, 0, 0)), side = dog.position.z < PN.z ? -1 : 1;
    sitAt([new THREE.Vector3(S.x - .3, 0, PN.z + side * .42), new THREE.Vector3(front.x, 0, PN.z + side * .42), front], PN.face, 0, () => {
      if (station !== STATIONS.piano) return;
      pn.live = true; pn.notes = found.has('piano') ? 99 : 0;
      jamShow('piano', COARSE ? 'Tap the keys. Use several fingers for chords.' : 'Type the letters on the keys, or click them. <kbd>Z</kbd> <kbd>X</kbd> octave');
      pnSongBtn.innerHTML = '▶ Eyal’s favourite';
    });
  },
  leave(done){
    pnSong(false); pn.live = false; pnAllOff(); jamHide(); jamEnd(); pn.labG.visible = false;
    const side = dog.position.z < PN.z ? -1 : 1, fx = PN.seat.x + SIT_FWD;
    standFrom(PN.face, 0, [new THREE.Vector3(fx, 0, PN.z + side * .42), new THREE.Vector3(PN.seat.x - .45, 0, PN.z + side * .42)], done);
  },
  key(k, e){
    if (k === 'escape') return leaveStation();
    if (!pn.live || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'Space'){ e.preventDefault(); return pnSong(!pn.auto); }
    if (pn.auto) return; // hands off while Mozart plays
    if (e.code === 'KeyZ') return pnOct(-12);
    if (e.code === 'KeyX') return pnOct(12);
    const off = PN_CODES[e.code];
    if (off !== undefined && !pn.held.has(e.code)){ const m = pn.lo + off; pn.held.set(e.code, m); pnPress(m); }
  },
  keyup(k, e){ const m = pn.held.get(e.code); if (m !== undefined){ pn.held.delete(e.code); pnRelease(m); } },
  /* mouse and fingers play the 3D keys directly; slide across them for a glissando */
  ptr(type, e){
    if (type === 'down'){ if (!pn.live || pn.auto) return; const m = pnPick(e); if (m == null) return; pn.ptr.set(e.pointerId, m); pnPress(m); return; }
    if (!pn.ptr.has(e.pointerId)) return;
    const was = pn.ptr.get(e.pointerId);
    if (type === 'move'){ const m = pnPick(e); if (m === was) return; if (was != null) pnRelease(was); pn.ptr.set(e.pointerId, m); if (m != null) pnPress(m); }
    else { pn.ptr.delete(e.pointerId); if (was != null) pnRelease(was); }
  },
  /* the camera hangs over the playable range and glides along when you change octave */
  tick(dt){
    if (station !== this) return; jamTick();
    if (pn.auto) songTick(dt);
    /* the song spans both hands (A2 to C6), so the camera pulls back to show all of it */
    const a = PK.idx[pn.auto ? 44 : Math.max(21, pn.lo - 1)].x, b = PK.idx[pn.auto ? 86 : pn.lo + 17].x;
    /* on touch there are no letters to read, so get in close and make the keys big enough for fingers */
    _pc.set((a + b) / 2, PN.keyY, COARSE ? .105 : .118); fitCam(this.cam, pianoG, _pc, _pn, b - a + (COARSE ? .02 : .06), COARSE ? .14 : .27);
  }
};

/* ---- the guitar: pick a chord on the cards beside it, strum across the strings ---- */
const GT_OPEN = [40, 45, 50, 55, 59, 64];
const GT_CHORDS = [['C', 'KeyA', 'A', [-1, 3, 2, 0, 1, 0]], ['G', 'KeyS', 'S', [3, 2, 0, 0, 0, 3]], ['D', 'KeyD', 'D', [-1, -1, 0, 2, 3, 2]], ['A', 'KeyF', 'F', [-1, 0, 2, 2, 2, 0]],
  ['E', 'KeyG', 'G', [0, 2, 2, 1, 0, 0]], ['Am', 'KeyH', 'H', [-1, 0, 2, 2, 1, 0]], ['Em', 'KeyJ', 'J', [0, 2, 2, 0, 0, 0]], ['Dm', 'KeyK', 'K', [-1, -1, 0, 2, 3, 1]]];
const gt = { live:false, chord:1, plays:0, amp:[0, 0, 0, 0, 0, 0], ptr:new Map(), cache:new Map(), bus:null, cards:[], plane:new THREE.Plane(), t:0 };
/* plucked-string synthesis (Karplus-Strong): a burst of soft noise circulating in a delay line the length of one period, a little duller each pass */
function gtBuf(m){
  if (gt.cache.has(m)) return gt.cache.get(m);
  const ctx = audioCtx(), sr = ctx.sampleRate, f = 440 * Math.pow(2, (m - 69) / 12), N = Math.max(2, Math.floor(sr / f - .5)), T = Math.max(1.6, 4.2 - (m - 40) * .07);
  const len = sr * T | 0, b = ctx.createBuffer(1, len, sr), out = b.getChannelData(0), d = new Float32Array(N), rho = Math.pow(.001, 1 / (f * T));
  let lp = 0; for (let i = 0; i < N; i++){ lp += (Math.random() * 2 - 1 - lp) * .6; d[i] = lp; }
  const pick = Math.max(1, N * .13 | 0); for (let i = N - 1; i >= pick; i--) d[i] -= d[i - pick] * .9; // plucked a little way from the bridge
  let k = 0, peak = 0;
  for (let i = 0; i < len; i++){ const a = d[k]; d[k] = (a + d[(k + 1) % N]) * .5 * rho; out[i] = a; if (Math.abs(a) > peak) peak = Math.abs(a); k = (k + 1) % N; }
  for (let i = 0; i < len; i++) out[i] /= peak;
  const r = { b, rate:f * (N + .5) / sr }; gt.cache.set(m, r); return r;
}
function gtAudio(){
  const ctx = audioCtx();
  if (!gt.bus){
    /* the body: a woody low resonance, a second one above it, and soft highs */
    gt.bus = ctx.createGain(); gt.bus.gain.value = .55;
    const f1 = ctx.createBiquadFilter(), f2 = ctx.createBiquadFilter(), f3 = ctx.createBiquadFilter();
    f1.type = 'peaking'; f1.frequency.value = 105; f1.Q.value = 1.4; f1.gain.value = 6;
    f2.type = 'peaking'; f2.frequency.value = 220; f2.Q.value = 1.2; f2.gain.value = 3;
    f3.type = 'highshelf'; f3.frequency.value = 4500; f3.gain.value = -5;
    gt.bus.connect(f1); f1.connect(f2); f2.connect(f3); f3.connect(ctx.destination);
    const send = ctx.createGain(); send.gain.value = .45; f3.connect(send); send.connect(jamRoom());
  }
  if (ctx.state !== 'running') ctx.resume();
  return ctx;
}
function gtPluck(i, vel, when = 0){
  const fr = GT_CHORDS[gt.chord][3][i]; if (fr < 0 || !gt.live) return;
  const ctx = gtAudio(), { b, rate } = gtBuf(GT_OPEN[i] + fr), t = ctx.currentTime + when;
  const src = ctx.createBufferSource(), g = ctx.createGain(), p = ctx.createStereoPanner();
  src.buffer = b; src.playbackRate.value = rate; g.gain.value = vel; p.pan.value = (i - 2.5) * .08;
  src.connect(g); g.connect(p); p.connect(gt.bus); src.start(t);
  if (gt.voices && gt.voices[i]){ const o = gt.voices[i]; o.g.gain.setTargetAtTime(0, t, .02); o.src.stop(t + .2); } // a new pluck stops the old ring on that string
  (gt.voices = gt.voices || [])[i] = { src, g };
  setTimeout(() => { gt.amp[i] = Math.max(gt.amp[i], vel); }, when * 1000);
  jamStart();
}
function gtCount(){ if (++gt.plays === 6 && !found.has('guitar')){ mark('guitar'); jamHint.textContent = 'Chip found. Keep strumming, or stand up when you’re done.'; } }
function gtStrum(up, vel = .8){
  const order = up ? [5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5]; let w = 0;
  for (const i of order){ if (GT_CHORDS[gt.chord][3][i] < 0) continue; gtPluck(i, vel * (up ? .75 : 1) * (.9 + Math.random() * .15), w); w += .011 + Math.random() * .007; }
  gtCount();
}
/* chord cards: a column of little placards beside the guitar, the chosen one in gold */
function gtCard(i, on){
  const [name, , L] = GT_CHORDS[i];
  return canvasTex(192, 96, (g, w, h) => {
    g.fillStyle = on ? '#e2b552' : '#000'; g.strokeStyle = on ? '#fff3cf' : 'rgba(255,255,255,.18)'; g.lineWidth = 6;
    g.beginPath(); g.roundRect(4, 4, w - 8, h - 8, 18); g.fill(); g.stroke();
    g.fillStyle = on ? '#1c120b' : '#f3e9d8'; g.font = '700 54px Inter, system-ui, sans-serif'; g.textBaseline = 'middle'; g.textAlign = 'left'; g.fillText(name, 22, h / 2 + 3);
    if (!COARSE){ g.fillStyle = on ? 'rgba(28,18,11,.85)' : '#fff'; g.beginPath(); g.roundRect(w - 62, h / 2 - 20, 42, 40, 8); g.fill(); g.fillStyle = on ? '#e2b552' : '#111'; g.font = '700 28px Inter, system-ui, sans-serif'; g.textAlign = 'center'; g.fillText(L, w - 41, h / 2 + 2); }
  });
}
function gtCards(){
  if (gt.cards.length) return;
  GT_CHORDS.forEach((c, i) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(.1, .05), new THREE.MeshBasicMaterial({ map:gtCard(i, false), transparent:true, toneMapped:false }));
    m.userData.tex = [m.material.map, gtCard(i, true)]; m.userData.chord = i;
    /* fingers need bigger targets: on touch the cards sit in two columns, a size up */
    if (COARSE){ m.position.set(.24 + (i % 2) * .125, .49 - (i >> 1) * .078, .12); m.scale.setScalar(1.15); } else m.position.set(.25, .66 - i * .062, .12);
    gtG.add(m); gt.cards.push(m);
  });
}
function gtChord(i){
  gt.chord = i; const fr = GT_CHORDS[i][3];
  gt.cards.forEach((m, k) => m.material.map = m.userData.tex[k === i ? 1 : 0]);
  /* finger dots between the frets; muted strings go dark */
  GTS.dots.forEach((d, s) => {
    d.visible = fr[s] > 0; if (!d.visible) return;
    const y = (GTS.fret(fr[s]) + GTS.fret(fr[s] - 1)) / 2, k = (y - GTS.yb) / (GTS.yn - GTS.yb);
    d.position.set(GTS.xb(s) + (GTS.xn(s) - GTS.xb(s)) * k, y, GT.topZ + .0105);
  });
  GTS.strings.forEach((st, s) => st.material.color.set(fr[s] < 0 ? '#3a352e' : s < 4 ? '#c09050' : '#e4e1da'));
}
/* where a pointer is across the strings: 0 (low E) to 5 (high E), spread over the whole body so a swipe anywhere strums */
const _gp = new THREE.Vector3();
function gtZone(e){
  const r = jamRay(e); if (!r.ray.intersectPlane(gt.plane, _gp)) return null;
  gtIn.worldToLocal(_gp); if (_gp.y < -.01 || _gp.y > .34 || Math.abs(_gp.x) > .17) return null;
  return THREE.MathUtils.clamp((_gp.x + .09) / .18 * 5, -.4, 5.4);
}
const _gc = COARSE ? new THREE.Vector3(.13, .37, .05) : new THREE.Vector3(.07, .46, .05), _gn = new THREE.Vector3(0, .14, 1), _gq = new THREE.Vector3();
STATIONS.guitar = {
  id:'guitar', hideDog:true, exitYaw:-Math.PI / 2, chipLater:true,
  cam:{ p:new THREE.Vector3(), l:new THREE.Vector3() },
  enter(){
    gtCards(); gt.cards.forEach(m => m.visible = true); gtChord(gt.chord); this.tick(0);
    gtIn.updateMatrixWorld(true); _gq.set(0, 0, 1).transformDirection(gtIn.matrixWorld); gt.plane.setFromNormalAndCoplanarPoint(_gq, gtIn.localToWorld(new THREE.Vector3(0, 0, GT.topZ + .01)));
    const S = GT.seat, front = S.clone().add(new THREE.Vector3(SIT_FWD, 0, 0)), side = dog.position.z < GT.z ? -1 : 1;
    sitAt([new THREE.Vector3(S.x - .3, 0, GT.z + side * .34), new THREE.Vector3(front.x, 0, GT.z + side * .34), front], GT.face, 0, () => {
      if (station !== STATIONS.guitar) return;
      gt.live = true; gt.plays = found.has('guitar') ? 99 : 0;
      jamShow('guitar', COARSE ? 'Tap a chord card, then swipe across the strings.' : 'Letters pick a chord. Strum with <kbd>Space</kbd> or drag across the strings.');
    });
  },
  leave(done){
    gt.live = false; gt.ptr.clear(); jamHide(); jamEnd(); gt.cards.forEach(m => m.visible = false); GTS.dots.forEach(d => d.visible = false); gtChord(gt.chord); GTS.dots.forEach(d => d.visible = false);
    GTS.strings.forEach((st, s) => st.material.color.set(s < 4 ? '#c09050' : '#e4e1da'));
    const side = dog.position.z < GT.z ? -1 : 1, fx = GT.seat.x + SIT_FWD;
    standFrom(GT.face, 0, [new THREE.Vector3(fx, 0, GT.z + side * .34), new THREE.Vector3(GT.seat.x - .4, 0, GT.z + side * .34)], done);
  },
  key(k, e){
    if (k === 'escape') return leaveStation();
    if (!gt.live || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    const c = GT_CHORDS.findIndex(x => x[1] === e.code); if (c >= 0) return gtChord(c);
    if (e.code === 'Space' || e.code === 'ArrowDown' || e.code === 'Enter') return gtStrum(false);
    if (e.code === 'ArrowUp') return gtStrum(true);
    const n = /^Digit([1-6])$/.exec(e.code); if (n){ gtPluck(+n[1] - 1, .85); gtCount(); }
  },
  ptr(type, e){
    if (type === 'down'){
      if (!gt.live) return;
      const card = jamRay(e).intersectObjects(gt.cards, false)[0]; if (card) return gtChord(card.object.userData.chord);
      const v = gtZone(e); if (v === null) return;
      gt.ptr.set(e.pointerId, { v, t:performance.now(), n:0 }); return;
    }
    const p = gt.ptr.get(e.pointerId); if (!p) return;
    if (type === 'move'){
      const v = gtZone(e); if (v === null) return;
      const now = performance.now(), vel = THREE.MathUtils.clamp(Math.abs(v - p.v) / Math.max(8, now - p.t) * 18, .45, 1);
      const hit = []; for (let i = 0; i < 6; i++) if ((v > p.v && i > p.v && i <= v) || (v < p.v && i < p.v && i >= v)) hit.push(i);
      if (v < p.v) hit.reverse();
      hit.forEach((i, k) => gtPluck(i, vel, k * .004)); if (hit.length){ p.n += hit.length; p.t = now; }
      if (hit.length && p.n >= 3 && p.n - hit.length < 3) gtCount();
      p.v = v;
    } else {
      gt.ptr.delete(e.pointerId);
      if (!p.n){ gtPluck(THREE.MathUtils.clamp(Math.round(p.v), 0, 5), .8); gtCount(); } // a tap plucks the nearest string
    }
  },
  tick(dt){
    /* ringing strings shimmer and glow, then settle */
    gt.t += dt;
    GTS.strings.forEach((st, i) => {
      const a = gt.amp[i] *= Math.exp(-dt * 2.4); if (a < .002){ gt.amp[i] = 0; st.position.copy(st.userData.base); st.material.emissiveIntensity = 0; return; }
      st.position.copy(st.userData.base); st.position.x += Math.sin(gt.t * 90 + i * 1.7) * a * .0011; st.material.emissiveIntensity = a * .9;
    });
    if (station !== this) return; jamTick();
    fitCam(this.cam, gtG, _gc, _gn, COARSE ? .62 : .5, COARSE ? .66 : .9);
  }
};
SPOTS.push({ id:'guitar', pos:new THREE.Vector3(GT.seat.x - .45, 0, GT.z), r:.7, label:'pick up the guitar', dot:'#ffd27f' });

function stationTick(dt){ if (!dogChar) return; perchTick(dt); for (const k in STATIONS) if (STATIONS[k].tick) STATIONS[k].tick(dt); }

/* ---------------- minimap ---------------- */
const map = document.getElementById('map'), mg = map.getContext('2d');
function drawMap(){
  const W = map.width, s = W / 14.7;
  mg.clearRect(0, 0, W, W); mg.save(); mg.translate(W/2, W/2); mg.rotate(yaw); mg.translate(-dog.position.x * s, -dog.position.z * s);
  mg.fillStyle = '#30231d'; mg.fillRect(-RW/2 * s, -RD/2 * s, RW * s, RD * s); mg.strokeStyle = '#ba9466'; mg.lineWidth = 3; mg.strokeRect(-RW/2 * s, -RD/2 * s, RW * s, RD * s);
  mg.fillStyle = '#104b38'; mg.beginPath(); mg.ellipse(0, 0, TRX * s, TRZ * s, 0, 0, Math.PI * 2); mg.fill();
  const dot = (x, z, c) => { mg.fillStyle = c; mg.strokeStyle = '#000'; mg.lineWidth = 1.5; mg.beginPath(); mg.arc(x * s, z * s, 4.5, 0, Math.PI * 2); mg.fill(); mg.stroke(); };
  dot(SPOTS[0].pos.x, SPOTS[0].pos.z, found.has('projects') ? '#666' : '#ffd75a');
  dot(SPOTS[1].pos.x, SPOTS[1].pos.z, found.has('soccer') ? '#666' : '#5aa9ff');
  dot(SEAT.x, SEAT.z, '#ff6b6b');
  SPOTS.forEach(sp => { if (sp.dot) dot(sp.pos.x, sp.pos.z, found.has(sp.id) ? '#666' : sp.dot); });
  players.forEach(p => dot(p.group.position.x, p.group.position.z, '#dec7a0'));
  mg.restore();
  mg.save(); mg.translate(W/2, W/2); mg.rotate(yaw + Math.atan2(Math.sin(dog.rotation.y), -Math.cos(dog.rotation.y)));
  mg.fillStyle = '#fff'; mg.strokeStyle = '#000'; mg.lineWidth = 1.5; mg.beginPath(); mg.moveTo(0, -9); mg.lineTo(7, 8); mg.lineTo(0, 4); mg.lineTo(-7, 8); mg.closePath(); mg.fill(); mg.stroke(); mg.restore();
}

/* ---------------- loop ---------------- */
const clock = new THREE.Clock();
const camPos = new THREE.Vector3(0, 1.2, 5.5), camLook = new THREE.Vector3(0, .8, 0), tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();
let speed = 0, turnLean = 0, tailClock = 0;
const prompt = document.getElementById('prompt');
function blocked(x, z){
  if (Math.abs(x) > RW / 2 - .35 || Math.abs(z) > RD / 2 - .35) return true;
  const a = x / (TRX + .3), b = z / (TRZ + .3); if (a * a + b * b < 1) return true;
  for (const c of COLLIDERS){
    if (c.box){ const dx = x - c.x, dz = z - c.z, lx = dx * c.c - dz * c.s, lz = dx * c.s + dz * c.c; if (Math.abs(lx) < CHAIR_HX + DOG_R && Math.abs(lz) < CHAIR_HZ + DOG_R) return true; }
    else if (Math.hypot(x - c.x, z - c.z) < c.r) return true;
  }
  return false;
}
/* skip drawing while nothing of the room can be seen (rotate screen, open book, open card), and cap phones at 30 fps */
const readerEl = document.getElementById('reader'), portraitGate = matchMedia('(pointer:coarse) and (orientation:portrait)');
/* upright again: the stories home takes over, so the room's music pauses until the phone turns back */
let musicBeforeHome = false;
portraitGate.addEventListener('change', () => {
  if (portraitGate.matches){ musicBeforeHome = Music.on; if (musicBeforeHome) Music.set(false); }
  else if (musicBeforeHome){ musicBeforeHome = false; Music.set(true); }
});
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
let lastFrame = 0;
function frame(now){
  // Once a reel fills the screen, the iframe is independently composited.
  const watching = mode === 'soccer' && playing >= 0 && tvWrap.style.opacity === '1';
  const frameInterval = watching ? 120 : LITE ? 31 : 15;
  if (now-lastFrame < frameInterval || document.hidden || flagDialog.open || portraitGate.matches || !readerEl.hidden || mode === 'modal'){ requestAnimationFrame(frame); return; }
  lastFrame = now;
  const dt = Math.min(clock.getDelta(), .05), t = clock.elapsedTime;

  glassPane.material.uniforms.time.value = reducedMotion.matches ? 0 : t;
  /* flag ripple */
  const pa = flagGeo.attributes.position;
  for (let i = 0; i < pa.count; i++){ const x = flagBase[i * 3], y = flagBase[i * 3 + 1]; const k = (x + .85) / 1.7; pa.setZ(i, Math.sin(x * 4 - t * 2.2 + y * 1.5) * .035 * (.3 + k) ); }
  pa.needsUpdate = true; flagGeo.computeVertexNormals();

  seatRing.visible = mode === 'walk';
  seatRing.material.opacity = .28 + Math.sin(t * 2) * .08;
  for (const tag of nameTags) tag.visible = mode === 'walk' && dog.position.distanceToSquared(tag.position) < 5;

  /* movement */
  if (mode === 'walk' && dogChar){
    const f = (keys.w || keys.arrowup ? 1 : 0) - (keys.s || keys.arrowdown ? 1 : 0) - stickVec.y;
    const r = (keys.d || keys.arrowright ? 1 : 0) - (keys.a || keys.arrowleft ? 1 : 0) + stickVec.x;
    const fwd = tmp.set(-Math.sin(yaw), 0, -Math.cos(yaw)), right = tmp2.set(Math.cos(yaw), 0, -Math.sin(yaw));
    const mv = new THREE.Vector3().addScaledVector(fwd, f).addScaledVector(right, r);
    const L = Math.min(1, mv.length());
    const target = L > .05 ? (keys.shift || Math.hypot(stickVec.x, stickVec.y) > .93 ? 1.7 : 1.0) * L : 0;
    if(greeting){
      if(L>.05 || pov || Math.abs(yaw)>.03 || reducedMotion.matches) greeting=0;
      else {
        greeting=Math.max(0,greeting-dt);
        dog.rotation.y=THREE.MathUtils.lerp(.25,Math.PI,THREE.MathUtils.smoothstep(2.05-greeting,0,1.14));
      }
    }
    const previousX=dog.position.x, previousZ=dog.position.z;
    speed += (target - speed) * (1 - Math.exp(-dt * (target > speed ? 9 : 16)));
    turnLean *= Math.exp(-dt*6);
    if (L > .05){
      mv.normalize();
      const want = Math.atan2(mv.x, mv.z);
      let d = want - dog.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d));
      turnLean+=THREE.MathUtils.clamp(d,-1,1)*(1-Math.exp(-dt*6));
      dog.rotation.y += d * (1-Math.exp(-dt*11));
      const step = speed*dt*Math.max(.08,Math.cos(d*.68));
      const nx = dog.position.x + mv.x * step, nz = dog.position.z + mv.z * step;
      if (!blocked(nx, nz)){ dog.position.x = nx; dog.position.z = nz; }
      else if (!blocked(nx, dog.position.z)) dog.position.x = nx;
      else if (!blocked(dog.position.x, nz)) dog.position.z = nz;
    }
    if (pov && L <= .05){ let d = (yaw + Math.PI) - dog.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d)); dog.rotation.y += d * Math.min(1, dt * 6); }
    /* blend idle → walk with speed; play the walk cycle as fast as the dog actually moves */
    const actual = Math.hypot(dog.position.x-previousX,dog.position.z-previousZ)/Math.max(dt,.001);
    const pivot = greeting ? Math.sin(Math.PI*THREE.MathUtils.clamp((2.05-greeting)/1.14,0,1)) : 0;
    const wk = Math.max(.48*pivot,Math.min(1, actual/.45));
    pose(dogChar, { walk:wk, idle:1 - wk }, 10);
    dogChar.acts.walk.timeScale = Math.max(.42+.55*pivot, actual / WALK_NAT);

    nearSpot = null;
    for (const s of SPOTS){ if (Math.hypot(dog.position.x - s.pos.x, dog.position.z - s.pos.z) < s.r){ nearSpot = s; break; } }
    if (!nearSpot) players.forEach(p => { if (!nearSpot && Math.hypot(dog.position.x - p.group.position.x, dog.position.z - p.group.position.z) < .95) nearSpot = { id:'player:' + p.idx, label:'meet ' + p.name }; });
    if (nearSpot){ prompt.hidden = false; prompt.innerHTML = (COARSE ? 'Tap <kbd>E</kbd> to ' : 'Press <kbd>E</kbd> to ') + nearSpot.label; } else prompt.hidden = true;
  } else { prompt.hidden = true; if (dogChar && ((mode === 'modal' && modal.dataset.prev !== 'seated') || mode === 'soccer')){ speed = 0; pose(dogChar, { idle:1 }); } }
  runAnim(dt);
  const atTable = mode === 'seated' || (mode === 'modal' && modal.dataset.prev === 'seated');
  dog.visible = !(pov && (mode === 'walk' || atTable)) && !(mode === 'soccer' || (mode === 'modal' && modal.dataset.prev === 'soccer')) && !(mode === 'station' && station && station.hideDog);

  /* players idle + speaker */
  players.forEach((p, i) => {
    const talking = p === speaker && atTable;

    aimHead(p.group.userData.char, talking ? camPos : speaker ? headOf(speaker.group.userData.char) : null, dt, p.group);
  });
  if (dealer) aimHead(dealer.char, speaker ? headOf(speaker.group.userData.char) : null, dt, dealer.group);
  if (dogChar){
    dogChar.lookAt = speaker && atTable ? headOf(speaker.group.userData.char) : null;
    if (mode==='walk' && !pov && speed < .1) aimHead(dogChar,greeting>2.15 ? camPos : null,dt,dog);
  }
  for (const c of chars){
    tickChar(c, dt);
    perform(c,dt,t,reducedMotion.matches);
  }
  if (dogChar && dog.visible && !reducedMotion.matches){
    const stride = dogChar.w.walk;
    tailClock += dt * (4.2 + 4.6*stride);
    dogChar.performTail(tailClock,stride,turnLean);
    dogChar.body.rotation.z = -.085*turnLean*stride;
  }
  soccerTick(dt);
  handTick(dt);
  stationTick(dt);
  coachTick();
  if (dogChar){ dog.updateMatrixWorld(true); emberMark.getWorldPosition(ember.position); ember.visible = dog.visible; }

  /* camera */
  const k = 1 - Math.exp(-dt * 6);
  if (mode === 'station' && station){
    if (station === STATIONS.seattle){
      const distance = Math.min(4.4,Math.max(2.26,4.06 / camera.aspect));
      station.cam.p.z = -4.36 + distance;
      station.cam.p.x = reducedMotion.matches ? 0 : .105*Math.sin(t*.22);
    }
    camPos.lerp(station.cam.p, Math.min(1, dt * 2.5)); camLook.lerp(station.cam.l, Math.min(1, dt * 2.5));
  } else if (mode === 'soccer' || (mode === 'modal' && modal.dataset.prev === 'soccer')){
    camPos.lerp(soccerCam.p, Math.min(1, dt * 3)); camLook.lerp(soccerCam.l, Math.min(1, dt * 3));
  } else if (mode==='walk' && greeting){
    const pull = THREE.MathUtils.smoothstep(3.6-greeting,.4,3.6);
    camPos.set(.17+.21*pull,.81+.24*pull,3.52+.70*pull);
    camLook.set(.38*pull,.74+.04*pull,2.78-.8*pull);
  } else if (mode === 'sitting' && !reducedMotion.matches){
    const behind=dog.position.clone().add(new THREE.Vector3(.87,1.03,1.22));
    camPos.lerp(behind,k*.58);
    camLook.lerp(dog.position.clone().setY(.67),k);
  } else if (atTable || mode === 'sitting'){
    const eye = (pov && atTable) ? new THREE.Vector3(SEAT.x, .68, SEAT.z - .1) : new THREE.Vector3(SEAT.x + .23, 1.22, SEAT.z + .65);
    // Slide along the inside of the rail so even the two neighbours face the lens.
    if (speaker && !pov && !reducedMotion.matches){
      const opposite = speaker.group.position.clone().setY(0).normalize().multiplyScalar(-.54);
      eye.set(opposite.x, .88, opposite.z);
    }
    camPos.lerp(eye, 1 - Math.exp(-dt * (pov ? 6 : 3.6)));
    const mid = new THREE.Vector3(0, TABLE_Y + .1, 0);
    const look = speaker ? (pov ? speaker.group.position.clone().setY(.56) : speaker.group.position.clone().setY(.69).lerp(mid, reducedMotion.matches ? 1 : .31)) : mid;
    camLook.lerp(look, 1 - Math.exp(-dt * 3.6));
  } else if (pov){
    const head = dog.position.clone().setY(.76).add(new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw)).multiplyScalar(.16));
    camPos.lerp(head, Math.min(1, dt * 12));
    camLook.copy(camPos).add(new THREE.Vector3(-Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)));
  } else {
    const dist = 2.35, right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const want = dog.position.clone().add(new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch) * dist, .72 + Math.sin(pitch) * dist, Math.cos(yaw) * Math.cos(pitch) * dist)).addScaledVector(right, .38);
    want.x = THREE.MathUtils.clamp(want.x, -RW / 2 + .2, RW / 2 - .2); want.z = THREE.MathUtils.clamp(want.z, -RD / 2 + .2, RD / 2 - .2); want.y = THREE.MathUtils.clamp(want.y, .25, RH - .2);
    camPos.lerp(want, k);
    camLook.lerp(dog.position.clone().setY(.78).addScaledVector(right, .38).add(new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw)).multiplyScalar(.8)), k);
  }

  camera.position.copy(camPos);
  if (mode==='walk' && !reducedMotion.matches && dogChar){
    const stepAngle = dogChar.acts.walk.time / clips.walk.duration * Math.PI*2;
    camera.position.y += Math.sin(2*stepAngle)*dogChar.w.walk*(pov?.012:.006);
  }
  camera.lookAt(camLook);
  if (mode === 'soccer'){ camera.updateMatrixWorld(); updateWall(dt); }

  /* smoke from the cigarette */
  puffT += dt;
  if (puffT > .16){
    puffT = 0;
    if (dog.visible && dogChar){ spawnPuff(ember.position.clone()); }
    else if (mode !== 'title' && mode !== 'soccer' && mode !== 'station' && !(mode === 'modal' && modal.dataset.prev === 'soccer')){ const at = camera.position.clone(); const fw = new THREE.Vector3(); camera.getWorldDirection(fw); const rt = new THREE.Vector3().crossVectors(fw, camera.up).normalize(); at.addScaledVector(fw, .35).addScaledVector(rt, .16).add(new THREE.Vector3(0, -.12, 0)); spawnPuff(at); }
  }
  puffs.forEach(p => { if (p.life <= 0) return; p.life -= dt * .35; p.s.position.addScaledVector(p.v, dt); p.v.x += Math.sin(t * 3 + p.life * 9) * dt * .03; const sc = .03 + (1 - p.life) * .22; p.s.scale.setScalar(sc); p.s.material.opacity = Math.max(0, p.life) * .35; if (p.life <= 0) p.s.visible = false; });

  updateViewShift(dt);
  if (composer) composer.render(); else renderer.render(scene, camera);
  document.body.classList.toggle('greeting', mode === 'walk' && greeting > 0);
  if (mode === 'walk' && !greeting) drawMap();
  requestAnimationFrame(frame);
}

/* iOS can report the old size on the first resize after a rotation, so measure again once it settles */
for (const ev of ['orientationchange', 'pageshow']) addEventListener(ev, () => setTimeout(onResize, 350));
if (window.visualViewport) visualViewport.addEventListener('resize', () => onResize());
addEventListener('resize', onResize);
function onResize(){
  camera.aspect = innerWidth / innerHeight; if (camera.view && camera.view.enabled) camera.setViewOffset(innerWidth, innerHeight, viewShift, 0, innerWidth, innerHeight); camera.updateProjectionMatrix();
  if (mode === 'soccer') setSoccerView(playing < 0 ? 'album' : 'tv');
  const ratio = renderRatio();
  if (ratio !== renderer.getPixelRatio()){
    renderer.setPixelRatio(ratio);
    composer?.setPixelRatio(ratio);
  }
  renderer.setSize(innerWidth, innerHeight);
  composer?.setSize(innerWidth,innerHeight);
}

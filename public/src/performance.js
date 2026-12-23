import * as THREE from 'three';

const {Vector3, Quaternion, MathUtils} = THREE;
const sphere = new THREE.SphereGeometry(1,16,12);
const ring = new THREE.TorusGeometry(.039,.0027,8,40);
const brass = new THREE.MeshStandardMaterial({color:0xc39454,metalness:.9,roughness:.24});

const glint = new THREE.MeshBasicMaterial({color:0xfff4cf,toneMapped:false});
const lens = new THREE.MeshStandardMaterial({color:0x6c8a9a,metalness:.25,roughness:.15,transparent:true,opacity:.19,depthWrite:false});
const silk = new THREE.MeshStandardMaterial({color:0x621728,roughness:.52});
const midnight = new THREE.MeshStandardMaterial({color:0x151622,roughness:.56});
function part(parent,geometry,material,x,y,z,w=1,h=1,d=1){
  const m = new THREE.Mesh(geometry,material);
  m.position.set(x,y,z);
  m.scale.set(w,h,d);
  m.raycast = () => {};
  parent.add(m);
  return m;
}

// The fedora, ears, eyelids and muzzle share one scan. Bake a small pair of
// weights once for all heads. The ears flex from the base, leaving the hat still.
function rigExpression(head){
  const geo = head.geometry;
  if(!geo.hasAttribute('expression')){
    const p = geo.attributes.position;
    const weights = new THREE.Int8BufferAttribute(new Int8Array(2*p.count),2,true);
    const smooth = MathUtils.smoothstep;
    for(let i=0;i<p.count;i++){
      const x = .8660254*p.getX(i)-.5*p.getZ(i);
      const z = .5*p.getX(i)+.8660254*p.getZ(i);
      const y = p.getY(i), side = Math.sign(x);
      const ear = smooth(Math.abs(x),.132,.215)*smooth(y,.78,.87)*(1-smooth(Math.abs(z),.055,.092));
      const center = .806+.002*side+.12*(Math.abs(x)-.056);
      const dy = y-center;
      const lid = smooth(z,.09,.119)*(1-smooth(Math.abs(Math.abs(x)-.056),.015,.036));
      const fold = dy*(1-smooth(Math.abs(dy),.012,.033)) * lid;
      weights.setXY(i,side*ear,fold/.025);
    }
    geo.setAttribute('expression',weights);
  }
  const pose = new Vector3();
  head.material.onBeforeCompile = shader=>{
    shader.uniforms.facePose = {value:pose};
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 expression;\nuniform vec3 facePose;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float bend = abs(expression.x) * (expression.x<0. ? facePose.x : facePose.y);
        transformed += vec3(-.55*sign(expression.x), 1., -.35) * bend;
        transformed.y -= expression.y * .025 * facePose.z;`);
  };
  return pose;
}

// A gathered knot and two pleated wings. The same cloth mesh serves each guest.
const bow = new THREE.SphereGeometry(1,20,14);
const cloth = bow.attributes.position;
for(let i=0;i<cloth.count;i++){
  const x=cloth.getX(i), y=cloth.getY(i), z=cloth.getZ(i);
  const flare = .44+.83*(x+1);
  cloth.setXYZ(i, Math.sign(x)*Math.pow(Math.abs(x),.56), y*flare, z*(.76+.21*Math.cos(7*y)));
}
bow.computeVertexNormals();
const olive = new THREE.MeshStandardMaterial({color:0x234233,roughness:.62});
const cognac = new THREE.MeshStandardMaterial({color:0x935024,roughness:.49});
const ties = {dealer:silk,chewy:cognac,vid:silk,hackathons:olive,bar:olive,panenka:silk};
function pendant(face){
  const disc = part(face,sphere,brass,0,.597,.105,.023,.023,.005);
  const canvas = document.createElement('canvas');
  canvas.width=canvas.height=128;
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='#302621';
  ctx.fillRect(0,0,128,128);
  ctx.fillStyle='#f6db98';
  ctx.font='bold 92px Georgia,serif';
  ctx.textAlign='center';
  ctx.fillText('T',64,95);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace=THREE.SRGBColorSpace;
  part(disc,new THREE.CircleGeometry(.81,24),new THREE.MeshStandardMaterial({map,roughness:.43}),0,0,1.01);
  part(face,ring,brass,0,.623,.104,.18,.22,1);
  return disc;
}

// The source scan was posed looking left. Align it before binding to the rig.
const scanYaw = -Math.PI/6;
export function fitFace(c,look,id){
  const head = c.head;
  head.rotateY(scanYaw);
  // An accessory frame aligned with the muzzle, in the head scan's units.
  const face = new THREE.Group();
  face.rotation.y = -scanYaw;
  head.add(face);
  const glasses = ['arkero','esec','dealer','chess'].includes(id);
  const eyes = [];
  const expression = rigExpression(head);
  const iris = new THREE.MeshStandardMaterial({color:id==='panenka'?0x172028:0x21120c,roughness:.34,envMapIntensity:.42});
  for(const sign of [-1,1]){
    const socket = new THREE.Group();
    socket.position.set(.056*sign,.806+.002*sign,.131);
    socket.rotation.y = sign*.43;
    socket.rotation.z = sign*.13;
    face.add(socket);
    const eye = new THREE.Group();
    socket.add(eye);
    // Preserve the original fur and dark waterline around the eyes.
    part(eye,sphere,iris,0,0,0,.011,.007,.006);
    part(eye,sphere,glint,-.003,.002,.0058,.0011,.0011,.0005);
    eyes.push(eye);
    if(glasses){
      const rim = part(face,ring,brass,sign*.059,.804,.166,1,.92,1);
      rim.rotation.y = sign*.28;
      part(rim,sphere,lens,0,0,0,.039,.039,.002);
      part(face,sphere,brass,sign*.108,.807,.078,.0025,.0025,.083).rotation.y=-sign*.12;
    }
  }
  if(glasses) part(face,sphere,brass,0,.81,.18,.024,.0028,.003);
  const tag = id==='tofee' ? pendant(face) : null;
  if(!tag){
    const tie = ties[id] || midnight;
    for(const s of [-1,1]){
      const wing = part(face,bow,tie,s*.035,.614,.103,.035,.016,.013);
      wing.rotation.y = s<0 ? Math.PI-.17 : .17;
      wing.rotation.z = .10*s;
    }
    part(face,sphere,tie,0,.614,.113,.014,.017,.012);
  }
  if(['chewy','hackathons','esec'].includes(id)) head.scale.multiply(new Vector3(1.08,.99,.94));
  const phase = Math.random()*6;
  c.performance = {id,eyes,expression,tag,phase,blinkAt:phase+Math.random()*2+1,
    flickAt:phase+1.6+Math.random()*3,side:1,beat:0,life:0};
}

// Tail length along the original bind mesh, measured from the rump. A delayed
// wave at the tip keeps the base attached as the hips turn. Only Tofee uses it.
export function rigTail(c){
  const mesh = c.meshes.find(m=>m.isSkinnedMesh);
  const geo = mesh.geometry = mesh.geometry.clone();
  const p = geo.attributes.position, n=geo.attributes.normal;
  const points=[];
  for(let i=0;i<p.count;i++){
    const z = p.getZ(i)/16383, y=p.getY(i)/16383;
    const weight = MathUtils.smoothstep(z,.301,.48);
    if(weight && y<.47 && y>.205)
      points.push([i,p.getX(i),p.getZ(i),n.getX(i),n.getZ(i),weight]);
  }
  p.setUsage(THREE.DynamicDrawUsage);
  c.performTail = (t,stride,turn)=>{
    const amplitude = .25+.11*Math.cos(.23*t)+.52*stride;
    for(const [i,x,z,nx,nz,w] of points){
      const angle = w*(amplitude*Math.sin(t-1.3*w)+turn*.38);
      const a=Math.sin(angle),b=Math.cos(angle);
      p.setX(i,8046+(x-8046)*b+(z-4650)*a);
      p.setZ(i,4650+(z-4650)*b-(x-8046)*a);
      n.setX(i,nx*b+nz*a);
      n.setZ(i,nz*b-nx*a);
    }
    p.needsUpdate=n.needsUpdate=true;
  };
}

export function cue(c, duration, kind='nod'){
  c.performance.life=duration;
  c.performance.beat=duration;
  c.performance.kind=kind;
}

const world = new Quaternion(), parent = new Quaternion(), delta = new Quaternion();
const direction = new Vector3(), target = new Vector3(), origin = new Vector3();
// Aim a limb segment in the character's own frame, preserving its animated twist.
function pointBone(group,bone,child,x,y,z,amount){
  bone.getWorldPosition(origin);
  child.getWorldPosition(direction).sub(origin).normalize();
  group.getWorldQuaternion(world);
  target.set(x,y,z).normalize().applyQuaternion(world);
  delta.setFromUnitVectors(direction,target);
  bone.getWorldQuaternion(world).premultiply(delta);
  bone.parent.getWorldQuaternion(parent).invert();
  bone.quaternion.slerp(parent.multiply(world),amount);
}
export function rigArms(c){
  const bone = name=>c.model.getObjectByName('mixamorig'+name);
  c.arm = [bone('RightArm'),bone('RightForeArm'),bone('RightHand')];
  c.saved = [new Quaternion(),new Quaternion()];
}
export function restoreArms(c){
  if(!c.armActive) return;
  for(let i=0;i<2;i++) c.arm[i].quaternion.copy(c.saved[i]);
  c.armActive=false;
}
export function perform(c,dt,t,still){
  const a=c.performance;
  if(!a) return;
  const age=t+a.phase;
  if(age>a.blinkAt+.21) a.blinkAt=age+2.1+Math.random()*4;
  const since=age-a.blinkAt;
  const blink=still ? 0 : MathUtils.smoothstep(since,0,.066)*(1-MathUtils.smoothstep(since,.077,.205));
  // Eyes lead the turn slightly and settle as the head catches up.
  for(const eye of a.eyes){
    eye.position.x=still ? 0 : MathUtils.clamp(c.yv*.0012,-.003,.003);
    eye.position.y=still ? 0 : MathUtils.clamp(c.pv*.001,-.0015,.0015);
    eye.scale.y=1-blink*.98;
    eye.visible=blink<.88;
  }
  if(age>a.flickAt+.47){
    a.flickAt=age+2.6+Math.random()*5;
    a.side=Math.random()<.5 ? -1 : 1;
  }
  const f=age-a.flickAt;
  const flick=(!still && f>0 && f<.47) ? .022*Math.sin(18*f)*Math.exp(-7*f) : 0;
  const turn=still ? 0 : MathUtils.clamp(c.yv*.002,-.009,.009);
  const stride=c.w.walk || 0;
  const ripple=still ? 0 : .005*stride*Math.sin(12*age);
  a.expression.set(turn+ripple+(a.side<0?flick:0),-turn+ripple+(a.side>0?flick:0),blink);
  if(a.tag) a.tag.rotation.y=still ? 0 : .22*stride*Math.sin(9*age)+turn*11;
  if(a.id==="chess" || a.id==="bar") return;
  a.beat=Math.max(0,a.beat-dt);
  const progress=a.beat && !still ? 1-a.beat/a.life : 0;
  const k=MathUtils.smoothstep(progress,0,.4)*(1-MathUtils.smoothstep(progress,.51,1));
  if(c.arm && k && ['deal','bet','fold'].includes(a.kind)){
    const [arm,fore,hand]=c.arm;
    c.saved[0].copy(arm.quaternion); c.saved[1].copy(fore.quaternion);
    c.armActive=true;
    const sweep = a.kind==='fold' ? -.3 : a.kind==='deal' ? .40 : .19;
    const wrist = MathUtils.smoothstep(progress,.16,.48)*(1-MathUtils.smoothstep(progress,.54,1));
    pointBone(c.group,arm,fore,-.19,-.32,.91,k);
    pointBone(c.group,fore,hand,sweep,a.kind==='deal'?.46:.24,1,wrist);
  }
  if(a.id==='tofee') return;
  const breathe=still?0:Math.sin(age*1.75);
  c.body.position.y=.003*breathe;
  c.body.rotation.x=(a.kind==='fold'?-.06:.085)*k + .007*breathe;
  c.body.rotation.z=.012*Math.sin(age*.87)*(still?0:1);
}

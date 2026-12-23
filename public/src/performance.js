import * as THREE from 'three';

const {Vector3, Quaternion, MathUtils} = THREE;
const sphere = new THREE.SphereGeometry(1,16,12);
const ring = new THREE.TorusGeometry(.039,.0027,8,40);
const brass = new THREE.MeshStandardMaterial({color:0xc39454,metalness:.9,roughness:.24});
const pupil = new THREE.MeshStandardMaterial({color:0x100907,roughness:.45,envMapIntensity:.38});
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
  const iris = new THREE.MeshStandardMaterial({color:id==='panenka'?0x435564:0x402715,roughness:.48});
  const lid = new THREE.MeshStandardMaterial({color:look.fur,roughness:.95});
  for(const sign of [-1,1]){
    const socket = new THREE.Group();
    socket.position.set(.058*sign,.807+.002*sign,.131);
    socket.rotation.y = sign*.43;
    socket.rotation.z = sign*.13;
    face.add(socket);
    const eye = new THREE.Group();
    socket.add(eye);
    part(eye,sphere,iris,0,0,0,.019,.008,.005);
    part(eye,sphere,pupil,0,0,.003,.010,.007,.004);
    part(eye,sphere,glint,-.003,.003,.0068,.0013,.0013,.0006);
    const blink = part(socket,sphere,lid,0,.001,.004,.024,.014,.008);
    blink.visible = false;
    eyes.push({eye,blink});
    if(glasses){
      const rim = part(face,ring,brass,sign*.059,.804,.166,1,.92,1);
      rim.rotation.y = sign*.28;
      part(rim,sphere,lens,0,0,0,.039,.039,.002);
      part(face,sphere,brass,sign*.108,.807,.078,.0025,.0025,.083).rotation.y=-sign*.12;
    }
  }
  if(glasses) part(face,sphere,brass,0,.81,.18,.024,.0028,.003);
  if(id==='tofee'){
    part(face,sphere,brass,0,.595,.1,.022,.022,.006);
  }else{
    const tie = ['chewy','dealer','vid','hackathons'].includes(id) ? silk : midnight;
    for(const s of [-1,1]) part(face,sphere,tie,s*.036,.614,.098,.038,.025,.014).rotation.z=.18*s;
    part(face,sphere,brass,0,.614,.11,.013,.013,.009);
  }
  if(['chewy','hackathons','esec'].includes(id)) head.scale.multiply(new Vector3(1.08,.99,.94));
  c.performance = {id,eyes,phase:Math.random()*6,blinkAt:Math.random()*3+.7,beat:0,life:0};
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
    const amplitude = .36+.52*stride;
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
  if(age>a.blinkAt+.17) a.blinkAt=age+2.1+Math.random()*4;
  const blink=still?0:Math.max(0,1-Math.abs(age-a.blinkAt-.076)/.076);
  for(const e of a.eyes){
    e.eye.scale.y=1-blink*.98;
    e.blink.visible=blink>.55;
  }
  if(a.id==="chess" || a.id==="bar") return;
  a.beat=Math.max(0,a.beat-dt);
  const k=a.beat && !still ? Math.sin(Math.PI*a.beat/a.life)**2 : 0;
  if(c.arm && k && ['deal','bet','fold'].includes(a.kind)){
    const [arm,fore,hand]=c.arm;
    c.saved[0].copy(arm.quaternion); c.saved[1].copy(fore.quaternion);
    c.armActive=true;
    pointBone(c.group,arm,fore,-.16,-.28,.91,k);
    pointBone(c.group,fore,hand,.25,a.kind==='deal'?.46:.24,1,k);
  }
  if(a.id==='tofee') return;
  const breathe=still?0:Math.sin(age*1.75);
  c.body.position.y=.003*breathe;
  c.body.rotation.x=(a.kind==='fold'?-.06:.085)*k + .007*breathe;
  c.body.rotation.z=.012*Math.sin(age*.87)*(still?0:1);
}

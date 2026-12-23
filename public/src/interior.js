import * as THREE from 'three';

// Bake indirect light and contact shadows into the surfaces once. This keeps
// the window, sconces and furniture from each needing their own shadow map.
function shadedPlane(width,height,nx,ny,sample){
  const geometry = new THREE.PlaneGeometry(width,height,nx,ny);
  const p = geometry.attributes.position;
  const colors = new Float32Array(3*p.count);
  for(let i=0;i<p.count;i++) colors.set(sample(p.getX(i),p.getY(i)),i*3);
  geometry.setAttribute('color',new THREE.BufferAttribute(colors,3));
  return geometry;
}
const pool = (x,y,w,d) => Math.exp(-((x/w)**2+(y/d)**2));
export function parquet(width,depth){
  return shadedPlane(width,depth,110,100,(x,y)=>{
    const z=-y;
    const edge=Math.min(width/2-Math.abs(x),depth/2-Math.abs(z));
    const border=.28+.72*(1-Math.exp(-edge*5));
    let light=.87;
    for(const [cx,cz,w,d] of [[-4.42,2.08,.88,2.2],[3.85,-2.6,1.05,1.38],[3.7,1.9,.84,1.52],[-3,-3.3,1.1,1.06]]){
      light*=1-.72*pool(x-cx,z-cz,w,d);
    }
    const window=pool(x+.18,z+3.6,1.8,1.25);
    const amber=pool(x+3.59,z-2,.76,1.68)+pool(x-4.16,z-1.9,.66,.96);
    return [light+.46*window+amber,light+.85*window+.45*amber,light+1.75*window+.12*amber].map(v=>v*border);
  });
}
export function wallpaper(width,height){
  return shadedPlane(width,height,48,32,(x,y)=>{
    const side=width/2-Math.abs(x);
    const cornice=height/2-y-.19;
    const rail=y+height/2-1.04;
    const occlusion=.29+.71*(1-Math.exp(-4*Math.max(0,Math.min(side,cornice,rail))));
    const warm=.84+.22*pool(0,y-.4,4,.8);
    return [warm,.96*warm,.93*warm].map(v=>v*occlusion);
  });
}

export function clockFace(){
  const face=document.createElement('canvas');
  face.width=face.height=256;
  const g=face.getContext('2d');
  g.translate(128,128);
  g.fillStyle='#ebcb90';g.fillRect(-128,-128,256,256);
  g.strokeStyle='#452411';
  for(let i=0;i<60;i++){
    g.lineWidth=i%5===0?7:2;
    g.beginPath();g.moveTo(0,-118);g.lineTo(0,i%5===0?-94:-108);g.stroke();
    g.rotate(Math.PI/30);
  }
  for(const [angle,length,width] of [[-1.14,60,10],[.97,86,6]]){
    g.save();g.rotate(angle);g.lineWidth=width;g.beginPath();g.moveTo(0,10);g.lineTo(0,-length);g.stroke();g.restore();
  }
  const map=new THREE.CanvasTexture(face);
  map.colorSpace=THREE.SRGBColorSpace;
  return new THREE.Mesh(new THREE.CircleGeometry(.052,32),new THREE.MeshStandardMaterial({map,roughness:.48}));
}

// Turbulence travels upward through the fire. Two intersecting flame sheets
// give the bed of coals depth even when viewed obliquely from the table.
export function fireBed(){
  const material=new THREE.ShaderMaterial({
    uniforms:{time:{value:0}}, transparent:true, depthWrite:false,
    side:THREE.DoubleSide, blending:THREE.AdditiveBlending,
    vertexShader:`
      varying vec2 st;
      void main(){st=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}
    `,
    fragmentShader:`
      varying vec2 st;
      uniform float time;
      float hash(vec2 p){
        vec3 v=fract(p.xyx*vec3(.1031,.103,.0973));
        v+=dot(v,v.yzx+33.33);
        return fract((v.x+v.y)*v.z);
      }
      float noise(vec2 p){
        vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
        return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),
                   mix(hash(i+vec2(0.,1.)),hash(i+1.),f.x),f.y);
      }
      void main(){
        vec2 p=st*vec2(8.,3.)-vec2(0.,time*2.75);
        p.x+=1.4*st.y*sin(3.*st.y+time*3.)+.65*noise(p*.68);
        float plume=.6*noise(p)+.26*noise(p*2.5)+.14*noise(p*5.);
        float edge=sin(3.141593*st.x);
        float heat=clamp((plume+.32)*edge-st.y*1.28,0.,1.);
        vec3 flame=mix(vec3(1.,.082,.008),vec3(1.,.69,.18),heat*heat);
        gl_FragColor=vec4(flame,smoothstep(.035,.55,heat)*smoothstep(0.,.14,st.y)*.95);
        #include <colorspace_fragment>
      }`
  });
  material.forceSinglePass=true;
  const bed=new THREE.Group();
  for(const side of [-1,1]){
    const sheet=new THREE.Mesh(new THREE.PlaneGeometry(.79,.54),material);
    sheet.rotation.y=.22*side;sheet.position.set(side*.043,.36,.205);
    bed.add(sheet);
  }
  return {bed, time:material.uniforms.time};
}

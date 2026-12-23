import * as THREE from 'three';

// The distant image is sampled through a pane in world space. Rain and reflections
// sit on the glass so they move independently of the city when the camera moves.
export function skyline(width, height, lite){
  const city = new THREE.TextureLoader().load('assets/seattle-dusk.webp');
  city.colorSpace = THREE.SRGBColorSpace;
  city.anisotropy = lite ? 2 : 8;
  const material = new THREE.ShaderMaterial({
    uniforms:{city:{value:city}, time:{value:0}, rain:{value:1}},
    vertexShader:`
      varying vec2 pane;
      varying vec3 eye;
      void main(){
        pane = uv;
        eye = cameraPosition - (modelMatrix * vec4(position,1.)).xyz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader:`
      uniform sampler2D city;
      uniform float time, rain;
      varying vec2 pane;
      varying vec3 eye;
      float hash(vec2 v){
        vec3 n = fract(v.xyx * vec3(.1031,.1030,.0973));
        n += dot(n,n.yzx+33.33);
        return fract((n.x+n.y)*n.z);
      }
      // Each bead clings, accumulates, then runs. The lower rim catches the sky.
      vec3 beads(vec2 uv,float size,float speed){
        vec2 grid = uv*vec2(2.12,1.)*size;
        float col = hash(vec2(floor(grid.x),size));
        grid.y += col*13.;
        vec2 id = floor(grid);
        float a = hash(id), b = hash(id+7.);
        float age = fract(a+time*speed*(.65+.5*col));
        vec2 p = fract(grid)-vec2(.2+.6*b,.72-.51*pow(age,4.));
        p *= vec2(1.,.85-.3*age);
        float r = (.024+.047*a)*smoothstep(.0,.12,age)*(1.-smoothstep(.92,1.,age));
        float mask = (1.-smoothstep(r*.55,r+.008,length(p))) * step(.44,b);
        return vec3(p*mask,mask*max(0.,-p.y)*3.);
      }
      void main(){
        vec2 view = eye.xy / max(eye.z,.2);
        vec2 drift = vec2(.064,.084)*clamp(view,-1.,1.);
        vec2 uv = (pane-.5)*vec2(.90,.76)+vec2(.5,.51)-drift;
        float nearGlass = 1.-smoothstep(2.8,6.5,eye.z);
        vec3 drop = vec3(0.);
        if(nearGlass>.001 && rain>.0){
          drop = beads(pane,16.,.12) + beads(pane,31.,.045)*.6;
          drop *= nearGlass*rain;
        }
        uv += drop.xy*.21;
        vec3 color = texture2D(city,clamp(uv,.001,.999)).rgb;
        float beacon = 1.-smoothstep(.0008,.004,length((uv-vec2(.303,.765))*vec2(1.78,1.)));
        color += vec3(.94,.035,.01)*beacon*pow(max(0.,cos(time*3.)),12.);
        // Diffuse ghost of the two warm lamps in cool, slightly reflective glass.
        vec2 q = vec2(abs(pane.x-.5+.12*view.x)-.425,pane.y-.6+.13*view.y);
        float shine = exp(-dot(q,q)*330.)*.053 + exp(-dot(q,q)*5200.)*.12;
        color += vec3(1.,.62,.26)*shine + vec3(.55,.75,1.)*drop.z;
        vec2 edge = min(pane,1.-pane);
        color *= .78+.22*smoothstep(0.,.05,min(edge.x,edge.y));
        gl_FragColor=vec4(color*1.12,1.);
        #include <colorspace_fragment>
      }`
  });
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(width,height),material);
  glass.userData.act = 'seattle';
  return glass;
}

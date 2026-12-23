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
      // Coordinates in the panorama, measured on a 1000-wide reference.
      vec3 photo(vec2 p){
        return texture2D(city,clamp(vec2(p.x*.001,1.-p.y/563.),.001,.999)).rgb;
      }
      float band(float x,float lo,float hi,float feather){
        return smoothstep(lo-feather,lo,x)*(1.-smoothstep(hi,hi+feather,x));
      }
      vec3 harbor(vec2 p,vec3 base){
        float water = band(p.y,350.,386.,4.)*smoothstep(780.,800.,p.x);
        if(water<=0.) return base;
        float wave = sin(p.y*2.5+time*2.+sin(p.x*.16+time)) + .5*sin(p.x*.35-time*3.+p.y);
        vec2 q = p+vec2(1.8,.48)*wave;
        // Sample adjacent open water behind the ferry at its original berth.
        float berth = band(q.x,885.,932.,4.)*band(q.y,359.,384.,3.);
        vec3 bay = mix(photo(q),photo(q-vec2(58.,0.)),berth);
        bay *= 1.+.14*wave;
        float run = fract(time/38.+.48);
        vec2 boat = p-vec2(1030.-253.*run,374.-8.*run);
        float visible = smoothstep(0.,.08,run)*(1.-smoothstep(.84,1.,run));
        float wake=band(boat.x,12.,67.,6.)*band(abs(boat.y-6.),0.,boat.x*.095,1.5);
        bay += visible*wake*(.6+.28*wave)*vec3(.07,.09,.12);
        vec2 hull = boat-vec2(0.,.09*boat.x);
        float mask=band(hull.x,-19.,19.,1.)*band(hull.y,-6.,6.,1.6);
        vec3 ship=photo(boat+vec2(907.,370.));
        return mix(base,mix(bay,ship,visible*mask),water);
      }
      vec3 avenue(vec2 p){
        float depth=(p.y-380.)/180.;
        float lane=150.+depth*(145.+28.*depth);
        float width=2.+depth*9.;
        float x=(p.x-lane)/width;
        float distanceAlong=log(1.+3.*max(depth,0.));
        vec2 phase=fract(vec2(distanceAlong)*vec2(6.,7.)+time*vec2(-.73,.61))-.5;
        vec2 dx=vec2(x+.68,x-.66);
        vec2 glow=exp(-dx*dx*4.-phase*phase*65.)*band(depth,.03,1.,.04);
        return glow.x*vec3(1.9,1.55,1.)+glow.y*vec3(1.45,.035,.008);
      }
      vec3 sky(vec2 p,vec3 base){
        // Two staggered samples keep wind continuous across the loop.
        float a=fract(time/24.), b=fract(a+.5);
        float wind=band(p.y,54.,171.,30.)*band(p.x,48.,948.,35.);
        float clearSky=smoothstep(57.,72.,abs(p.x-303.))*(1.-smoothstep(180.,196.,p.y));
        vec3 clouds=mix(photo(p-vec2((a-.5)*46.,0.)),photo(p-vec2((b-.5)*46.,0.)),abs(2.*a-1.));
        base=mix(base,clouds,wind*clearSky);
        // A distant arrival on a shallow descent with a flashing wing light.
        float flight=fract(time/51.+.33);
        vec2 d=p-vec2(1050.-1100.*flight,71.+57.*flight);
        float body=band(d.x,-5.,6.,1.)*band(d.y,-.65,.65,.55);
        float wing=band(d.y,-2.6,2.6,.6)*band(d.x-.94*abs(d.y),-.8,.8,.65);
        base=mix(base,vec3(.028,.032,.06),max(body,wing)*.86);
        float flash=pow(max(0.,cos(time*5.4)),18.);
        return base+vec3(2.,1.6,1.1)*exp(-.5*dot(d+vec2(5.,0.),d+vec2(5.,0.)))
          +vec3(2.,.08,.015)*flash*exp(-.24*dot(d,d));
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
        vec2 p = vec2(uv.x*1000.,(1.-uv.y)*563.);
        vec3 color = photo(p);
        if(p.y<202.) color=sky(p,color);
        if(p.x>776.) color=harbor(p,color);
        if(p.y>375. && p.x<380.) color+=avenue(p);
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

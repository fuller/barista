const shader = `
@group(0) @binding(0) var atlas: texture_storage_2d<rgba8unorm, write>;

fn hash(p: vec2f) -> f32 {
  var q = fract(vec3f(p.xyx) * vec3f(.1031, .1030, .0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

fn noise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = smoothstep(vec2f(0), vec2f(1), fract(p));
  return mix(mix(hash(i), hash(i+vec2f(1,0)), f.x),
             mix(hash(i+vec2f(0,1)), hash(i+vec2f(1)), f.x), f.y);
}

fn turbulence(p: vec2f) -> f32 {
  var v = p;
  var result = 0.;
  var weight = .52;
  for (var i=0; i<5; i++) {
    result += weight * noise(v);
    v = mat2x2f(1.6,1.2,-1.2,1.6) * v + vec2f(3.2,4.7);
    weight *= .5;
  }
  return result;
}

fn milk(uv: vec2f) -> vec4f {
  let p = uv * vec2f(5.8, 2.6);
  let flow = vec2f(turbulence(p),turbulence(p + 7.4));
  let plume = turbulence(p + flow * 3.8);
  let density = smoothstep(.28,.73,plume + .32*(.5-uv.y));
  let cream = mix(vec3f(.32,.125,.04),vec3f(1.,.94,.82),density);
  return vec4f(cream, .29 + .42*abs(density-.5));
}

fn beads(uv: vec2f, foam: bool) -> vec4f {
  let p = uv * select(vec2f(17.,19.),vec2f(38.,6.),foam);
  let cell = floor(p);
  let seed = hash(cell);
  let offset = vec2f(hash(cell+41.),hash(cell+89.))-.5;
  let radius = .09 + .30 * seed * seed;
  let f = (fract(p)-.5-offset*(.92-2.*radius))/radius;
  let r = length(f);
  let edge = 1.-smoothstep(.75,1.,r);
  let glint = 1.-smoothstep(.08,.42,length(f+vec2f(.31,.38)));
  let lens = clamp(.5+f.y*.62+glint*1.6,0.,1.);
  if (foam) {
    let froth = noise(uv*vec2f(125.,20.));
    let color = mix(vec3f(.57,.34,.17),vec3f(1.,.99,.94),lens);
    return vec4f(mix(vec3f(.96,.84,.7),color,edge),.16*froth+edge*.66);
  }
  let wet = smoothstep(.29,.7,noise(cell*.19));
  return vec4f(mix(vec3f(.19,.12,.06),vec3f(1.),lens),edge*wet*.89);
}

@compute @workgroup_size(8,8)
fn main(@builtin(global_invocation_id) pos: vec3u) {
  let size = textureDimensions(atlas).x;
  let tile = pos.y / size;
  let uv = (vec2f(vec2u(pos.x,pos.y % size))+.5)/f32(size);
  var color: vec4f;
  if (tile == 0u) { color = milk(uv); }
  else { color = beads(uv, tile == 1u); }
  textureStore(atlas, pos.xy, color);
}
`;

export async function renderMaterials(gpu, size=256) {
  const adapter=await gpu?.requestAdapter({powerPreference:'low-power'});
  if(!adapter)return null;
  const device=await adapter.requestDevice();
  try {
    device.pushErrorScope('validation');
    const module=device.createShaderModule({code:shader});
    const pipeline=await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'main'}});
    const texture=device.createTexture({size:[size,size*3],format:'rgba8unorm',usage:GPUTextureUsage.STORAGE_BINDING|GPUTextureUsage.COPY_SRC});
    const readback=device.createBuffer({size:size*size*12,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
    const group=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[{binding:0,resource:texture.createView()}]});
    const encoder=device.createCommandEncoder();
    const pass=encoder.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0,group);
    pass.dispatchWorkgroups(size/8,size*3/8);
    pass.end();
    encoder.copyTextureToBuffer({texture},{buffer:readback,bytesPerRow:size*4},[size,size*3]);
    device.queue.submit([encoder.finish()]);
    if(await device.popErrorScope())return null;
    await readback.mapAsync(GPUMapMode.READ);
    const pixels=readback.getMappedRange();
    const canvas=document.createElement('canvas');
    canvas.width=size;
    canvas.height=size;
    const ctx=canvas.getContext('2d');
    function tile(index){
      const bytes=new Uint8ClampedArray(pixels,index*size*size*4,size*size*4);
      ctx.putImageData(new ImageData(bytes,size),0,0);
      return new Promise((resolve,reject)=>{
        canvas.toBlob(blob=>{
          if(!blob){reject(new Error('Texture encoding failed'));return;}
          const reader=new FileReader();
          reader.onload=()=>resolve(reader.result);
          reader.onerror=()=>reject(reader.error);
          reader.readAsDataURL(blob);
        },'image/webp',.9);
      });
    }
    const tiles=[tile(0),tile(1),tile(2)];
    readback.unmap();
    const [latte,foam,condensation]=await Promise.all(tiles);
    return {latte,foam,condensation};
  } finally {
    device.destroy();
  }
}

let pending;
export function loadMaterials(){
  return pending??=renderMaterials(navigator.gpu).catch(()=>null);
}

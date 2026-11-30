/**
 * WebGL context and program — `donor/00a-gpu-context-reference.js` and
 * `donor/01-gpu-pipeline.js`, verbatim.
 *
 * The shaders, attribute layout, blend/depth state, anisotropy and the
 * 256×1 contact-shadow texture are exactly the donor's. The only adaptation is
 * that the canvas comes from the reader host instead of the page.
 */
import { NC } from './state';
import type { ShadowTexture } from './geometry';

const OPT: WebGLContextAttributes = {
  alpha: true,
  premultipliedAlpha: true,
  antialias: true,
  powerPreference: 'high-performance',
};

export interface Pipeline {
  gl: WebGLRenderingContext | WebGL2RenderingContext;
  G2: boolean;
  program: WebGLProgram;
  buffer: WebGLBuffer;
  uniforms: Record<string, WebGLUniformLocation | null>;
  aniso: EXT_texture_filter_anisotropic | null;
  shadow: ShadowTexture;
  dispose: () => void;
}

export function createPipeline(canvas: HTMLCanvasElement): Pipeline {
  const gl2 = canvas.getContext('webgl2', OPT) as WebGL2RenderingContext | null;
  const G2 = Boolean(gl2);
  const gl = (gl2 ||
    canvas.getContext('webgl', OPT) ||
    canvas.getContext('experimental-webgl', OPT)) as WebGLRenderingContext | WebGL2RenderingContext;
  if (!gl) throw new Error('webgl-unavailable');

  const HV = G2 ? '#version 300 es\n#define attribute in\n#define varying out\n' : '';
  const DERIV = G2 || Boolean(gl.getExtension('OES_standard_derivatives'));
  const HF = G2
    ? '#version 300 es\nprecision highp float;\n#define varying in\n#define texture2D texture\nout vec4 FC;\n#define gl_FragColor FC\n'
    : (DERIV ? '#extension GL_OES_standard_derivatives : enable\n' : '') +
      '#ifdef GL_FRAGMENT_PRECISION_HIGH\nprecision highp float;\n#else\nprecision mediump float;\n#endif\n';

  const VS = `attribute vec3 aP,aN;attribute vec2 aT;uniform vec2 uC;uniform float uD,uSkinOffset;varying vec2 vT;varying vec3 vN;varying float vX;
void main(){vec3 p=aP-aN*uSkinOffset;float w=1.-p.z/uD;gl_Position=vec4(2.*p.x/uC.x,-2.*p.y/uC.y,-p.z/(2.*uD)*w,w);vT=aT;vN=aN;vX=aP.x;}`;

  const FS = `varying vec2 vT;varying vec3 vN;varying float vX;uniform sampler2D uA,uB,uH;uniform vec2 uHx,uPageSize;uniform float uOn,uLk,uMirror,uRad,uCornerPower,uHingeRound,uPixelSize;uniform vec4 uSolid;
void main(){
  if(uSolid.a>.5){vec3 nn=normalize(vN);float direct=max(dot(nn,normalize(vec3(-.35,-.3,.9))),0.);
    float l=.55+.45*direct,alpha=1.;
    if(uSolid.a>1.5){l=.86+.14*direct;float aa=${DERIV ? 'max(fwidth(vT.y),0.0001)' : '0.18'};alpha=min(smoothstep(0.,aa,vT.y),smoothstep(0.,aa,1.-vT.y));}
    gl_FragColor=vec4(uSolid.rgb*l,alpha);return;}
  float d=vT.x;vec3 c;
  if(gl_FrontFacing)c=texture2D(uA,vec2(uMirror>.5?d:1.-d,vT.y)).rgb;
  else c=texture2D(uB,vec2(d,vT.y)).rgb;
  float gs=uLk<.5?1.:0.;
  float base=gs*(.15*exp(-d*34.)+.018*exp(-d*7.)+.015*smoothstep(.96,1.,d));
  float sh=uOn*texture2D(uH,vec2(clamp((vX-uHx.x)/uHx.y,0.,1.),.5)).r*.3*smoothstep(0.,.2,d);
  float g=max(base,sh)+.035*(1.-abs(normalize(vN).z));
  float r=uRad>0.?uRad:(uLk<.5?min(5.5,uPageSize.x*.012):min(8.0,uPageSize.x*.018));
  vec2 p=vec2(d*uPageSize.x,vT.y*uPageSize.y);
  if(uRad>0.)r*=mix(1.,uHingeRound,step(p.x,uPageSize.x*.5));
  float qx=uRad>0.?abs(p.x-uPageSize.x*.5)-(uPageSize.x*.5-r)
    :(uLk<.5?p.x-(uPageSize.x-r):abs(p.x-uPageSize.x*.5)-(uPageSize.x*.5-r));
  if(uRad>0.&&uHingeRound<0.0001&&p.x<uPageSize.x*.5)qx=-uPageSize.x;
  float qy=abs(p.y-uPageSize.y*.5)-(uPageSize.y*.5-r);
  vec2 q=max(vec2(qx,qy),vec2(0.));
  float distanceToEdge;
  if(uRad>0.){
    float power=max(2.,uCornerPower),safeR=max(r,0.0001);
    vec2 normalized=q/safeR;
    distanceToEdge=(pow(pow(normalized.x,power)+pow(normalized.y,power),1./power)-1.)*safeR+min(max(qx,qy),0.);
  }else distanceToEdge=length(q)+min(max(qx,qy),0.)-r;
  float footprint=${DERIV ? 'max(fwidth(distanceToEdge),0.0001)' : 'max(uPixelSize,0.0001)'};
  float alpha=smoothstep(0.,footprint*.8,-distanceToEdge);
  if(alpha<0.003)discard;
  gl_FragColor=vec4(mix(c,c*vec3(.45,.36,.30),clamp(g,0.,.7)),alpha); }`;

  const compile = (type: number, source: string) => {
    const o = gl.createShader(type) as WebGLShader;
    gl.shaderSource(o, source);
    gl.compileShader(o);
    if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(String(gl.getShaderInfoLog(o)));
    return o;
  };

  const program = gl.createProgram() as WebGLProgram;
  gl.attachShader(program, compile(gl.VERTEX_SHADER, HV + VS));
  gl.attachShader(program, compile(gl.FRAGMENT_SHADER, HF + FS));
  gl.linkProgram(program);
  gl.useProgram(program);

  const loc = (s: string) => gl.getUniformLocation(program, s);
  const names = [
    'uC', 'uD', 'uHx', 'uOn', 'uLk', 'uMirror', 'uPageSize', 'uSolid',
    'uRad', 'uCornerPower', 'uHingeRound', 'uSkinOffset', 'uPixelSize',
  ];
  const uniforms: Record<string, WebGLUniformLocation | null> = {};
  names.forEach((n) => { uniforms[n] = loc(n); });

  gl.uniform1i(loc('uA'), 0);
  gl.uniform1i(loc('uB'), 1);
  gl.uniform1i(loc('uH'), 2);
  gl.frontFace(gl.CW);
  gl.disable(gl.DEPTH_TEST);
  gl.enable(gl.BLEND);
  gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  const buffer = gl.createBuffer() as WebGLBuffer;
  const vb = new Float32Array((NC + 1) * 16);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  ([['aP', 3, 0], ['aT', 2, 3], ['aN', 3, 5]] as const).forEach(([k, size, off]) => {
    const a = gl.getAttribLocation(program, k);
    gl.enableVertexAttribArray(a);
    gl.vertexAttribPointer(a, size, gl.FLOAT, false, 32, off * 4);
  });
  gl.bufferData(gl.ARRAY_BUFFER, Math.max(vb.byteLength, 1024 * 32), gl.DYNAMIC_DRAW);

  const aniso = gl.getExtension('EXT_texture_filter_anisotropic') as EXT_texture_filter_anisotropic | null;

  const HN = 256;
  const hd = new Uint8Array(HN);
  const texture = gl.createTexture() as WebGLTexture;
  gl.activeTexture(gl.TEXTURE2);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  const format = G2 ? (gl as WebGL2RenderingContext).RED : gl.LUMINANCE;
  gl.texImage2D(gl.TEXTURE_2D, 0, G2 ? (gl as WebGL2RenderingContext).R8 : gl.LUMINANCE, HN, 1, 0, format, gl.UNSIGNED_BYTE, hd);
  ([
    [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
    [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
    [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
    [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
  ] as const).forEach(([a, b]) => gl.texParameteri(gl.TEXTURE_2D, a, b));

  return {
    gl,
    G2,
    program,
    buffer,
    uniforms,
    aniso,
    shadow: { hd, texture, format },
    dispose: () => {
      gl.deleteTexture(texture);
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
    },
  };
}

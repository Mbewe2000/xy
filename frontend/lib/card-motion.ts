import type { CardDesign } from "./card-designs";

// Card coordinates span [-1, 1] horizontally and [-.5, .5] vertically.
// Compile only the selected material and draw it on a single full-screen triangle.
const materials: Record<CardDesign, string> = {
  jade: `
    float field = sin(5.0*p.x + 2.1*p.y + t) + cos(7.5*p.y - t*.81)
      + .73*cos(6.2*p.x - 5.7*p.y - 1.2*t) - .51*sin(4.0*p.x + 8.1*p.y - .5*t);
    vec2 grid = cos(p * 184.0);
    float ink = smoothstep(-.22, .22, field + .83*(grid.x + grid.y) - .24);
    return mix(vec3(.004,.018,.023), vec3(.0,.48,.40), ink * (.8 + .2*sin(3.0*p.x+t)));
  `,
  chrome: `
    float x = p.x + .18*sin(3.4*p.y + t);
    float y = p.y + .19*cos(2.8*x + t*.78) + .11*sin(4.7*x - t*.53);
    float band = abs(y + .07*sin(4.5*y+t)) + .08*cos(2.8*x-t);
    float v = 1.21*band + .14*sin(3.0*p.y - t*.68) + .22;
    v -= .31*pow(abs(p.x), 4.) + .24*pow(p.y*2., 6.);
    v += .10*sin(4.*x+1.2*t)*cos(6.*y-t);
    vec3 dark = vec3(.035,.025,.065);
    vec3 blue = vec3(.10,.18,.37);
    vec3 pearl = vec3(.98,.97,1.);
    vec3 c = mix(dark, blue, smoothstep(.22,.41,v));
    c = mix(c, pearl, smoothstep(.37,.57,v));
    c = mix(c, blue, smoothstep(.56,.88,v));
    c = mix(c, pearl, smoothstep(.93,1.18,v));
    c = mix(c, dark, smoothstep(1.17,1.21,v));
    float edge = v-.32;
    c += vec3(.86,.89,.96) * exp(-abs(edge)*25.);
    c += vec3(.04,.54,.56) * exp(-abs(edge-.015)*110.);
    c += vec3(.60,.09,.28) * exp(-abs(edge+.023)*140.);
    return c;
  `,
  ember: `
    vec2 a = p - vec2(-.77+.34*sin(.84*t), .39+.18*sin(1.16*t));
    vec2 b = p - vec2(.71+.35*cos(.91*t+1.2), -.42+.17*sin(.76*t));
    float d = min(length(a*vec2(.76,1.)),length(b*vec2(.83,1.)));
    vec3 n = fract(gl_FragCoord.xyx * vec3(.1031, .1030, .0973));
    n += dot(n, n.yzx + 33.33);
    float grain = fract((n.x + n.y)*n.z)-.5;
    d += .11*grain + .05*sin(3.*p.x + t);
    vec3 fire = mix(vec3(.78,.13,.025),vec3(.98,.70,.13),smoothstep(.18,.41,d));
    fire = mix(fire,vec3(1.,.91,.52),smoothstep(.39,.5,d));
    return mix(fire + .16*grain,vec3(.095,.057,.065),smoothstep(.39,.60,d));
  `,
  tide: `
    vec2 q = p - vec2(.33+.21*sin(t*.7), .12+.21*cos(t*.85));
    float bend = 2.8*exp(-3.4*dot(q,q)) + .48*sin(.8*t);
    float u = q.x*cos(bend) + q.y*sin(bend);
    float v = q.y*cos(bend) - q.x*sin(bend);
    vec3 c = mix(vec3(.11,.53,.82), vec3(.18,.35,.83), smoothstep(-.32,.65,u));
    c = mix(c, vec3(.01,.73,.79), .80*exp(-12.*abs(u+.22+.09*cos(t+3.*v))));
    c = mix(c, vec3(.19,.18,.57), .8*exp(-5.8*abs(u-.21))*(.6+.4*cos(4.*v-t)));
    c = mix(c, vec3(.88,.90,1.), .91*exp(-9.*abs(u-.43))*smoothstep(-.4,.6,sin(t+4.*v)));
    return c + vec3(.08,.055,.01)*sin(2.*v+t);
  `,
  silk: `
    vec2 q = p - vec2(.59+.21*sin(.63*t), -.23+.18*cos(.92*t));
    float fold = 3.6*exp(-2.9*dot(q,q)) + .23*cos(.73*t);
    vec2 s = mat2(cos(fold),sin(fold),-sin(fold),cos(fold))*q;
    float wave = s.y + .28*sin(3.5*s.x+.76*t) + .16*cos(6.*s.y+s.x-.52*t);
    float light = .5+.5*sin(4.5*wave+.75*t);
    vec3 c = mix(vec3(.035,.026,.055),vec3(.79,.0,.32),pow(light,1.65));
    c += vec3(.25,0.,.095)*exp(-17.*abs(wave+.14));
    c *= .79+.21*cos(11.*s.y-5.*s.x+sin(t));
    return c;
  `,
  plasma: `
    // A moving cellular field lights up along the boundaries between cells.
    vec2 q = p*1.49 + vec2(.42,.53) + .22*vec2(cos(.61*t),sin(.76*t));
    q += .108*sin(4.2*q.yx+t) + .023*cos(13.*q.yx-1.2*t) + .009*sin(q.yx*32.+t);
    vec2 cell = floor(q), f = fract(q);
    float nearest = 9., second = 9., third = 9.;
    for(int y=-1; y<=1; y++) for(int x=-1; x<=1; x++) {
      vec2 id = vec2(float(x),float(y));
      vec2 k = cell+id;
      vec2 phase = vec2(dot(k,vec2(2.13,4.97)),dot(k,vec2(5.81,1.91)));
      vec2 delta = id+.50+.31*sin(phase+t)-f;
      float d = dot(delta,delta);
      third = min(third,max(second,d));
      second = min(second,max(nearest,d));
      nearest = min(nearest,d);
    }
    float edge = sqrt(second)-sqrt(nearest);
    float pulse = .5+.5*cos(4.3*q.x-2.1*q.y+1.4*t);
    float joint = exp(-14.*(sqrt(third)-sqrt(nearest)));
    float glow = .13 + .82*pulse*pulse + 1.47*joint;
    vec3 c = vec3(.015,.014,.045) + vec3(.11,.095,.23)*exp(-4.*edge);
    c += vec3(.34,.33,.60) * glow * exp(-16.*edge);
    return c + vec3(.95,.94,1.)*glow*glow*exp(-83.*edge);
  `,
};

const vertex = `#version 300 es
out vec2 position;
void main() {
  vec2 p = vec2(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1.);
  position = p * vec2(1., -.5);
  gl_Position = vec4(p,0.,1.);
}`;

function createProgram(gl: WebGL2RenderingContext, design: CardDesign) {
  const fragment = `#version 300 es
precision highp float;
in vec2 position;
uniform float time;
out vec4 color;
vec3 material(vec2 p, float t) { ${materials[design]} }
void main() { color = vec4(material(position, time), 1.); }`;
  const program = gl.createProgram();
  if (!program) return null;
  for (const [kind, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = gl.createShader(kind);
    if (shader) {
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
  }
  gl.linkProgram(program);
  if (gl.getProgramParameter(program, gl.LINK_STATUS)) return program;
  gl.deleteProgram(program);
  return null;
}

// Freeze the last painted frame under an open sheet. Swapping to the static poster
// would jump to a different point in the animation on both open and close.
const cards = new Set<() => void>();
export function syncCardVisibility() {
  for (const sync of cards) sync();
}

export function animateCard(canvas: HTMLCanvasElement, design: CardDesign) {
  let visible = false;
  let frame = 0;
  let previous = 0;
  let elapsed = 0;
  let renderer: ReturnType<typeof createRenderer>;

  function draw(now: number) {
    if (!renderer) return;
    // Cap the shader at 30 fps on high refresh rate displays.
    if (!previous || now - previous >= 32) {
      if (previous) elapsed += Math.min(now - previous, 100);
      previous = now;
      renderer.paint(elapsed * .00081);
    }
    frame = requestAnimationFrame(draw);
  }

  function sync() {
    cancelAnimationFrame(frame);
    previous = 0;
    if (!visible || document.hidden) return;
    if (!canvas.closest("dialog") && document.querySelector("dialog[open]")) return;
    renderer ??= createRenderer(canvas, design);
    if (renderer) draw(performance.now());
  }

  function lost(event: Event) {
    event.preventDefault();
    cancelAnimationFrame(frame);
    renderer = undefined;
  }

  const observer = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    sync();
  });
  cards.add(sync);
  observer.observe(canvas);
  document.addEventListener("visibilitychange", sync);
  canvas.addEventListener("webglcontextlost", lost);
  canvas.addEventListener("webglcontextrestored", sync);
  return () => {
    cancelAnimationFrame(frame);
    cards.delete(sync);
    observer.disconnect();
    document.removeEventListener("visibilitychange", sync);
    canvas.removeEventListener("webglcontextlost", lost);
    canvas.removeEventListener("webglcontextrestored", sync);
    renderer?.dispose();
  };
}

function createRenderer(canvas: HTMLCanvasElement, design: CardDesign) {
  const gl = canvas.getContext("webgl2", { antialias: false, depth: false, powerPreference: "low-power" });
  if (!gl) return;
  const program = createProgram(gl, design);
  if (!program) return;
  gl.useProgram(program);
  const time = gl.getUniformLocation(program, "time");
  return {
    paint(t: number) {
      gl.uniform1f(time, t);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    dispose() {
      gl.useProgram(null);
      gl.deleteProgram(program);
    },
  };
}

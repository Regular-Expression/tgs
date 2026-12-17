// The body of the year-end wheel: black glass, a steel bezel, the pointer and the click wheel, all lit
// in one WebGL fragment shader. Names and covers are drawn on a 2D canvas above it.

import { clamp, Ctx, Frame, line, Look, R, ready, SLOTS, STEP } from "./look";

const HUB = 74; // radius of the click wheel

const VERT = "attribute vec2 a; void main() { gl_Position = vec4(a, 0., 1.); }";

const FRAG = `
precision highp float;
uniform vec2 uHub;    // hub, units from the top left
uniform vec2 uD, uT;  // toward the pointer, and the way albums run along the rim
uniform float uPx;    // canvas px per unit
uniform float uH;     // canvas height, px
uniform float uPos, uPress, uFlick;
uniform vec3 uPick;   // the light behind the picked wedge

const float STEP = ${STEP.toFixed(8)}, R = ${R}., HUB = ${HUB}.;
const vec3 GLASS_A = vec3(.051, .047, .071), GLASS_B = vec3(.110, .102, .141);
const vec3 STEEL = vec3(.835, .835, .871), RING = vec3(.204, .200, .227);
const vec3 BUTTON = vec3(.424, .361, .745); // brand purple
const vec3 POINTER = vec3(.965, .957, .980);

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

// What polished parts reflect: a big softbox above, a dim floor, one thin kicker below.
float env(vec3 r) {
  float up = -r.y;
  float e = mix(.07, .78, smoothstep(-.75, .45, up));
  e += 1.15 * smoothstep(.3, .42, up) * smoothstep(.9, .74, up) * smoothstep(.85, .6, abs(r.x + .15));
  e += .5 * smoothstep(-.62, -.7, up) * smoothstep(-.9, -.8, up);
  return e;
}
vec3 shade(vec3 n, vec3 c, float metal, float gloss) {
  vec3 l = normalize(vec3(-.42, -.66, .62));
  vec3 r = reflect(vec3(0., 0., -1.), n);
  float s = pow(max(dot(r, l), 0.), mix(10., 70., gloss));
  float fr = .05 + .5 * pow(1. - max(n.z, 0.), 3.);
  vec3 plastic = c * (.56 + .68 * max(dot(n, l), 0.)) + s * mix(.1, .8, gloss) + env(r) * fr * gloss;
  return mix(plastic, c * env(r) * 1.25 + s * .6, metal);
}
vec4 over(vec4 a, vec4 b) { return a + b * (1. - a.a); }
vec4 pre(vec3 c, float a) { return vec4(c * a, a); }
float aa(float d) { return clamp(.5 - d * uPx, 0., 1.); }

// Distance to the pointer: a rounded triangle, tip at (0, -35), base on 0.
float tri(vec2 p) {
  p.x = abs(p.x);
  vec2 tip = vec2(0., -31.), e = vec2(14.5, -4.) - tip, w = p - tip;
  float side = e.x * w.y - e.y * w.x;
  float d = min(length(w - e * clamp(dot(w, e) / dot(e, e), 0., 1.)),
                length(p - vec2(clamp(p.x, 0., 14.5), -4.)));
  return d * (side > 0. && p.y < -4. ? -1. : 1.) - 4.;
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, uH - gl_FragCoord.y) / uPx - uHub;
  float r = length(p);
  vec2 dir = p / max(r, .001);
  float Ro = R + 13., Ri = R - 13., thick = 13.;
  vec4 col = vec4(0.);

  // ---- wedges: one sheet of glass, lit from underneath at the pointer ----
  float ang = atan(dot(p, uT), dot(p, uD));
  float s = ang / STEP + uPos, idx = floor(s + .5), f = s - idx, near = floor(uPos + .5);
  if (r < Ri + 1. && r > HUB - 2.) {
    float pick = abs(idx - near) < .5 ? 1. : 0.;
    float edge = r * sin((.5 - abs(f)) * STEP);
    float spill = exp(-max(abs(s - near) - .5, 0.) * STEP * r / 20.) * (1. - pick);
    vec3 w = mix(GLASS_A, GLASS_B, mod(idx, 2.)) * (.82 + .5 * smoothstep(90., 250., r)) + .03;
    w += .07 * uPick * smoothstep(150., 252., r) * exp(-abs(ang) * 1.6) * (1. - pick);
    // the picked wedge is a highlighted iPod menu row: glossy, with a hard step across the middle
    w = mix(w, uPick * (f < 0. ? 1.1 - .5 * f * f : .84 + .5 * f) + (f < 0. ? .1 : 0.), pick);
    w += uPick * spill * .4;
    float rim = .9 * smoothstep(30., -2., Ri - length(p - vec2(7., 13.))) + .3 * smoothstep(9., 0., Ri - r);
    w *= 1. - .55 * rim * (1. - .5 * pick);
    w *= mix(.23 + .5 * spill, 1., smoothstep(.2, 1.8, edge));
    w += .106 * smoothstep(1., .2, abs(edge - 2.3)) * step(0., f) * (1. - pick);
    float sheen = length(p - vec2(-70., -190.)) - 330.;
    w += aa(sheen) * mix(.03, .17, smoothstep(-230., 0., sheen)) * (1. - .5 * pick);
    col = pre(w, aa(r - Ri - .5));
  }

  // ---- rim: a dark channel inside a polished bezel, and the thickness of the disc below it ----
  if (r > Ri - 2. && r < Ro + 2.) {
    float t = clamp((r - R - 8.) / 5., -1., 1.);
    vec3 bezel = shade(normalize(vec3(dir * t, sqrt(max(1. - t * t, .04)))), STEEL, 1., 1.);
    vec3 channel = vec3(.059, .056, .068) * (.6 + .4 * smoothstep(R - 13., R + 1., r));
    col = over(pre(mix(channel, bezel, aa(R + 3.2 - r)), aa(r - Ro) * aa(Ri - r)), col);
  }
  float below = length(p - vec2(0., thick)) - Ro;
  if (r > Ro - 2. && p.y > 0. && below < 1.) {
    float depth = clamp((r - Ro) / thick, 0., 1.);
    vec3 w = shade(normalize(vec3(clamp(p.x / Ro, -1., 1.), .55, .55)), STEEL * .62, 1., .6);
    col = over(col, pre(w * mix(1., .45, depth) + .14 * smoothstep(.16, 0., abs(depth - .12)), aa(below)));
  }
  float shadow = .34 * smoothstep(58., -20., length(p - vec2(9., 34.)) - Ro)
               + .3 * smoothstep(16., -4., length(p - vec2(3., 18.)) - Ro);
  col = over(col, vec4(0., 0., 0., shadow));

  // ---- pointer ----
  vec2 P = p - uD * (R + 25.);
  P = vec2(dot(P, uT), dot(P, uD));
  if (dot(P, P) < 3600.) {
    float ca = cos(uFlick), sa = sin(uFlick);
    vec2 Q = mat2(ca, -sa, sa, ca) * P, drop = 6. * vec2(uT.y, uD.y);
    col = over(vec4(0., 0., 0., .42 * smoothstep(10., -5., tri(Q - drop * 1.7 - vec2(2., 0.)))), col);
    float under = min(tri(Q - drop), min(tri(Q - drop * .66), tri(Q - drop * .33)));
    col = over(pre(shade(normalize(vec3(0., .7, .5)), POINTER * .6, 0., .5), aa(under)), col);
    float d = tri(Q), h = .6, b = pow(clamp(1. + d / 7., 0., 1.), 1.5);
    vec2 g = vec2(tri(Q + vec2(h, 0.)) - tri(Q - vec2(h, 0.)), tri(Q + vec2(0., h)) - tri(Q - vec2(0., h))) / (2. * h);
    col = over(pre(shade(normalize(vec3((g.x * uT + g.y * uD) * b * 1.15, 1.)), POINTER, 0., 1.), aa(d)), col);
    vec2 pin = Q - vec2(0., -9.), m = (pin.x * uT + pin.y * uD) / 3.6;
    col = over(pre(shade(normalize(vec3(m, sqrt(max(1. - dot(m, m), .03)))), vec3(.95), 1., 1.), aa(length(pin) - 3.6)), col);
  }

  // ---- click wheel: a flush matte ring round a dished button ----
  if (r < HUB + 4.) {
    float Rc = HUB * .4;
    col = over(pre(vec3(0.), .8 * aa(r - HUB - 1.4)), col);
    float lip = pow(clamp(1. - (HUB - r) / 3., 0., 1.), 2.) - pow(clamp(1. - (r - Rc) / 3., 0., 1.), 2.);
    vec3 w = shade(normalize(vec3(dir * (lip * .7 - .05), 1.)), RING, 0., .12);
    w *= (1.05 - .12 * p.y / HUB) * (1. + .03 * (hash(floor(p * 4.)) - .5)) * (1. - .35 * smoothstep(4., 0., r - Rc));
    col = over(pre(w, aa(r - HUB)), col);
    col = over(pre(vec3(0.), .75 * aa(r - Rc - .9)), col);
    float u = clamp(r / Rc, 0., 1.);
    vec3 n = normalize(vec3(dir * (1.2 * pow(u, 14.) - .55 * u * (1. - .7 * uPress)), 1.));
    col = over(pre(shade(n, BUTTON, 0., .55) * (1. - .16 * uPress), aa(r - Rc)), col);
  }
  gl_FragColor = col;
}`;

class Shader {
  private gl: WebGLRenderingContext | null;
  private at: Record<string, WebGLUniformLocation | null> = {};

  constructor(private canvas: HTMLCanvasElement) {
    this.gl = canvas.getContext("webgl", { alpha: true, premultipliedAlpha: true, antialias: false });
    this.setup();
  }

  /** Compile everything. Also needed again after the browser takes the context away and gives it back. */
  setup() {
    const { gl } = this;
    if (!gl) return;
    const program = gl.createProgram()!;
    for (const [type, source] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      if (!gl.isContextLost()) {
        console.error("Wheel shader:", gl.getProgramInfoLog(program));
        this.gl = null; // the plain wheel takes over
      }
      return;
    }
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const corner = gl.getAttribLocation(program, "a");
    gl.enableVertexAttribArray(corner);
    gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
    for (const name of ["uHub", "uD", "uT", "uPx", "uH", "uPos", "uPress", "uFlick", "uPick"]) {
      this.at[name] = gl.getUniformLocation(program, name);
    }
  }

  /** False when there's no WebGL to draw with. */
  draw({ hub, side, k, width, pos, press, flick, light }: Frame): boolean {
    const { gl, at, canvas } = this;
    if (!gl || gl.isContextLost()) return false;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(at.uHub, hub.x, hub.y);
    gl.uniform2f(at.uD, side ? -1 : 0, side ? 0 : 1);
    gl.uniform2f(at.uT, side ? 0 : 1, side ? 1 : 0);
    gl.uniform1f(at.uPx, (canvas.width / width) * k);
    gl.uniform1f(at.uH, canvas.height);
    // kept small, so wedge positions stay precise however far the wheel has turned
    gl.uniform1f(at.uPos, ((pos % SLOTS) + SLOTS) % SLOTS);
    gl.uniform1f(at.uPress, press);
    gl.uniform1f(at.uFlick, flick);
    gl.uniform3f(at.uPick, light[0], light[1], light[2]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return true;
  }
}

/** A blurred square, drawn once: blurring every cover's shadow on every frame is slow in Safari. */
function softShadow() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 160;
  const c = canvas.getContext("2d")!;
  c.shadowColor = "rgba(0,0,0,0.45)";
  c.shadowBlur = 16;
  c.shadowOffsetX = 500; // only the shadow lands on the canvas
  c.fillRect(32 - 500, 32, 96, 96);
  return canvas;
}

/** Stand-in for browsers with no WebGL: the same wheel, flat. */
function plain(c: Ctx, { pos, light }: Frame) {
  const disc = (r: number, fill: string) => {
    c.beginPath();
    c.arc(0, 0, r, 0, 7);
    c.fillStyle = fill;
    c.fill();
  };
  disc(R + 13, "#d5d5de");
  disc(R + 3, "#15131b");
  const a = Math.PI / 2 - (Math.round(pos) - pos) * STEP;
  c.beginPath();
  c.moveTo(0, 0);
  c.arc(0, 0, R - 13, a - STEP / 2, a + STEP / 2);
  c.fillStyle = `rgb(${light.map((v) => Math.round(v * 255)).join(",")})`;
  c.fill();
  disc(HUB, "#34333a");
  disc(HUB * 0.4, "#6c5cbe");
  c.beginPath();
  c.moveTo(0, R - 10);
  c.lineTo(16, R + 25);
  c.lineTo(-16, R + 25);
  c.fillStyle = "#f6f4fa";
  c.fill();
}

export function glass(canvas: HTMLCanvasElement, redraw: () => void, signal: AbortSignal): Look {
  const shader = new Shader(canvas);
  const shadow = softShadow();
  // Phones take the graphics away from background tabs; preventDefault asks for them back.
  canvas.addEventListener("webglcontextlost", (e) => e.preventDefault(), { signal });
  canvas.addEventListener(
    "webglcontextrestored",
    () => {
      shader.setup();
      redraw();
    },
    { signal },
  );

  return {
    hub: HUB,
    names: { outer: 230, gap: 12, pad: 8, picked: "#160d1e", others: "#e9e5f1", max: [27, 22] },
    covers: { out: 42, size: 60 },
    text: { top: 379, gap: 0, slide: [0, 0] },
    blinks: false,

    wheel(c, f) {
      if (!shader.draw(f)) plain(c, f);
    },

    // A glossy print: soft shadow, thin white edge, a sheen across the corner.
    cover(c, f, img, x, y, s, rest) {
      const b = line(f, 2 + 1.2 * rest);
      c.drawImage(shadow, x - s / 3, y - s / 3 + 4 + 4 * rest, (s * 5) / 3, (s * 5) / 3);
      c.fillStyle = "#fff";
      c.beginPath();
      c.roundRect(x - b, y - b, s + 2 * b, s + 2 * b, 7);
      c.fill();
      c.save();
      c.beginPath();
      c.roundRect(x, y, s, s, 5);
      c.clip();
      c.fillStyle = "#2a2730";
      c.fillRect(x, y, s, s);
      if (ready(img)) c.drawImage(img, x, y, s, s);
      const sheen = c.createLinearGradient(x, y, x + s * 0.8, y + s);
      sheen.addColorStop(0, "rgba(255,255,255,0.26)");
      sheen.addColorStop(0.38, "rgba(255,255,255,0.05)");
      sheen.addColorStop(0.39, "rgba(255,255,255,0)");
      c.fillStyle = sheen;
      c.fillRect(x, y, s, s);
      c.restore();
    },
  };
}

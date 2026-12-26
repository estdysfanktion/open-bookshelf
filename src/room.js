/**
 * The 3D bookcase: real shelves and books, one sun through a window, and shadows cast by the actual shapes.
 *
 * Everything is measured in page pixels: a book at 100px from the left and 900px down the page sits at (100, -900).
 * The picture covers only the visible part of the page and is redrawn when something moves, never while idle.
 * Invisible buttons lie on top of the books, so mouse, touch, keyboard and screen readers work like on any page.
 */
import {
  BufferGeometry, CanvasTexture, CatmullRomCurve3, Color, ConeGeometry, DirectionalLight, DoubleSide, Float32BufferAttribute, Group,
  HemisphereLight, Mesh, MeshStandardMaterial, PCFShadowMap, PerspectiveCamera, PlaneGeometry, Scene, ShaderChunk,
  SphereGeometry, SRGBColorSpace, TubeGeometry, Vector3, WebGLRenderer,
} from "./three.module.js";

const EYE = 1750; // Distance from the eye to the shelf front
const DEPTH = 184; // How deep the shelves are
const FRAME_Z = 13; // The case stands this far in front of the books
const BEAM = 30;
const POST = 24;
const MARGIN = 140; // Extra picture above and below the screen, so fast scrolling shows no gap
const SUN = new Vector3(0.44, -0.3, -0.85).normalize();
const SKY = new Vector3(-0.2, -0.62, -0.76).normalize();
const FRAME = "#dcd6cc";
const WALL = "#d0d0d3";
const LABEL_FONT = '"Cormorant Garamond", Georgia, serif';

const root = document.getElementById("shelves-root");
const calm = matchMedia("(prefers-reduced-motion: reduce)");

// ---------------------------------------------------------------- Light

const SUN_GLSL = /* glsl */ `
varying vec3 vPage;
float grain(vec2 p) { return fract(sin(dot(floor(p), vec2(12.9898, 78.233))) * 43758.5453); }
float smoothNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(grain(i), grain(i + vec2(1, 0)), f.x), mix(grain(i + vec2(0, 1)), grain(i + vec2(1, 1)), f.x), f.y);
}
float pane(float x, float from, float to, float soft) { return smoothstep(from - soft, from + soft, x) - smoothstep(to - soft, to + soft, x); }
/** Sunlight that made it through the window: panes, their bars, and some leaves outside. */
float throughWindow(vec3 p) {
  vec2 q = p.xy - p.z * vec2(${(SUN.x / SUN.z).toFixed(4)}, ${(SUN.y / SUN.z).toFixed(4)});
  float down = -q.y + q.x * 0.34;
  float row = floor(down / 1040.0);
  float y = down - row * 1040.0;
  float across = q.x - q.y * 0.42 + row * 430.0 + 90.0;
  float x = mod(across, 900.0);
  float light = (pane(x, 60.0, 385.0, 13.0) + pane(x, 425.0, 760.0, 13.0))
    * (pane(y, 60.0, 440.0, 15.0) + pane(y, 482.0, 900.0, 15.0));
  float leaves = smoothNoise(vec2(across, down) / 74.0) * 0.65 + smoothNoise(vec2(across + down, down - across) / 31.0) * 0.35;
  float where = smoothstep(0.42, 0.72, smoothNoise(vec2(across, down) / 420.0 + 7.0));
  return light * mix(1.0, smoothstep(0.36, 0.6, leaves), where * 0.9);
}
`;

/** Standard material plus: the window's light pattern, softer shadows, and darker corners where little light gets in. */
function litMaterial(options, corners = "") {
  const material = new MeshStandardMaterial({ roughness: 0.62, metalness: 0, shadowSide: DoubleSide, ...options });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = `varying vec3 vPage;\n${corners === "room" ? "attribute vec4 room; varying vec4 vRoom;" : ""}\n${shader.vertexShader}`
      .replace("#include <project_vertex>", `#include <project_vertex>
        vPage = (modelMatrix * vec4(transformed, 1.0)).xyz;
        ${corners === "room" ? "vRoom = room;" : ""}`);
    const softer = ShaderChunk.shadowmap_pars_fragment
      .replace(/shadow = \(\s*texture\( shadowMap, vec3\( shadowCoord\.xy \+ vogelDiskSample\( 0, 5[\s\S]*?\) \* 0\.2;/, `shadow = 0.0;
        for (int i = 0; i < 14; i++) shadow += texture(shadowMap, vec3(shadowCoord.xy + vogelDiskSample(i, 14, phi) * radius, shadowCoord.z));
        shadow /= 14.0;`);
    const windowed = ShaderChunk.lights_fragment_begin.replace(/(directLight\.color \*= [^\n]*getShadow\( directionalShadowMap[^\n]*)/, `$1
        #if UNROLLED_LOOP_INDEX == 0
          directLight.color *= throughWindow(vPage);
        #endif`);
    const occlusion = {
      // Distances to the left wall, right wall, ceiling and front
      room: `float open = (1.0 - 0.3 * exp(-vRoom.x / 40.0)) * (1.0 - 0.3 * exp(-vRoom.y / 40.0)) * (1.0 - 0.36 * exp(-vRoom.z / 48.0))
        * mix(1.0, 0.86, clamp(vRoom.w / ${DEPTH}.0, 0.0, 1.0));
        reflectedLight.directDiffuse *= smoothstep(0.5, 5.0, min(vRoom.x, vRoom.z)); // No light through the seams`,
      book: "float open = mix(0.3, 1.0, smoothstep(-150.0, -3.0, vPage.z));",
    }[corners] ?? "float open = 1.0;";
    shader.fragmentShader = `${SUN_GLSL}\n${corners === "room" ? "varying vec4 vRoom;" : ""}\n${shader.fragmentShader}`
      // Pictures shown smaller than they are get slightly blurry by default; this keeps lettering crisp
      .replace("#include <map_fragment>", ShaderChunk.map_fragment.replace("texture2D( map, vMapUv )", "texture2D( map, vMapUv, -0.6 )"))
      .replace("#include <shadowmap_pars_fragment>", softer)
      .replace("#include <lights_fragment_begin>", windowed)
      .replace("#include <aomap_fragment>", `${occlusion}
        reflectedLight.indirectDiffuse *= open; reflectedLight.directDiffuse *= mix(1.0, open, 0.35);`)
      // A trace of grain: paint is never perfectly even, and it stops visible bands in the soft shadows
      .replace("#include <dithering_fragment>", "gl_FragColor.rgb += (grain(gl_FragCoord.xy) - 0.5) * 0.012;");
  };
  material.customProgramCacheKey = () => corners;
  return material;
}

// ---------------------------------------------------------------- Shapes

/** Collects flat four-sided faces into one shape. */
class Faces {
  position = []; normal = []; color = []; room = []; uv = []; index = [];
  /** Corners go around the face, counter-clockwise as seen from the front. */
  add(corners, color, room, uv = [[0, 0], [1, 0], [1, 1], [0, 1]]) {
    const start = this.position.length / 3;
    const [a, b, , d] = corners.map((c) => new Vector3(...c));
    const n = b.clone().sub(a).cross(d.clone().sub(a)).normalize();
    corners.forEach((corner, i) => {
      this.position.push(...corner);
      this.normal.push(n.x, n.y, n.z);
      this.color.push(color.r, color.g, color.b);
      this.uv.push(...uv[i]);
      if (room) this.room.push(...room[i]);
    });
    this.index.push(start, start + 1, start + 2, start, start + 2, start + 3);
  }
  build() {
    const shape = new BufferGeometry();
    for (const [name, size] of [["position", 3], ["normal", 3], ["color", 3], ["uv", 2], ["room", 4]]) {
      if (this[name].length) shape.setAttribute(name, new Float32BufferAttribute(this[name], size));
    }
    return shape.setIndex(this.index);
  }
}

const PAPER = new Color("#e9dfc9");

/** A hardback: rounded spine, two boards, and the pages set a little lower. Parts: 0 spine, 1 front cover, 2 the rest. */
function bookShape(w, h, d, cloth) {
  const f = new Faces();
  const bulge = Math.min(5, w * 0.13);
  const board = Math.min(2.4, w * 0.09);
  const edge = cloth.clone().multiplyScalar(0.8);
  const steps = 12;
  const arc = (t) => -bulge * Math.abs(2 * t - 1) ** 2.6;
  for (let i = 0; i < steps; i++) {
    const [a, b] = [i / steps, (i + 1) / steps];
    f.add([[a * w, 0, arc(a)], [b * w, 0, arc(b)], [b * w, h, arc(b)], [a * w, h, arc(a)]], new Color("#fff"), null, [[a, 0], [b, 0], [b, 1], [a, 1]]);
    // Round shading instead of twelve flat strips
    for (const [j, t] of [[0, a], [1, b], [2, b], [3, a]]) {
      const slope = Math.sign(2 * t - 1) * Math.abs(2 * t - 1) ** 1.6 * bulge * 5.2 / w * 1.25;
      const n = new Vector3(slope, 0, 1).normalize();
      f.normal.splice((i * 4 + j) * 3, 3, n.x, n.y, n.z);
    }
  }
  const spineEnd = f.index.length;
  // The front cover bends in along the hinge
  const hinge = [[0, 0.82], [0.03, 1], [0.052, 0.62], [0.078, 1.04], [0.1, 1], [1, 1]];
  const back = (u) => -bulge - u * (d - bulge);
  for (let i = 0; i < hinge.length - 1; i++) {
    const [[a, shadeA], [b, shadeB]] = [hinge[i], hinge[i + 1]];
    const at = f.color.length;
    f.add([[w, 0, back(a)], [w, 0, back(b)], [w, h, back(b)], [w, h, back(a)]], new Color("#fff"), null, [[a, 0], [b, 0], [b, 1], [a, 1]]);
    [shadeA, shadeB, shadeB, shadeA].forEach((shade, j) => f.color.splice(at + j * 3, 3, shade, shade, shade));
  }
  const coverEnd = f.index.length;
  f.add([[0, 0, -d], [0, 0, -bulge], [0, h, -bulge], [0, h, -d]], cloth);
  f.add([[w, 0, -d], [0, 0, -d], [0, h, -d], [w, h, -d]], cloth);
  const [front, low] = [-bulge - 2.5, h - 3.5];
  f.add([[0, h, -bulge], [board, h, -bulge], [board, h, -d], [0, h, -d]], edge);
  f.add([[w - board, h, -bulge], [w, h, -bulge], [w, h, -d], [w - board, h, -d]], edge);
  f.add([[board, h, -bulge], [w - board, h, -bulge], [w - board, h, front], [board, h, front]], edge);
  for (let i = 0; i < steps; i++) {
    const [a, b] = [i / steps, (i + 1) / steps];
    f.add([[a * w, h, arc(a)], [b * w, h, arc(b)], [b * w, h, -bulge], [a * w, h, -bulge]], edge);
  }
  f.add([[board, low, front], [w - board, low, front], [w - board, low, -d + 3], [board, low, -d + 3]], PAPER);
  f.add([[board, low, front], [board, low, -d], [board, h, -d], [board, h, front]], edge);
  f.add([[w - board, low, -d], [w - board, low, front], [w - board, h, front], [w - board, h, -d]], edge);
  const shape = f.build();
  shape.addGroup(0, spineEnd, 0);
  shape.addGroup(spineEnd, coverEnd - spineEnd, 1);
  shape.addGroup(coverEnd, f.index.length - coverEnd, 2);
  return shape;
}

/** The bookcase around the given compartments: recessed boxes and one front with openings. */
function caseShapes(cubbies, width, height) {
  const [inside, frame] = [new Faces(), new Faces()];
  const paint = new Color(FRAME);
  const z = FRAME_Z;
  const lip = 2; // Slanted edge around each opening, which catches the light
  for (const { x, y, w, h, wall } of cubbies) {
    const [l, r, t, b, k] = [x, x + w, -y, -y - h, -DEPTH];
    const color = new Color(wall ?? WALL);
    const side = color.clone().lerp(paint, 0.25);
    const room = (px, py, pz) => [px - l, r - px, t - py, z - pz];
    const add = (corners, c) => inside.add(corners, c, corners.map((p) => room(...p)));
    add([[l, b, k], [r, b, k], [r, t, k], [l, t, k]], color);
    add([[l, b, z], [l, b, k], [l, t, k], [l, t, z]], side);
    add([[r, b, k], [r, b, z], [r, t, z], [r, t, k]], side);
    add([[l, t, k], [r, t, k], [r, t, z], [l, t, z]], side);
    add([[l, b, z], [r, b, z], [r, b, k], [l, b, k]], paint);
    const [ol, or, ot, ob, i] = [l - lip, r + lip, t + lip, b - lip, z - lip];
    frame.add([[ol, ob, z], [l, b, i], [l, t, i], [ol, ot, z]], paint);
    frame.add([[r, b, i], [or, ob, z], [or, ot, z], [r, t, i]], paint);
    frame.add([[l, t, i], [r, t, i], [or, ot, z], [ol, ot, z]], paint);
    frame.add([[ol, ob, z], [or, ob, z], [r, b, i], [l, b, i]], paint);
  }
  // Front boards: full-width beams between the rows, posts between the openings of a row
  const rows = Map.groupBy(cubbies, (c) => c.y);
  const board = (l, r, t, b) => frame.add([[l, b, z], [r, b, z], [r, t, z], [l, t, z]], paint);
  let from = 0;
  for (const [y, row] of rows) {
    board(0, width, -from, -y + lip);
    let left = 0;
    for (const c of row) {
      board(left, c.x - lip, -y + lip, -y - c.h - lip);
      left = c.x + c.w + lip;
    }
    board(left, width, -y + lip, -y - row[0].h - lip);
    from = y + row[0].h + lip;
  }
  board(0, width, -from, -height);
  return [inside.build(), frame.build()];
}

/** A small ginger cat asleep on the shelf, its tail hanging over the edge. */
function catShape() {
  const cat = new Group();
  const fur = litMaterial({ vertexColors: true, roughness: 0.85 });
  const [ginger, stripe, cream] = ["#e08a3e", "#b9601f", "#f6e6cf"].map((c) => new Color(c));
  const part = (shape, colorAt, place) => {
    const p = shape.attributes.position;
    const color = [];
    for (let i = 0; i < p.count; i++) {
      const c = colorAt(p.getX(i), p.getY(i), p.getZ(i), shape.attributes.uv.getX(i));
      color.push(c.r, c.g, c.b);
    }
    shape.setAttribute("color", new Float32BufferAttribute(color, 3));
    const mesh = new Mesh(shape, fur);
    mesh.castShadow = mesh.receiveShadow = true;
    place(mesh);
    cat.add(mesh);
    return mesh;
  };
  const blend = (a, b, t) => a.clone().lerp(b, Math.min(1, Math.max(0, t)));
  const ball = () => new SphereGeometry(1, 48, 32);
  // Body: stripes over the back, cream belly
  part(ball(), (x, y) => y < -0.45 ? blend(ginger, cream, (-0.45 - y) * 6) : blend(ginger, stripe, (Math.sin(x * 15 + y * 1.5) - 0.55) * 3 * (y + 0.2)),
    (m) => { m.scale.set(47, 25, 30); m.position.set(58, 23, -34); });
  part(ball(), (x, y) => blend(ginger, stripe, (Math.sin(x * 9) - 0.55) * 3 * (y + 0.1)), (m) => { m.scale.set(27, 23, 25); m.position.set(84, 21, -27); });
  // Head, resting on the paws
  part(ball(), (x, y, z) => z > 0.45 && y < -0.02 && Math.abs(x) < 0.62 ? blend(ginger, cream, (z - 0.45) * 7)
    : blend(ginger, stripe, (Math.sin(x * 13 + 1.6) - 0.35) * 5 * (y - 0.3)), (m) => { m.scale.set(21, 17.5, 18); m.position.set(20, 18, -14); m.rotation.z = 0.1; });
  for (const side of [-1, 1]) {
    part(new ConeGeometry(6.6, 12, 24), () => ginger, (m) => { m.position.set(20 + side * 12.5, 34 + side, -15); m.rotation.z = -side * 0.34; m.scale.z = 0.55; });
    part(new ConeGeometry(4, 8, 20), () => new Color("#eeb09a"), (m) => { m.position.set(20 + side * 12.3, 33.2 + side, -12.4); m.rotation.z = -side * 0.34; m.scale.z = 0.5; });
    part(ball(), () => cream, (m) => { m.scale.set(9, 5.5, 9); m.position.set(20 + side * 10, 5.2, 0); });
    // Closed eyes: little smiling arcs
    const eye = new CatmullRomCurve3([-1, -0.4, 0.4, 1].map((t) => new Vector3(20 + side * 7.4 + t * 3.4, 19.5 - (1 - t * t) * 1.7, 3.4 - Math.abs(side * 7.4 + t * 3.4) * 0.22)));
    part(new TubeGeometry(eye, 14, 0.6, 8), () => new Color("#4a2c18"), () => {});
    part(ball(), () => cream, (m) => { m.scale.set(4.8, 3.6, 3.4); m.position.set(20 + side * 3.6, 12.6, 2.6); });
  }
  part(ball(), () => new Color("#d4796f"), (m) => { m.scale.set(2, 1.4, 1.4); m.position.set(20, 15.4, 5.2); });
  const tail = new CatmullRomCurve3([[96, 14, -26], [109, 9, -8], [111, 7, 12], [111, -6, 20], [113, -24, 19], [109, -40, 19], [112, -50, 20]].map((p) => new Vector3(...p)));
  part(new TubeGeometry(tail, 60, 5.4, 16), (x, y, z, u) => u > 0.86 ? cream : blend(ginger, stripe, (Math.sin(u * 46) - 0.2) * 4), () => {});
  part(ball(), () => cream, (m) => { m.scale.setScalar(5.4); m.position.set(112, -50, 20); });
  return cat;
}

// ---------------------------------------------------------------- Pictures

let renderer, scene, camera, sun, sky, caseMeshes = [], cat = null;
let shelves = { cubbies: [], height: 0 };
const cloth = litMaterial({ vertexColors: true, roughness: 0.8 }, "book");
const roomPaint = litMaterial({ vertexColors: true, roughness: 0.95 }, "room");
const framePaint = litMaterial({ vertexColors: true, roughness: 0.78 });

function canvasTexture(width, height, scale, draw) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(width * scale);
  canvas.height = Math.ceil(height * scale);
  const pen = canvas.getContext("2d");
  pen.scale(scale, scale);
  draw(pen);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** Title and author as plain lettering, for a book whose picture is missing. */
function lettering(book, width, height, sideways) {
  return canvasTexture(width, height, 3, (pen) => {
    pen.fillStyle = book.spineColor;
    pen.fillRect(0, 0, width, height);
    pen.fillStyle = book.textColor;
    pen.textAlign = "center";
    pen.textBaseline = "middle";
    const [long, wide] = sideways ? [height, width] : [width, height];
    pen.translate(width / 2, height / 2);
    if (sideways) pen.rotate(Math.PI / 2);
    const lines = sideways ? [`${book.spineTitle}  ${book.spineAuthor}`] : [];
    if (!sideways) {
      for (const word of `${book.title} ·${book.author ?? ""}`.split(/\s+/)) {
        if (lines.length && !word.startsWith("·") && `${lines.at(-1)} ${word}`.length < 15) lines[lines.length - 1] += ` ${word}`;
        else lines.push(word.replace("·", ""));
      }
    }
    pen.font = `600 100px ${LABEL_FONT}`;
    const widest = Math.max(...lines.map((line) => pen.measureText(line).width));
    const size = Math.min(100 * long * 0.86 / widest, wide * (sideways ? 0.5 : 0.8 / lines.length), 24);
    pen.font = `600 ${size}px ${LABEL_FONT}`;
    lines.forEach((line, i) => pen.fillText(line, 0, (i - (lines.length - 1) / 2) * size * 1.15));
  });
}

// ---------------------------------------------------------------- Books

const ease = (t) => { const c = Math.min(1, Math.max(0, t)); return c * c * (3 - 2 * c); };

/** One book on a shelf: its place, its button, and its 3D shape while it is near the screen. */
class ShelfBook {
  pull = 0; goal = 0; nudge = 0; nudgeGoal = 0; shift = 0;
  constructor(book, place) {
    this.book = book;
    Object.assign(this, place); // x, y (bottom), w, h, d, z, lean, faceOut
  }
  build() {
    if (this.mesh) return;
    const { book, w, h, d } = this;
    const plain = new Color(book.spineColor);
    this.spine = litMaterial({ roughness: 0.5, color: plain }, "book");
    this.cover = litMaterial({ roughness: 0.42, color: plain, vertexColors: true }, "book");
    this.mesh = new Mesh(bookShape(w, h, d, plain), [this.spine, this.cover, cloth]);
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    scene.add(this.mesh);
    this.pose();
    this.spine.map = lettering(book, w, h, true);
    this.spine.color.set("#fff");
    if (this.faceOut) this.loadCover();
  }
  loadCover() {
    if (this.coverAsked || !this.mesh) return;
    this.coverAsked = true;
    this.cover.map = lettering(this.book, this.d, this.h, false);
    this.cover.color.set("#fff");
  }
  remove() {
    if (!this.mesh) return;
    scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    for (const material of [this.spine, this.cover]) {
      material.map?.dispose();
      material.dispose();
    }
    this.mesh = null;
    this.coverAsked = false;
  }
  /** First slides out of the row, then turns to show its cover. */
  pose() {
    if (!this.mesh) return;
    const { position, rotation } = this.mesh;
    const p = this.pull;
    if (this.faceOut) {
      position.set(this.x, this.y + 5 * p, this.z + 46 * ease(p));
      rotation.set(0, -Math.PI / 2 + 0.12 * p, 0);
      return;
    }
    const out = ease(p / 0.55);
    const turn = ease((p - 0.25) / 0.75);
    position.set(this.x + this.shift * turn + this.nudge, this.y + 7 * turn, this.z + 150 * out - 62 * turn);
    rotation.set(0.03 * turn, -1.38 * turn, this.lean * (1 - out));
  }
  /** Move a step towards where it should be. Returns whether it is still moving. */
  step(seconds) {
    const near = (value, goal, speed) => (calm.matches || Math.abs(goal - value) < 0.002 ? goal : value + (goal - value) * (1 - Math.exp(-seconds * speed)));
    this.pull = near(this.pull, this.goal, 8.5);
    this.nudge = near(this.nudge, this.nudgeGoal, 10);
    this.pose();
    return this.pull !== this.goal || this.nudge !== this.nudgeGoal;
  }
}

const moving = new Set();
let active = null;

/** Pull this book out and put the previous one back. null puts everything back. */
export function pullOut(item) {
  if (active === item) return;
  const set = (entry, goal) => {
    if (!entry) return;
    entry.goal = goal;
    moving.add(entry);
    for (const [other, push] of [[entry.before, -3], [entry.after, 4]]) {
      if (!other || other.faceOut || entry.faceOut) continue;
      other.nudgeGoal = goal * push;
      moving.add(other);
    }
  };
  set(active, 0);
  active?.button.classList.remove("is-open");
  active = item;
  if (item) {
    item.loadCover();
    item.before?.loadCover();
    item.after?.loadCover();
    // Keep the whole cover on the screen
    const zoom = EYE / (EYE - 90);
    const right = innerWidthOfPage() / 2 + (item.x + item.w * 0.2 + item.d - innerWidthOfPage() / 2) * zoom;
    item.shift = Math.min(3, innerWidthOfPage() - 14 - right);
    item.button.classList.add("is-open");
  }
  set(item, 1);
  redraw();
}
export const pulledOut = () => active;

// ---------------------------------------------------------------- Layout

const innerWidthOfPage = () => document.documentElement.clientWidth;
/** Always the same "random" number for the same book, so nothing jumps around between visits. */
const chance = (text) => [...text].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 9973, 7) / 9973;

/**
 * Divide the sections over the compartments.
 * A section has: label, books, and optionally note (small text on the right), wall color, single (use one compartment) and onOpen.
 */
function layOut(sections, top) {
  const width = innerWidthOfPage();
  const columns = width < 700 ? 1 : width < 1080 ? 2 : width < 1750 ? 3 : 4;
  const inner = (width - POST * (columns + 1)) / columns;
  const height = 300;
  const cubbies = [];
  let catPlaced = false;
  const open = (section, first) => {
    const i = cubbies.length;
    const cubby = {
      section, first, x: POST + (i % columns) * (inner + POST), y: top + Math.floor(i / columns) * (height + BEAM),
      w: inner, h: height, wall: section.wall, items: [],
    };
    cubbies.push(cubby);
    return cubby;
  };
  for (const section of sections) {
    let queue = [...section.books];
    let count = 0;
    do {
      const cubby = open(section, count === 0);
      const wantsCat = !catPlaced && (cubbies.length === Math.min(2, columns) || queue.length < 5);
      const pad = 9;
      let room = inner - pad * 2 - (wantsCat ? 128 : 0);
      if (wantsCat) { cubby.cat = true; catPlaced = true; }
      let x = cubby.x + pad;
      const floor = -(cubby.y + height);
      // Now and then one book faces forward
      let facing = null;
      if (queue.length > 3 && (count % 2 === 0) && !wantsCat && inner > 330) facing = queue[0];
      const facingAt = facing ? Math.floor(chance(facing.id + count) * 3) : -1; // Left, middle or right
      const facingWidth = facing ? Math.round(facing.spineHeightPx * 0.67) + 12 : 0;
      if (facing) { queue = queue.filter((b) => b !== facing); room -= facingWidth; }
      const row = [];
      let used = 0;
      while (queue.length && used + queue[0].spineWidthPx + 1 <= room) {
        used += queue[0].spineWidthPx + 1;
        row.push(queue.shift());
      }
      if (!row.length && queue.length && !facing) row.push(queue.shift()); // Never get stuck
      const place = (book, more) => {
        const item = new ShelfBook(book, {
          x, y: floor, w: book.spineWidthPx, h: book.spineHeightPx, d: Math.round(book.spineHeightPx * 0.67),
          z: -Math.round(chance(book.id) * 7), lean: 0, faceOut: false, ...more,
        });
        const last = cubby.items.at(-1);
        if (last) { last.after = item; item.before = last; }
        cubby.items.push(item);
        return item;
      };
      const placeFacing = () => {
        x += 4;
        place(facing, { faceOut: true, z: -facing.spineWidthPx - 3 });
        x += facingWidth - 4;
      };
      const slot = facingAt === 2 ? row.length : facingAt === 1 ? Math.floor(row.length / 2) : 0;
      const spare = room - used;
      row.forEach((book, i) => {
        if (facing && i === slot) placeFacing();
        const before = cubby.items.at(-1);
        // With room to spare, the last book leans against its neighbor
        if (i === row.length - 1 && spare > 55 && before && !before.faceOut && slot !== row.length && book.spineWidthPx < 50) {
          const lean = 0.11 + chance(book.id) * 0.07;
          x += 1 + Math.min(before.h, book.spineHeightPx * Math.cos(lean)) * Math.tan(lean);
          place(book, { lean });
          return;
        }
        place(book);
        x += book.spineWidthPx + 1;
      });
      if (facing && slot === row.length) placeFacing();
      count++;
    } while (queue.length && !section.single);
    cubbies.at(-1).left = queue.length;
  }
  // Fill the last row with empty compartments, like a real bookcase
  while (cubbies.length % columns) open({ label: "", books: [] }, true);
  const bottom = top + Math.ceil(cubbies.length / columns) * (height + BEAM);
  return { cubbies, height: bottom + 46, columns };
}

/** Stroke the cat and it purrs for a moment. */
const purr = {
  time: 0,
  step(seconds) {
    this.time += seconds;
    const done = this.time > 2.2;
    const fade = done ? 0 : Math.sin((this.time / 2.2) * Math.PI);
    cat.scale.set(1 - 0.012 * fade * Math.sin(this.time * 26), 1 + 0.035 * fade * Math.sin(this.time * 26), 1);
    return !done;
  },
};

let current = null; // What is on the shelves now, to lay it out again when the window changes size

/** Fill the bookcase. Each book gets a button with its ShelfBook in `shelfItem`. */
export function showShelves(sections) {
  current = sections;
  for (const cubby of shelves.cubbies) hide(cubby);
  moving.clear();
  active = null;
  const top = root.getBoundingClientRect().top + scrollY;
  shelves = layOut(sections, top);
  root.style.height = `${shelves.height - top}px`;
  const parts = [];
  for (const cubby of shelves.cubbies) {
    for (const item of cubby.items) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "book-slot";
      const name = `${item.book.title}${item.book.author ? ` by ${item.book.author}` : ""}`;
      button.setAttribute("aria-label", name);
      const wide = item.faceOut ? item.d : item.w + 1;
      Object.assign(button.style, {
        left: `${item.x}px`, top: `${-item.y - item.h - top}px`, width: `${wide}px`, height: `${item.h}px`,
        transform: item.lean ? `rotate(${-item.lean}rad)` : "",
      });
      button.style.setProperty("--cover", `${item.d + 10}px`);
      if (!renderer) {
        button.style.background = item.book.spineColor;
        button.style.color = item.book.textColor;
        button.style.writingMode = "vertical-rl";
        button.textContent = item.book.title;
      }
      item.button = button;
      button.shelfItem = item;
      parts.push(button);
    }
    if (!cubby.section.label) continue;
    const { onOpen } = cubby.section;
    const ledge = document.createElement(onOpen ? "button" : cubby.first ? "h2" : "span");
    ledge.className = "shelf-label";
    ledge.textContent = cubby.section.label;
    if (!cubby.first) ledge.setAttribute("aria-hidden", "true");
    if (onOpen) { ledge.type = "button"; ledge.addEventListener("click", onOpen); }
    Object.assign(ledge.style, { left: `${cubby.x}px`, top: `${cubby.y + cubby.h - top}px`, width: `${cubby.w}px`, height: `${BEAM}px` });
    parts.push(ledge);
  }
  const home = shelves.cubbies.find((c) => c.cat);
  if (home && renderer) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "book-slot";
    button.setAttribute("aria-label", "Sleeping cat");
    Object.assign(button.style, { left: `${home.x + home.w - 126}px`, top: `${home.y + home.h - 48 - top}px`, width: "118px", height: "48px" });
    button.addEventListener("click", () => {
      if (calm.matches) return;
      purr.time = 0;
      moving.add(purr);
      redraw();
    });
    parts.push(button);
  }
  root.replaceChildren(...parts);
  if (!renderer) return;

  for (const mesh of caseMeshes) { scene.remove(mesh); mesh.geometry.dispose(); }
  const [inside, frame] = caseShapes(shelves.cubbies, innerWidthOfPage(), shelves.height);
  caseMeshes = [new Mesh(inside, roomPaint), new Mesh(frame, framePaint)];
  for (const mesh of caseMeshes) { mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; scene.add(mesh); }
  cat ??= catShape();
  scene.remove(cat);
  if (home) { cat.position.set(home.x + home.w - 126, -home.y - home.h, -4); scene.add(cat); }
  redraw();
}

/** The name on the front edge of a shelf, printed on the wood so that light and shadow fall on it. */
function labelMesh({ section, first, left, cat: tail, x, y, w, h }) {
  const texture = canvasTexture(w, BEAM, 3, (pen) => {
    pen.fillStyle = "#37322d";
    pen.textBaseline = "middle";
    pen.textAlign = "center";
    if ("letterSpacing" in pen) pen.letterSpacing = "1.6px";
    // Small capitals: first letters larger
    const text = section.label.toUpperCase();
    const wordStart = (i) => i === 0 || " &".includes(text[i - 1]);
    let size = 18;
    const fontFor = (i) => `600 ${wordStart(i) || /\d/.test(text[i]) ? size : size * 0.8}px ${LABEL_FONT}`;
    const measure = () => [...text].reduce((sum, c, i) => { pen.font = fontFor(i); return sum + pen.measureText(c).width; }, 0);
    let wide = measure();
    if (wide > w - 90) { size *= (w - 90) / wide; wide = measure(); }
    pen.textAlign = "left";
    pen.textBaseline = "alphabetic";
    let at = (w - wide) / 2;
    [...text].forEach((c, i) => { pen.font = fontFor(i); pen.fillText(c, at, BEAM / 2 + 6); at += pen.measureText(c).width; });
    const note = section.single ? (left ? `+${left}` : "") : first && !tail ? section.note ?? "" : ""; // The tail would hang over it
    pen.font = `500 13px ${LABEL_FONT}`;
    pen.globalAlpha = 0.85;
    pen.textAlign = "right";
    pen.fillText(note, w - 6, BEAM / 2 + 5);
  });
  const mesh = new Mesh(new PlaneGeometry(w, BEAM), litMaterial({ map: texture, transparent: true, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2 }));
  mesh.position.set(x + w / 2, -y - h - BEAM / 2, FRAME_Z + 0.2);
  mesh.receiveShadow = true;
  return mesh;
}

function reveal(cubby) {
  if (cubby.shown) return;
  cubby.shown = true;
  for (const item of cubby.items) item.build();
  if (cubby.section.label) scene.add((cubby.labelMesh = labelMesh(cubby)));
}
function hide(cubby) {
  if (!cubby.shown) return;
  cubby.shown = false;
  for (const item of cubby.items) item.remove();
  if (cubby.labelMesh) {
    scene.remove(cubby.labelMesh);
    cubby.labelMesh.material.map.dispose();
    cubby.labelMesh.material.dispose();
    cubby.labelMesh.geometry.dispose();
    cubby.labelMesh = null;
  }
}

// ---------------------------------------------------------------- Drawing

let queued = false;
let before = 0;
function redraw() {
  if (queued || !renderer) return;
  queued = true;
  requestAnimationFrame(draw);
}

/** Aim a light at the visible part. Moves in whole shadow pixels, so shadow edges don't shimmer while scrolling. */
function aim(light, direction, center, width, height) {
  const cam = light.shadow.camera;
  const right = new Vector3(0, 1, 0).cross(direction).normalize().negate();
  const up = right.clone().cross(direction).normalize();
  const reach = (axis) => Math.abs(axis.x) * width / 2 + Math.abs(axis.y) * height / 2 + Math.abs(axis.z) * 200;
  const [halfW, halfH] = [reach(right), reach(up)].map((n) => Math.ceil(n / 40) * 40);
  const size = light.shadow.mapSize.x;
  const snap = (axis, half) => {
    const pixel = (half * 2) / size;
    const at = center.dot(axis);
    center.addScaledVector(axis, Math.round(at / pixel) * pixel - at);
  };
  snap(right, halfW);
  snap(up, halfH);
  light.target.position.copy(center);
  light.position.copy(center).addScaledVector(direction, -1500);
  light.target.updateMatrixWorld();
  if (cam.right !== halfW || cam.top !== halfH) {
    Object.assign(cam, { left: -halfW, right: halfW, top: halfH, bottom: -halfH, near: 200, far: 3000 });
    cam.updateProjectionMatrix();
  }
}

let picture = { width: 0, height: 0, sharp: 0 };
function draw(now) {
  queued = false;
  const seconds = Math.min(0.05, (now - before) / 1000 || 0.016);
  before = now;
  for (const item of moving) if (!item.step(seconds)) moving.delete(item);

  const width = innerWidthOfPage();
  const page = Math.max(shelves.height, innerHeight);
  const from = Math.max(0, scrollY - MARGIN);
  const height = Math.min(innerHeight + MARGIN * 2, page);
  const top = Math.min(from, page - height);
  // As sharp as the screen, but never more than about 11 million pixels
  const sharp = Math.min(devicePixelRatio, 3, Math.sqrt(11e6 / (width * height)));
  if (picture.width !== width || picture.height !== height || picture.sharp !== sharp) {
    picture = { width, height, sharp };
    renderer.setPixelRatio(sharp);
    renderer.setSize(width, height);
    camera.aspect = width / height;
    camera.fov = (2 * Math.atan(height / 2 / EYE) * 180) / Math.PI;
    camera.updateProjectionMatrix();
  }
  renderer.domElement.style.transform = `translateY(${top}px)`;
  camera.position.set(width / 2, -(top + height / 2), EYE);

  for (const cubby of shelves.cubbies) {
    const away = Math.max(cubby.y - (top + height), top - (cubby.y + cubby.h));
    if (away < 350) reveal(cubby);
    else if (away > 2200) hide(cubby);
  }
  for (const [light, direction] of [[sun, SUN], [sky, SKY]]) aim(light, direction, new Vector3(width / 2, -(top + height / 2), -60), width, height);
  renderer.render(scene, camera);
  if (moving.size) redraw();
}

function start() {
  try {
    renderer = new WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  } catch {
    return; // No 3D on this device: the buttons display book titles
  }
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.domElement.className = "room";
  renderer.domElement.setAttribute("aria-hidden", "true");
  document.body.prepend(renderer.domElement);
  document.body.classList.add("has-room");
  scene = new Scene();
  camera = new PerspectiveCamera(30, 1, 400, 2600);
  const small = Math.min(screen.width, screen.height) < 700;
  sun = new DirectionalLight("#fff1dd", 2.5);
  sky = new DirectionalLight("#e4e9f4", 0.8);
  for (const [light, blur] of [[sun, 5], [sky, 26]]) {
    light.castShadow = true;
    light.shadow.mapSize.setScalar(light === sky ? 2048 : small ? 3072 : 4096);
    light.shadow.radius = blur * (light === sky ? 0.5 : small ? 0.8 : 1);
    light.shadow.bias = -0.0006;
    light.shadow.normalBias = 1.2;
    scene.add(light, light.target);
  }
  scene.add(new HemisphereLight("#e3e7f0", "#d3cabf", 1.75));
  addEventListener("scroll", redraw, { passive: true });
  // Phones may drop the picture while the page is in the background
  renderer.domElement.addEventListener("webglcontextrestored", redraw);
}

let resizing;
let lastWidth = innerWidthOfPage();
new ResizeObserver(() => {
  redraw();
  if (innerWidthOfPage() === lastWidth) return;
  lastWidth = innerWidthOfPage();
  clearTimeout(resizing);
  resizing = setTimeout(() => current && showShelves(current), 120);
}).observe(document.documentElement);
addEventListener("resize", redraw);

start();

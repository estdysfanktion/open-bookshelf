/**
 * The 3D bookcase: real shelves and books, one sun through a window, and shadows cast by the actual shapes.
 *
 * Everything is measured in page pixels: a book at 100px from the left and 900px down the page sits at (100, -900).
 * The picture covers only the visible part of the page and is redrawn when something moves, never while idle.
 * Invisible buttons lie on top of the books, so mouse, touch, keyboard and screen readers work like on any page.
 */
import { drawSpine, spineParts } from "./spine.js?v=20";
import {
  LatheGeometry,
  Vector2,
  Texture,
  PointLight,
  CylinderGeometry,
  MeshBasicMaterial,
  BufferGeometry,
  CanvasTexture,
  CatmullRomCurve3,
  Color,
  DirectionalLight,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  ShaderChunk,
  SphereGeometry,
  SRGBColorSpace,
  TubeGeometry,
  Vector3,
  WebGLRenderer,
} from "./three.module.js";

const lighting = document.getElementById("lighting");
let night = true;
try {
  night = localStorage.getItem("bookshelf-light") !== "sunrise";
} catch {
  /* Storage can be blocked inside embeds. */
}

function setLighting() {
  document.body.classList.toggle("night", night);
  lighting.textContent = night ? "Night" : "Sunrise";
  lighting.setAttribute(
    "aria-label",
    night ? "Night, switch to sunrise" : "Sunrise, switch to night",
  );
  document.querySelector('meta[name="theme-color"]').content = night ? "#000000" : "#f3e5d0";
  lightRoom();
}
function lightRoom() {
  if (!renderer) return;
  sun.intensity = night ? 0 : 2.55;
  // Keep the sun in the shader's first light slot, but its shadow is invisible at night.
  sun.shadow.autoUpdate = !night;
  sun.shadow.needsUpdate = !sun.shadow.map;
  sky.intensity = night ? 0.06 : 0.04;
  ambient.color.set(night ? "#bbceff" : "#fff1ec");
  ambient.intensity = night ? 1.38 : 1.76;
  // Only the colours change. Books keep their pictures, so nothing blinks or loads again.
  for (const cubby of shelves.cubbies) {
    for (const item of cubby.items) item.glow(); // Also books kept off screen
    if (cubby.shown) showLabel(cubby);
  }
  if (current) furnish();
}

/** Draw the other light once, out of sight, so the first switch is as quick as the rest. */
function rehearse() {
  if (!renderer || !current) return;
  for (let i = 0; i < 2; i++) {
    // There and back before the browser shows anything
    night = !night;
    lightRoom();
    draw(performance.now());
  }
}
addEventListener("load", () =>
  setTimeout(() => (window.requestIdleCallback ?? setTimeout)(rehearse), 1500),
);

let requestedNight = night;
/** @type {ViewTransition | undefined} */
let activeSweep;

/** Switch the light. The new look opens as a circle from the button, in browsers that can do that. */
lighting.addEventListener("click", () => {
  requestedNight = !requestedNight;
  const change = () => {
    // A skipped transition can still run its callback after the next tap.
    if (night === requestedNight) return;
    night = requestedNight;
    try {
      localStorage.setItem("bookshelf-light", night ? "night" : "sunrise");
    } catch {}
    setLighting();
    if (renderer) draw(performance.now()); // The browser takes its picture of the new look right after this
  };
  const button = lighting.getBoundingClientRect();
  const x = button.left + button.width / 2;
  const y = button.top + button.height / 2;
  const reach = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  sweep(change, () => [`circle(0px at ${x}px ${y}px)`, `circle(${reach}px at ${x}px ${y}px)`], 450);
});

/** Make a change and uncover the new look inside a growing shape, in browsers that can do that. */
function sweep(change, clipPath, duration) {
  const page = document.documentElement;
  if (activeSweep) {
    activeSweep.skipTransition();
    return change();
  }
  if (!document.startViewTransition || calm.matches) return change();
  page.classList.add("switching-light");
  const transition = document.startViewTransition(change);
  activeSweep = transition;
  transition.ready
    .then(() =>
      page.animate(
        { clipPath: clipPath() },
        {
          duration,
          easing: "cubic-bezier(.45, 0, .25, 1)",
          fill: "both",
          pseudoElement: "::view-transition-new(root)",
        },
      ),
    )
    .catch(() => {}); // Skipped, for example in a hidden tab: the light has still changed
  transition.finished.finally(() => {
    activeSweep = undefined;
    page.classList.remove("switching-light");
  });
}

const EYE = 1750; // Distance from the eye to the shelf front
const DEPTH = 184; // How deep the shelves are
const FRAME_Z = 13; // The case stands this far in front of the books
const BEAM = 30;
const POST = 24;
const THIN = 0.38; // Size of the books on a closed shelf
const THIN_HEIGHT = 112;
const MARGIN = 140; // Extra picture above and below the screen, so fast scrolling shows no gap
const SUN = new Vector3(0.44, -0.3, -0.85).normalize();
const SKY = new Vector3(-0.2, -0.62, -0.76).normalize();

const LABEL_FONT = '"Cormorant Garamond", Georgia, serif';

const root = document.getElementById("shelves-root");
const calm = matchMedia("(prefers-reduced-motion: reduce)");

// ---------------------------------------------------------------- Light

const shelfWidth = { value: 1 };
const SUN_GLSL = /* glsl */ `
uniform float shelfWidth;
varying vec3 vPage;
float grain(vec2 p) { return fract(sin(dot(floor(p), vec2(12.9898, 78.233))) * 43758.5453); }
float smoothNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(grain(i), grain(i + vec2(1, 0)), f.x), mix(grain(i + vec2(0, 1)), grain(i + vec2(1, 1)), f.x), f.y);
}
// Sunlight enters from the left, broken up by leaves outside.
float throughWindow(vec3 p) {
  vec2 q = p.xy - p.z * vec2(${(SUN.x / SUN.z).toFixed(4)}, ${(SUN.y / SUN.z).toFixed(4)});
  float down = -q.y + q.x * 0.34;
  float across = q.x - q.y * 0.42 + 90.0;
  float leaves = smoothNoise(vec2(across, down) / 74.0) * 0.65 + smoothNoise(vec2(across + down, down - across) / 31.0) * 0.35;
  float sunlight = 1.0 - smoothstep(0.0, shelfWidth, q.x);
  return 0.13 + 0.75 * sunlight * mix(0.32, 1.0, smoothstep(0.27, 0.68, leaves));
}
`;

/** Standard material plus: the window's light pattern, softer shadows, and darker corners where little light gets in. */
function litMaterial(options, corners = "") {
  const material = new MeshStandardMaterial({
    roughness: 0.62,
    metalness: 0,
    shadowSide: DoubleSide,
    ...options,
  });
  material.onBeforeCompile = shader => {
    shader.uniforms.shelfWidth = shelfWidth;
    shader.vertexShader =
      `varying vec3 vPage;\n${corners === "room" ? "attribute vec4 room; varying vec4 vRoom;" : ""}\n${shader.vertexShader}`.replace(
        "#include <project_vertex>",
        `#include <project_vertex>
        vPage = (modelMatrix * vec4(transformed, 1.0)).xyz;
        ${corners === "room" ? "vRoom = room;" : ""}`,
      );
    const softer = ShaderChunk.shadowmap_pars_fragment.replace(
      /shadow = \(\s*texture\( shadowMap, vec3\( shadowCoord\.xy \+ vogelDiskSample\( 0, 5[\s\S]*?\) \* 0\.2;/,
      `shadow = 0.0;
        for (int i = 0; i < 14; i++) shadow += texture(shadowMap, vec3(shadowCoord.xy + vogelDiskSample(i, 14, phi) * radius, shadowCoord.z));
        shadow /= 14.0;`,
    );
    const windowed = ShaderChunk.lights_fragment_begin.replace(
      /(directLight\.color \*= [^\n]*getShadow\( directionalShadowMap[^\n]*)/,
      `$1
        #if UNROLLED_LOOP_INDEX == 0
          directLight.color *= throughWindow(vPage);
        #endif`,
    );
    const occlusion =
      {
        // Distances to the left wall, right wall, ceiling and front
        room: `float open = (1.0 - 0.3 * exp(-vRoom.x / 40.0)) * (1.0 - 0.3 * exp(-vRoom.y / 40.0)) * (1.0 - 0.36 * exp(-vRoom.z / 48.0))
        * mix(1.0, 0.86, clamp(vRoom.w / ${DEPTH}.0, 0.0, 1.0));
        reflectedLight.directDiffuse *= smoothstep(0.5, 5.0, min(vRoom.x, vRoom.z)); // No light through the seams`,
        book: "float open = mix(0.3, 1.0, smoothstep(-150.0, -3.0, vPage.z));",
      }[corners] ?? "float open = 1.0;";
    shader.fragmentShader =
      `${SUN_GLSL}\n${corners === "room" ? "varying vec4 vRoom;" : ""}\n${shader.fragmentShader}`
        // Pictures shown smaller than they are get slightly blurry by default; this keeps lettering crisp
        .replace(
          "#include <map_fragment>",
          ShaderChunk.map_fragment.replace(
            "texture2D( map, vMapUv )",
            "texture2D( map, vMapUv, -0.6 )",
          ),
        )
        .replace("#include <shadowmap_pars_fragment>", softer)
        .replace("#include <lights_fragment_begin>", windowed)
        .replace(
          "#include <aomap_fragment>",
          `${occlusion}
        reflectedLight.indirectDiffuse *= open; reflectedLight.directDiffuse *= mix(1.0, open, 0.35);`,
        )
        // A trace of grain: paint is never perfectly even, and it stops visible bands in the soft shadows
        .replace(
          "#include <dithering_fragment>",
          "gl_FragColor.rgb += (grain(gl_FragCoord.xy) - 0.5) * 0.012;",
        );
  };
  material.customProgramCacheKey = () => corners;
  return material;
}

// ---------------------------------------------------------------- Shapes

/** Collects flat four-sided faces into one shape. */
class Faces {
  position = [];
  normal = [];
  color = [];
  room = [];
  uv = [];
  index = [];
  /** Corners go around the face, counter-clockwise as seen from the front. */
  add(
    corners,
    color,
    room,
    uv = [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ],
  ) {
    const start = this.position.length / 3;
    const [a, b, , d] = corners.map(c => new Vector3(...c));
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
    for (const [name, size] of [
      ["position", 3],
      ["normal", 3],
      ["color", 3],
      ["uv", 2],
      ["room", 4],
    ]) {
      if (this[name].length) shape.setAttribute(name, new Float32BufferAttribute(this[name], size));
    }
    return shape.setIndex(this.index);
  }
}

const PAPER = new Color("#e9dfc9");

/** A hardback: rounded spine, two boards, and the pages set a little lower. Parts: 0 spine, 1 front cover, 2 the rest. */
function bookShape(w, h, d, cloth, thin) {
  const f = new Faces();
  const bulge = Math.min(5, w * 0.13);
  const board = Math.min(2.4, w * 0.09);
  const edge = cloth.clone().multiplyScalar(0.8);
  const steps = 12;
  const arc = t => -bulge * Math.abs(2 * t - 1) ** 2.6;
  for (let i = 0; i < steps; i++) {
    const [a, b] = [i / steps, (i + 1) / steps];
    f.add(
      [
        [a * w, 0, arc(a)],
        [b * w, 0, arc(b)],
        [b * w, h, arc(b)],
        [a * w, h, arc(a)],
      ],
      new Color("#fff"),
      null,
      [
        [a, 0],
        [b, 0],
        [b, 1],
        [a, 1],
      ],
    );
    // Round shading instead of twelve flat strips
    for (const [j, t] of [
      [0, a],
      [1, b],
      [2, b],
      [3, a],
    ]) {
      const slope = ((Math.sign(2 * t - 1) * Math.abs(2 * t - 1) ** 1.6 * bulge * 5.2) / w) * 1.25;
      const n = new Vector3(slope, 0, 1).normalize();
      f.normal.splice((i * 4 + j) * 3, 3, n.x, n.y, n.z);
    }
  }
  const spineEnd = f.index.length;
  // The front cover bends in along the hinge
  const hinge = [
    [0, 0.82],
    [0.03, 1],
    [0.052, 0.62],
    [0.078, 1.04],
    [0.1, 1],
    [1, 1],
  ];
  const back = u => -bulge - u * (d - bulge);
  for (let i = 0; i < hinge.length - 1; i++) {
    const [[a, shadeA], [b, shadeB]] = [hinge[i], hinge[i + 1]];
    const at = f.color.length;
    f.add(
      [
        [w, 0, back(a)],
        [w, 0, back(b)],
        [w, h, back(b)],
        [w, h, back(a)],
      ],
      new Color("#fff"),
      null,
      [
        [a, 0],
        [b, 0],
        [b, 1],
        [a, 1],
      ],
    );
    [shadeA, shadeB, shadeB, shadeA].forEach((shade, j) =>
      f.color.splice(at + j * 3, 3, shade, shade, shade),
    );
  }
  const coverEnd = f.index.length;
  // The rear jacket wraps round the spine. The two boards overhang the page block.
  f.add(
    [
      [0, 0, -d],
      [0, 0, -bulge],
      [0, h, -bulge],
      [0, h, -d],
    ],
    new Color("#fff"),
  );
  const jacketEnd = f.index.length;
  for (const [l, r] of [
    [0, board],
    [w - board, w],
  ]) {
    f.add(
      [
        [r, 0, -d],
        [l, 0, -d],
        [l, h, -d],
        [r, h, -d],
      ],
      edge,
    );
  }
  for (const x of [board, w - board]) {
    const a = x === board ? -d + 3 : -d,
      b = x === board ? -d : -d + 3;
    f.add(
      [
        [x, 0, a],
        [x, 0, b],
        [x, h, b],
        [x, h, a],
      ],
      edge,
    );
  }
  // Close the recess at the head and foot of the page block.
  f.add(
    [
      [board, h, -d],
      [board, h, -d + 3],
      [w - board, h, -d + 3],
      [w - board, h, -d],
    ],
    edge,
  );
  f.add(
    [
      [board, h, -d + 3],
      [w - board, h, -d + 3],
      [w - board, h - 3.5, -d + 3],
      [board, h - 3.5, -d + 3],
    ],
    edge,
  );
  f.add(
    [
      [board, 0, -d + 3],
      [w - board, 0, -d + 3],
      [w - board, 2, -d + 3],
      [board, 2, -d + 3],
    ],
    edge,
  );
  const pagesEnd = f.index.length;
  f.add(
    [
      [w - board, 2, -d + 3],
      [board, 2, -d + 3],
      [board, h - 3.5, -d + 3],
      [w - board, h - 3.5, -d + 3],
    ],
    PAPER,
  );
  const foreEnd = f.index.length;
  const [front, low] = [-bulge - 2.5, h - 3.5];
  f.add(
    [
      [0, h, -bulge],
      [board, h, -bulge],
      [board, h, -d],
      [0, h, -d],
    ],
    edge,
  );
  f.add(
    [
      [w - board, h, -bulge],
      [w, h, -bulge],
      [w, h, -d],
      [w - board, h, -d],
    ],
    edge,
  );
  f.add(
    [
      [board, h, -bulge],
      [w - board, h, -bulge],
      [w - board, h, front],
      [board, h, front],
    ],
    edge,
  );
  for (let i = 0; i < steps; i++) {
    const [a, b] = [i / steps, (i + 1) / steps];
    f.add(
      [
        [a * w, h, arc(a)],
        [b * w, h, arc(b)],
        [b * w, h, -bulge],
        [a * w, h, -bulge],
      ],
      edge,
    );
  }
  f.add(
    [
      [board, low, front],
      [w - board, low, front],
      [w - board, low, -d + 3],
      [board, low, -d + 3],
    ],
    PAPER,
  );
  f.add(
    [
      [board, low, front],
      [board, low, -d],
      [board, h, -d],
      [board, h, front],
    ],
    edge,
  );
  f.add(
    [
      [w - board, low, -d],
      [w - board, low, front],
      [w - board, h, front],
      [w - board, h, -d],
    ],
    edge,
  );
  const shape = f.build();
  shape.addGroup(0, spineEnd, 0);
  if (thin) {
    // Hundreds of these are drawn at once, so keep the number of parts low
    shape.addGroup(spineEnd, jacketEnd - spineEnd, 1);
    shape.addGroup(jacketEnd, f.index.length - jacketEnd, 2);
    return shape;
  }
  shape.addGroup(spineEnd, coverEnd - spineEnd, 1);
  shape.addGroup(coverEnd, jacketEnd - coverEnd, 3);
  shape.addGroup(jacketEnd, pagesEnd - jacketEnd, 2);
  shape.addGroup(pagesEnd, foreEnd - pagesEnd, 4);
  shape.addGroup(foreEnd, f.index.length - foreEnd, 2);
  return shape;
}

/** The bookcase around the given compartments: recessed boxes and one front with openings. */
function caseShapes(cubbies, width, height) {
  const [inside, frame] = [new Faces(), new Faces()];
  const paint = new Color(night ? "#305452" : "#8ca9a2");
  const z = FRAME_Z;
  const lip = 2; // Slanted edge around each opening, which catches the light
  for (const { x, y, w, h, wall } of cubbies) {
    const [l, r, t, b, k] = [x, x + w, -y, -y - h, -DEPTH];
    const color = new Color(night ? "#65596a" : (wall ?? "#d4c0af"));
    const side = color.clone().lerp(paint, 0.25);
    const room = (px, py, pz) => [px - l, r - px, t - py, z - pz];
    const add = (corners, c) =>
      inside.add(
        corners,
        c,
        corners.map(p => room(...p)),
      );
    add(
      [
        [l, b, k],
        [r, b, k],
        [r, t, k],
        [l, t, k],
      ],
      color,
    );
    add(
      [
        [l, b, z],
        [l, b, k],
        [l, t, k],
        [l, t, z],
      ],
      side,
    );
    add(
      [
        [r, b, k],
        [r, b, z],
        [r, t, z],
        [r, t, k],
      ],
      side,
    );
    add(
      [
        [l, t, k],
        [r, t, k],
        [r, t, z],
        [l, t, z],
      ],
      side,
    );
    add(
      [
        [l, b, z],
        [r, b, z],
        [r, b, k],
        [l, b, k],
      ],
      paint,
    );
    const [ol, or, ot, ob, i] = [l - lip, r + lip, t + lip, b - lip, z - lip];
    frame.add(
      [
        [ol, ob, z],
        [l, b, i],
        [l, t, i],
        [ol, ot, z],
      ],
      paint,
    );
    frame.add(
      [
        [r, b, i],
        [or, ob, z],
        [or, ot, z],
        [r, t, i],
      ],
      paint,
    );
    frame.add(
      [
        [l, t, i],
        [r, t, i],
        [or, ot, z],
        [ol, ot, z],
      ],
      paint,
    );
    frame.add(
      [
        [ol, ob, z],
        [or, ob, z],
        [r, b, i],
        [l, b, i],
      ],
      paint,
    );
  }
  // Front boards: full-width beams between the rows, posts between the openings of a row
  const rows = Map.groupBy(cubbies, c => c.y);
  const board = (l, r, t, b) =>
    frame.add(
      [
        [l, b, z],
        [r, b, z],
        [r, t, z],
        [l, t, z],
      ],
      paint,
    );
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

/** A sleeping cat and a paper lamp. Each lighting mode has its own reusable group. */
function catShape() {
  const cat = new Group();
  const fur = litMaterial({ vertexColors: true, roughness: 0.85 });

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
  };
  const blend = (a, b, t) => a.clone().lerp(b, Math.min(1, Math.max(0, t)));
  const ball = () => new SphereGeometry(1, 112, 80);
  const white = new Color("#fff9ec"),
    black = new Color("#201f25"),
    pink = new Color("#dd8e89");
  const oval = (x, y, z, w, h, d, c, tilt = 0) =>
    part(
      new SphereGeometry(1, 48, 32),
      () => c,
      m => {
        m.position.set(x, y, z);
        m.scale.set(w, h, d);
        m.rotation.z = tilt;
      },
    );
  const line = (points, r, c) =>
    part(
      new TubeGeometry(new CatmullRomCurve3(points.map(p => new Vector3(...p))), 36, r, 10),
      () => c,
      () => {},
    );
  // Cross sections follow the spine from the shoulders to the curled haunch.
  function sculpt(shape, fn) {
    const p = shape.attributes.position;
    for (let i = 0; i < p.count; i++) p.setXYZ(i, ...fn(p.getX(i), p.getY(i), p.getZ(i)));
    shape.computeVertexNormals();
    return shape;
  }
  const sq = x => x * x;
  const back = sculpt(new SphereGeometry(1, 156, 104), (x, y, z) => {
    const hip = Math.exp(-sq((x - 0.48) * 2.65)),
      shoulder = Math.exp(-sq((x + 0.48) * 3.2));
    return [
      65 + 55 * x,
      Math.max(0.35, 20 + 1.3 * x + 24 * y + Math.max(0, y) * (12 * hip + 4 * shoulder)),
      -32 + 10 * x * x + (30 + 6 * hip) * z,
    ];
  });
  part(
    back,
    (x, y, z) => {
      const edge =
        1.1 * Math.sin(x * 0.48 + y * 0.27) +
        0.6 * Math.cos(y * 0.9) +
        0.44 * Math.sin(z * 1.78 + x * 1.3);
      const patch = Math.max(
        1 - sq((x - 66 + 0.32 * (y - 34)) / 14) - sq((y - 39) / 14),
        1 - sq((x - 105) / 20) - sq((y - 20 + 0.22 * (x - 105)) / 20),
        1 - sq((x - 40) / 9) - sq((y - 48) / 9),
      );
      return blend(white, black, (patch + 0.06 * edge) * 12);
    },
    () => {},
  );
  oval(86, 10, -10, 21, 10, 10, white, 0.13);

  oval(28, 6, -1, 18, 6, 9, white, 0.02);
  const head = new Group(),
    start = cat.children.length;
  const skull = sculpt(ball(), (x, y, z) => [x * (21.3 - 2.7 * y), y * 17.6, z * (18 - y * 1.6)]);
  part(
    skull,
    (x, y) => blend(white, black, Math.max(y - 14 + x * 0.75, y - 16 - x * 0.52) * 1.3),
    () => {},
  );
  for (const side of [-1, 1]) {
    for (const inner of [false, true]) {
      const ear = sculpt(new SphereGeometry(1, 48, 36), (x, y, z) => {
        const h = (y + 1) * 0.5;
        return [
          side * (13 + 8 * h) + x * (1.16 - h * 0.84) * (inner ? 7 : 11),
          6 + h * (inner ? 15 : 19),
          1 + z * (inner ? 2 : 6) * (1 - h * 0.64) + (inner ? 3.7 : 0) - h * 2,
        ];
      });
      part(
        ear,
        () => (inner ? pink : black),
        () => {},
      );
    }
    const ex = side * 8.15;
    line(
      [
        [-4.3, 0.5],
        [-2, -0.68],
        [0, -0.96],
        [2, -0.56],
        [4.3, 0.52],
      ].map(([x, y]) => [ex + x, y - 0.8, 18.42 * Math.sqrt(1 - ((ex + x) / 21.6) ** 2)]),
      0.63,
      black,
    );
    oval(side * 3.4, -6, 16.9, 5.1, 3.8, 3.4, white);
    for (let i = 0; i < 3; i++)
      line(
        [
          [side * 6, -6.5 - i * 0.8, 19.5],
          [side * 14, -6 - i * 2.15, 20],
          [side * (23 + i), -5 - i * 3.6, 18],
        ],
        0.14,
        new Color("#967e70"),
      );
    line(
      [
        [0, -5, 20.6],
        [side * 0.4, -6.3, 20.7],
        [side * 2.5, -7.2, 20.6],
        [side * 3.6, -7.1, 20.3],
      ],
      0.3,
      black,
    );
  }
  oval(0, -4.7, 20, 1.9, 1.16, 0.94, pink);
  for (const child of cat.children.slice(start)) head.add(child);
  head.position.set(25, 21, -3);
  head.rotation.z = -0.23;
  head.rotation.y = 0.34;
  head.rotation.x = 0.14;
  cat.add(head);
  // One paw reaches over the ledge, the other stays tucked under the chin.
  const pawPath = new CatmullRomCurve3(
    [
      [65, 15, -26],
      [63, 12, -10],
      [58, 9, 1],
      [49, 8, 9],
      [41, 6.7, 17],
      [36, 2, 23],
      [34, -3, 25],
    ].map(p => new Vector3(...p)),
  );
  function limb(path, radius, paint) {
    const geometry = new TubeGeometry(path, 100, 1, 32),
      p = geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const u = geometry.attributes.uv.getX(i),
        center = path.getPointAt(u);
      const v = new Vector3()
        .fromBufferAttribute(p, i)
        .sub(center)
        .multiplyScalar(radius(u))
        .add(center);
      p.setXYZ(i, v.x, v.y, v.z);
    }
    geometry.computeVertexNormals();
    part(geometry, paint, () => {});
  }
  limb(
    pawPath,
    u => 5.3 + 3.2 * (1 - ease((u - 0.24) * 2)),
    () => white,
  );
  oval(33, -5, 25, 6.1, 6.2, 5.5, white, -0.25);
  for (let i = -1; i <= 1; i++)
    oval(32 + i * 3.25, -8.4 - i * 0.64, 26, 2.52, 2.98, 3.8, white, -0.25);
  const tail = new CatmullRomCurve3(
    [
      [96, 20, -28],
      [105, 16, -16],
      [111, 12, -4],
      [114, 9, 11],
      [113, 5, 20],
      [111, -5, 25],
      [109, -20, 26],
      [103, -35, 26],
      [92, -42, 27],
      [80, -41, 28],
      [72, -36, 28],
    ].map(p => new Vector3(...p)),
  );
  limb(
    tail,
    u => 9.3 - u * 4.7,
    (x, y, z, u) => blend(black, white, (u - 0.78) * 38),
  );
  oval(72, -36, 28, 4.6, 4.6, 4.6, white);
  const lantern = new Group();
  lantern.position.set(-31, 0, -38);
  cat.add(lantern);
  const wire = new MeshStandardMaterial({ color: "#24211e", roughness: 0.72 });
  const addLamp = (shape, mat) => {
    const mesh = new Mesh(shape, mat);
    lantern.add(mesh);
    return mesh;
  };
  const frame = (points, r = 0.65) =>
    addLamp(
      new TubeGeometry(new CatmullRomCurve3(points.map(p => new Vector3(...p))), 32, r, 8),
      wire,
    );
  const radius = 35,
    tall = 85,
    stand = 28,
    skew = 5,
    peak = 0.31;
  for (let i = 0; i < 3; i++) {
    const a = (2 * Math.PI * i) / 3 + 0.26,
      x = Math.sin(a),
      z = Math.cos(a);
    frame(
      [
        [radius * 0.79 * x, 0.4, radius * 0.79 * z],
        [radius * 0.67 * x, stand * 0.5, radius * 0.67 * z],
        [radius * 0.48 * x, stand + 5, radius * 0.48 * z],
      ],
      0.72,
    );
    addLamp(new SphereGeometry(1.18, 10, 8), wire).position.set(
      radius * 0.79 * x,
      1,
      radius * 0.79 * z,
    );
  }
  const profile = [
    [0, 0.38],
    [0.025, 0.61],
    [0.085, 0.84],
    [0.18, 0.96],
    [peak, 1],
    [0.48, 0.96],
    [0.67, 0.84],
    [0.81, 0.68],
    [0.91, 0.48],
    [0.97, 0.28],
    [1, 0.13],
  ];
  const spline = new CatmullRomCurve3(
    profile.map(([y, r]) => new Vector3(r * radius, y * tall, 0)),
  );
  const points = spline.getPoints(180).map(p => new Vector2(p.x, p.y + stand));
  const body = new LatheGeometry(points, 100);
  const pos = body.attributes.position,
    colors = [];
  const paper = new Color(),
    warm = new Color(night ? "#ffb96a" : "#d5bb93"),
    center = new Color(night ? "#fff5ce" : "#fff6df");
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      z = pos.getZ(i),
      t = (pos.getY(i) - stand) / tall,
      angle = Math.atan2(x, z);
    const seam = (0.5 + 0.5 * Math.cos(angle * 8 + 0.4)) ** 10;
    const bend = 1 - 0.018 * seam + 0.006 * Math.cos(t * 18 + angle * 3);
    pos.setXYZ(i, x * bend + skew * t * t, pos.getY(i), z * bend);
    paper
      .copy(warm)
      .lerp(center, Math.exp(-((t - 0.42) ** 2) * 7) * (0.75 + 0.23 * Math.cos(angle)));
    paper.multiplyScalar(1 - 0.12 * seam);
    colors.push(paper.r, paper.g, paper.b);
  }
  body.setAttribute("color", new Float32BufferAttribute(colors, 3));
  body.computeVertexNormals();
  const rice = canvasTexture(300, 180, 4, p => {
    p.fillStyle = "#fffcf6";
    p.fillRect(0, 0, 300, 180);
    let seed = 67;
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 15000; i++) {
      p.fillStyle = "rgba(78,47,19,.085)";
      p.fillRect(rand() * 300, rand() * 180, 0.6 + rand() * 1.7, 0.3);
    }
    for (let y = 1; y < 180; y += 4.2) {
      p.fillStyle = night ? "#d9b685" : "#c6af8a";
      p.fillRect(0, y, 300, 0.85);
    }
  });
  const mat = night
    ? new MeshBasicMaterial({ map: rice, vertexColors: true, side: DoubleSide })
    : new MeshStandardMaterial({
        map: rice,
        vertexColors: true,
        roughness: 0.98,
        side: DoubleSide,
      });
  addLamp(body, mat);
  const apex = tall + stand;
  frame(
    [
      [skew - 4, apex, 0],
      [skew - 3.5, apex + 8, 0],
      [skew, apex + 10, 0],
      [skew + 3.5, apex + 8, 0],
      [skew + 4, apex, 0],
    ],
    0.54,
  );
  addLamp(new CylinderGeometry(4.7, 4.7, 1, 24), wire).position.set(skew, apex, 0);
  if (night) {
    const glow = new PointLight("#ffad50", 14000, 470, 1.87);
    glow.position.set(-40, 95, 45);
    cat.add(glow);
    const soft = new PointLight("#ffaf62", 6200, 129, 1.83);
    soft.position.set(1, 54, 49);
    cat.add(soft);
    const pool = new PointLight("#ffa64c", 1750, 88, 1.9);
    pool.position.set(-31, 32, -32);
    cat.add(pool);
    const bounce = new PointLight("#ff9944", 23000, 430, 1.9);
    bounce.position.set(-25, 78, -82);
    cat.add(bounce);
  }

  const contact = canvasTexture(96, 48, 2, p => {
    p.scale(2, 1);
    const g = p.createRadialGradient(24, 24, 0, 24, 24, 24);
    g.addColorStop(0, "rgba(26,12,10,.64)");
    g.addColorStop(1, "rgba(26,12,10,0)");
    p.fillStyle = g;
    p.fillRect(0, 0, 48, 48);
  });
  for (const [x, z, r, d] of [
    [63, -24, 145, 85],
    [-31, -36, 84, 59],
    [35, 0, 68, 31],
  ]) {
    const patch = new Mesh(
      new PlaneGeometry(r, d),
      new MeshBasicMaterial({ map: contact, transparent: true, depthWrite: false }),
    );
    patch.rotation.x = -Math.PI / 2;
    patch.position.set(x, 0.35, z);
    cat.add(patch);
  }
  cat.userData.head = head;
  return cat;
}

// ---------------------------------------------------------------- Pictures

const lampGroups = new Map();
let renderer,
  scene,
  camera,
  sun,
  sky,
  ambient,
  caseMeshes = [],
  cat = null;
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
  return canvasTexture(width, height, 3, pen => {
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
        if (lines.length && !word.startsWith("·") && `${lines.at(-1)} ${word}`.length < 15)
          lines[lines.length - 1] += ` ${word}`;
        else lines.push(word.replace("·", ""));
      }
    }
    pen.font = `600 100px ${LABEL_FONT}`;
    const widest = Math.max(...lines.map(line => pen.measureText(line).width));
    const size = Math.min(
      (100 * long * 0.86) / widest,
      wide * (sideways ? 0.5 : 0.8 / lines.length),
      24,
    );
    pen.font = `600 ${size}px ${LABEL_FONT}`;
    lines.forEach((line, i) => pen.fillText(line, 0, (i - (lines.length - 1) / 2) * size * 1.15));
  });
}

/** Pictures on their way. Covers nobody can see yet wait until there are none, so the spines come first. */
const loading = new Set();
const hiddenCovers = new Set(); // Books
let stalled;
/** Once nothing is loading, ask for the next few hidden covers. */
function nextCovers() {
  clearTimeout(stalled);
  if (!loading.size)
    for (const book of hiddenCovers) {
      book.loadCover(false);
      if (loading.size === 12) break; // A newly reached shelf waits for no more than these
    }
  if (!hiddenCovers.size) return;
  // Pictures that never arrive must not hold up the covers
  stalled = setTimeout(() => {
    loading.clear();
    nextCovers();
  }, 10000);
}

/**
 * Put a picture on a material once it has loaded. A cover is cropped to the shape of the book.
 * A failed picture shows lettering, and is tried again after about 1, 2, 4, 8, 16 and 32 s and when the device is back online.
 */
function loadPicture(material, src, shape, missing, ready, size, urgent = false) {
  const image = new Image();
  let tries = 0;
  let timer;
  const settled = () => {
    // Only the first try counts, and only after every book on the shelf is added or removed
    if (loading.delete(material)) queueMicrotask(nextCovers);
  };
  const retry = () => {
    clearTimeout(timer);
    removeEventListener("online", backOnline);
    if (!material.gone) image.src = `${src}#${tries}`; // A new # forces a new try, but keeps the same browser cache entry
  };
  const backOnline = () => {
    tries = 0;
    retry();
  };
  image.onload = () => {
    settled();
    if (material.gone) return;
    // A closed shelf shows hundreds of small books. Full pictures would fill a phone's memory.
    const texture = size
      ? canvasTexture(size.w, size.h, 3, pen => {
          pen.imageSmoothingQuality = "high";
          pen.drawImage(image, 0, 0, size.w, size.h);
        })
      : new Texture(image);
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = 8;
    if (shape) {
      const wide = image.width / image.height / shape;
      if (wide > 1) {
        texture.repeat.x = 1 / wide;
        texture.offset.x = (1 - 1 / wide) / 2;
      } else {
        texture.repeat.y = wide;
        texture.offset.y = (1 - wide) / 2;
      }
    }
    show(texture);
  };
  image.onerror = () => {
    settled();
    if (material.gone) return;
    if (!material.map) show(missing());
    addEventListener("online", backOnline);
    // The random part spreads the retries out
    if (tries < 6) timer = setTimeout(retry, 1000 * 2 ** tries++ * (1 + Math.random() / 4));
  };
  const show = texture => {
    material.map?.dispose(); // The lettering shown until now
    texture.needsUpdate = true;
    material.map = texture;
    material.color.set("#fff");
    ready();
    material.needsUpdate = true;
    redraw();
  };
  material.cancelLoad = () => {
    clearTimeout(timer);
    removeEventListener("online", backOnline);
    image.onload = image.onerror = null;
    settled();
  };
  loading.add(material);
  if (urgent) image.fetchPriority = "high";
  image.src = src;
}

// ---------------------------------------------------------------- Books

const ease = t => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};

/** One book on a shelf: its place, its button, and its 3D shape while it is near the screen. */
const leafTexture = canvasTexture(80, 240, 3, pen => {
  pen.fillStyle = "#fffaee";
  pen.fillRect(0, 0, 80, 240);
  for (let i = 0; i < 212; i++) {
    pen.fillStyle = "rgba(87,58,27," + (0.045 + 0.18 * Math.sin(i * 53) ** 2) + ")";
    pen.fillRect((i * 80) / 212, 0, 0.2, 240);
  }
});
const leaves = litMaterial({ map: leafTexture, vertexColors: true, roughness: 0.92 }, "book");
class ShelfBook {
  pull = 0;
  goal = 0;
  nudge = 0;
  nudgeGoal = 0;
  shift = 0;
  before;
  after;
  thin = false; // On a closed shelf
  faceOut = false;
  constructor(book, place) {
    this.book = book;
    Object.assign(this, place); // x, y (bottom), w, h, d, z, lean, faceOut
  }
  build() {
    if (this.mesh) {
      if (this.faceOut) this.loadCover(); // It can have moved here with its spine out
      return;
    }
    const { book, w, h, d } = this;
    const plain = new Color(book.spineColor);
    this.spine = litMaterial({ roughness: 0.78, color: plain }, "book");
    this.cover = litMaterial({ roughness: 0.42, color: plain, vertexColors: true }, "book");
    this.jacket = litMaterial({ roughness: 0.6, color: plain }, "book");
    this.mesh = new Mesh(bookShape(w, h, d, plain, this.thin), [
      this.spine,
      this.cover,
      cloth,
      this.jacket,
      leaves,
    ]);
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    scene.add(this.mesh);
    this.pose();

    const spineTitle = () => lettering(book, w, h, true);
    const spineLoaded = () => {
      if (book.spineTrim) {
        const [left, right] = book.spineTrim;
        this.spine.map.offset.x = left;
        this.spine.map.repeat.x = 1 - left - right;
      }
      this.spine.emissiveMap = this.spine.map;
      this.glow();
      this.wrapJacket();
    };
    if (book.spineImage)
      loadPicture(this.spine, book.spineImage, 0, spineTitle, spineLoaded, this.thin && { w, h });
    else if (book.spine) {
      const material = this.spine;
      // Small books get the normal design, scaled down
      const scale = this.thin ? THIN : 1;
      spineParts(book).then(cover => {
        if (material.gone) return;
        material.map = canvasTexture(w / scale, h / scale, this.thin ? 1.2 : 4, pen =>
          drawSpine(pen, book, cover, w / scale, h / scale),
        );
        material.color.set("#fff");
        material.needsUpdate = true;
        spineLoaded();
        redraw();
      });
    } else {
      this.spine.map = spineTitle();
      this.spine.color.set("#fff");
      spineLoaded();
    }
    if (this.thin) return;
    if (this.faceOut || !book.coverImage) this.loadCover();
    else {
      // A neighbouring book can be shorter, tilted, or set farther back, so its edge can show.
      hiddenCovers.add(this);
      queueMicrotask(nextCovers);
    }
  }
  wrapJacket() {
    const photo = this.cover.map?.image,
      spine = this.spine.map?.image;
    if (!this.mesh || !photo?.width || !spine?.width) return;
    this.jacket.map?.dispose();
    const wrap = canvasTexture(this.d, this.h, 1, ctx => {
      const w = this.d,
        h = this.h;
      // Use the binding's edge for the colours of the wrap. Sample only the trim of the jacket.
      ctx.drawImage(spine, spine.width * 0.045, 0, spine.width * 0.04, spine.height, 0, 0, w, h);
      ctx.save();
      ctx.filter = "blur(8px)";
      ctx.drawImage(
        spine,
        spine.width * 0.046,
        0,
        spine.width * 0.073,
        spine.height,
        -5,
        -1,
        w + 10,
        h + 2,
      );
      ctx.restore();
      ctx.globalAlpha = 0.27;
      ctx.drawImage(photo, 0, 0, photo.width * 0.026, photo.height, 0, 0, w, h);
      ctx.globalAlpha = 1;
      const shade = ctx.createLinearGradient(0, 0, w, 0);
      for (const [t, o] of [
        [0, 0.22],
        [0.79, 0.11],
        [0.935, 0.02],
        [0.951, 0.23],
        [0.965, 0],
        [1, 0.035],
      ])
        shade.addColorStop(t, "rgba(22,12,6," + o + ")");
      ctx.fillStyle = shade;
      ctx.fillRect(0, 0, w, h);
    });
    this.jacket.map = wrap;
    this.jacket.color.set("#fff");
    this.jacket.needsUpdate = true;
    this.jacket.emissiveMap = wrap;
    this.glow();
  }
  /** How much each picture shines by itself, so it stays readable in this light. */
  glow() {
    if (!this.mesh) return;
    if (this.thin) this.mesh.castShadow = !night; // Too faint to see at night, and slow to draw
    if (this.spine.emissiveMap) this.spine.emissive.setScalar(night ? 0.19 : 0.025);
    if (this.jacket.emissiveMap) this.jacket.emissive.setScalar(night ? 0.13 : 0.028);
    if (this.cover.emissiveMap)
      this.cover.emissive.setScalar(this.faceOut ? (night ? 0.22 : 0.05) : night ? 0.17 : 0.04);
  }
  /** An urgent cover can be seen now, so it passes the spines already in line. */
  loadCover(urgent = true) {
    if (this.coverAsked || !this.mesh) return;
    this.coverAsked = true;
    hiddenCovers.delete(this);
    const fallback = () => lettering(this.book, this.d, this.h, false);
    const ready = () => {
      this.cover.emissiveMap = this.cover.map;
      this.glow();
      this.wrapJacket();
    };
    if (this.book.coverImage)
      loadPicture(this.cover, this.book.coverImage, this.d / this.h, fallback, ready, null, urgent);
    else {
      this.cover.map = fallback();
      this.cover.color.set("#fff");
      ready();
    }
  }
  remove() {
    if (!this.mesh) return;
    scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    for (const material of [this.spine, this.cover, this.jacket]) {
      material.gone = true;
      material.cancelLoad?.();
      material.map?.dispose();
      material.dispose();
    }
    this.mesh = null;
    this.coverAsked = false;
    hiddenCovers.delete(this);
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
    position.set(
      this.x + this.shift * turn + this.nudge,
      this.y + 7 * turn,
      this.z + 150 * out - 62 * turn,
    );
    rotation.set(0.03 * turn, this.yaw * (1 - out) - 1.38 * turn, this.lean * (1 - out));
  }
  /** Move a step towards where it should be. Returns whether it is still moving. */
  step(seconds) {
    const near = (value, goal, speed) =>
      calm.matches || Math.abs(goal - value) < 0.002
        ? goal
        : value + (goal - value) * (1 - Math.exp(-seconds * speed));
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
    for (const [other, push] of [
      [entry.before, -3],
      [entry.after, 4],
    ]) {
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
    const right =
      innerWidthOfPage() / 2 + (item.x + item.w * 0.2 + item.d - innerWidthOfPage() / 2) * zoom;
    item.shift = Math.min(3, innerWidthOfPage() - 14 - right);
    if (renderer && !item.faceOut)
      item.button.style.setProperty("--shift", `${Math.min(0, item.shift)}px`);
    item.button.classList.add("is-open");
  }
  set(item, 1);
  redraw();
}
export const pulledOut = () => active;

// ---------------------------------------------------------------- Layout

const innerWidthOfPage = () => document.documentElement.clientWidth;
/** Always the same "random" number for the same book, so nothing jumps around between visits. */
const chance = text => [...text].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 9973, 7) / 9973;

/**
 * Divide the sections over the compartments.
 * A section has: label, books, and optionally note (small text on the right), wall color and onPress (for its name).
 * A thin section is a closed shelf: one low compartment with small books, pressed as a whole. It needs an id.
 */
function depthOf(book) {
  return Math.min(DEPTH - 2, book.depth ?? Math.round(book.spineHeightPx * 0.67));
}

function layOut(sections, top, built) {
  const width = innerWidthOfPage();
  const thinColumns = width < 700 ? 1 : width < 1750 ? 2 : 3;
  // An opened shelf takes over the row it was in, so it stays where it was pressed.
  const opened = sections.some(s => s.thin) ? sections.findIndex(s => !s.thin) : -1;
  if (opened > 0) {
    sections = [...sections];
    sections.splice(opened - (opened % thinColumns), 0, ...sections.splice(opened, 1));
  }
  const cubbies = [];
  const place = { y: top, catPlaced: false };
  // Thin and normal shelves never share a row
  for (let i = 0; i < sections.length; ) {
    const { thin } = sections[i];
    let end = i + 1;
    while (end < sections.length && sections[end].thin === thin) end++;
    const columns = thin ? thinColumns : width < 700 ? 1 : width < 1080 ? 2 : width < 1750 ? 3 : 4;
    layOutRows(sections.slice(i, end), {
      cubbies,
      place,
      width,
      columns,
      thin,
      opened: opened >= 0,
      built,
    });
    i = end;
  }
  return { cubbies, height: place.y + 46 };
}

/** The small copy of each book. Showing the same copy again lets showShelves keep its shape and picture. */
const smallBooks = new WeakMap();

function layOutRows(sections, { cubbies, place: at, width, columns, thin, opened, built }) {
  const top = at.y;
  const from = cubbies.length;
  const inner = (width - POST * (columns + 1)) / columns;
  // Scale the entire six-compartment example together at narrower desktop widths.
  const arranged = columns === 3 && sections[0]?.arranged;
  const scale = thin ? THIN : arranged ? Math.min(1, (inner - 38) / 436) : 1;
  const height = thin ? THIN_HEIGHT : Math.round(320 * scale);
  const open = (section, first) => {
    const i = cubbies.length - from;
    const cubby = {
      section,
      first,
      x: POST + (i % columns) * (inner + POST),
      y: top + Math.floor(i / columns) * (height + BEAM),
      w: inner,
      h: height,
      wall: section.wall,
      items: [],
    };
    cubbies.push(cubby);
    return cubby;
  };
  for (const section of sections) {
    let queue =
      scale === 1
        ? [...section.books]
        : section.books.map(book => {
            const scaled = (thin && smallBooks.get(book)) || {
              ...book,
              spineWidthPx: Math.max(5, Math.floor(book.spineWidthPx * scale)),
              spineHeightPx: Math.round(book.spineHeightPx * scale),
              depth: Math.floor(depthOf(book) * scale),
            };
            if (thin) smallBooks.set(book, scaled);
            return scaled;
          });
    let count = 0;
    do {
      const cubby = open(section, count === 0);
      // An opened shelf keeps its first compartment free for the word Close
      const wantsCat =
        inner >= 230 &&
        !at.catPlaced &&
        (opened
          ? thin
            ? cubbies.some(c => !c.section.thin)
            : count === 1
          : cubbies.length === Math.min(2, columns) || queue.length < 5);
      const pad = 9;
      const decor = wantsCat
        ? Math.min(226 * scale, inner - pad * 2 - Math.max(50, (queue[0]?.spineWidthPx ?? 0) + 1))
        : 0;
      let room = inner - pad * 2 - decor;
      if (wantsCat) {
        cubby.cat = true;
        cubby.scale = decor / 200;
        at.catPlaced = true;
      }
      let x = cubby.x + pad;
      const floor = -(cubby.y + height);
      // Now and then one book faces forward
      let facing = null;

      if (!wantsCat && !thin && (arranged || inner > 330) && queue.length > 3) {
        if (arranged) facing = queue[0].displayPosition == null ? null : queue[0];
        else if (count % 2 === 0)
          facing =
            queue.slice(0, 8).find(b => b.displayPosition != null) ??
            queue.slice(0, 8).find(b => b.coverImage) ??
            queue[0];
      }
      const facingAt = facing
        ? (facing.displayPosition ?? Math.floor(chance(facing.title + count) * 3))
        : -1;
      const facingWidth = facing ? depthOf(facing) + 12 : 0;
      if (facing) {
        queue = queue.filter(b => b !== facing);
        room -= facingWidth;
      }
      const row = [];
      let used = 0;
      const currentGroup = facing?.group ?? queue[0]?.group;
      while (
        queue.length &&
        (!arranged || queue[0].group === currentGroup) &&
        used + queue[0].spineWidthPx + 1 <= room
      ) {
        used += queue[0].spineWidthPx + 1;
        row.push(queue.shift());
      }
      if (!row.length && queue.length && !facing) row.push(queue.shift()); // Never get stuck
      // Share a short tail between shelves instead of stranding the last book.
      if (!arranged && !thin && queue.length > 0 && queue.length < 4) {
        while (queue.length < 4 && row.length > 3) {
          const last = row.pop();
          used -= last.spineWidthPx + 1;
          queue.unshift(last);
        }
      }
      const place = (book, more) => {
        const slot = new ShelfBook(book, {
          x,
          y: floor,
          w: book.spineWidthPx,
          h: book.spineHeightPx,
          d: depthOf(book),
          z: -Math.min(DEPTH - depthOf(book) - 1, Math.round(2 + chance(book.title) * 10)),
          yaw: 0,
          lean: 0,
          faceOut: false,
          thin,
          ...more,
        });
        // Layout uses the same book objects, except in a scaled example shelf.
        const item = built.get(book) ?? slot;
        if (item.mesh) {
          built.delete(book);
          Object.assign(item, slot);
          item.pose();
          item.glow();
          cubby.reused = true;
        }
        const last = cubby.items.at(-1);
        if (last) {
          last.after = item;
          item.before = last;
        }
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
        const end = i === row.length - 1 && slot !== row.length;
        if (end && before && !before.faceOut && spare > 12 && !wantsCat) {
          // Pivot on the lower corner until the spine touches the shorter of the two books.
          const h = book.spineHeightPx;
          const inset = Math.min(spare * 0.83, 33 * scale);
          const lean = Math.max(Math.asin(inset / h), Math.atan(inset / before.h)) || 0;
          const contact = Math.min(h * Math.sin(lean), before.h * Math.tan(lean));
          x += contact - 1;
          place(book, { lean });
          return;
        }
        if (end && wantsCat && spare > 1) {
          const yaw = -Math.asin(Math.min(16 * scale, spare * 0.76) / depthOf(book));
          place(book, { yaw, z: -2 });
          return;
        }
        place(book);
        x += book.spineWidthPx + 1;
      });
      if (facing && slot === row.length) placeFacing();
      count++;
    } while (queue.length && !thin);
    cubbies.at(-1).last = true;
  }
  // Fill the last row with empty compartments, like a real bookcase
  while ((cubbies.length - from) % columns) open({ label: "", books: [] }, true);
  at.y = top + ((cubbies.length - from) / columns) * (height + BEAM);
}

/** Where the shelf with this id begins and ends on the page. */
export function shelfPlace(id) {
  const own = shelves.cubbies.filter(c => c.section.id === id);
  return own.length && { top: own[0].y, bottom: own.at(-1).y + own.at(-1).h + BEAM };
}

/** Open or close a shelf. The new shelves unfold from the place that was pressed. */
export function unfold(id, change) {
  sweep(
    () => {
      change();
      if (renderer) draw(performance.now());
    },
    () => {
      const from = Math.min(innerHeight - 1, Math.max(0, shelfPlace(id).top - scrollY));
      const rest = Math.max(0, innerHeight - from - THIN_HEIGHT - BEAM);
      return [`inset(${from}px 0 ${rest}px 0)`, "inset(0)"];
    },
    380,
  );
}

/** Stroke the cat and it purrs for a moment. */
const purr = {
  time: 0,
  step(seconds) {
    this.time += seconds;
    const done = this.time > 2.2;
    const fade = done ? 0 : Math.sin((this.time / 2.2) * Math.PI);
    const pulse = fade * Math.sin(this.time * 26);
    cat.userData.head.rotation.z = -0.23 + pulse * 0.035;
    return !done;
  },
};

let current = null; // What is on the shelves now, to lay it out again when the window changes size

/** Fill the bookcase. Each book gets a button with its ShelfBook in `shelfItem`. */
export function showShelves(sections) {
  current = sections;
  const built = new Map();
  for (const cubby of shelves.cubbies) {
    removeLabel(cubby);
    for (const item of cubby.items) if (item.mesh) built.set(item.book, item);
  }
  moving.clear();
  active = null;
  const top = root.getBoundingClientRect().top + scrollY;
  shelves = layOut(sections, top, built);
  for (const item of built.values()) item.remove();
  root.style.height = `${shelves.height - top}px`;
  const parts = [];
  for (const cubby of shelves.cubbies) {
    const { thin } = cubby.section;
    for (const item of cubby.items) {
      if (thin && renderer) break; // Pressed as a whole
      const button = document.createElement(thin ? "span" : "button");
      if (thin) button.setAttribute("aria-hidden", "true");
      else button.setAttribute("type", "button");
      button.className = "book-slot";
      const name = `${item.book.title}${item.book.author ? ` by ${item.book.author}` : ""}`;
      button.setAttribute("aria-label", name);
      const wide = item.faceOut ? item.d : item.w + 1;
      Object.assign(button.style, {
        left: `${item.x}px`,
        top: `${-item.y - item.h - top}px`,
        width: `${wide}px`,
        height: `${item.h}px`,
        transform: item.lean ? `rotate(${-item.lean}rad)` : "",
      });
      button.style.setProperty("--cover", `${item.d + 10}px`);
      if (!renderer) {
        const image = item.faceOut ? item.book.coverImage : item.book.spineImage;
        button.style.background = item.book.spineColor;
        if (image) {
          const art = document.createElement("img");
          art.alt = "";
          art.loading = "lazy"; // Before src, or it loads at once
          art.style.cssText =
            "position:absolute;inset:0;width:100%;height:100%;pointer-events:none";
          art.addEventListener("error", () => art.remove()); // Leave the plain spine color
          art.src = image;
          button.append(art);
        } else {
          button.style.color = item.book.textColor;
          button.style.writingMode = "vertical-rl";
          button.textContent = item.book.title;
        }
      }
      item.button = button;
      if (!thin) button.shelfItem = item;
      parts.push(button);
    }
    if (!cubby.section.label) continue;
    const { id, onPress } = cubby.section;
    const ledge = document.createElement(onPress ? "button" : cubby.first ? "h2" : "span");
    ledge.className = "shelf-label";
    ledge.textContent = cubby.section.label;
    if (!cubby.first) ledge.setAttribute("aria-hidden", "true");
    if (onPress) {
      ledge.type = "button";
      ledge.setAttribute("aria-expanded", String(!thin));
      if (cubby.first) ledge.dataset.shelf = id;
      else ledge.tabIndex = -1;
      ledge.addEventListener("click", onPress);
    }
    if (thin) {
      ledge.classList.add("closed-shelf");
      ledge.setAttribute("aria-label", `${cubby.section.label}, ${cubby.section.note}`);
    }
    Object.assign(ledge.style, {
      left: `${cubby.x}px`,
      top: `${cubby.y + (thin ? 0 : cubby.h) - top}px`,
      width: `${cubby.w}px`,
      height: `${BEAM + (thin ? cubby.h : 0)}px`,
    });
    parts.push(ledge);
  }
  const home = shelves.cubbies.find(c => c.cat);
  if (home && renderer && !home.section.thin) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "book-slot";
    button.setAttribute("aria-label", "Sleeping cat");
    Object.assign(button.style, {
      left: `${home.x + home.w - 138 * home.scale}px`,
      top: `${home.y + home.h - 58 * home.scale - top}px`,
      width: `${121 * home.scale}px`,
      height: `${58 * home.scale}px`,
    });
    button.addEventListener("click", () => {
      if (calm.matches) return;
      purr.time = 0;
      moving.add(purr);
      redraw();
    });
    parts.push(button);
  }
  const focusedBook = document.activeElement.shelfItem?.book;
  root.replaceChildren(...parts);
  if (focusedBook) parts.find(button => button.shelfItem?.book === focusedBook)?.focus();
  furnish();
}

/** Put up the bookcase, lamp and cat in the colours of the current light. */
function furnish() {
  if (!renderer) return;
  const home = shelves.cubbies.find(c => c.cat);
  for (const mesh of caseMeshes) {
    scene.remove(mesh);
    mesh.geometry.dispose();
  }
  const [inside, frame] = caseShapes(shelves.cubbies, innerWidthOfPage(), shelves.height);
  caseMeshes = [new Mesh(inside, roomPaint), new Mesh(frame, framePaint)];
  for (const mesh of caseMeshes) {
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    scene.add(mesh);
  }
  if (cat) scene.remove(cat);
  if (home) {
    if (!lampGroups.has(night)) lampGroups.set(night, catShape());
    cat = lampGroups.get(night);
    cat.userData.head.rotation.z = -0.23;
    cat.scale.setScalar(home.scale);
    cat.position.set(home.x + home.w - 138 * home.scale, -home.y - home.h, -4);
    scene.add(cat);
  }
  redraw();
}

/** The name on the front edge of a shelf, printed on the wood so that light and shadow fall on it. */
function labelMesh({ section, first, last, cat: tail, x, y, w, h }) {
  const texture = canvasTexture(w, BEAM, 3, pen => {
    pen.fillStyle = night ? "#fff0cc" : "#37322d";
    pen.textBaseline = "middle";
    pen.textAlign = "center";
    if ("letterSpacing" in pen) pen.letterSpacing = "1.6px";
    // Small capitals: first letters larger
    const text = section.label.toUpperCase();
    const wordStart = i => i === 0 || " &".includes(text[i - 1]);
    let size = 18;
    const fontFor = i =>
      `600 ${wordStart(i) || /\d/.test(text[i]) ? size : size * 0.8}px ${LABEL_FONT}`;
    const measure = () =>
      [...text].reduce((sum, c, i) => {
        pen.font = fontFor(i);
        return sum + pen.measureText(c).width;
      }, 0);
    let wide = measure();
    const free = w - (section.thin ? 156 : 90); // Clear of the note, which is on one side
    if (wide > free) {
      size *= free / wide;
      wide = measure();
    }
    pen.textAlign = "left";
    pen.textBaseline = "alphabetic";
    let at = (w - wide) / 2;
    [...text].forEach((c, i) => {
      pen.font = fontFor(i);
      pen.fillText(c, at, BEAM / 2 + 6);
      at += pen.measureText(c).width;
    });
    const note = first || (last && section.onPress) ? (section.note ?? "") : "";
    pen.font = `600 14px ${LABEL_FONT}`;
    pen.globalAlpha = 1;
    // The cat sleeps on the right and its tail hangs over that end
    pen.textAlign = tail ? "left" : "right";
    pen.fillText(note, tail ? 6 : w - 6, BEAM / 2 + 5);
  });
  const mesh = new Mesh(
    new PlaneGeometry(w, BEAM),
    litMaterial({
      map: texture,
      transparent: true,
      roughness: 0.9,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    }),
  );
  if (night) {
    mesh.material.emissiveMap = texture;
    mesh.material.emissive.setScalar(0.42);
  }
  mesh.position.set(x + w / 2, -y - h - BEAM / 2, FRAME_Z + 0.2);
  mesh.receiveShadow = true;
  return mesh;
}

function reveal(cubby) {
  if (cubby.shown) return;
  cubby.reused = false;
  cubby.shown = true;
  for (const item of cubby.items) item.build();
  showLabel(cubby);
}
function showLabel(cubby) {
  removeLabel(cubby);
  if (cubby.section.label) scene.add((cubby.labelMesh = labelMesh(cubby)));
}
function hide(cubby) {
  if (!cubby.shown && !cubby.reused) return;
  cubby.reused = false;
  cubby.shown = false;
  for (const item of cubby.items) item.remove();
  removeLabel(cubby);
}
function removeLabel(cubby) {
  if (!cubby.labelMesh) return;
  scene.remove(cubby.labelMesh);
  cubby.labelMesh.material.map.dispose();
  cubby.labelMesh.material.dispose();
  cubby.labelMesh.geometry.dispose();
  cubby.labelMesh = null;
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
  const reach = axis =>
    (Math.abs(axis.x) * width) / 2 + (Math.abs(axis.y) * height) / 2 + Math.abs(axis.z) * 200;
  const [halfW, halfH] = [reach(right), reach(up)].map(n => Math.ceil(n / 40) * 40);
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
    Object.assign(cam, {
      left: -halfW,
      right: halfW,
      top: halfH,
      bottom: -halfH,
      near: 200,
      far: 3000,
    });
    cam.updateProjectionMatrix();
  }
}

let picture = { width: 0, height: 0, sharp: 0 };
function cameraTop(page, height) {
  return Math.min(Math.max(0, scrollY - MARGIN), page - height);
}

function draw(now) {
  queued = false;
  const seconds = Math.min(0.05, (now - before) / 1000 || 0.016);
  before = now;
  for (const item of moving) if (!item.step(seconds)) moving.delete(item);

  const width = innerWidthOfPage();
  const page = Math.max(shelves.height, innerHeight);
  const height = Math.min(innerHeight + MARGIN * 2, page);
  const top = cameraTop(page, height);
  // As sharp as the screen, but never more than about 11 million pixels
  const sharp = Math.min(devicePixelRatio, 3, Math.sqrt(11e6 / (width * height)));
  if (picture.width !== width || picture.height !== height || picture.sharp !== sharp) {
    shelfWidth.value = width;
    picture = { width, height, sharp };
    renderer.setPixelRatio(sharp);
    renderer.setSize(width, height);
    camera.aspect = width / height;
    camera.fov = (2 * Math.atan(height / 2 / EYE) * 180) / Math.PI;
    camera.updateProjectionMatrix();
  }
  picture.top = top;
  renderer.domElement.style.transform = `translateY(${top}px)`;
  camera.position.set(width / 2, -(top + height / 2), EYE);

  for (const cubby of shelves.cubbies) {
    const away = Math.max(cubby.y - (top + height), top - (cubby.y + cubby.h));
    const { thin } = cubby.section;
    if (away < (thin ? 60 : 350)) reveal(cubby);
    // Small books take little memory. Keep them while an opened shelf pushes them off the screen.
    else if ((cubby.reused && !thin) || away > 2200) hide(cubby);
  }
  for (const [light, direction] of [
    [sun, SUN],
    [sky, SKY],
  ])
    aim(light, direction, new Vector3(width / 2, -(top + height / 2), -60), width, height);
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
  sun = new DirectionalLight("#ffce8b", 0);
  sky = new DirectionalLight("#a6c2ff", 0);
  for (const [light, blur] of [
    [sun, 5],
    [sky, 26],
  ]) {
    light.castShadow = true;
    light.shadow.mapSize.setScalar(light === sky ? 2048 : small ? 3072 : 4096);
    light.shadow.radius = blur * (light === sky ? 0.5 : small ? 0.8 : 1);
    light.shadow.bias = -0.0006;
    light.shadow.normalBias = 1.2;
    scene.add(light, light.target);
  }
  ambient = new HemisphereLight("#fff1ec", "#d3cabf");
  scene.add(ambient);
  addEventListener(
    "scroll",
    () => {
      const page = Math.max(shelves.height, innerHeight);
      if (cameraTop(page, picture.height) !== picture.top) redraw();
    },
    { passive: true },
  );
  // Release disposable resources before Three.js switches to the restored context.
  renderer.domElement.addEventListener("webglcontextlost", () => {
    for (const cubby of shelves.cubbies) hide(cubby);
    for (const mesh of caseMeshes) mesh.geometry.dispose();
  });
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

setLighting();

// Displace the backdrop only. Text, icons and hit targets stay in normal layout.
// Only floating controls move over other content. List panels sit directly
// over the page gradient and can share its lighting without a pixel filter.
const surfaces = ".dock[data-glass],.select-popup[data-glass]";
const maxMapPixels = 48 * 1024;
const maxIdleLenses = 16;
const namespace = "http://www.w3.org/2000/svg";
const samples = 128;
let sequence = 0;

function svgElement<K extends keyof SVGElementTagNameMap>(
  tag: K, parent: Element, attributes: Record<string, number | string>,
) {
  const element = document.createElementNS(namespace, tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
  parent.append(element);
  return element;
}

// Sample Snell's law along a convex rim. The flat centre has no displacement.
function offsets(bezel: number) {
  const depth = 34 * bezel / 22;
  const height = (t: number) => (1 - (1 - t) ** 4) ** 0.25;
  const table = new Float32Array(samples + 1);
  for (let i = 0; i < samples; i++) {
    const t = Math.max(i / samples, 0.004);
    const slope = (height(t + 0.001) - height(t - 0.001)) * depth / (0.002 * bezel);
    const incident = Math.atan(slope);
    const refracted = Math.asin(Math.sin(incident) / 1.9);
    table[i] = (height(t) * depth + 14) * Math.tan(incident - refracted);
  }
  return table;
}

const standardOffsets = offsets(22);
type Shape = { width: number; height: number; radius: number; bottom: number; key: string };

function lensMap({ width, height, radius, bottom }: Shape) {
  const half = Math.min(width, height) / 2;
  const bezel = Math.min(22, half - 1);
  const table = bezel === 22 ? standardOffsets : offsets(bezel);
  const max = Math.min(half, Math.max(...table));
  const canvas = document.createElement("canvas");
  // The map stores a smooth displacement field, not the actual page pixels.
  // Interpolate it at display size so large sheets never need a full-size image.
  const density = Math.min(1, Math.sqrt(maxMapPixels / (width * height)));
  canvas.width = Math.floor(width * density);
  canvas.height = Math.floor(height * density);
  const stepX = width / canvas.width;
  const stepY = height / canvas.height;
  const context = canvas.getContext("2d");
  if (!context) return;
  const map = context.createImageData(canvas.width, canvas.height);
  const shoulder = Math.max(radius, bottom, bezel);
  const side = Math.ceil(shoulder / stepX);

  // Only the border needs ray tracing. Fill the centre with neutral red and green.
  new Uint32Array(map.data.buffer).fill(0xff808080);
  for (let y = 0; y < canvas.height; y++) {
    const py = (y + 0.5) * stepY - height / 2;
    const r = py < 0 ? radius : bottom;
    const dy = Math.abs(py) - height / 2 + r;
    const middle = Math.abs(py) < height / 2 - shoulder;
    for (let x = 0; x < canvas.width; x++) {
      if (middle && x === side && 2 * side < canvas.width) x = canvas.width - side;
      const px = (x + 0.5) * stepX - width / 2;
      const dx = Math.abs(px) - width / 2 + r;
      const corner = dx > 0 && dy > 0;
      const distance = corner ? Math.hypot(dx, dy) : Math.max(dx, dy);
      const edge = Math.max(0, r - distance);
      if (edge >= bezel) continue;
      const nx = (corner ? dx / distance : Number(dx > dy)) * Math.sign(px);
      const ny = (corner ? dy / distance : Number(dx <= dy)) * Math.sign(py);
      const shift = Math.min(table[Math.round(edge * samples / bezel)], max) / max;
      const i = (y * canvas.width + x) * 4;
      map.data[i] = 127.5 * (1 - nx * shift);
      map.data[i + 1] = 127.5 * (1 - ny * shift);
    }
  }
  context.putImageData(map, 0, 0);
  return { displacement: canvas.toDataURL(), scale: max * 2 };
}

function makeLens(defs: SVGDefsElement, shape: Shape) {
  const { width, height } = shape;
  const maps = lensMap(shape);
  if (!maps) return;
  const box = { x: 0, y: 0, width, height };
  const filter = svgElement("filter", defs, {
    ...box, id: "daybook-glass-" + ++sequence, filterUnits: "userSpaceOnUse",
    primitiveUnits: "userSpaceOnUse", "color-interpolation-filters": "sRGB",
  });
  svgElement("feImage", filter, { ...box, href: maps.displacement, result: "map", preserveAspectRatio: "none" });
  svgElement("feDisplacementMap", filter, {
    in: "SourceGraphic", in2: "map", scale: maps.scale, xChannelSelector: "R", yChannelSelector: "G", result: "bent",
  });
  svgElement("feColorMatrix", filter, { in: "bent", type: "saturate", values: 1.25 });
  return filter;
}

type Lens = { key: string; filter: SVGFilterElement; uses: number };

function watchSurfaces(root: HTMLElement) {
  const svg = svgElement("svg", document.body, { width: 0, height: 0, "aria-hidden": "true", focusable: "false" });
  svg.style.cssText = "position:fixed;overflow:hidden;pointer-events:none";
  const defs = svgElement("defs", svg, {});
  const cache = new Map<string, Lens>();
  const active = new Map<HTMLElement, Lens>();
  const idle = new Set<Lens>();
  const pending = new Map<HTMLElement, Shape>();
  let frame = 0;

  function release(element: HTMLElement) {
    pending.delete(element);
    const lens = active.get(element);
    if (!lens) return;
    active.delete(element);
    element.style.removeProperty("--glass-lens");
    if (--lens.uses) return;
    // Retain common sizes across tab changes, dropdowns and repeat sheet opens.
    idle.add(lens);
    if (idle.size > maxIdleLenses) {
      const oldest = idle.values().next().value!;
      idle.delete(oldest);
      cache.delete(oldest.key);
      oldest.filter.remove();
    }
  }

  function paint() {
    frame = 0;
    let built = false;
    for (const [element, shape] of pending) {
      const { key } = shape;
      let lens = cache.get(key);
      // Apply all cache hits, but generate at most one new map per frame.
      if (!lens && built) continue;
      release(element);
      if (!lens) {
        built = true;
        const filter = makeLens(defs, shape);
        if (!filter) continue;
        lens = { key, filter, uses: 0 };
        cache.set(key, lens);
      }
      idle.delete(lens);
      lens.uses++;
      active.set(element, lens);
      element.style.setProperty("--glass-lens", `url(#${lens.filter.id})`);
    }
    if (pending.size) frame = requestAnimationFrame(paint);
  }

  // Gather the latest layout in one read pass. Resizing replaces queued work.
  const sizes = new ResizeObserver(entries => {
    for (const { target, borderBoxSize } of entries) {
      if (!(target instanceof HTMLElement)) continue;
      const width = Math.round(borderBoxSize[0].inlineSize);
      const height = Math.round(borderBoxSize[0].blockSize);
      if (Math.min(width, height) < 8 || width * height > 450_000 || target.classList.contains("saved-screen")) {
        release(target);
        continue;
      }
      const style = getComputedStyle(target);
      const half = Math.min(width, height) / 2;
      const pixels = (raw: string) =>
        Math.floor(Math.min(half, (parseFloat(raw) || 0) * (raw.endsWith("%") ? half / 50 : 1)));
      const radius = pixels(style.borderTopLeftRadius);
      const bottom = pixels(style.borderBottomLeftRadius);
      const key = [width, height, radius, bottom].join("/");
      if (active.get(target)?.key === key) pending.delete(target);
      else pending.set(target, { width, height, radius, bottom, key });
    }
    if (pending.size && !frame) frame = requestAnimationFrame(paint);
  });
  const visibility = new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
      if (!(target instanceof HTMLElement)) continue;
      if (isIntersecting && root.contains(target)) sizes.observe(target, { box: "border-box" });
      else {
        sizes.unobserve(target);
        release(target);
      }
    }
  }, { rootMargin: "100px" });

  function visit(node: Node) {
    if (!(node instanceof HTMLElement)) return;
    const observe = (element: HTMLElement) => {
      if (root.contains(element)) visibility.observe(element);
      else {
        visibility.unobserve(element);
        sizes.unobserve(element);
        release(element);
      }
    };
    if (node.matches(surfaces)) observe(node);
    if (node.childElementCount) node.querySelectorAll<HTMLElement>(surfaces).forEach(observe);
  }
  visit(root);
  const changes = new MutationObserver(records => {
    for (const change of records) {
      change.removedNodes.forEach(visit);
      change.addedNodes.forEach(visit);
    }
  });
  if (!root.matches(surfaces)) changes.observe(root, { childList: true, subtree: true });

  return () => {
    cancelAnimationFrame(frame);
    pending.clear();
    changes.disconnect();
    visibility.disconnect();
    sizes.disconnect();
    for (const element of active.keys()) release(element);
    svg.remove();
  };
}

export function installGlass(root: HTMLElement) {
  // WebKit and Gecko can parse an SVG backdrop URL without rendering it.
  if (!/Chrom(e|ium)\//.test(navigator.userAgent) || !CSS.supports("backdrop-filter", "url(#lens)")) return;
  const solid = matchMedia("(prefers-reduced-transparency: reduce), (prefers-contrast: more), (forced-colors: active)");
  let stop: (() => void) | undefined;
  const sync = () => {
    stop?.();
    stop = solid.matches ? undefined : watchSurfaces(root);
  };
  sync();
  solid.addEventListener("change", sync);
  return () => {
    solid.removeEventListener("change", sync);
    stop?.();
  };
}

// A small displacement texture bends the existing text and icon. Neutral grey
// leaves pixels in place. The two channels encode horizontal and vertical offsets.
let distortion: string | undefined;

function displacement() {
  if (distortion) return distortion;

  const canvas = document.createElement("canvas");
  const size = 96;
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return;
  const pixels = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const across = y / size - .5;
      const along = x / size - .5;
      const distance = (along + .23 * across * across) * 8;
      const weight = Math.exp(-distance * distance);
      const bend = 255 * distance * weight;
      const spread = 115 * across * weight;
      const index = (y * size + x) * 4;
      pixels.data[index] = 128 + bend;
      pixels.data[index + 1] = 128 + spread;
      pixels.data[index + 3] = 255;
    }
  }
  ctx.putImageData(pixels, 0, 0);
  distortion = canvas.toDataURL();
  return distortion;
}

export const reducedEffects = "(prefers-reduced-motion: reduce), (forced-colors: active), (prefers-contrast: more)";

// Only short horizontal waves use a pixel filter.
export function prepareWaves() {
  if (matchMedia(reducedEffects).matches) return;
  displacement();
}

export type WavePass = "sheet" | "right" | "left" | "roundtrip";

// Start the return on the animation clock once the write has succeeded and
// the receipt is mounted. No render or layout reads at the turning point.
function sheetWave(content: HTMLElement, crest: HTMLElement, finish: () => void, ready?: Promise<HTMLElement>) {
  const surface = crest.parentElement!;
  const { top, height } = surface.getBoundingClientRect();
  const scroll = top - content.getBoundingClientRect().top;
  const animations: Animation[] = [];
  let active = true;
  const rise: KeyframeAnimationOptions = { duration: 245, easing: "cubic-bezier(.26,.46,.48,1)", fill: "both" };
  const fall: KeyframeAnimationOptions = { duration: 305, easing: "cubic-bezier(.36,0,.25,1)", fill: "both" };
  const bottom = "translate3d(0,50%,0)";
  const peak = "translate3d(0,-50%,0)";
  crest.hidden = false;
  const up = crest.animate([{ transform: bottom }, { transform: peak }], rise);
  animations.push(up);
  // A gentle stretch gives the lens depth without making individual fields jump.
  animations.push(content.animate([
    { transform:"none" }, { transform:"scale(1.008,.989)" }, { transform:"none" },
  ], rise));

  Promise.all([up.finished, ready]).then(([, receipt]) => {
    if (!active) return;
    if (receipt) {
      animations.push(
        content.animate([{ clipPath: "inset(" + scroll + "px 0 0)" },
          { clipPath: "inset(" + (scroll + height) + "px 0 0)" }], fall),
        receipt.animate([{ clipPath: "inset(0 0 100% 0)" }, { clipPath: "inset(0 0 0% 0)" }], fall),
      );
    }
    const down = crest.animate([
      { transform: peak, opacity: 1 },
      { transform: "translate3d(0,32%,0)", opacity: 1, offset: .82 },
      { transform: bottom, opacity: 0 },
    ], fall);
    animations.push(down);
    down.onfinish = finish;
  }, () => { /* Closing the sheet cancels the pending rise. */ });
  return () => {
    active = false;
    for (const animation of animations) {
      animation.onfinish = null;
      animation.cancel();
    }
  };
}

function rowWave(content: HTMLElement, crest: HTMLElement, map: SVGFEImageElement, pass: WavePass,
  finish: () => void, hold?: number) {
  const source = displacement();
  const surface = crest.parentElement!;
  const width = surface.clientWidth;
  const height = surface.clientHeight;
  const bounds = content.getBoundingClientRect();
  const frameBounds = surface.getBoundingClientRect();
  const x = frameBounds.left - bounds.left;
  const filter = map.parentElement!;
  if (source) {
    map.setAttribute("href", source);
    map.setAttribute("width", String(width));
    map.setAttribute("height", String(height));
    map.setAttribute("y", String(frameBounds.top - bounds.top));
    filter.setAttribute("width", String(content.offsetWidth));
    filter.setAttribute("height", String(content.offsetHeight));
    content.style.filter = "url(#" + filter.id + ")";
  }
  let frame = 0;
  const start = performance.now();
  function tick(now: number) {
    const progress = Math.max(0, Math.min(1, (now - start) / (hold ?? 300)));
    const travel = pass === "left" ? .46 - 1.08 * Math.sin(progress * Math.PI / 2)
      : -.5 + (hold ? .96 : 1.28) * progress;
    const offset = travel * width;
    crest.style.opacity = hold ? "1" : String(Math.min(1, (1 - progress) * 8));
    map.setAttribute("x", String(x + offset));
    crest.style.transform = "translateX(" + offset + "px)";
    if (progress < 1) frame = requestAnimationFrame(tick);
    else {
      content.style.removeProperty("filter");
      if (!hold) crest.hidden = true;
      finish();
    }
  }
  crest.hidden = false;
  tick(start);
  return () => {
    cancelAnimationFrame(frame);
    content.style.removeProperty("filter");
  };
}

export function playWave(content: HTMLElement, crest: HTMLElement, map: SVGFEImageElement | null,
  pass: WavePass, onFinish?: () => void, hold?: number, ready?: Promise<HTMLElement>) {
  const reduced = matchMedia(reducedEffects);
  if (reduced.matches) return onFinish?.();
  const finish = () => onFinish?.();
  const cancel = map ? rowWave(content, crest, map, pass, finish, hold) : sheetWave(content, crest, finish, ready);
  function stop() {
    reduced.removeEventListener("change", skip);
    cancel();
    crest.hidden = true;
  }
  function skip() {
    stop();
    finish();
  }
  reduced.addEventListener("change", skip);
  return stop;
}

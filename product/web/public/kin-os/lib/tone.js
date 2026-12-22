// Reduce chroma in OKLab so the resting cloud keeps the intended hue and perceptual lightness.
function fromHex(hex) {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
}
function linear(value) { return value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4; }
function srgb(value) { return value <= .0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - .055; }

export function soften(hex, chroma = .6) {
  const [r, g, b] = fromHex(hex).map(linear);
  const l = Math.cbrt(.4122214708 * r + .5363325363 * g + .0514459929 * b);
  const m = Math.cbrt(.2119034982 * r + .6806995451 * g + .1073969566 * b);
  const s = Math.cbrt(.0883024619 * r + .2817188376 * g + .6299787005 * b);
  const L = .2104542553 * l + .793617785 * m - .0040720468 * s;
  const A = (1.9779984951 * l - 2.428592205 * m + .4505937099 * s) * chroma;
  const B = (.0259040371 * l + .7827717662 * m - .808675766 * s) * chroma;
  const ll = (L + .3963377774 * A + .2158037573 * B) ** 3;
  const mm = (L - .1055613458 * A - .0638541728 * B) ** 3;
  const ss = (L - .0894841775 * A - 1.291485548 * B) ** 3;
  return [
    4.0767416621 * ll - 3.3077115913 * mm + .2309699292 * ss,
    -1.2684380046 * ll + 2.6097574011 * mm - .3413193965 * ss,
    -.0041960863 * ll - .7034186147 * mm + 1.707614701 * ss,
  ].map((v) => Math.min(1, Math.max(0, srgb(v))));
}

export function gradientGLSL(name, chroma = 1) {
  // Shared stops keep touch and rest gradients spatially aligned while their chroma differs.
  const stops = [[0, '#FFFFFF'], [.32, '#C8A9EB'], [1, '#E2E626']];
  const vec = (hex) => `vec3(${(chroma === 1 ? fromHex(hex) : soften(hex, chroma)).map((v) => v.toFixed(8)).join(',')})`;
  let source = `vec3 ${name}(float t) { vec3 c = ${vec(stops[0][1])};`;
  for (let i = 1; i < stops.length; i++) {
    source += `c = mix(c, ${vec(stops[i][1])}, clamp((t - ${stops[i - 1][0].toFixed(4)}) / ${(stops[i][0] - stops[i - 1][0]).toFixed(4)}, 0., 1.));`;
  }
  return source + 'return c; }';
}

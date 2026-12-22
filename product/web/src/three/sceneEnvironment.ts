import * as THREE from 'three';

/**
 * Generates a subtle tileable stoneware / matte resin micro-grain CanvasTexture
 * for realistic PBR bump/roughness response on scanned physical objects.
 */
export function createCeramicMicroGrainTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, size, size);
    const img = ctx.getImageData(0, 0, size, size);
    const data = img.data;
    // Deterministic pseudo-random grain so renders are repeatable
    let seed = 1337;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    for (let i = 0; i < data.length; i += 4) {
      const n = Math.floor(114 + rand() * 28);
      data[i] = n;
      data[i + 1] = n;
      data[i + 2] = n;
      data[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 3);
  return tex;
}

/**
 * Generates a soft radial ambient-occlusion contact shadow texture with a subtle
 * directional cast offset opposite the key light so the model feels physically
 * grounded on the dark graphite studio floor even without GPU shadow maps.
 */
export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    const cx = size / 2;

    // 1. Soft directional studio cast shadow (offset back-left opposite front-right key light)
    ctx.save();
    ctx.translate(cx - size * 0.09, cx - size * 0.06);
    ctx.scale(1.22, 0.94);
    const castGrad = ctx.createRadialGradient(0, 0, size * 0.06, 0, 0, size * 0.36);
    castGrad.addColorStop(0.0, 'rgba(4, 5, 6, 0.56)');
    castGrad.addColorStop(0.5, 'rgba(6, 7, 9, 0.28)');
    castGrad.addColorStop(1.0, 'rgba(6, 7, 9, 0.0)');
    ctx.fillStyle = castGrad;
    ctx.beginPath();
    ctx.arc(0, 0, size * 0.36, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 2. Tight dark ambient-occlusion contact ring right under the base footprint
    const aoGrad = ctx.createRadialGradient(cx, cx, size * 0.04, cx, cx, size * 0.32);
    aoGrad.addColorStop(0.0, 'rgba(2, 3, 4, 0.92)');
    aoGrad.addColorStop(0.55, 'rgba(4, 5, 6, 0.72)');
    aoGrad.addColorStop(0.8, 'rgba(6, 8, 10, 0.25)');
    aoGrad.addColorStop(1.0, 'rgba(6, 8, 10, 0.0)');
    ctx.fillStyle = aoGrad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Creates a very subtle, radially faded scale grid on the infinite graphite ground.
 * Uses a custom lightweight ShaderMaterial so lines stay crisp near the object
 * and dissolve smoothly into the dark studio horizon without dense clutter.
 */
export function createInfiniteScaleGrid(): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(52, 52);
  geo.rotateX(-Math.PI / 2);

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
    uniforms: {
      uMinorColor: { value: new THREE.Color('#2B3136') },
      uMajorColor: { value: new THREE.Color('#3D454D') },
      uFadeRadius: { value: 18.0 },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uMinorColor;
      uniform vec3 uMajorColor;
      uniform float uFadeRadius;
      varying vec3 vWorldPos;

      float gridLine(vec2 coord, float spacing, float thickness) {
        vec2 p = coord / spacing;
        vec2 grid = abs(fract(p - 0.5) - 0.5) / fwidth(p);
        float line = min(grid.x, grid.y);
        return 1.0 - smoothstep(0.0, thickness, line);
      }

      void main() {
        float dist = length(vWorldPos.xz);
        float radialFade = 1.0 - smoothstep(4.2, uFadeRadius, dist);
        if (radialFade <= 0.002) discard;

        // 0.5 scene units = 10mm minor grid, 2.5 scene units = 50mm major grid
        float minor = gridLine(vWorldPos.xz, 0.5, 1.05) * 0.16;
        float major = gridLine(vWorldPos.xz, 2.5, 1.25) * 0.34;

        // Subtle origin axis ticks near object center
        float axisX = (1.0 - smoothstep(0.0, 0.012, abs(vWorldPos.z))) * 0.16;
        float axisZ = (1.0 - smoothstep(0.0, 0.012, abs(vWorldPos.x))) * 0.16;

        float alpha = clamp(max(max(minor, major), max(axisX, axisZ)) * radialFade, 0.0, 0.36);
        vec3 col = mix(uMinorColor, uMajorColor, clamp(major * 2.4, 0.0, 1.0));
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = 0.006;
  mesh.renderOrder = 1;
  return mesh;
}

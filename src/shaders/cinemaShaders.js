// Real WebGL PostProcessStage GLSL shaders for GOD'S EYE (Cesium 1.140 / WebGL2)
// Modes:
//  - none (Cinema HD default): micro-sharpening, filmic contrast grade, subtle optical vignette + desktop bloom
//  - nvg  (Night Vision): green phosphor luminance, scanlines, animated micro-grain, circular goggle vignette
//  - flir (Thermal): edge-enhanced ironbow / white-hot false-color thermal ramp
//  - crt  (Tactical CRT): chromatic aberration, scanlines, barrel vignette, tactical cyan/amber grade
//  - toon (Cel-shaded editorial: quantized bands, ink outlines, warm vignette */
import * as Cesium from 'cesium';

const CINEMA_HD_GLSL = /* glsl */ `
uniform sampler2D colorTexture;
uniform float u_sharpen;
uniform float u_filmic;
uniform float u_vignette;
in vec2 v_textureCoordinates;

void main(void) {
  vec2 uv = v_textureCoordinates;
  vec2 px = 1.0 / max(czm_viewport.zw, vec2(1.0));

  vec3 c = texture(colorTexture, uv).rgb;
  // 5-tap unsharp mask for crisp coastlines, clouds & orbital trails
  vec3 blur = (
    texture(colorTexture, uv + vec2( px.x,  0.0)).rgb +
    texture(colorTexture, uv + vec2(-px.x,  0.0)).rgb +
    texture(colorTexture, uv + vec2( 0.0,  px.y)).rgb +
    texture(colorTexture, uv + vec2( 0.0, -px.y)).rgb
  ) * 0.25;
  vec3 sharp = clamp(c + (c - blur) * u_sharpen, 0.0, 1.0);

  // Subtle filmic S-curve for deep blacks and clean highlights
  vec3 scurve = sharp * sharp * (3.0 - 2.0 * sharp);
  vec3 graded = mix(sharp, scurve, u_filmic);

  // Gentle cool-orbital shadow / clean daylight balance
  float lum = dot(graded, vec3(0.2126, 0.7152, 0.0722));
  graded = mix(vec3(lum), graded, 1.06);

  // Subtle optical lens vignette
  vec2 d = uv * 2.0 - 1.0;
  float vig = 1.0 - smoothstep(0.58, 1.48, length(d)) * u_vignette;
  out_FragColor = vec4(clamp(graded * vig, 0.0, 1.0), 1.0);
}
`;

const NVG_GLSL = /* glsl */ `
uniform sampler2D colorTexture;
in vec2 v_textureCoordinates;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main(void) {
  vec2 uv = v_textureCoordinates;
  vec3 rgb = texture(colorTexture, uv).rgb;

  // Luminance with slight green-channel sensitivity (Gen3 image intensifier)
  float lum = dot(rgb, vec3(0.26, 0.62, 0.12));
  lum = pow(clamp(lum * 1.38, 0.0, 1.0), 0.86);

  // Animated micro-grain
  float t = fract(czm_frameNumber * 0.0137);
  float grain = (hash12(floor(uv * czm_viewport.zw * 0.75) + t * 97.0) - 0.5) * 0.11;

  // Fine horizontal optical scanlines
  float scan = 0.94 + 0.06 * sin(uv.y * czm_viewport.w * 1.5);

  float val = clamp((lum + grain) * scan, 0.0, 1.0);

  // Phosphor P43 green ramp with crisp white-green hot highlights
  vec3 col = mix(vec3(0.01, 0.09, 0.03), vec3(0.16, 0.96, 0.38), val);
  col += vec3(0.35, 0.55, 0.35) * smoothstep(0.76, 1.0, val);

  // Circular optical goggle vignette
  vec2 centered = (uv - 0.5) * vec2(czm_viewport.z / max(czm_viewport.w, 1.0), 1.0);
  float r = length(centered);
  float vig = 1.0 - smoothstep(0.42, 0.86, r);
  col *= mix(0.22, 1.0, vig);

  out_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

const FLIR_GLSL = /* glsl */ `
uniform sampler2D colorTexture;
in vec2 v_textureCoordinates;

vec3 ironbow(float t) {
  vec3 c0 = vec3(0.03, 0.02, 0.10); // cold space / shadow
  vec3 c1 = vec3(0.28, 0.04, 0.42); // deep violet
  vec3 c2 = vec3(0.78, 0.14, 0.36); // crimson
  vec3 c3 = vec3(0.98, 0.52, 0.08); // molten orange
  vec3 c4 = vec3(1.00, 0.93, 0.45); // hot yellow
  vec3 c5 = vec3(1.00, 1.00, 1.00); // white-hot
  if (t < 0.22) return mix(c0, c1, t / 0.22);
  if (t < 0.45) return mix(c1, c2, (t - 0.22) / 0.23);
  if (t < 0.68) return mix(c2, c3, (t - 0.45) / 0.23);
  if (t < 0.88) return mix(c3, c4, (t - 0.68) / 0.20);
  return mix(c4, c5, (t - 0.88) / 0.12);
}

void main(void) {
  vec2 uv = v_textureCoordinates;
  vec2 px = 1.0 / max(czm_viewport.zw, vec2(1.0));

  vec3 c = texture(colorTexture, uv).rgb;
  float lC = dot(c, vec3(0.299, 0.587, 0.114));
  float lR = dot(texture(colorTexture, uv + vec2(px.x, 0.0)).rgb, vec3(0.299, 0.587, 0.114));
  float lL = dot(texture(colorTexture, uv - vec2(px.x, 0.0)).rgb, vec3(0.299, 0.587, 0.114));
  float lU = dot(texture(colorTexture, uv + vec2(0.0, px.y)).rgb, vec3(0.299, 0.587, 0.114));
  float lD = dot(texture(colorTexture, uv - vec2(0.0, px.y)).rgb, vec3(0.299, 0.587, 0.114));

  // Thermal edge contrast boost
  float edge = clamp((abs(lR - lL) + abs(lU - lD)) * 1.4, 0.0, 0.28);
  float thermal = clamp(pow(lC, 0.92) * 1.16 + edge * 0.45 - 0.04, 0.0, 1.0);

  vec3 col = ironbow(thermal);

  // Subtle thermal sensor reticle vignette
  vec2 d = uv * 2.0 - 1.0;
  float vig = 1.0 - smoothstep(0.65, 1.45, length(d)) * 0.25;
  out_FragColor = vec4(clamp(col * vig, 0.0, 1.0), 1.0);
}
`;

const CRT_GLSL = /* glsl */ `
uniform sampler2D colorTexture;
in vec2 v_textureCoordinates;

void main(void) {
  vec2 uv = v_textureCoordinates;
  vec2 centered = uv - 0.5;
  float r2 = dot(centered, centered);

  // Subtle chromatic aberration near edges
  vec2 caOffset = centered * (0.0045 + r2 * 0.008);
  float r = texture(colorTexture, clamp(uv + caOffset, 0.0, 1.0)).r;
  float g = texture(colorTexture, uv).g;
  float b = texture(colorTexture, clamp(uv - caOffset, 0.0, 1.0)).b;
  vec3 col = vec3(r, g, b);

  // Tactical cyan/amber grade
  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  vec3 shadowTint = vec3(0.04, 0.20, 0.28);
  vec3 hiTint = vec3(1.06, 0.98, 0.88);
  col = mix(col * 0.85 + shadowTint * 0.18, col * hiTint, smoothstep(0.18, 0.82, lum));
  col = clamp((col - 0.5) * 1.14 + 0.5, 0.0, 1.0);

  // Crisp CRT scanlines + subtle aperture grille
  float scan = 0.88 + 0.12 * sin(uv.y * czm_viewport.w * 2.1);
  float vig = 1.0 - smoothstep(0.48, 1.28, length(centered * 2.0)) * 0.38;

  out_FragColor = vec4(clamp(col * scan * vig, 0.0, 1.0), 1.0);
}
`;

const TOON_GLSL = /* glsl */ `
uniform sampler2D colorTexture;
in vec2 v_textureCoordinates;

float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

void main(void) {
  vec2 uv = v_textureCoordinates;
  vec2 px = 1.0 / max(czm_viewport.zw, vec2(1.0));
  vec3 c = texture(colorTexture, uv).rgb;

  // 3x3 smoothed luminance for stable ink outlines (Sobel)
  float tl = luma(texture(colorTexture, uv + vec2(-px.x,  px.y)).rgb);
  float tc = luma(texture(colorTexture, uv + vec2( 0.0,   px.y)).rgb);
  float tr = luma(texture(colorTexture, uv + vec2( px.x,  px.y)).rgb);
  float ml = luma(texture(colorTexture, uv + vec2(-px.x,  0.0)).rgb);
  float mr = luma(texture(colorTexture, uv + vec2( px.x,  0.0)).rgb);
  float bl = luma(texture(colorTexture, uv + vec2(-px.x, -px.y)).rgb);
  float bc = luma(texture(colorTexture, uv + vec2( 0.0,  -px.y)).rgb);
  float br = luma(texture(colorTexture, uv + vec2( px.x, -px.y)).rgb);
  float gx = (tr + 2.0 * mr + br) - (tl + 2.0 * ml + bl);
  float gy = (tl + 2.0 * tc + tr) - (bl + 2.0 * bc + br);
  float edge = smoothstep(0.10, 0.32, length(vec2(gx, gy)));

  // Cel shading: quantize luminance into 5 flat editorial bands, keep hue
  float lum = luma(c);
  float bands = 5.0;
  float q = (floor(lum * bands) + 0.5) / bands;
  q = mix(q, smoothstep(0.0, 1.0, q), 0.25);
  vec3 chroma = c / max(lum, 0.04);
  vec3 cel = clamp(chroma * q, 0.0, 1.0);
  cel = mix(vec3(q), cel, 1.18);

  // Slightly lifted, print-like palette
  cel = clamp((cel - 0.5) * 1.06 + 0.52, 0.0, 1.0);

  // Crisp dark ink outlines
  vec3 ink = vec3(0.035, 0.03, 0.045);
  cel = mix(cel, ink, edge * 0.88);

  // Subtle warm vignette
  vec2 d = uv * 2.0 - 1.0;
  float vig = smoothstep(0.55, 1.5, length(d));
  cel = mix(cel, cel * vec3(0.78, 0.66, 0.56), vig * 0.55);

  out_FragColor = vec4(clamp(cel, 0.0, 1.0), 1.0);
}
`;

/**
 * Attaches real WebGL PostProcessStages to the Cesium scene with graceful fallback.
 * @param {{ viewer: Cesium.Viewer, LOW_POWER: boolean, requestRender: () => void }} ctx
 */
export function createCinemaShaders(ctx) {
  const { viewer, LOW_POWER, requestRender } = ctx;
  const scene = viewer.scene;
  const stages = scene.postProcessStages;

  let active = false;
  let currentMode = 'none';
  let cinemaStage = null;
  let nvgStage = null;
  let flirStage = null;
  let crtStage = null;
  let toonStage = null;

  function configureBloom(enable) {
    try {
      const bloom = stages.bloom;
      if (!bloom) return;
      bloom.enabled = !!enable && !LOW_POWER;
      if (bloom.enabled && bloom.uniforms) {
        bloom.uniforms.glowOnly = false;
        bloom.uniforms.contrast = 114;
        bloom.uniforms.brightness = -0.36;
        bloom.uniforms.delta = 1.0;
        bloom.uniforms.sigma = 2.0;
        bloom.uniforms.stepSize = 1.0;
      }
    } catch { /* ignore on unsupported GPUs */ }
  }

  function disableAll() {
    for (const s of [cinemaStage, nvgStage, flirStage, crtStage, toonStage]) {
      if (s) s.enabled = false;
    }
    configureBloom(false);
    document.documentElement.classList.remove('webgl-shaders-active');
    active = false;
  }

  try {
    cinemaStage = stages.add(new Cesium.PostProcessStage({
      name: 'ge_cinema_hd',
      fragmentShader: CINEMA_HD_GLSL,
      uniforms: {
        u_sharpen: LOW_POWER ? 0.14 : 0.22,
        u_filmic: LOW_POWER ? 0.14 : 0.18,
        u_vignette: 0.18,
      },
    }));
    nvgStage = stages.add(new Cesium.PostProcessStage({
      name: 'ge_sensor_nvg',
      fragmentShader: NVG_GLSL,
    }));
    flirStage = stages.add(new Cesium.PostProcessStage({
      name: 'ge_sensor_flir',
      fragmentShader: FLIR_GLSL,
    }));
    crtStage = stages.add(new Cesium.PostProcessStage({
      name: 'ge_sensor_crt',
      fragmentShader: CRT_GLSL,
    }));
    toonStage = stages.add(new Cesium.PostProcessStage({
      name: 'ge_sensor_toon',
      fragmentShader: TOON_GLSL,
    }));

    nvgStage.enabled = false;
    flirStage.enabled = false;
    crtStage.enabled = false;
    toonStage.enabled = false;
    cinemaStage.enabled = true;
    configureBloom(true);

    active = true;
    document.documentElement.classList.add('webgl-shaders-active');
  } catch (err) {
    console.warn('[cinemaShaders] WebGL shader init failed, falling back to CSS filters:', err?.message || err);
    disableAll();
  }

  // If a runtime shader compile error occurs on an exotic GPU, gracefully disable WebGL stages
  try {
    scene.renderError.addEventListener((_, err) => {
      const msg = String(err?.message || err || '');
      if (active && /shader|PostProcess|fragment|webgl/i.test(msg)) {
        console.warn('[cinemaShaders] Runtime shader error, falling back to CSS:', msg);
        disableAll();
      }
    });
  } catch { /* ignore */ }

  function setMode(mode) {
    currentMode = mode || 'none';
    if (!active) return false;
    try {
      const isNone = currentMode === 'none';
      const isNvg = currentMode === 'nvg';
      const isFlir = currentMode === 'flir';
      const isCrt = currentMode === 'crt';
      const isToon = currentMode === 'toon';

      if (cinemaStage) cinemaStage.enabled = isNone;
      if (nvgStage) nvgStage.enabled = isNvg;
      if (flirStage) flirStage.enabled = isFlir;
      if (crtStage) crtStage.enabled = isCrt;
      if (toonStage) toonStage.enabled = isToon;

      // Subtle bloom in default Cinema HD and NVG (desktop only)
      configureBloom(isNone || isNvg);
      requestRender?.();
      return true;
    } catch (err) {
      console.warn('[cinemaShaders] setMode failed:', err?.message || err);
      disableAll();
      return false;
    }
  }

  return {
    isActive: () => active,
    getMode: () => currentMode,
    setMode,
    setBloomEnabled: (v) => configureBloom(v),
    disableAll,
  };
}

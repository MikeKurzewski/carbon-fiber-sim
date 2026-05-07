const state = {
  anisotropy: 72,
  reflectivity: 68,
  nonUniformity: 46,
  seed: 19,
  yaw: 12,
  pitch: -6,
  defect: 32,
  defectSize: 42,
  threshold: 58,
};

const sceneCanvas = document.querySelector("#sceneCanvas");
const analysisCanvas = document.querySelector("#analysisCanvas");
const sceneCtx = sceneCanvas.getContext("2d", { willReadFrequently: false });
const analysisCtx = analysisCanvas.getContext("2d", { willReadFrequently: false });
const controls = document.querySelectorAll("[data-setting]");
const presetButtons = document.querySelectorAll("[data-preset]");
const outputs = new Map(
  [...document.querySelectorAll("output")].map((output) => [output.id.replace("Value", ""), output])
);

let renderQueued = false;
let settleTimer = 0;
let renderMode = "quality";

const renderCaps = {
  preview: {
    sceneWidth: 300,
    analysisWidth: 120,
    dpr: 1,
  },
  quality: {
    sceneWidth: 780,
    analysisWidth: 320,
    dpr: 1,
  },
};

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function fract(value) {
  return value - Math.floor(value);
}

function mix(a, b, t) {
  return a + (b - a) * t;
}

function smoothstep(edge0, edge1, value) {
  const t = clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function hash(x, y, seed) {
  const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453;
  return fract(n);
}

function noise(x, y, seed) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = fract(x);
  const yf = fract(y);
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi, seed);
  const b = hash(xi + 1, yi, seed);
  const c = hash(xi, yi + 1, seed);
  const d = hash(xi + 1, yi + 1, seed);
  return mix(mix(a, b, u), mix(c, d, u), v);
}

function fbm(x, y, seed, octaves = 4) {
  let value = 0;
  let amplitude = 0.52;
  let frequency = 1;
  for (let i = 0; i < octaves; i += 1) {
    value += amplitude * noise(x * frequency, y * frequency, seed + i * 13.19);
    frequency *= 2.04;
    amplitude *= 0.5;
  }
  return value;
}

function resizeCanvas(canvas, context, capWidth) {
  const rect = canvas.getBoundingClientRect();
  const cap = renderCaps[renderMode];
  const dpr = cap.dpr;
  const targetWidth = Math.min(rect.width * dpr, capWidth);
  const scale = targetWidth / Math.max(rect.width, 1);
  const width = Math.max(1, Math.floor(targetWidth));
  const height = Math.max(1, Math.floor(rect.height * scale));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
    context.imageSmoothingEnabled = false;
  }
}

function normalize2(x, y) {
  const length = Math.hypot(x, y) || 1;
  return [x / length, y / length];
}

function sampleMaterial(px, py, width, height) {
  const aspect = width / height;
  const yaw = (state.yaw * Math.PI) / 180;
  const pitch = (state.pitch * Math.PI) / 180;
  const anisotropy = state.anisotropy / 100;
  const reflectivity = state.reflectivity / 100;
  const irregularity = state.nonUniformity / 100;
  const defectStrength = state.defect / 100;
  const defectRadius = mix(0.11, 0.29, state.defectSize / 100);
  const seed = state.seed;
  const noiseDetail = renderMode === "preview" ? 1 : 4;

  let u = (px / width - 0.5) * 2.18 * aspect;
  let v = (py / height - 0.5) * 2.18;
  u += Math.sin(yaw) * v * 0.13;
  v += Math.sin(pitch) * u * 0.08;

  const weaveScale = 11.5;
  let mx = u * weaveScale + Math.sin(yaw) * 1.8;
  let my = v * weaveScale + Math.sin(pitch) * 1.15;

  const broadWarp = (fbm(mx * 0.09, my * 0.09, seed, noiseDetail) - 0.5) * irregularity * 2.2;
  const crossWarp = (fbm(mx * 0.12 + 20, my * 0.11 - 7, seed, noiseDetail) - 0.5) * irregularity * 1.4;
  mx += broadWarp + Math.sin(my * 0.42 + seed) * irregularity * 0.24;
  my += crossWarp + Math.sin(mx * 0.38 - seed) * irregularity * 0.24;

  const defectNoise = fbm(u * 9 + 4, v * 9 - 8, seed + 60, noiseDetail);
  const ellipseX = u / (defectRadius * 1.46);
  const ellipseY = (v + 0.02) / (defectRadius * 0.76);
  const defectDistance = Math.hypot(ellipseX, ellipseY);
  const defectMask = smoothstep(1.25, 0.42, defectDistance + (defectNoise - 0.5) * 0.25);
  const defectRing = smoothstep(1.12, 0.92, Math.abs(defectDistance - 1));

  const cellX = Math.floor(mx);
  const cellY = Math.floor(my);
  const laneX = fract(mx);
  const laneY = fract(my);
  const widthJitter = (hash(cellX, cellY, seed) - 0.5) * irregularity * 0.24;
  const verticalTow = Math.abs(laneX - 0.5) < 0.31 + widthJitter * 0.5;
  const horizontalTow = Math.abs(laneY - 0.5) < 0.31 - widthJitter * 0.4;
  const horizontalOver = (cellX + cellY) % 2 === 0;
  const isHorizontal = horizontalTow && (!verticalTow || horizontalOver);
  const across = isHorizontal ? laneY : laneX;
  const alongCoord = isHorizontal ? mx : my;
  const acrossCoord = isHorizontal ? my : mx;
  const crown = 1 - Math.abs(across - 0.5) * 2;
  const towEdge = Math.pow(clamp(crown, 0, 1), 0.8);
  const towShadow = Math.pow(1 - clamp(crown, 0, 1), 2.2);

  const localTwist =
    (fbm(mx * 0.22 + 5, my * 0.24 - 12, seed + 5, noiseDetail) - 0.5) * irregularity * 0.58 +
    defectMask * defectStrength * 0.54;
  const baseAngle = isHorizontal ? 0 : Math.PI / 2;
  const fiberAngle = baseAngle + localTwist;
  const fiber = [Math.cos(fiberAngle), Math.sin(fiberAngle)];
  const light = normalize2(0.55 + Math.sin(yaw) * 1.05, -0.78 + Math.sin(pitch) * 0.82);
  const cameraGlance = normalize2(Math.sin(yaw) * 1.3, Math.sin(pitch) * 0.9 - 0.22);
  const lightAlign = Math.abs(fiber[0] * light[0] + fiber[1] * light[1]);
  const viewAlign = Math.abs(fiber[0] * cameraGlance[0] + fiber[1] * cameraGlance[1]);
  const microLines = Math.sin(alongCoord * 31 + fbm(mx * 1.2, my * 1.2, seed + 21, noiseDetail) * 5.8);
  const towBanding = Math.sin(acrossCoord * Math.PI * 2) * 0.5 + 0.5;
  const resinMottle = fbm(mx * 1.35 + 31, my * 1.25 - 9, seed + 30, noiseDetail);

  const directional = Math.pow(lightAlign, mix(2.6, 16, anisotropy));
  const grazingFlash = Math.pow(clamp(lightAlign * 0.7 + viewAlign * 0.55 + towEdge * 0.2 - 0.54, 0, 1), 3.2);
  const naturalVariation = (resinMottle - 0.5) * irregularity * 0.22 + microLines * 0.035;
  const defectDulling = defectMask * defectStrength * mix(0.02, 0.16, reflectivity);
  const defectHighlight = defectRing * defectStrength * reflectivity * 0.09 * (0.45 + lightAlign);
  let luminance =
    0.08 +
    towEdge * 0.095 -
    towShadow * 0.035 +
    naturalVariation +
    directional * reflectivity * anisotropy * 0.38 +
    grazingFlash * reflectivity * 0.42 -
    defectDulling +
    defectHighlight;

  luminance = clamp(luminance, 0, 1);
  const warmth = isHorizontal ? 1 : -1;
  const r = clamp(luminance * (0.86 + warmth * 0.04) + directional * 0.055, 0, 1);
  const g = clamp(luminance * (0.94 + resinMottle * 0.08) + grazingFlash * 0.03, 0, 1);
  const b = clamp(luminance * (0.99 - warmth * 0.03) + microLines * 0.01, 0, 1);

  const textureScore =
    Math.abs(naturalVariation) * 3.4 +
    irregularity * Math.abs(resinMottle - 0.5) * 1.1 +
    anisotropy * reflectivity * grazingFlash * 0.65;
  const defectScore = defectMask * defectStrength * (0.23 + reflectivity * 0.32);
  const responseScore = clamp(textureScore + defectScore, 0, 1);

  return {
    r,
    g,
    b,
    luminance,
    defectMask,
    defectDistance,
    responseScore,
  };
}

function renderOptical() {
  resizeCanvas(sceneCanvas, sceneCtx, renderCaps[renderMode].sceneWidth);
  const { width, height } = sceneCanvas;
  const image = sceneCtx.createImageData(width, height);
  const data = image.data;
  let insideLum = 0;
  let insideCount = 0;
  let outsideLum = 0;
  let outsideCount = 0;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const sample = sampleMaterial(x, y, width, height);
      const i = (y * width + x) * 4;
      data[i] = Math.round(sample.r * 255);
      data[i + 1] = Math.round(sample.g * 255);
      data[i + 2] = Math.round(sample.b * 255);
      data[i + 3] = 255;

      if (sample.defectMask > 0.45) {
        insideLum += sample.luminance;
        insideCount += 1;
      } else if (sample.defectDistance > 1.25 && sample.defectDistance < 1.75) {
        outsideLum += sample.luminance;
        outsideCount += 1;
      }
    }
  }
  sceneCtx.putImageData(image, 0, 0);

  const contrast = Math.abs(insideLum / Math.max(insideCount, 1) - outsideLum / Math.max(outsideCount, 1));
  return contrast;
}

function renderAnalysis() {
  resizeCanvas(analysisCanvas, analysisCtx, renderCaps[renderMode].analysisWidth);
  const { width, height } = analysisCanvas;
  const image = analysisCtx.createImageData(width, height);
  const data = image.data;
  const threshold = state.threshold / 100;
  let flagged = 0;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const sample = sampleMaterial(x, y, width, height);
      const score = sample.responseScore;
      const isFlagged = score > threshold;
      const base = Math.round(clamp(sample.luminance * 1.5 + score * 0.38, 0, 1) * 210);
      const i = (y * width + x) * 4;
      data[i] = isFlagged ? 210 : base;
      data[i + 1] = isFlagged ? Math.round(base * 0.38) : base;
      data[i + 2] = isFlagged ? Math.round(base * 0.32) : base + 12;
      data[i + 3] = 255;
      if (isFlagged) flagged += 1;
    }
  }

  analysisCtx.putImageData(image, 0, 0);
  return flagged / (width * height);
}

function formatValue(key, value) {
  if (key === "yaw" || key === "pitch") return `${value} deg`;
  return `${value}`;
}

function updateOutputs() {
  Object.entries(state).forEach(([key, value]) => {
    const output = outputs.get(key);
    if (output) output.textContent = formatValue(key, value);
  });
  document.querySelector("#cameraReadout").textContent = `yaw ${state.yaw} deg / pitch ${state.pitch} deg`;
}

function updateNarrative(contrast, flaggedRatio) {
  const clutter =
    state.nonUniformity * 0.44 +
    state.reflectivity * 0.24 +
    state.anisotropy * 0.2 +
    Math.abs(state.yaw) * 0.45;
  const angleSensitivity = state.reflectivity * state.anisotropy * 0.007 + Math.abs(state.yaw - state.pitch) * 0.72;
  const contrastPercent = contrast * 100;
  const hard = contrastPercent < 4.2 && clutter > 45;
  const glare = state.reflectivity > 65 && state.anisotropy > 60;
  const thresholdMiss = flaggedRatio < 0.04 && state.defect > 20;
  const summary = hard
    ? "The defect is present, but its contrast sits inside normal weave variation. A detector tuned lower will also flag healthy tow texture."
    : glare
      ? "Changing the viewing angle moves bright bands across the sheet, so the same material can look normal or suspicious between captures."
      : thresholdMiss
        ? "The threshold is rejecting most of the central flaw along with the background variation."
        : "The response map shows how texture, glare, and the defect can occupy similar brightness ranges.";

  document.querySelector("#contrastMetric").textContent = `${contrastPercent.toFixed(1)}%`;
  document.querySelector("#clutterMetric").textContent = `${Math.round(clutter)}`;
  document.querySelector("#angleMetric").textContent = `${Math.round(angleSensitivity)}`;
  document.querySelector("#detectionReadout").textContent = `${(flaggedRatio * 100).toFixed(1)}% flagged`;
  document.querySelector("#summaryText").textContent = summary;
}

function render() {
  renderQueued = false;
  updateOutputs();
  const contrast = renderOptical();
  const flaggedRatio = renderAnalysis();
  updateNarrative(contrast, flaggedRatio);
}

function requestRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(render);
}

function requestInteractiveRender() {
  renderMode = "preview";
  requestRender();
  window.clearTimeout(settleTimer);
  settleTimer = window.setTimeout(() => {
    renderMode = "quality";
    requestRender();
  }, 300);
}

function applyPreset(name) {
  const presets = {
    clean: {
      anisotropy: 40,
      reflectivity: 42,
      nonUniformity: 14,
      seed: 7,
      yaw: 0,
      pitch: 0,
      defect: 0,
      defectSize: 42,
      threshold: 58,
    },
    hard: {
      anisotropy: 86,
      reflectivity: 82,
      nonUniformity: 66,
      seed: 31,
      yaw: 18,
      pitch: -9,
      defect: 30,
      defectSize: 40,
      threshold: 61,
    },
  };
  Object.assign(state, presets[name]);
  controls.forEach((input) => {
    input.value = state[input.dataset.setting];
  });
  renderMode = "quality";
  requestRender();
}

controls.forEach((input) => {
  input.addEventListener("input", () => {
    state[input.dataset.setting] = Number(input.value);
    requestInteractiveRender();
  });
});

presetButtons.forEach((button) => {
  button.addEventListener("click", () => applyPreset(button.dataset.preset));
});

const observer = new ResizeObserver(requestRender);
observer.observe(sceneCanvas);
observer.observe(analysisCanvas);
window.addEventListener("resize", requestRender);

requestRender();

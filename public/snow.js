// Lightweight, realistic multi-depth snow canvas engine for MedX.
// Adapts automatically to light/dark themes and respects prefers-reduced-motion.

let canvas = null;
let ctx = null;
let rafId = null;
let flakes = [];
let width = 0;
let height = 0;
let running = false;
let darkMode = false;
let time = 0;

function rand(min, max) {
  return min + Math.random() * (max - min);
}

function makeFlake(initial = false) {
  // Depth layer: 0 = far/tiny, 1 = mid, 2 = near/soft bokeh
  const depth = Math.random();
  const radius = depth < 0.55 ? rand(0.9, 1.8) : depth < 0.88 ? rand(1.9, 3.1) : rand(3.2, 5.2);
  const speedY = 0.25 + depth * 0.95 + rand(0, 0.25);
  const driftAmp = 0.2 + depth * 0.55;
  const driftFreq = rand(0.4, 1.2);
  const opacity = depth < 0.5 ? rand(0.22, 0.45) : depth < 0.85 ? rand(0.38, 0.68) : rand(0.2, 0.42);
  return {
    x: rand(0, width),
    y: initial ? rand(0, height) : rand(-40, -5),
    r: radius,
    vy: speedY,
    vxBase: rand(-0.18, 0.18),
    amp: driftAmp,
    freq: driftFreq,
    phase: rand(0, Math.PI * 2),
    o: opacity,
    soft: depth >= 0.85,
  };
}

function resize() {
  if (!canvas) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  width = window.innerWidth;
  height = window.innerHeight;
  canvas.width = Math.floor(width * dpr);
  canvas.height = Math.floor(height * dpr);
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const count = Math.min(110, Math.max(42, Math.floor((width * height) / 14000)));
  if (flakes.length === 0) {
    flakes = Array.from({ length: count }, () => makeFlake(true));
  } else if (flakes.length < count) {
    while (flakes.length < count) flakes.push(makeFlake(true));
  } else {
    flakes.length = count;
  }
}

function draw() {
  if (!running || !ctx) return;
  time += 0.014;
  ctx.clearRect(0, 0, width, height);

  // Subtle icy-blue tint in light mode so snow is visibly crisp yet refined.
  // Soft glowing pearl-white in dark mode.
  const baseRgb = darkMode ? '235, 244, 255' : '115, 168, 204';
  const coreRgb = darkMode ? '255, 255, 255' : '255, 255, 255';

  for (let i = 0; i < flakes.length; i++) {
    const f = flakes[i];
    f.y += f.vy;
    f.x += f.vxBase + Math.sin(time * f.freq + f.phase) * f.amp;

    if (f.y > height + 12) {
      flakes[i] = makeFlake(false);
      continue;
    }
    if (f.x < -12) f.x = width + 10;
    if (f.x > width + 12) f.x = -10;

    if (f.soft) {
      const grad = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.r * 1.9);
      grad.addColorStop(0, `rgba(${coreRgb}, ${Math.min(1, f.o * 1.15)})`);
      grad.addColorStop(0.45, `rgba(${baseRgb}, ${f.o * 0.72})`);
      grad.addColorStop(1, `rgba(${baseRgb}, 0)`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r * 1.9, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = `rgba(${baseRgb}, ${darkMode ? f.o : f.o * 0.85})`;
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ctx.fill();
      if (!darkMode && f.r > 1.6) {
        ctx.fillStyle = `rgba(${coreRgb}, ${f.o * 0.6})`;
        ctx.beginPath();
        ctx.arc(f.x - 0.3, f.y - 0.3, f.r * 0.55, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  rafId = requestAnimationFrame(draw);
}

export function setSnowTheme(isDark) {
  darkMode = Boolean(isDark);
}

export function startSnow(isDark = false) {
  darkMode = Boolean(isDark);
  if (running) return;
  if (!canvas) {
    canvas = document.getElementById('snow-canvas');
    if (!canvas) return;
    ctx = canvas.getContext('2d');
    window.addEventListener('resize', resize, { passive: true });
  }
  canvas.style.opacity = '1';
  resize();
  running = true;
  rafId = requestAnimationFrame(draw);
}

export function stopSnow() {
  running = false;
  if (rafId) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
  if (ctx && canvas) {
    ctx.clearRect(0, 0, width, height);
    canvas.style.opacity = '0';
  }
}

export function getSavedSnow() {
  try {
    const saved = localStorage.getItem('medx_snow');
    if (saved === '0') return false;
    if (saved === '1') return true;
  } catch {}
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    return false;
  }
  return true;
}

export function saveSnow(enabled) {
  try {
    localStorage.setItem('medx_snow', enabled ? '1' : '0');
  } catch {}
}

(() => {
  "use strict";

  // Output sizes, keyed by height:width. Instagram's working width is 1080px.
  const SIZES = {
    "1:1": [1080, 1080],
    "5:4": [1080, 1350],
    "16:9": [1080, 1920]
  };

  const STORAGE_KEY = "kno-instapost-v1";
  const MAX_PHOTOS = 4;
  const SAVE_STEP = 5;

  const DEFAULTS = {
    mode: "ba",
    ratio: "5:4",
    baArrange: "",
    baSwap: false,
    showLayout: "",
    gap: 22,
    rounded: false,
    frame: false,
    frameColor: "black",
    frameWidth: 26,
    labelStyle: "corner",
    labelBefore: "Before",
    labelAfter: "After",
    labelSize: 30,
    labelFont: "modern",
    labelColor: "",
    caption: "",
    placement: "between",
    captionFont: "serif",
    captionSize: 72,
    captionColor: "",
    handle: "",
    handleFont: "modern",
    handleSize: 30,
    handleColor: "",
    showHandle: true,
    grid: false,
    gridRatio: "5:4",
    gridLayout: "3x2",
    gridTurn: "portrait",
    gridSpacing: "spaced",
    gridGap: 16,
    gridRounded: false,
    gridText: "",
    gridTextPos: "bottom",
    gridTextBack: "shadow",
    gridFont: "serif",
    gridTextSize: 84,
    gridTextColor: "",
    gridHandle: true,
    style: "eggshell",
    customBg: "#e6d9c6",
    customTexture: "paper"
  };

  // Everything a preset remembers. The handle is saved separately and stays put.
  const PRESET_KEYS = Object.keys(DEFAULTS).filter((k) => k !== "handle" && k !== "grid");

  // Starting label size for each label style, applied when the style changes.
  const LABEL_SIZES = { vertical: 34, overlay: 64, corner: 30, below: 34, badge: 26 };

  // RoseWave's classic frames: photos of Prodigi's frames, cut by RoseWave's make_frames.py so each side is about
  // 40px thick and the opening is clear. s is how thick each side is in the picture (top, right, bottom, left), so the
  // corners are drawn as photographed and only the sides stretch. color stands in while the picture loads.
  const FRAMES = {
    black: { name: "Black", s: [40, 40, 40, 40], color: "#1f1b1c" },
    white: { name: "White", s: [41, 39, 40, 41], color: "#f1eee8" },
    natural: { name: "Natural", s: [41, 39, 40, 41], color: "#c79a6b" },
    brown: { name: "Brown", s: [39, 40, 40, 41], color: "#5a3a26" },
    darkgrey: { name: "Dark grey", s: [40, 40, 40, 40], color: "#4a4a4a" },
    lightgrey: { name: "Light grey", s: [40, 38, 39, 43], color: "#b9b9b6" },
    gold: { name: "Gold", s: [39, 41, 41, 39], color: "#b8933f" },
    silver: { name: "Silver", s: [41, 37, 41, 40], color: "#bfc2c4" }
  };
  const frameImages = {};
  function frameImage(id) {
    if (!frameImages[id]) {
      const img = new Image();
      img.onload = () => update();
      img.src = `frames/${id}.webp`;
      frameImages[id] = img;
    }
    return frameImages[id];
  }

  const EMOJIS = ["✨", "🤍", "💕", "🌸", "💫", "🔥", "😍", "👏", "🖤", "🌿", "👇", "➡️"];

  const state = { ...DEFAULTS, ...loadPrefs() };
  // Every photo picked: { img, thumb, zoom, ox, oy, rot }.
  const POOL_MAX = 12;
  const pool = [];
  // The spots on the post. Before & After uses them as Before A, After A, Before B, After B;
  // Showcase as photos 1 to 4.
  const buckets = [null, null, null, null];
  const BUCKETS = {
    ba: [
      { role: "before", pair: 0, name: "Before A" },
      { role: "after", pair: 0, name: "After A" },
      { role: "before", pair: 1, name: "Before B" },
      { role: "after", pair: 1, name: "After B" }
    ],
    showcase: [1, 2, 3, 4].map((n) => ({ role: null, pair: 0, name: `Photo ${n}` }))
  };
  let textureImage = null;
  let textureVersion = 0;
  let step = 0;

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const canvas = $("#canvas");
  const ctx = canvas.getContext("2d");
  const exportImg = $("#export-img");
  // Where each slot landed on the last render, for dragging and pinching.
  let cells = [];

  // ---------- Persistence ----------

  function loadPrefs() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
      const prefs = {};
      for (const key of Object.keys(DEFAULTS)) {
        if (key in saved && typeof saved[key] === typeof DEFAULTS[key]) prefs[key] = saved[key];
      }
      if (!SIZES[prefs.ratio]) delete prefs.ratio;
      if (!SIZES[prefs.gridRatio]) delete prefs.gridRatio;
      if (prefs.frameColor && !FRAMES[prefs.frameColor]) delete prefs.frameColor;
      return prefs;
    } catch {
      return {};
    }
  }

  let saveTimer = 0;
  function savePrefs() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      } catch {
        // Private browsing or storage disabled: settings just won't persist.
      }
    }, 300);
  }

  // ---------- Texture painters ----------

  function mulberry32(seed) {
    return () => {
      seed |= 0;
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function fill(c, w, h, color) {
    c.fillStyle = color;
    c.fillRect(0, 0, w, h);
  }

  function gradient(c, w, h, top, bottom) {
    const g = c.createLinearGradient(0, 0, w * 0.35, h);
    g.addColorStop(0, top);
    g.addColorStop(1, bottom);
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
  }

  function glow(c, x, y, r, rgb, alpha) {
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${rgb},${alpha})`);
    g.addColorStop(1, `rgba(${rgb},0)`);
    c.fillStyle = g;
    c.fillRect(x - r, y - r, r * 2, r * 2);
  }

  function mottle(c, w, h, rng, rgb, alpha, count) {
    const m = Math.max(w, h);
    for (let i = 0; i < count; i++) {
      glow(c, rng() * w, rng() * h, m * (0.12 + rng() * 0.3), rgb, alpha * (0.5 + rng()));
    }
  }

  function vignette(c, w, h, alpha) {
    const g = c.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.hypot(w, h) * 0.6);
    g.addColorStop(0, "rgba(0,0,0,0)");
    g.addColorStop(1, `rgba(0,0,0,${alpha})`);
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
  }

  function fibers(c, w, h, rng, rgbDark, rgbLight, density) {
    const s = w / 1080;
    const count = Math.round(density * (w * h) / (1080 * 1350));
    c.lineCap = "round";
    for (let i = 0; i < count; i++) {
      const x = rng() * w;
      const y = rng() * h;
      const len = (4 + rng() * 16) * s;
      const a = rng() * Math.PI * 2;
      const dark = rng() < 0.6;
      c.strokeStyle = `rgba(${dark ? rgbDark : rgbLight},${0.05 + rng() * 0.08})`;
      c.lineWidth = (0.5 + rng() * 0.8) * s;
      c.beginPath();
      c.moveTo(x, y);
      c.quadraticCurveTo(x + Math.cos(a + 0.6) * len * 0.5, y + Math.sin(a + 0.6) * len * 0.5, x + Math.cos(a) * len, y + Math.sin(a) * len);
      c.stroke();
    }
  }

  function linen(c, w, h, rng, rgb, alpha) {
    const s = Math.max(1, w / 1080);
    for (let y = 0; y < h; y += 2 * s) {
      c.fillStyle = `rgba(${rgb},${alpha * rng()})`;
      c.fillRect(0, y, w, s);
    }
    for (let x = 0; x < w; x += 2 * s) {
      c.fillStyle = `rgba(${rgb},${alpha * rng()})`;
      c.fillRect(x, 0, s, h);
    }
  }

  function speckle(c, w, h, rng, rgb, alpha, density, maxR) {
    const s = w / 1080;
    const count = Math.round(density * (w * h) / (1080 * 1350));
    for (let i = 0; i < count; i++) {
      c.fillStyle = `rgba(${rgb},${alpha * (0.3 + rng() * 0.7)})`;
      c.beginPath();
      c.arc(rng() * w, rng() * h, (0.4 + rng() * maxR) * s, 0, Math.PI * 2);
      c.fill();
    }
  }

  // Lime plaster: broad, soft trowel sweeps lighter and darker than the wall, then a fine grit.
  function plaster(c, w, h, rng, dark, light, alpha) {
    const s = w / 1080;
    const count = Math.round((140 * (w * h)) / (1080 * 1350));
    for (let i = 0; i < count; i++) {
      const x = rng() * w;
      const y = rng() * h;
      const r = (60 + rng() * 220) * s;
      c.save();
      c.translate(x, y);
      c.rotate(rng() * Math.PI);
      c.scale(1, 0.25 + rng() * 0.35);
      const g = c.createRadialGradient(0, 0, 0, 0, 0, r);
      g.addColorStop(0, `rgba(${rng() < 0.5 ? dark : light},${alpha * (0.4 + rng() * 0.6)})`);
      g.addColorStop(1, `rgba(${dark},0)`);
      c.fillStyle = g;
      c.beginPath();
      c.arc(0, 0, r, 0, Math.PI * 2);
      c.fill();
      c.restore();
    }
  }

  // Wood: upright boards, each its own shade, with wavy grain lines along them, the odd knot, and a seam between.
  function wood(c, w, h, rng, base, dark) {
    const s = w / 1080;
    const boards = 5;
    const bw = w / boards;
    const [r0, g0, b0] = base;
    for (let i = 0; i < boards; i++) {
      const x0 = i * bw;
      const shade = 0.88 + rng() * 0.22;
      c.save();
      c.beginPath();
      c.rect(x0, 0, bw, h);
      c.clip();
      c.fillStyle = `rgb(${Math.min(255, r0 * shade)},${Math.min(255, g0 * shade)},${Math.min(255, b0 * shade)})`;
      c.fillRect(x0, 0, bw, h);
      const lines = 70;
      const phase = rng() * 10;
      for (let k = 0; k < lines; k++) {
        const gx = x0 + rng() * bw;
        const amp = (2 + rng() * 8) * s;
        const freq = (0.002 + rng() * 0.004) / s;
        c.strokeStyle = `rgba(${dark},${0.04 + rng() * 0.12})`;
        c.lineWidth = (0.5 + rng() * 2.2) * s;
        c.beginPath();
        for (let y = -20 * s; y <= h + 20 * s; y += 18 * s) {
          const xx = gx + Math.sin(y * freq + phase + k * 0.13) * amp;
          if (y < 0) c.moveTo(xx, y);
          else c.lineTo(xx, y);
        }
        c.stroke();
      }
      if (rng() < 0.6) {
        const kx = x0 + bw * (0.25 + rng() * 0.5);
        const ky = h * (0.1 + rng() * 0.8);
        for (let ring = 1; ring <= 6; ring++) {
          c.strokeStyle = `rgba(${dark},${0.22 - ring * 0.025})`;
          c.lineWidth = 1.4 * s;
          c.beginPath();
          c.ellipse(kx, ky, ring * 3.2 * s, ring * 9 * s, 0, 0, Math.PI * 2);
          c.stroke();
        }
      }
      c.restore();
      c.fillStyle = `rgba(${dark},0.45)`;
      c.fillRect(x0 - 1.5 * s, 0, 3 * s, h);
      c.fillStyle = "rgba(255,255,255,0.08)";
      c.fillRect(x0 + 1.5 * s, 0, 2 * s, h);
    }
  }

  function noise(c, w, h, rng, amount) {
    const data = c.getImageData(0, 0, w, h);
    const px = data.data;
    for (let i = 0; i < px.length; i += 4) {
      const n = (rng() - 0.5) * amount;
      px[i] += n;
      px[i + 1] += n;
      px[i + 2] += n;
    }
    c.putImageData(data, 0, 0);
  }

  function hexToRgb(hex) {
    const v = parseInt(hex.slice(1), 16);
    return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
  }

  function isLight(hex) {
    const [r, g, b] = hexToRgb(hex);
    return 0.299 * r + 0.587 * g + 0.114 * b > 150;
  }

  function mixHex(hex, toward, amount) {
    const a = hexToRgb(hex);
    const b = hexToRgb(toward);
    const m = a.map((v, i) => Math.round(v + (b[i] - v) * amount));
    return `rgb(${m.join(",")})`;
  }

  function drawCoverImage(c, img, x, y, w, h) {
    const scale = Math.max(w / img.width, h / img.height);
    const dw = img.width * scale;
    const dh = img.height * scale;
    c.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  }

  const STYLES = {
    eggshell: {
      name: "Eggshell",
      text: "#3d352d",
      sub: "#6f655b",
      pill: "rgba(244,239,229,0.94)",
      placeholder: "rgba(120,100,80,0.08)",
      light: true,
      paint(c, w, h, rng) {
        fill(c, w, h, "#f2ece0");
        mottle(c, w, h, rng, "165,140,105", 0.035, 26);
        fibers(c, w, h, rng, "120,100,75", "255,255,250", 1400);
        noise(c, w, h, rng, 10);
      }
    },
    moody: {
      name: "Dark & moody",
      text: "#efe5d8",
      sub: "#b3a698",
      pill: "rgba(28,25,28,0.88)",
      placeholder: "rgba(255,255,255,0.06)",
      light: false,
      paint(c, w, h, rng) {
        gradient(c, w, h, "#2b262a", "#121013");
        glow(c, w * 0.15, h * 0.08, Math.max(w, h) * 0.6, "190,145,110", 0.13);
        mottle(c, w, h, rng, "0,0,0", 0.12, 14);
        vignette(c, w, h, 0.55);
        noise(c, w, h, rng, 18);
      }
    },
    spring: {
      name: "Spring",
      text: "#6b3644",
      sub: "#97697a",
      pill: "rgba(248,232,230,0.94)",
      placeholder: "rgba(160,80,100,0.08)",
      light: true,
      paint(c, w, h, rng) {
        gradient(c, w, h, "#f8e8e4", "#efd9e2");
        const m = Math.max(w, h);
        const tints = ["243,190,203", "232,214,240", "250,214,196", "214,232,214"];
        for (let i = 0; i < 12; i++) {
          const edge = rng() < 0.5 ? rng() * 0.18 : 0.82 + rng() * 0.18;
          const x = (i % 2 ? edge : rng()) * w;
          const y = (i % 2 ? rng() : edge) * h;
          glow(c, x, y, m * (0.08 + rng() * 0.14), tints[i % tints.length], 0.55);
        }
        noise(c, w, h, rng, 8);
      }
    },
    summer: {
      name: "Summer",
      text: "#7a3d1e",
      sub: "#a56a48",
      pill: "rgba(251,232,207,0.94)",
      placeholder: "rgba(170,100,50,0.08)",
      light: true,
      paint(c, w, h, rng) {
        gradient(c, w, h, "#fcebd0", "#f4c6a3");
        glow(c, w * 0.88, h * 0.06, Math.max(w, h) * 0.55, "255,247,220", 0.75);
        mottle(c, w, h, rng, "230,150,100", 0.05, 12);
        speckle(c, w, h, rng, "190,130,80", 0.12, 900, 1.2);
        noise(c, w, h, rng, 9);
      }
    },
    autumn: {
      name: "Autumn",
      text: "#f6e2c4",
      sub: "#ddb68f",
      pill: "rgba(84,40,24,0.9)",
      placeholder: "rgba(255,220,180,0.08)",
      light: false,
      paint(c, w, h, rng) {
        gradient(c, w, h, "#8d4b2c", "#4a2416");
        glow(c, w * 0.1, h * 0.05, Math.max(w, h) * 0.6, "235,160,85", 0.25);
        mottle(c, w, h, rng, "60,20,10", 0.12, 14);
        speckle(c, w, h, rng, "240,190,120", 0.18, 1200, 1.4);
        vignette(c, w, h, 0.35);
        noise(c, w, h, rng, 16);
      }
    },
    winter: {
      name: "Winter",
      text: "#2e3c4c",
      sub: "#617385",
      pill: "rgba(236,241,245,0.94)",
      placeholder: "rgba(60,90,120,0.08)",
      light: true,
      paint(c, w, h, rng) {
        gradient(c, w, h, "#eef2f5", "#cfdae4");
        mottle(c, w, h, rng, "255,255,255", 0.25, 16);
        speckle(c, w, h, rng, "255,255,255", 0.9, 1400, 2.4);
        speckle(c, w, h, rng, "120,145,170", 0.08, 800, 1);
        noise(c, w, h, rng, 7);
      }
    },
    plaster: {
      name: "Plaster",
      text: "#3b342d",
      sub: "#6e6458",
      pill: "rgba(240,234,224,0.94)",
      placeholder: "rgba(110,95,80,0.08)",
      light: true,
      paint(c, w, h, rng) {
        fill(c, w, h, "#e7ded1");
        plaster(c, w, h, rng, "150,128,104", "255,252,246", 0.22);
        mottle(c, w, h, rng, "140,118,95", 0.03, 18);
        speckle(c, w, h, rng, "120,100,80", 0.1, 1600, 0.9);
        noise(c, w, h, rng, 12);
      }
    },
    wood: {
      name: "Wood",
      text: "#fbf0e0",
      sub: "#ead2b4",
      pill: "rgba(70,42,24,0.88)",
      placeholder: "rgba(255,235,210,0.08)",
      light: false,
      paint(c, w, h, rng) {
        wood(c, w, h, rng, [168, 117, 74], "70,38,18");
        vignette(c, w, h, 0.3);
        noise(c, w, h, rng, 12);
      }
    },
    custom: {
      name: "Your own",
      get text() { return isLight(state.customBg) ? "#2f2924" : "#f4ede3"; },
      get sub() { return isLight(state.customBg) ? "#5e554c" : "#cfc5b8"; },
      get pill() { return mixHex(state.customBg, isLight(state.customBg) ? "#ffffff" : "#000000", 0.15); },
      get placeholder() { return isLight(state.customBg) ? "rgba(0,0,0,0.07)" : "rgba(255,255,255,0.07)"; },
      get light() { return isLight(state.customBg); },
      paint(c, w, h, rng) {
        const bg = state.customBg;
        fill(c, w, h, bg);
        const dark = isLight(bg) ? "0,0,0" : "255,255,255";
        switch (state.customTexture) {
          case "paper":
            mottle(c, w, h, rng, dark, 0.03, 24);
            fibers(c, w, h, rng, dark, "255,255,255", 1400);
            noise(c, w, h, rng, 10);
            break;
          case "linen":
            linen(c, w, h, rng, dark, 0.07);
            noise(c, w, h, rng, 6);
            break;
          case "grain":
            noise(c, w, h, rng, 22);
            break;
          case "speckle":
            speckle(c, w, h, rng, dark, 0.22, 2600, 1.6);
            noise(c, w, h, rng, 6);
            break;
          case "plaster":
            plaster(c, w, h, rng, dark, "255,255,255", 0.1);
            noise(c, w, h, rng, 10);
            break;
          case "wood":
            wood(c, w, h, rng, hexToRgb(bg), "40,22,10");
            noise(c, w, h, rng, 10);
            break;
          case "image":
            if (textureImage) drawCoverImage(c, textureImage, 0, 0, w, h);
            break;
        }
      }
    }
  };

  const bgCache = new Map();
  function background(w, h) {
    const key = state.style === "custom"
      ? `custom|${w}x${h}|${state.customBg}|${state.customTexture}|${textureVersion}`
      : `${state.style}|${w}x${h}`;
    let bg = bgCache.get(key);
    if (!bg) {
      if (bgCache.size > 12) bgCache.clear();
      bg = document.createElement("canvas");
      bg.width = w;
      bg.height = h;
      STYLES[state.style].paint(bg.getContext("2d"), w, h, mulberry32(20261018));
      bgCache.set(key, bg);
    }
    return bg;
  }

  // ---------- Fonts and text ----------

  const EMOJI_FONTS = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji"';

  // One font list shared by the caption, the handle and the labels so they can match.
  // scale evens out how large each face looks at the same size.
  const FONTS = {
    serif: { name: "Elegant", family: '"Playfair Display"', weight: 500, scale: 1, fallback: "Georgia, serif" },
    classic: { name: "Classic", family: '"Cormorant Garamond"', weight: 600, scale: 1.14, fallback: "Georgia, serif" },
    sans: { name: "Clean", family: "Montserrat", weight: 600, scale: 0.94, fallback: "system-ui, sans-serif", spacing: 0.04 },
    modern: { name: "Modern", family: "Inter", weight: 500, scale: 1, fallback: "system-ui, sans-serif", spacing: 0.03 },
    bold: { name: "Bold", family: '"Bebas Neue"', weight: 400, scale: 1.22, fallback: "Impact, sans-serif", spacing: 0.05 },
    script: { name: "Script", family: '"Great Vibes"', weight: 400, scale: 1.3, fallback: "cursive", script: true },
    type: { name: "Typewriter", family: '"Courier Prime"', weight: 400, scale: 1, fallback: "ui-monospace, monospace" }
  };

  function fontOf(key) {
    return FONTS[key] || FONTS.serif;
  }

  function fontString(key, size, weight) {
    const f = fontOf(key);
    return `${weight || f.weight} ${Math.round(size * f.scale)}px ${f.family}, ${EMOJI_FONTS}, ${f.fallback}`;
  }

  function wrapLines(c, text, maxWidth) {
    const lines = [];
    for (const para of text.split(/\r?\n/)) {
      const words = para.split(/\s+/).filter(Boolean);
      if (!words.length) continue;
      let line = words[0];
      for (const word of words.slice(1)) {
        const test = `${line} ${word}`;
        if (c.measureText(test).width <= maxWidth) line = test;
        else {
          lines.push(line);
          line = word;
        }
      }
      lines.push(line);
    }
    return lines;
  }

  function roundRect(c, x, y, w, h, r) {
    c.beginPath();
    if (c.roundRect) c.roundRect(x, y, w, h, r);
    else c.rect(x, y, w, h);
  }

  function setSpacing(c, value) {
    if ("letterSpacing" in c) c.letterSpacing = value;
  }

  function handleText() {
    const h = state.handle.trim().replace(/^@+/, "");
    return state.showHandle && h ? `@${h}` : "";
  }

  // The color actually used for a color setting, falling back to the style's own.
  function colorFor(key) {
    if (state[key]) return state[key];
    const st = STYLES[state.style];
    if (key === "captionColor") return st.text;
    if (key === "handleColor") return st.sub;
    if (key === "labelColor") {
      if (state.labelStyle === "overlay" || state.labelStyle === "corner") return "#ffffff";
      if (state.labelStyle === "badge") return "#2e2924";
      return st.text;
    }
    if (key === "customBg") return state.customBg;
    if (key === "gridTextColor") return "#ffffff";
    return st.text;
  }

  function labelText(role) {
    const text = (role === "after" ? state.labelAfter : state.labelBefore).trim();
    const caps = ["vertical", "corner", "badge"].includes(state.labelStyle) && !fontOf(state.labelFont).script;
    return caps ? text.toUpperCase() : text;
  }

  function labelSpacing() {
    if (fontOf(state.labelFont).script) return "0px";
    return ["vertical", "corner", "badge"].includes(state.labelStyle) ? "0.18em" : `${fontOf(state.labelFont).spacing || 0}em`;
  }

  // ---------- Layout ----------

  // A layout is a small tree: leaves are photo slots, branches split a box into a
  // row or a column. Weights let a featured photo take more room.
  const L = (slot) => ({ slot });
  const S = (dir, children, weights) => ({ dir, children, weights });

  const SHOWCASE_LAYOUTS = {
    1: { single: L(0) },
    2: { side: S("row", [L(0), L(1)]), stack: S("col", [L(0), L(1)]) },
    3: {
      heroL: S("row", [L(0), S("col", [L(1), L(2)])], [1.35, 1]),
      heroT: S("col", [L(0), S("row", [L(1), L(2)])], [1.35, 1]),
      row3: S("row", [L(0), L(1), L(2)]),
      col3: S("col", [L(0), L(1), L(2)])
    },
    4: {
      grid: S("col", [S("row", [L(0), L(1)]), S("row", [L(2), L(3)])]),
      heroL: S("row", [L(0), S("col", [L(1), L(2), L(3)])], [1.6, 1]),
      heroT: S("col", [L(0), S("row", [L(1), L(2), L(3)])], [1.6, 1]),
      row4: S("row", [L(0), L(1), L(2), L(3)])
    }
  };

  const LAYOUT_NAMES = {
    single: "Full frame",
    side: "Side by side",
    stack: "Stacked",
    heroL: "Feature left",
    heroT: "Feature top",
    row3: "Three across",
    col3: "Three down",
    grid: "Grid",
    row4: "Four across"
  };

  function defaultShowLayout(n) {
    const tall = state.ratio === "16:9";
    return { 1: "single", 2: tall ? "stack" : "side", 3: tall ? "heroT" : "heroL", 4: "grid" }[n];
  }

  function showLayoutKey(n) {
    return SHOWCASE_LAYOUTS[n][state.showLayout] ? state.showLayout : defaultShowLayout(n);
  }

  function baArrange() {
    return state.baArrange || (state.ratio === "16:9" ? "rows" : "cols");
  }

  // The frames on the post. Pair A always shows (empty frames say what goes there);
  // pair B and Showcase frames only appear once filled.
  function slots() {
    if (state.mode === "ba") {
      const list = [];
      buckets.forEach((photo, i) => {
        const spec = BUCKETS.ba[i];
        if (photo || spec.pair === 0) list.push({ photo, role: spec.role });
      });
      return list;
    }
    const list = buckets.filter(Boolean).map((photo) => ({ photo, role: null }));
    return list.length ? list : [{ photo: null, role: null }];
  }

  // Builds the layout tree and, for Before & After, the before/after groups in display order.
  function buildLayout(list) {
    if (state.mode !== "ba") {
      const n = list.length;
      return { tree: SHOWCASE_LAYOUTS[n][showLayoutKey(n)], groups: [] };
    }
    const groups = ["before", "after"]
      .map((role) => ({ role, slots: list.map((s, i) => (s.role === role ? i : -1)).filter((i) => i >= 0) }))
      .filter((g) => g.slots.length);
    if (state.baSwap) groups.reverse();
    const cols = baArrange() === "cols";
    const nodes = groups.map((g) => (g.slots.length === 1 ? L(g.slots[0]) : S(cols ? "col" : "row", g.slots.map(L))));
    return { tree: nodes.length === 1 ? nodes[0] : S(cols ? "row" : "col", nodes), groups };
  }

  function placeTree(node, r, gap, out) {
    if ("slot" in node) {
      out[node.slot] = { x: r.x, y: r.y, w: r.w, h: r.h };
      return;
    }
    const n = node.children.length;
    const weights = node.weights || node.children.map(() => 1);
    const total = weights.reduce((a, b) => a + b, 0);
    const span = (node.dir === "row" ? r.w : r.h) - gap * (n - 1);
    let pos = node.dir === "row" ? r.x : r.y;
    node.children.forEach((child, i) => {
      const size = (span * weights[i]) / total;
      const box = node.dir === "row" ? { x: pos, y: r.y, w: size, h: r.h } : { x: r.x, y: pos, w: r.w, h: size };
      placeTree(child, box, gap, out);
      pos += size + gap;
    });
  }

  function bbox(rects) {
    const x = Math.min(...rects.map((r) => r.x));
    const y = Math.min(...rects.map((r) => r.y));
    return {
      x,
      y,
      w: Math.max(...rects.map((r) => r.x + r.w)) - x,
      h: Math.max(...rects.map((r) => r.y + r.h)) - y
    };
  }

  // ---------- Composition ----------

  function labelsOn() {
    return state.mode === "ba" && state.labelStyle !== "none";
  }

  // The photo is rotated about its frame's centre and scaled so it always covers the frame.
  // Offsets (ox, oy) run from -1 to 1 across the overflow, measured along the rotated photo.
  function photoPlacement(photo, cell) {
    const img = photo.img;
    const angle = (photo.rot * Math.PI) / 180;
    const cos = Math.abs(Math.cos(angle));
    const sin = Math.abs(Math.sin(angle));
    const ew = cell.w * cos + cell.h * sin;
    const eh = cell.w * sin + cell.h * cos;
    const scale = Math.max(ew / img.width, eh / img.height) * photo.zoom;
    const dw = img.width * scale;
    const dh = img.height * scale;
    const overX = dw - ew;
    const overY = dh - eh;
    return {
      cx: cell.x + cell.w / 2,
      cy: cell.y + cell.h / 2,
      angle,
      x: -ew / 2 - (overX / 2) * (1 + photo.ox),
      y: -eh / 2 - (overY / 2) * (1 + photo.oy),
      dw,
      dh,
      overX,
      overY
    };
  }

  function render() {
    if (state.grid) {
      renderGrid();
      return;
    }
    const [W, H] = SIZES[state.ratio];
    if (canvas.width !== W || canvas.height !== H) {
      canvas.width = W;
      canvas.height = H;
    }
    const st = STYLES[state.style];
    const c = ctx;
    c.save();
    c.drawImage(background(W, H), 0, 0);

    const P = Math.round(W * 0.055);
    const gap = state.gap;
    const textGap = Math.round(W * 0.03);
    let top = P;
    let bottom = H - P;

    const handle = handleText();
    const hs = state.handleSize * fontOf(state.handleFont).scale;
    if (handle) bottom = H - P * 0.6 - hs * 2.2;

    const list = slots();
    const { tree, groups } = buildLayout(list);
    const ls = state.labelSize * fontOf(state.labelFont).scale;
    const labels = labelsOn() ? state.labelStyle : "none";

    const caption = state.caption.trim();
    const size = state.captionSize;
    c.font = fontString(state.captionFont, size);
    const lineH = size * (fontOf(state.captionFont).script ? 1.35 : 1.22);
    // "Middle" becomes a band between two stacked halves, or a pill over the centre otherwise.
    const band = state.placement === "between" && tree.dir === "col" && tree.children.length === 2;
    const pill = state.placement === "between" && !band;
    const lines = caption ? wrapLines(c, caption, (W - P * 2) * (pill ? 0.7 : 1)) : [];
    const capH = lines.length * lineH;

    let capY = null;
    if (lines.length && state.placement === "above") {
      capY = top;
      top += capH + textGap;
    } else if (lines.length && state.placement === "below") {
      bottom -= capH + textGap;
      capY = bottom + textGap;
    }

    const area = { x: P, y: top, w: W - P * 2, h: bottom - top };
    const labelBand = ls * 1.9;
    if (labels === "vertical") {
      area.x += labelBand;
      area.w -= labelBand * 2;
    }

    const rects = [];
    if (band && lines.length) {
      const weights = tree.weights || [1, 1];
      const avail = area.h - capH - textGap * 2;
      const h0 = (avail * weights[0]) / (weights[0] + weights[1]);
      placeTree(tree.children[0], { x: area.x, y: area.y, w: area.w, h: h0 }, gap, rects);
      capY = area.y + h0 + textGap;
      placeTree(tree.children[1], { x: area.x, y: capY + capH + textGap, w: area.w, h: avail - h0 }, gap, rects);
    } else {
      placeTree(tree, area, gap, rects);
    }

    // Labels underneath take their room from the bottom frames of each group.
    const groupBoxes = groups.map((g) => ({ role: g.role, slots: g.slots }));
    if (labels === "below") {
      groupBoxes.forEach((g) => {
        const box = bbox(g.slots.map((i) => rects[i]));
        g.slots.forEach((i) => {
          const r = rects[i];
          if (Math.abs(r.y + r.h - (box.y + box.h)) < 1) r.h -= labelBand;
        });
      });
    }

    cells = rects.map((r, i) => ({ ...r, slot: list[i] }));
    // Framed, each spot is the whole frame: the frame's sides, then the mat, then the photo inside them
    const framed = state.frame && FRAMES[state.frameColor] ? cells.map((cell) => frameBox(cell, W)) : null;
    if (framed) {
      framed.forEach((f) => drawFrameBack(c, f, W));
      cells = cells.map((cell, i) => ({ ...cell, ...framed[i].photo }));
    }
    const radius = state.rounded && !framed ? W * 0.028 : 0;
    cells.forEach((cell) => drawCell(c, cell, st, radius, W, labels));
    if (framed) framed.forEach((f) => drawFrame(c, f));

    groupBoxes.forEach((g, gi) => {
      if (labels !== "vertical" && labels !== "below") return;
      drawGroupLabel(c, bbox(g.slots.map((i) => rects[i])), g.role, gi, labels, ls, labelBand);
    });

    if (lines.length) {
      c.font = fontString(state.captionFont, size);
      c.textAlign = "center";
      c.textBaseline = "middle";
      setSpacing(c, `${fontOf(state.captionFont).spacing || 0}em`);
      if (pill) {
        const widest = Math.max(...lines.map((l) => c.measureText(l).width));
        const pw = Math.min(area.w * 0.9, widest + size * 1.3);
        const ph = capH + size * 0.55;
        const photosBox = bbox(rects);
        const midY = photosBox.y + photosBox.h / 2;
        capY = midY - capH / 2;
        c.save();
        c.shadowColor = "rgba(0,0,0,0.18)";
        c.shadowBlur = W * 0.02;
        c.shadowOffsetY = W * 0.004;
        c.fillStyle = st.pill;
        roundRect(c, W / 2 - pw / 2, midY - ph / 2, pw, ph, Math.min(ph / 2, W * 0.05));
        c.fill();
        c.restore();
      }
      c.fillStyle = colorFor("captionColor");
      lines.forEach((line, i) => c.fillText(line, W / 2, capY + lineH * (i + 0.5)));
    }

    if (handle) {
      c.font = fontString(state.handleFont, state.handleSize);
      c.textAlign = "center";
      c.textBaseline = "middle";
      setSpacing(c, fontOf(state.handleFont).script ? "0px" : "0.06em");
      c.fillStyle = colorFor("handleColor");
      c.fillText(handle, W / 2, H - P * 0.6 - hs * 0.8);
    }
    setSpacing(c, "0px");
    c.restore();
  }

  // The frame is Frame thickness pixels wide on a 1080 wide post (never more than a fifth of the photo's short side),
  // the photo sitting straight inside it. The sides keep the proportions they have in the frame's picture.
  function frameBox(cell, W) {
    const f = FRAMES[state.frameColor];
    const fr = Math.min((state.frameWidth * W) / 1080, Math.min(cell.w, cell.h) * 0.2);
    const k = fr / ((f.s[0] + f.s[1] + f.s[2] + f.s[3]) / 4);
    const [t, r, b, l] = f.s.map((v) => v * k);
    return {
      id: state.frameColor, x: cell.x, y: cell.y, w: cell.w, h: cell.h, t, r, b, l,
      photo: { x: cell.x + l, y: cell.y + t, w: cell.w - l - r, h: cell.h - t - b }
    };
  }

  // The frame's shadow on the post, falling a little more from a thicker frame.
  function drawFrameBack(c, f, W) {
    c.save();
    c.shadowColor = "rgba(30,22,16,0.32)";
    c.shadowBlur = W * 0.012 + f.t * 0.5;
    c.shadowOffsetY = W * 0.004 + f.t * 0.15;
    c.fillStyle = FRAMES[f.id].color;
    c.fillRect(f.x, f.y, f.w, f.h);
    c.restore();
  }

  // The frame's picture cut in nine: corners as they are, sides stretched, the middle left out.
  // While the picture loads, a flat band in the frame's colour stands in.
  function drawFrame(c, f) {
    const p = f.photo;
    // the frame's inner edge casts a thin shadow onto the photo
    c.save();
    c.beginPath();
    c.rect(p.x, p.y, p.w, p.h);
    c.clip();
    c.strokeStyle = "rgba(0,0,0,0.25)";
    c.lineWidth = Math.max(2, f.t * 0.2);
    c.strokeRect(p.x, p.y, p.w, p.h);
    c.restore();
    const img = frameImage(f.id);
    const ix = [f.x, f.x + f.l, f.x + f.w - f.r, f.x + f.w];
    const iy = [f.y, f.y + f.t, f.y + f.h - f.b, f.y + f.h];
    if (!img.complete || !img.naturalWidth) {
      c.save();
      c.fillStyle = FRAMES[f.id].color;
      c.beginPath();
      c.rect(ix[0], iy[0], f.w, f.h);
      c.rect(ix[1], iy[1], ix[2] - ix[1], iy[2] - iy[1]);
      c.fill("evenodd");
      c.restore();
      return;
    }
    const [t, r, b, l] = FRAMES[f.id].s;
    const iw = img.naturalWidth, ih = img.naturalHeight;
    const sx = [0, l, iw - r, iw], sy = [0, t, ih - b, ih];
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) {
        if (i === 1 && j === 1) continue;
        c.drawImage(img, sx[i], sy[j], sx[i + 1] - sx[i], sy[j + 1] - sy[j], ix[i], iy[j], ix[i + 1] - ix[i], iy[j + 1] - iy[j]);
      }
    }
  }

  function drawCell(c, cell, st, radius, W, labels) {
    const photo = cell.slot.photo;
    c.save();
    if (photo && st.light && !state.frame) {
      c.save();
      c.shadowColor = "rgba(60,45,30,0.22)";
      c.shadowBlur = W * 0.022;
      c.shadowOffsetY = W * 0.006;
      c.fillStyle = "#fff";
      roundRect(c, cell.x, cell.y, cell.w, cell.h, radius);
      c.fill();
      c.restore();
    }
    roundRect(c, cell.x, cell.y, cell.w, cell.h, radius);
    c.clip();
    if (photo) {
      const p = photoPlacement(photo, cell);
      c.save();
      c.translate(p.cx, p.cy);
      c.rotate(p.angle);
      c.drawImage(photo.img, p.x, p.y, p.dw, p.dh);
      c.restore();
    } else {
      c.fillStyle = st.placeholder;
      c.fillRect(cell.x, cell.y, cell.w, cell.h);
      c.fillStyle = st.sub;
      c.globalAlpha = 0.6;
      c.font = `500 ${Math.round(W * 0.03)}px Inter, system-ui, sans-serif`;
      c.textAlign = "center";
      c.textBaseline = "middle";
      const hint = cell.slot.role ? `${cell.slot.role === "after" ? "After" : "Before"} photo` : "Add a photo";
      c.fillText(hint, cell.x + cell.w / 2, cell.y + cell.h / 2);
      c.globalAlpha = 1;
    }
    if (["overlay", "corner", "badge"].includes(labels) && photo) drawInnerLabel(c, cell, labels, radius);
    c.restore();
  }

  // Labels drawn on top of each photo: overlay, corner and badge.
  function drawInnerLabel(c, cell, labels, radius) {
    const text = labelText(cell.slot.role);
    if (!text) return;
    const ls = state.labelSize * fontOf(state.labelFont).scale;
    c.save();
    c.font = fontString(state.labelFont, state.labelSize);
    setSpacing(c, labelSpacing());
    c.textBaseline = "middle";
    const color = colorFor("labelColor");

    if (labels === "overlay") {
      const scrimH = Math.min(cell.h * 0.45, ls * 4);
      const g = c.createLinearGradient(0, cell.y + cell.h - scrimH, 0, cell.y + cell.h);
      g.addColorStop(0, "rgba(0,0,0,0)");
      g.addColorStop(1, "rgba(0,0,0,0.5)");
      c.fillStyle = g;
      c.fillRect(cell.x, cell.y + cell.h - scrimH, cell.w, scrimH);
      c.textAlign = "center";
      c.shadowColor = "rgba(0,0,0,0.35)";
      c.shadowBlur = ls * 0.3;
      c.fillStyle = color;
      c.fillText(text, cell.x + cell.w / 2, cell.y + cell.h - ls * 0.95, cell.w * 0.92);
    } else if (labels === "corner") {
      const inset = Math.max(ls * 0.9, radius * 0.6);
      c.textAlign = "left";
      c.shadowColor = "rgba(0,0,0,0.45)";
      c.shadowBlur = ls * 0.35;
      c.fillStyle = color;
      c.fillText(text, cell.x + inset, cell.y + inset + ls * 0.4, cell.w - inset * 2);
    } else {
      const tw = Math.min(c.measureText(text).width, cell.w * 0.7);
      const pad = ls * 0.8;
      const lw = tw + pad * 2;
      const lh = ls * 2;
      const inset = Math.max(radius * 0.4, ls * 0.8);
      const lx = cell.x + inset;
      const ly = cell.y + cell.h - lh - inset;
      c.fillStyle = "rgba(255,255,255,0.88)";
      roundRect(c, lx, ly, lw, lh, lh / 2);
      c.fill();
      c.fillStyle = color;
      c.textAlign = "left";
      c.fillText(text, lx + pad, ly + lh / 2 + ls * 0.05, tw);
    }
    c.restore();
  }

  // Labels beside a whole group: vertical (first group on the left edge, second on the right)
  // or underneath.
  function drawGroupLabel(c, box, role, groupIndex, labels, ls, labelBand) {
    const text = labelText(role);
    if (!text) return;
    c.save();
    c.font = fontString(state.labelFont, state.labelSize);
    setSpacing(c, labelSpacing());
    c.fillStyle = colorFor("labelColor");
    c.textAlign = "center";
    c.textBaseline = "middle";
    if (labels === "vertical") {
      const onLeft = groupIndex === 0;
      const x = onLeft ? box.x - labelBand / 2 : box.x + box.w + labelBand / 2;
      c.translate(x, box.y + box.h / 2);
      c.rotate(onLeft ? -Math.PI / 2 : Math.PI / 2);
      c.fillText(text, 0, 0, box.h * 0.95);
    } else {
      c.fillText(text, box.x + box.w / 2, box.y + box.h + labelBand * 0.53, box.w);
    }
    c.restore();
  }

  // ---------- Rendering loop and transitions ----------

  const frameEl = $("#frame");
  const fadeCanvas = $("#fade");
  let frame = 0;

  function update() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      render();
      canvas.classList.toggle("draggable", state.grid ? gridPhotos.some(Boolean) : buckets.some(Boolean));
      if (step === SAVE_STEP) scheduleExport();
    });
  }

  // For bigger changes (layout, size, style), fade from a snapshot of the old frame,
  // or pop the new frame in when the size changes.
  function transition(sizeChange) {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches || canvas.hidden) return;
    if (sizeChange) {
      frameEl.classList.remove("pop");
      void frameEl.offsetWidth;
      frameEl.classList.add("pop");
      return;
    }
    const r = canvas.getBoundingClientRect();
    const f = frameEl.getBoundingClientRect();
    fadeCanvas.width = canvas.width / 2;
    fadeCanvas.height = canvas.height / 2;
    fadeCanvas.getContext("2d").drawImage(canvas, 0, 0, fadeCanvas.width, fadeCanvas.height);
    Object.assign(fadeCanvas.style, {
      left: `${r.left - f.left}px`,
      top: `${r.top - f.top}px`,
      width: `${r.width}px`,
      height: `${r.height}px`
    });
    fadeCanvas.className = "fade on";
    requestAnimationFrame(() => requestAnimationFrame(() => { fadeCanvas.className = "fade out"; }));
  }

  // ---------- Photos ----------

  async function loadImageFile(file, maxSide) {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
      const out = document.createElement("canvas");
      out.width = Math.round(img.naturalWidth * scale);
      out.height = Math.round(img.naturalHeight * scale);
      out.getContext("2d").drawImage(img, 0, 0, out.width, out.height);
      return out;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  function thumbnail(img) {
    const t = document.createElement("canvas");
    const scale = 320 / Math.max(img.width, img.height);
    t.width = Math.round(img.width * scale);
    t.height = Math.round(img.height * scale);
    t.getContext("2d").drawImage(img, 0, 0, t.width, t.height);
    return t.toDataURL("image/jpeg", 0.8);
  }

  function bucketName(i) {
    return BUCKETS[state.mode][i].name;
  }

  function bucketOf(photo) {
    return buckets.indexOf(photo);
  }

  // Picking: every chosen photo lands in the pool, and fills empty spots in order.
  // A specific spot can also ask for a photo, which then goes straight there.
  const addInput = $("#add-files");
  let addTarget = -1;

  function choosePhotos(target) {
    addTarget = target;
    addInput.multiple = target < 0;
    addInput.click();
  }

  addInput.addEventListener("change", async () => {
    const files = Array.from(addInput.files || []);
    addInput.value = "";
    const room = POOL_MAX - pool.length;
    if (files.length > room) toast(`Up to ${POOL_MAX} photos at a time, so the extra ones were skipped.`);
    let failed = 0;
    const added = [];
    for (const file of files.slice(0, room)) {
      try {
        const img = await loadImageFile(file, 2400);
        added.push({ img, thumb: thumbnail(img), zoom: 1, ox: 0, oy: 0, rot: 0 });
      } catch {
        failed++;
      }
    }
    if (failed) toast("Some photos couldn't be opened. Try JPEG or PNG.");
    if (!added.length) return;
    pool.push(...added);
    if (addTarget >= 0) {
      buckets[addTarget] = added[0];
    } else {
      added.forEach((photo) => {
        const empty = buckets.indexOf(null);
        if (empty >= 0) buckets[empty] = photo;
      });
    }
    addTarget = -1;
    transition(false);
    photosChanged();
  });

  // Tap a photo, then tap a spot to put it there. A photo already in another spot swaps places.
  let selected = null;

  function placeSelected(i) {
    const from = bucketOf(selected);
    if (from >= 0) buckets[from] = buckets[i];
    buckets[i] = selected;
    selected = null;
    haptic();
    transition(false);
    photosChanged();
  }

  function renderTray() {
    const ba = state.mode === "ba";
    const poolEl = $("#pool");
    poolEl.innerHTML = "";
    pool.forEach((photo) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "pool-photo";
      b.classList.toggle("selected", photo === selected);
      const where = bucketOf(photo);
      b.classList.toggle("placed", where >= 0);
      b.innerHTML = `<i style="background-image:url(${photo.thumb})"></i><small>${where >= 0 ? bucketName(where) : "Not placed"}</small>`;
      b.addEventListener("click", () => {
        selected = selected === photo ? null : photo;
        haptic();
        renderTray();
        if (selected) $("#buckets").scrollIntoView({ behavior: "smooth", block: "center" });
      });
      poolEl.appendChild(b);
    });
    if (pool.length < POOL_MAX) {
      const add = document.createElement("button");
      add.type = "button";
      add.className = "pool-add";
      add.innerHTML = `<span>+</span>${pool.length ? "More" : "Choose photos"}`;
      add.addEventListener("click", () => choosePhotos(-1));
      poolEl.appendChild(add);
    }
    $("#pool-block").classList.toggle("empty", !pool.length);

    const grid = $("#buckets");
    grid.innerHTML = "";
    grid.classList.toggle("targeting", Boolean(selected));
    BUCKETS[state.mode].forEach((spec, i) => {
      const photo = buckets[i];
      const b = document.createElement("button");
      b.type = "button";
      b.className = `bucket ${spec.role || ""}`;
      b.classList.toggle("filled", Boolean(photo));
      b.innerHTML = `${photo ? `<i style="background-image:url(${photo.thumb})"></i>` : `<span>+</span>`}<b>${spec.name}</b>`;
      b.setAttribute("aria-label", photo ? `${spec.name}. Tap to edit.` : `${spec.name}. Empty.`);
      b.addEventListener("click", () => {
        if (selected) placeSelected(i);
        else if (photo) openPhotoSheet(i);
        else if (pool.some((p) => bucketOf(p) < 0)) toast("Tap one of your photos above, then tap this spot.");
        else choosePhotos(i);
      });
      grid.appendChild(b);
    });

    $("#tray-note").textContent = selected
      ? "Now tap a spot to place that photo. Tap the photo again to cancel."
      : ba
        ? "Pick all your photos first, then tap a photo and tap a spot to place it. The B pair is optional."
        : "Pick all your photos first, then tap a photo and tap a spot to place it. Fill 1 to 4 spots.";
  }

  // Photo editor sheet
  const photoSheet = $("#photo-sheet");
  let editing = -1;

  function openPhotoSheet(i) {
    editing = i;
    syncPhotoSheet();
    photoSheet.hidden = false;
  }

  function syncPhotoSheet() {
    const photo = buckets[editing];
    if (!photo) return;
    $("#photo-title").textContent = bucketName(editing);
    $("#photo-zoom").value = photo.zoom;
    $("#photo-rot").value = photo.rot;
    $("#rot-value").textContent = `${Math.round(photo.rot)}°`;
  }

  function closePhotoSheet() {
    photoSheet.hidden = true;
    editing = -1;
  }

  function photosChanged() {
    renderTray();
    syncControls();
    showHint();
    update();
  }

  $("#photo-done").addEventListener("click", closePhotoSheet);
  photoSheet.addEventListener("click", (e) => { if (e.target === photoSheet) closePhotoSheet(); });

  $("#photo-zoom").addEventListener("input", (e) => {
    if (!buckets[editing]) return;
    buckets[editing].zoom = Number(e.target.value);
    update();
  });

  function setRotation(photo, deg) {
    let d = ((deg + 180) % 360 + 360) % 360 - 180;
    if (Math.abs(d) < 1.5) d = 0; // snap to straight
    photo.rot = d;
  }

  $("#photo-rot").addEventListener("input", (e) => {
    const photo = buckets[editing];
    if (!photo) return;
    setRotation(photo, Number(e.target.value));
    $("#rot-value").textContent = `${Math.round(photo.rot)}°`;
    update();
  });

  $$("[data-rotate]").forEach((b) => b.addEventListener("click", () => {
    const photo = buckets[editing];
    if (!photo) return;
    const step90 = Number(b.dataset.rotate);
    setRotation(photo, step90 ? Math.round((photo.rot + step90) / 90) * 90 : 0);
    syncPhotoSheet();
    transition(false);
    update();
  }));

  $("#photo-reset").addEventListener("click", () => {
    const photo = buckets[editing];
    if (!photo) return;
    Object.assign(photo, { zoom: 1, ox: 0, oy: 0, rot: 0 });
    syncPhotoSheet();
    update();
  });

  $("#photo-unplace").addEventListener("click", () => {
    if (editing < 0) return;
    buckets[editing] = null;
    closePhotoSheet();
    transition(false);
    photosChanged();
  });

  $("#photo-delete").addEventListener("click", () => {
    const photo = buckets[editing];
    if (!photo) return;
    buckets[editing] = null;
    pool.splice(pool.indexOf(photo), 1);
    closePhotoSheet();
    transition(false);
    photosChanged();
  });

  // Drag a photo inside its frame to move it, pinch (or scroll on a computer) to zoom.
  const pointers = new Map();
  let gesture = null;

  function cellAt(pt) {
    return cells.find((c) => c.slot.photo && pt.x >= c.x && pt.x <= c.x + c.w && pt.y >= c.y && pt.y <= c.y + c.h);
  }

  function liveCell(photo) {
    return cells.find((c) => c.slot.photo === photo);
  }

  function pinchDistance() {
    const [a, b] = Array.from(pointers.values());
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  function pinchAngle() {
    const [a, b] = Array.from(pointers.values());
    return (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
  }

  canvas.addEventListener("pointerdown", (e) => {
    const pt = canvasPoint(e);
    if (picking) {
      e.preventDefault();
      pickColorAt(pt);
      return;
    }
    if (!gesture) {
      const cell = cellAt(pt);
      if (!cell) return;
      gesture = { type: "pan", photo: cell.slot.photo, x: pt.x, y: pt.y };
    }
    pointers.set(e.pointerId, pt);
    canvas.setPointerCapture(e.pointerId);
    e.preventDefault();
    if (pointers.size === 2) {
      gesture = {
        type: "pinch",
        photo: gesture.photo,
        d0: pinchDistance(),
        z0: gesture.photo.zoom,
        a0: pinchAngle(),
        r0: gesture.photo.rot
      };
    }
  });

  canvas.addEventListener("pointermove", (e) => {
    if (!gesture || !pointers.has(e.pointerId)) return;
    const pt = canvasPoint(e);
    pointers.set(e.pointerId, pt);
    const photo = gesture.photo;
    const cell = liveCell(photo);
    if (!cell) return;
    if (gesture.type === "pinch" && pointers.size >= 2) {
      photo.zoom = clamp(gesture.z0 * (pinchDistance() / gesture.d0), 1, 4);
      setRotation(photo, gesture.r0 + pinchAngle() - gesture.a0);
    } else if (gesture.type === "pan") {
      const p = photoPlacement(photo, cell);
      // Turn the finger's movement into the rotated photo's own directions.
      const dx = pt.x - gesture.x;
      const dy = pt.y - gesture.y;
      const rx = dx * Math.cos(p.angle) + dy * Math.sin(p.angle);
      const ry = -dx * Math.sin(p.angle) + dy * Math.cos(p.angle);
      if (p.overX > 0.5) photo.ox = clamp(photo.ox - rx / (p.overX / 2), -1, 1);
      if (p.overY > 0.5) photo.oy = clamp(photo.oy - ry / (p.overY / 2), -1, 1);
      gesture.x = pt.x;
      gesture.y = pt.y;
    }
    update();
  });

  function endPointer(e) {
    pointers.delete(e.pointerId);
    if (!gesture) return;
    if (pointers.size === 1) {
      const pt = Array.from(pointers.values())[0];
      gesture = { type: "pan", photo: gesture.photo, x: pt.x, y: pt.y };
    } else if (!pointers.size) {
      gesture = null;
    }
  }
  canvas.addEventListener("pointerup", endPointer);
  canvas.addEventListener("pointercancel", endPointer);

  canvas.addEventListener("wheel", (e) => {
    const cell = cellAt(canvasPoint(e));
    if (!cell) return;
    e.preventDefault();
    const photo = cell.slot.photo;
    if (e.shiftKey) setRotation(photo, photo.rot + (e.deltaY || e.deltaX) * 0.1);
    else photo.zoom = clamp(photo.zoom * Math.exp(-e.deltaY * 0.0015), 1, 4);
    update();
  }, { passive: false });

  function canvasPoint(e) {
    const r = canvas.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * canvas.width, y: ((e.clientY - r.top) / r.height) * canvas.height };
  }

  function clamp(v, min, max) {
    return Math.min(max, Math.max(min, v));
  }

  function haptic() {
    if (navigator.vibrate) navigator.vibrate(8);
  }

  // ---------- Controls ----------

  // Font buttons, each shown in its own face.
  $$("[data-fonts]").forEach((seg) => {
    Object.entries(FONTS).forEach(([key, f]) => {
      const b = document.createElement("button");
      b.type = "button";
      b.dataset.value = key;
      b.textContent = f.name;
      b.style.fontFamily = `${f.family}, ${f.fallback}`;
      b.style.fontWeight = f.weight;
      if (f.script) b.style.fontSize = "19px";
      seg.appendChild(b);
    });
  });

  // Changes that reshape the post get a short transition in the preview.
  const RESHAPE = ["mode", "baArrange", "baSwap", "showLayout", "style", "placement", "labelStyle", "customTexture", "rounded", "frame"];

  function setState(key, value) {
    if (state[key] === value) return;
    if (key === "ratio" || key === "gridRatio" || key === "grid") transition(true);
    else if (["gridLayout", "gridTurn", "gridSpacing"].includes(key)) transition(false);
    else if (RESHAPE.includes(key)) transition(false);
    state[key] = value;
    if (key === "labelStyle" && LABEL_SIZES[value]) state.labelSize = LABEL_SIZES[value];
    if (key === "customBg" || key === "customTexture") paintSwatches();
    if (key === "mode") renderTray();
    savePrefs();
    syncControls();
    update();
  }

  // Draws a tiny version of a layout, using the same layout code as the post.
  function diagram(patch) {
    const saved = {};
    for (const k of Object.keys(patch)) {
      saved[k] = state[k];
      state[k] = patch[k];
    }
    const list = slots();
    const { tree } = buildLayout(list);
    Object.assign(state, saved);
    const [W, H] = SIZES[state.ratio];
    const w = H / W > 1.5 ? 36 : 44;
    const h = (w * H) / W;
    const box = document.createElement("span");
    box.className = "diagram";
    box.style.width = `${w}px`;
    box.style.height = `${h}px`;
    const rects = [];
    placeTree(tree, { x: 4, y: 4, w: w - 8, h: h - 8 }, 3, rects);
    rects.forEach((r, i) => {
      const cell = document.createElement("i");
      Object.assign(cell.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` });
      const role = list[i].role;
      if (patch.mode !== "showcase" && role) {
        cell.textContent = role === "after" ? "A" : "B";
        if (role === "after") cell.classList.add("after");
      }
      box.appendChild(cell);
    });
    return box;
  }

  function optionButton(text, active, patch, onPick) {
    const b = document.createElement("button");
    b.type = "button";
    b.classList.toggle("on", active);
    b.append(diagram(patch), text);
    b.addEventListener("click", () => { haptic(); onPick(); });
    return b;
  }

  function renderLayoutPickers() {
    const ba = state.mode === "ba";
    $("#ba-arrange").hidden = !ba;
    $("#show-layouts").hidden = ba;
    if (ba) {
      const wrap = $("#ba-arrange .arrange");
      wrap.innerHTML = "";
      const first = state.baSwap ? "Afters" : "Befores";
      const other = state.baSwap ? "befores" : "afters";
      wrap.append(
        optionButton(`${first} left, ${other} right`, baArrange() === "cols", { mode: "ba", baArrange: "cols" }, () => setState("baArrange", "cols")),
        optionButton(`${first} on top, ${other} below`, baArrange() === "rows", { mode: "ba", baArrange: "rows" }, () => setState("baArrange", "rows"))
      );
      $("#ba-swap-label").textContent = state.baSwap ? "Put befores first" : "Put afters first";
    } else {
      const n = slots().length;
      const wrap = $("#layout-options");
      wrap.innerHTML = "";
      $("#show-layouts").hidden = n < 2;
      Object.keys(SHOWCASE_LAYOUTS[n]).forEach((key) => {
        wrap.appendChild(optionButton(LAYOUT_NAMES[key], showLayoutKey(n) === key, { mode: "showcase", showLayout: key }, () => setState("showLayout", key)));
      });
    }
  }

  $("#ba-swap").addEventListener("click", () => { haptic(); setState("baSwap", !state.baSwap); });

  function syncControls() {
    $$("[data-bind]").forEach((el) => {
      const key = el.dataset.bind;
      if (el.classList.contains("seg")) {
        $$("button", el).forEach((b) => b.classList.toggle("on", b.dataset.value === state[key]));
      } else if (el.type === "checkbox") {
        el.checked = state[key];
      } else if ("value" in el && el.tagName !== "DIV" && document.activeElement !== el) {
        el.value = state[key];
      }
    });
    $$(".mode").forEach((b) => b.classList.toggle("on", b.dataset.mode === state.mode));
    $$(".swatch[data-style]").forEach((s) => s.classList.toggle("on", s.dataset.style === state.style));
    $("#custom-panel").hidden = state.style !== "custom";
    $("#texture-upload").hidden = state.customTexture !== "image";
    $("#labels-section").hidden = state.mode !== "ba";
    $("#frame-options").hidden = !state.frame;
    $("#rounded-toggle").hidden = state.frame;
    $$("[data-frame]").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.frame === state.frameColor)));
    $$("#frame-name, [data-frame-name]").forEach((el) => { el.textContent = `${FRAMES[state.frameColor].name} frame`; });
    $$("[data-tab]").forEach((b) => {
      const on = (b.dataset.tab === "grid") === state.grid;
      b.classList.toggle("on", on);
      b.setAttribute("aria-selected", String(on));
    });
    syncGridControls();
    $("#label-options").hidden = state.labelStyle === "none";
    $$("[data-color]").forEach((b) => {
      const key = b.dataset.color;
      $("i", b).style.background = colorFor(key);
      $("em", b).textContent = state[key] ? state[key].toUpperCase() : "Auto";
    });
    renderLayoutPickers();
  }

  $$("[data-bind]").forEach((el) => {
    const key = el.dataset.bind;
    if (el.classList.contains("seg")) {
      el.addEventListener("click", (e) => {
        const b = e.target.closest("button");
        if (!b) return;
        haptic();
        setState(key, b.dataset.value);
      });
    } else if (el.type === "checkbox") {
      el.addEventListener("change", () => setState(key, el.checked));
    } else if (el.type === "range") {
      el.addEventListener("input", () => setState(key, Number(el.value)));
    } else if (el.tagName === "INPUT") {
      el.addEventListener("input", () => setState(key, el.value));
    }
  });

  $$("[data-tab]").forEach((b) => {
    b.addEventListener("click", () => {
      const grid = b.dataset.tab === "grid";
      if (grid === state.grid) return;
      haptic();
      setState("grid", grid);
      showStep(tabSteps[flow()]);
    });
  });

  $$(".mode").forEach((b) => {
    b.addEventListener("click", () => {
      haptic();
      setState("mode", b.dataset.mode);
      setTimeout(() => showStep(1), 260);
    });
  });

  const captionInput = $("#caption");
  captionInput.value = state.caption;
  captionInput.addEventListener("input", () => setState("caption", captionInput.value));

  const emojiBar = $("#emoji-bar");
  EMOJIS.forEach((emoji) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = emoji;
    b.setAttribute("aria-label", `Add ${emoji}`);
    b.addEventListener("click", () => {
      const start = captionInput.selectionStart ?? captionInput.value.length;
      const end = captionInput.selectionEnd ?? start;
      const v = captionInput.value;
      captionInput.value = v.slice(0, start) + emoji + v.slice(end);
      captionInput.setSelectionRange(start + emoji.length, start + emoji.length);
      setState("caption", captionInput.value);
    });
    emojiBar.appendChild(b);
  });

  const handleInput = $("#handle");
  handleInput.value = state.handle;
  handleInput.addEventListener("input", () => {
    const clean = handleInput.value.replace(/^@+/, "").replace(/\s+/g, "");
    if (clean !== handleInput.value) handleInput.value = clean;
    setState("handle", clean);
  });

  // Frame colours: each swatch is a little frame drawn from the same picture as the post's frame
  $$("[data-frame-swatches]").forEach((frameSwatches) => Object.entries(FRAMES).forEach(([id, f]) => {
    const b = document.createElement("button");
    b.type = "button";
    b.dataset.frame = id;
    b.setAttribute("role", "radio");
    b.setAttribute("aria-label", f.name);
    b.title = f.name;
    const i = document.createElement("i");
    i.style.borderColor = f.color;
    i.style.borderImage = `url("frames/${id}.webp") ${f.s.join(" ")} / 7px stretch`;
    b.appendChild(i);
    b.addEventListener("click", () => {
      haptic();
      frameImage(id);
      setState("frameColor", id);
    });
    frameSwatches.appendChild(b);
  }));
  if (state.frame) frameImage(state.frameColor);

  $("#match-font").addEventListener("click", () => setState("handleFont", state.captionFont));

  // Style swatches
  const stylesEls = $$("[data-styles]");
  // Saved presets show only in the single post style grid.
  const stylesEl = stylesEls[0];
  function paintSwatch(key, cv) {
    const prev = state.style;
    state.style = key;
    const c = cv.getContext("2d");
    STYLES[key].paint(c, cv.width, cv.height, mulberry32(7));
    c.fillStyle = STYLES[key].text;
    c.font = `500 ${cv.width * 0.3}px "Playfair Display", Georgia, serif`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(key === "custom" ? "+" : "Aa", cv.width / 2, cv.height / 2);
    state.style = prev;
  }

  Object.entries(STYLES).forEach(([key, style]) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "swatch";
    b.dataset.style = key;
    const cv = document.createElement("canvas");
    cv.width = cv.height = 160;
    b.append(cv, style.name);
    b.addEventListener("click", () => { haptic(); setState("style", key); });
    stylesEls.forEach((el, n) => {
      if (!n) {
        el.appendChild(b);
        return;
      }
      const copy = b.cloneNode(false);
      const cv2 = document.createElement("canvas");
      cv2.width = cv2.height = 160;
      copy.append(cv2, style.name);
      copy.addEventListener("click", () => { haptic(); setState("style", key); });
      el.appendChild(copy);
    });
  });

  function paintSwatches() {
    $$(".swatch[data-style]").forEach((b) => paintSwatch(b.dataset.style, $("canvas", b)));
  }

  $("#texture-file").addEventListener("change", async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!file) return;
    try {
      textureImage = await loadImageFile(file, 2000);
      textureVersion++;
      $("#texture-label").textContent = "Texture added. Tap to change it";
      transition(false);
      update();
    } catch {
      toast("Couldn't open that texture photo.");
    }
  });

  // ---------- Color picker ----------

  const SUGGESTED_TEXT = ["#2e2924", "#5e554c", "#ffffff", "#f4ede3", "#c9a36a", "#b76e79", "#d8a7b1", "#8c4a2f", "#7d8b6a", "#2f3d4d", "#6b3644", "#000000"];
  const SUGGESTED_BG = ["#f2ece0", "#e6d9c6", "#f3dcd8", "#efe3ea", "#dfe5d5", "#dde6ee", "#c9b29b", "#6f5646", "#4a2c2a", "#2a2629", "#243241", "#1f2b22"];
  const COLOR_TITLES = { gridTextColor: "Text color", captionColor: "Text color", handleColor: "Handle color", labelColor: "Label color", customBg: "Background color" };
  const RECENT_KEY = "kno-instapost-recent-colors";
  const SWATCHES_KEY = "kno-instapost-swatches";
  const MAX_SWATCHES = 30;

  const sheet = $("#color-sheet");
  const sv = $("#sv");
  const svCanvas = $("#sv-canvas");
  const svDot = $("#sv-dot");
  const hueInput = $("#hue");
  const hexInput = $("#hex");
  let pickerKey = null;
  let hsv = { h: 0, s: 0, v: 0 };
  let picking = false;

  function rgbToHex(r, g, b) {
    return `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
  }

  function hsvToHex({ h, s, v }) {
    const f = (n) => {
      const k = (n + h / 60) % 6;
      return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
    };
    return rgbToHex(f(5) * 255, f(3) * 255, f(1) * 255);
  }

  function hexToHsv(hex) {
    const [r, g, b] = hexToRgb(hex).map((v) => v / 255);
    const max = Math.max(r, g, b);
    const d = max - Math.min(r, g, b);
    let h = 0;
    if (d) {
      if (max === r) h = ((g - b) / d) % 6;
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h = (h * 60 + 360) % 360;
    }
    return { h, s: max ? d / max : 0, v: max };
  }

  function toHex(color) {
    if (/^#[0-9a-f]{6}$/i.test(color)) return color.toLowerCase();
    const m = String(color).match(/\d+/g);
    return m ? rgbToHex(+m[0], +m[1], +m[2]) : "#000000";
  }

  function loadRecent() {
    try {
      const list = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]");
      return Array.isArray(list) ? list.filter((c) => /^#[0-9a-f]{6}$/i.test(c)) : [];
    } catch {
      return [];
    }
  }

  function rememberColor(hex) {
    const list = [hex, ...loadRecent().filter((c) => c !== hex)].slice(0, 12);
    try {
      localStorage.setItem(RECENT_KEY, JSON.stringify(list));
    } catch {
      // Storage unavailable: recent colors just won't persist.
    }
  }

  // Saved swatches: the user's own palette, kept on this device.
  function loadSwatches() {
    try {
      const list = JSON.parse(localStorage.getItem(SWATCHES_KEY) || "[]");
      return Array.isArray(list) ? list.filter((c) => /^#[0-9a-f]{6}$/i.test(c)) : [];
    } catch {
      return [];
    }
  }

  function storeSwatches(list) {
    try {
      localStorage.setItem(SWATCHES_KEY, JSON.stringify(list));
      return true;
    } catch {
      toast("This browser won't let the page save swatches.");
      return false;
    }
  }

  let editingSwatches = false;

  function renderMySwatches() {
    const list = loadSwatches();
    const row = $("#my-swatches");
    row.innerHTML = "";
    row.classList.toggle("editing", editingSwatches);
    list.forEach((hex) => {
      const b = document.createElement("button");
      b.type = "button";
      b.dataset.hex = hex;
      b.style.background = hex;
      b.setAttribute("aria-label", editingSwatches ? `Delete ${hex}` : hex);
      b.addEventListener("click", () => {
        if (editingSwatches) {
          storeSwatches(loadSwatches().filter((c) => c !== hex));
          if (!loadSwatches().length) editingSwatches = false;
          renderMySwatches();
        } else {
          applyPicked(hex);
        }
      });
      row.appendChild(b);
    });
    const add = document.createElement("button");
    add.type = "button";
    add.className = "swatch-add";
    add.textContent = "+";
    add.setAttribute("aria-label", "Save the current color as a swatch");
    add.hidden = editingSwatches;
    add.addEventListener("click", () => {
      const hex = hsvToHex(hsv);
      const current = loadSwatches();
      if (current.includes(hex)) {
        toast("That color is already in your swatches.");
        return;
      }
      if (current.length >= MAX_SWATCHES) {
        toast(`You can keep up to ${MAX_SWATCHES} swatches. Delete one to add another.`);
        return;
      }
      if (storeSwatches([...current, hex])) {
        haptic();
        renderMySwatches();
        syncPicker();
      }
    });
    row.appendChild(add);
    const edit = $("#edit-swatches");
    edit.hidden = !list.length;
    edit.textContent = editingSwatches ? "Done" : "Delete";
    $("#my-swatches-note").textContent = editingSwatches
      ? "Tap a swatch to delete it."
      : list.length ? "" : "Tap + to save the color above for next time.";
  }

  $("#edit-swatches").addEventListener("click", () => {
    editingSwatches = !editingSwatches;
    renderMySwatches();
    syncPicker();
  });

  function drawSv() {
    const c = svCanvas.getContext("2d");
    const { width: w, height: h } = svCanvas;
    c.fillStyle = hsvToHex({ h: hsv.h, s: 1, v: 1 });
    c.fillRect(0, 0, w, h);
    const white = c.createLinearGradient(0, 0, w, 0);
    white.addColorStop(0, "#fff");
    white.addColorStop(1, "rgba(255,255,255,0)");
    c.fillStyle = white;
    c.fillRect(0, 0, w, h);
    const black = c.createLinearGradient(0, 0, 0, h);
    black.addColorStop(0, "rgba(0,0,0,0)");
    black.addColorStop(1, "#000");
    c.fillStyle = black;
    c.fillRect(0, 0, w, h);
  }

  function syncPicker() {
    const hex = hsvToHex(hsv);
    drawSv();
    svDot.style.left = `${hsv.s * 100}%`;
    svDot.style.top = `${(1 - hsv.v) * 100}%`;
    svDot.style.background = hex;
    hueInput.value = Math.round(hsv.h);
    if (document.activeElement !== hexInput) hexInput.value = hex.toUpperCase();
    $("#color-now").style.background = hex;
    $$("#suggested button, #recent button, #my-swatches button").forEach((b) => b.classList.toggle("on", !editingSwatches && b.dataset.hex === hex));
  }

  function swatchButtons(container, colors) {
    container.innerHTML = "";
    colors.forEach((hex) => {
      const b = document.createElement("button");
      b.type = "button";
      b.dataset.hex = hex;
      b.style.background = hex;
      b.setAttribute("aria-label", hex);
      b.addEventListener("click", () => applyPicked(hex));
      container.appendChild(b);
    });
  }

  function applyPicked(hex, keepHsv) {
    if (!keepHsv) hsv = hexToHsv(hex);
    setState(pickerKey, hex);
    syncPicker();
  }

  function openPicker(key) {
    pickerKey = key;
    hsv = hexToHsv(toHex(colorFor(key)));
    $("#color-title").textContent = COLOR_TITLES[key];
    const st = STYLES[state.style];
    const styleColors = key === "customBg" ? [] : [toHex(st.text), toHex(st.sub)];
    const base = key === "customBg" ? SUGGESTED_BG : SUGGESTED_TEXT;
    swatchButtons($("#suggested"), [...new Set([...styleColors, ...base])]);
    editingSwatches = false;
    renderMySwatches();
    const recent = loadRecent();
    $("#recent-block").hidden = !recent.length;
    swatchButtons($("#recent"), recent);
    $("#color-auto").hidden = key === "customBg";
    sheet.hidden = false;
    syncPicker();
  }

  function closePicker() {
    if (pickerKey && state[pickerKey]) rememberColor(state[pickerKey]);
    sheet.hidden = true;
    stopPicking();
    pickerKey = null;
  }

  $$("[data-color]").forEach((b) => b.addEventListener("click", () => openPicker(b.dataset.color)));
  $("#color-done").addEventListener("click", closePicker);
  sheet.addEventListener("click", (e) => { if (e.target === sheet) closePicker(); });
  $("#color-auto").addEventListener("click", () => {
    setState(pickerKey, "");
    pickerKey = null;
    sheet.hidden = true;
  });

  hueInput.addEventListener("input", () => {
    hsv.h = Number(hueInput.value);
    applyPicked(hsvToHex(hsv), true);
  });

  hexInput.addEventListener("input", () => {
    let v = hexInput.value.trim();
    if (!v.startsWith("#")) v = `#${v}`;
    if (/^#[0-9a-f]{6}$/i.test(v)) applyPicked(v.toLowerCase());
  });

  let svDrag = false;
  function svMove(e) {
    const r = svCanvas.getBoundingClientRect();
    hsv.s = clamp((e.clientX - r.left) / r.width, 0, 1);
    hsv.v = clamp(1 - (e.clientY - r.top) / r.height, 0, 1);
    applyPicked(hsvToHex(hsv), true);
  }
  sv.addEventListener("pointerdown", (e) => {
    svDrag = true;
    sv.setPointerCapture(e.pointerId);
    svMove(e);
  });
  sv.addEventListener("pointermove", (e) => { if (svDrag) svMove(e); });
  sv.addEventListener("pointerup", () => { svDrag = false; });
  sv.addEventListener("pointercancel", () => { svDrag = false; });

  // Pick from image: hide the sheet, take the next tap on the preview as a color sample.
  $("#pick-from-image").addEventListener("click", () => {
    picking = true;
    sheet.classList.add("picking");
    canvas.classList.add("picking");
    canvas.hidden = false;
    exportImg.hidden = true;
    toast("Tap anywhere on the preview to pick that color.");
  });

  function stopPicking() {
    if (!picking) return;
    picking = false;
    sheet.classList.remove("picking");
    canvas.classList.remove("picking");
    if (step === SAVE_STEP) scheduleExport(0);
  }

  function pickColorAt(pt) {
    const x = clamp(Math.round(pt.x) - 2, 0, canvas.width - 5);
    const y = clamp(Math.round(pt.y) - 2, 0, canvas.height - 5);
    const px = ctx.getImageData(x, y, 5, 5).data;
    let r = 0, g = 0, b = 0;
    for (let i = 0; i < px.length; i += 4) {
      r += px[i];
      g += px[i + 1];
      b += px[i + 2];
    }
    const n = px.length / 4;
    stopPicking();
    applyPicked(rgbToHex(r / n, g / n, b / n));
  }

  // ---------- Presets ----------

  const PRESETS_KEY = "kno-instapost-presets-v1";
  const STYLE_DOTS = { eggshell: "#f2ece0", moody: "#1e1b1e", spring: "#f5e1e1", summer: "#f8d6b6", autumn: "#7a3f25", winter: "#dfe6ec" };

  function loadPresets() {
    try {
      const list = JSON.parse(localStorage.getItem(PRESETS_KEY) || "[]");
      return Array.isArray(list) ? list.filter((p) => p && typeof p.name === "string" && p.settings) : [];
    } catch {
      return [];
    }
  }

  function storePresets(list) {
    try {
      localStorage.setItem(PRESETS_KEY, JSON.stringify(list));
      return true;
    } catch {
      toast("This browser won't let the page save presets.");
      return false;
    }
  }

  function renderPresets() {
    const list = loadPresets();
    $$("[data-presets-block]").forEach((block) => { block.hidden = !list.length; });
    $$("[data-presets]").forEach((container) => {
      container.innerHTML = "";
      list.forEach((preset) => {
        const chip = document.createElement("span");
        chip.className = "preset";
        const apply = document.createElement("button");
        apply.type = "button";
        apply.className = "apply";
        const dot = document.createElement("i");
        dot.style.background = preset.settings.style === "custom" ? preset.settings.customBg : STYLE_DOTS[preset.settings.style] || "#ddd";
        apply.append(dot, preset.name);
        apply.addEventListener("click", () => applyPreset(preset));
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "remove";
        remove.textContent = "×";
        remove.setAttribute("aria-label", `Delete preset ${preset.name}`);
        remove.addEventListener("click", () => deletePreset(preset));
        chip.append(apply, remove);
        container.appendChild(chip);
      });
    });
    renderPresetTiles(list);
  }

  // Saved presets also sit in the style grid, after the built-in looks.
  function paintPresetTile(preset, cv) {
    const keep = { style: state.style, customBg: state.customBg, customTexture: state.customTexture };
    const st = preset.settings;
    if (typeof st.customBg === "string") state.customBg = st.customBg;
    state.customTexture = st.customTexture === "image" ? "none" : st.customTexture || "none";
    const key = STYLES[st.style] ? st.style : "eggshell";
    state.style = key;
    const c = cv.getContext("2d");
    STYLES[key].paint(c, cv.width, cv.height, mulberry32(7));
    c.fillStyle = typeof st.captionColor === "string" && st.captionColor ? st.captionColor : STYLES[key].text;
    c.font = `500 ${cv.width * 0.3}px "Playfair Display", Georgia, serif`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText("Aa", cv.width / 2, cv.height / 2);
    Object.assign(state, keep);
  }

  function renderPresetTiles(list) {
    $$(".preset-tile", stylesEl).forEach((el) => el.remove());
    list.forEach((preset) => {
      const tile = document.createElement("div");
      tile.className = "preset-tile";
      const b = document.createElement("button");
      b.type = "button";
      b.className = "swatch";
      const cv = document.createElement("canvas");
      cv.width = cv.height = 160;
      paintPresetTile(preset, cv);
      const name = document.createElement("span");
      name.textContent = preset.name;
      b.append(cv, name);
      b.addEventListener("click", () => { haptic(); applyPreset(preset); });
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "tile-remove";
      remove.textContent = "×";
      remove.setAttribute("aria-label", `Delete preset ${preset.name}`);
      remove.addEventListener("click", () => deletePreset(preset));
      tile.append(b, remove);
      stylesEl.appendChild(tile);
    });
  }

  function deletePreset(preset) {
    if (!confirm(`Delete the "${preset.name}" preset?`)) return;
    storePresets(loadPresets().filter((p) => p.name !== preset.name));
    renderPresets();
  }

  function applyPreset(preset) {
    for (const key of PRESET_KEYS) {
      if (key in preset.settings && typeof preset.settings[key] === typeof DEFAULTS[key]) state[key] = preset.settings[key];
    }
    state.layoutTouched = true;
    captionInput.value = state.caption;
    transition(false);
    renderTray();
    savePrefs();
    syncControls();
    paintSwatches();
    update();
    toast(`Applied "${preset.name}".`);
  }

  $$("[data-preset-save]").forEach((button) => {
    button.addEventListener("click", () => {
      const input = $("[data-preset-name]", button.parentElement);
      const name = input.value.trim();
      if (!name) {
        toast("Give your preset a name first.");
        input.focus();
        return;
      }
      const settings = {};
      PRESET_KEYS.forEach((key) => { settings[key] = state[key]; });
      const list = loadPresets().filter((p) => p.name !== name);
      list.unshift({ name, settings });
      if (!storePresets(list)) return;
      input.value = "";
      renderPresets();
      toast(state.customTexture === "image" && state.style === "custom"
        ? `Saved "${name}". Texture photos aren't saved with presets.`
        : `Saved "${name}". Find it under Pick a style.`);
    });
  });

  // ---------- Photo grid ----------

  // Grids by [long side, short side]. Portrait puts the long side down the columns
  // (3x2 is columns A and B, three photos each); landscape turns it so A, B and C run across.
  const GRID_LAYOUTS = {
    "1x1": [1, 1],
    "2x1": [2, 1],
    "3x1": [3, 1],
    "2x2": [2, 2],
    "3x2": [3, 2],
    "4x2": [4, 2],
    "3x3": [3, 3]
  };
  const GRID_MAX = 9;
  // The grid's photos, in spot order: A1, A2, A3, B1, ...
  const gridPhotos = new Array(GRID_MAX).fill(null);

  function gridDims() {
    const [a, b] = GRID_LAYOUTS[state.gridLayout] || GRID_LAYOUTS["3x2"];
    return state.gridTurn === "landscape" ? { cols: a, rows: b } : { cols: b, rows: a };
  }

  function gridCount() {
    const { cols, rows } = gridDims();
    return cols * rows;
  }

  // Spot i goes down column A first, then B: A1, A2, A3, B1, B2, B3.
  function spotName(i, rows = gridDims().rows) {
    return `${String.fromCharCode(65 + Math.floor(i / rows))}${(i % rows) + 1}`;
  }

  function gridRects(W, H) {
    const { cols, rows } = gridDims();
    const seamless = state.gridSpacing === "seamless";
    const gap = seamless ? 0 : state.gridGap;
    const cw = (W - gap * 2 - gap * (cols - 1)) / cols;
    const ch = (H - gap * 2 - gap * (rows - 1)) / rows;
    const out = [];
    for (let i = 0; i < cols * rows; i++) {
      const c = Math.floor(i / rows);
      const r = i % rows;
      out.push({ x: gap + c * (cw + gap), y: gap + r * (ch + gap), w: cw, h: ch, spot: i });
    }
    return out;
  }

  function renderGrid() {
    const [W, H] = SIZES[state.gridRatio];
    if (canvas.width !== W || canvas.height !== H) {
      canvas.width = W;
      canvas.height = H;
    }
    const c = ctx;
    const st = STYLES[state.style];
    const spacing = state.gridSpacing;
    c.save();
    if (spacing === "seamless") fill(c, W, H, "#1b1a18");
    else c.drawImage(background(W, H), 0, 0);

    const rects = gridRects(W, H);
    const framed = spacing === "framed" && FRAMES[state.frameColor];
    const radius = spacing === "spaced" && state.gridRounded ? W * 0.025 : 0;
    cells = rects.map((r) => ({ ...r, slot: { photo: gridPhotos[r.spot], role: null } }));
    if (framed) {
      const boxes = cells.map((cell) => frameBox(cell, W));
      boxes.forEach((f) => drawFrameBack(c, f, W));
      cells = cells.map((cell, i) => ({ ...cell, ...boxes[i].photo }));
      cells.forEach((cell) => drawGridCell(c, cell, st, 0, W, false));
      boxes.forEach((f) => drawFrame(c, f));
    } else {
      cells.forEach((cell) => drawGridCell(c, cell, st, radius, W, spacing === "spaced" && st.light));
    }
    drawGridText(c, W, H);
    c.restore();
  }

  function drawGridCell(c, cell, st, radius, W, shadow) {
    const photo = cell.slot.photo;
    c.save();
    if (shadow && photo) {
      c.save();
      c.shadowColor = "rgba(60,45,30,0.2)";
      c.shadowBlur = W * 0.018;
      c.shadowOffsetY = W * 0.005;
      c.fillStyle = "#fff";
      roundRect(c, cell.x, cell.y, cell.w, cell.h, radius);
      c.fill();
      c.restore();
    }
    roundRect(c, cell.x, cell.y, cell.w, cell.h, radius);
    c.clip();
    if (photo) {
      const p = photoPlacement(photo, cell);
      c.translate(p.cx, p.cy);
      c.rotate(p.angle);
      c.drawImage(photo.img, p.x, p.y, p.dw, p.dh);
    } else {
      const dark = state.gridSpacing === "seamless" || !st.light;
      c.fillStyle = dark ? "rgba(255,255,255,0.08)" : st.placeholder;
      c.fillRect(cell.x, cell.y, cell.w, cell.h);
      if (state.gridSpacing === "seamless") {
        c.strokeStyle = "rgba(255,255,255,0.18)";
        c.lineWidth = 2;
        c.strokeRect(cell.x + 1, cell.y + 1, cell.w - 2, cell.h - 2);
      }
      c.fillStyle = dark ? "rgba(255,255,255,0.6)" : st.sub;
      c.font = `500 ${Math.round(Math.min(W * 0.05, cell.h * 0.22))}px Inter, system-ui, sans-serif`;
      c.textAlign = "center";
      c.textBaseline = "middle";
      // Spot names guide the filling in; the finished image leaves them out.
      if (step !== SAVE_STEP) c.fillText(spotName(cell.spot), cell.x + cell.w / 2, cell.y + cell.h / 2);
    }
    c.restore();
  }

  // Text laid over the photos, with a soft shadow, a pill or a band behind it so it reads on any photo.
  function drawGridText(c, W, H) {
    const text = state.gridText.trim();
    const handle = state.gridHandle ? handleText() : "";
    if (!text && !handle) return;
    const P = Math.round(W * 0.07);
    const color = colorFor("gridTextColor");
    const lightText = isLight(color);
    const back = state.gridTextBack;
    const hs = state.handleSize * fontOf(state.handleFont).scale;
    const handleRoom = handle ? hs * 1.9 : 0;

    const size = state.gridTextSize;
    c.font = fontString(state.gridFont, size);
    setSpacing(c, `${fontOf(state.gridFont).spacing || 0}em`);
    const lineH = size * (fontOf(state.gridFont).script ? 1.35 : 1.22);
    const lines = text ? wrapLines(c, text, W - P * 2 - (back === "pill" ? size : 0)) : [];
    const capH = lines.length * lineH;
    let midY;
    if (state.gridTextPos === "top") midY = P + capH / 2;
    else if (state.gridTextPos === "middle") midY = H / 2;
    else midY = H - P - handleRoom - capH / 2;

    c.save();
    c.textAlign = "center";
    c.textBaseline = "middle";
    if (lines.length) {
      const widest = Math.max(...lines.map((l) => c.measureText(l).width));
      const shade = lightText ? "rgba(20,18,16,0.5)" : "rgba(255,255,255,0.8)";
      if (back === "pill") {
        const pw = Math.min(W - P, widest + size * 1.2);
        const ph = capH + size * 0.5;
        c.fillStyle = shade;
        roundRect(c, W / 2 - pw / 2, midY - ph / 2, pw, ph, Math.min(ph / 2, W * 0.05));
        c.fill();
      } else if (back === "band") {
        const bh = capH + size * 0.7;
        c.fillStyle = shade;
        c.fillRect(0, midY - bh / 2, W, bh);
      } else {
        c.shadowColor = lightText ? "rgba(0,0,0,0.55)" : "rgba(255,255,255,0.6)";
        c.shadowBlur = size * 0.35;
        c.shadowOffsetY = size * 0.04;
      }
      c.fillStyle = color;
      lines.forEach((line, i) => c.fillText(line, W / 2, midY - capH / 2 + lineH * (i + 0.5)));
    }
    if (handle) {
      c.font = fontString(state.handleFont, state.handleSize);
      setSpacing(c, fontOf(state.handleFont).script ? "0px" : "0.06em");
      c.shadowColor = lightText ? "rgba(0,0,0,0.6)" : "rgba(255,255,255,0.6)";
      c.shadowBlur = hs * 0.4;
      c.shadowOffsetY = 0;
      c.fillStyle = color;
      c.fillText(handle, W / 2, H - P * 0.55 - hs * 0.6);
    }
    c.restore();
    setSpacing(c, "0px");
  }

  // Grid choices, each drawn as its own little grid.
  function renderGridChoices() {
    const wrap = $("#grid-choices");
    wrap.innerHTML = "";
    const [W, H] = SIZES[state.gridRatio];
    Object.entries(GRID_LAYOUTS).forEach(([key, [a, b]]) => {
      const turned = state.gridTurn === "landscape" && a !== b;
      const cols = turned ? a : b;
      const rows = turned ? b : a;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.classList.toggle("on", state.gridLayout === key);
      const art = document.createElement("span");
      art.className = "grid-art";
      art.style.aspectRatio = `${W} / ${H}`;
      art.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
      art.style.gridTemplateRows = `repeat(${rows}, 1fr)`;
      for (let i = 0; i < cols * rows; i++) {
        const cell = document.createElement("i");
        cell.style.gridColumn = String(Math.floor(i / rows) + 1);
        cell.style.gridRow = String((i % rows) + 1);
        art.appendChild(cell);
      }
      const label = document.createElement("b");
      label.textContent = `${a}×${b}`;
      const count = document.createElement("small");
      count.textContent = a * b === 1 ? "1 photo" : `${a * b} photos`;
      btn.append(art, label, count);
      btn.addEventListener("click", () => { haptic(); setState("gridLayout", key); });
      wrap.appendChild(btn);
    });
    const [a, b] = GRID_LAYOUTS[state.gridLayout];
    $("#grid-turn-note").textContent = a === b
      ? "This grid looks the same either way."
      : "Turning it swaps rows and columns, so each photo changes shape.";
    $$("#grid-track [data-bind=gridTurn] button").forEach((btn) => { btn.disabled = a === b; });
  }

  // The spots to fill, laid out like the grid itself.
  function renderGridSpots() {
    const wrap = $("#grid-spots");
    wrap.innerHTML = "";
    const { cols, rows } = gridDims();
    const [W, H] = SIZES[state.gridRatio];
    wrap.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
    wrap.style.maxWidth = `${Math.round(Math.min(320, (280 * W) / H))}px`;
    for (let i = 0; i < cols * rows; i++) {
      const photo = gridPhotos[i];
      const spot = document.createElement("div");
      spot.className = "grid-spot";
      spot.classList.toggle("filled", Boolean(photo));
      spot.style.gridColumn = String(Math.floor(i / rows) + 1);
      spot.style.gridRow = String((i % rows) + 1);
      spot.style.aspectRatio = `${W / cols} / ${H / rows}`;
      const pick = document.createElement("button");
      pick.type = "button";
      pick.className = "grid-spot-pick";
      pick.setAttribute("aria-label", photo ? `Change photo ${spotName(i, rows)}` : `Add photo ${spotName(i, rows)}`);
      if (photo) pick.style.backgroundImage = `url(${photo.thumb})`;
      else pick.textContent = "+";
      pick.addEventListener("click", () => { haptic(); chooseGridFiles(i); });
      const tag = document.createElement("b");
      tag.textContent = spotName(i, rows);
      spot.append(pick, tag);
      if (photo) {
        const x = document.createElement("button");
        x.type = "button";
        x.className = "grid-spot-x";
        x.setAttribute("aria-label", `Remove photo ${spotName(i, rows)}`);
        x.textContent = "×";
        x.addEventListener("click", () => {
          haptic();
          gridPhotos[i] = null;
          gridChanged();
        });
        spot.appendChild(x);
      }
      wrap.appendChild(spot);
    }
    const filled = gridPhotos.slice(0, cols * rows).filter(Boolean).length;
    $("#grid-add-all").hidden = filled >= cols * rows;
  }

  function gridChanged() {
    renderGridSpots();
    showHint();
    update();
  }

  const gridInput = $("#grid-files");
  let gridStart = -1;

  // start is the spot tapped, or -1 to fill the empty spots in order.
  function chooseGridFiles(start) {
    gridStart = start;
    gridInput.click();
  }

  gridInput.addEventListener("change", async () => {
    const files = Array.from(gridInput.files || []);
    gridInput.value = "";
    if (!files.length) return;
    const n = gridCount();
    const empties = [];
    for (let k = 0; k < n; k++) {
      const i = gridStart < 0 ? k : (gridStart + k) % n;
      if (i === gridStart || !gridPhotos[i]) empties.push(i);
    }
    if (files.length > empties.length) toast(`This grid has room for ${empties.length} more, so the extra photos were skipped.`);
    let failed = 0;
    let placed = 0;
    for (const file of files.slice(0, empties.length)) {
      try {
        const img = await loadImageFile(file, 2400);
        gridPhotos[empties[placed]] = { img, thumb: thumbnail(img), zoom: 1, ox: 0, oy: 0, rot: 0 };
        placed++;
      } catch {
        failed++;
      }
    }
    if (failed) toast("Some photos couldn't be opened. Try JPEG or PNG.");
    gridStart = -1;
    if (placed) transition(false);
    gridChanged();
  });

  $("#grid-add-all").addEventListener("click", () => { haptic(); chooseGridFiles(-1); });

  // Tapping an empty spot on the preview adds its photo too.
  canvas.addEventListener("click", (e) => {
    if (!state.grid || step === SAVE_STEP || picking) return;
    const pt = canvasPoint(e);
    const spot = cells.find((c) => !c.slot.photo && pt.x >= c.x && pt.x <= c.x + c.w && pt.y >= c.y && pt.y <= c.y + c.h);
    if (spot) chooseGridFiles(spot.spot);
  });

  const gridTextInput = $("#grid-text");
  gridTextInput.value = state.gridText;
  gridTextInput.addEventListener("input", () => setState("gridText", gridTextInput.value));
  EMOJIS.forEach((emoji) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = emoji;
    b.setAttribute("aria-label", `Add ${emoji}`);
    b.addEventListener("click", () => {
      const start = gridTextInput.selectionStart ?? gridTextInput.value.length;
      const end = gridTextInput.selectionEnd ?? start;
      const v = gridTextInput.value;
      gridTextInput.value = v.slice(0, start) + emoji + v.slice(end);
      gridTextInput.setSelectionRange(start + emoji.length, start + emoji.length);
      setState("gridText", gridTextInput.value);
    });
    $("#grid-emoji-bar").appendChild(b);
  });

  function syncGridControls() {
    const spacing = state.gridSpacing;
    $("#grid-gap-options").hidden = spacing === "seamless";
    $("#grid-rounded").hidden = spacing !== "spaced";
    $("#grid-frame-options").hidden = spacing !== "framed";
    $("#grid-bg-options").hidden = spacing === "seamless";
    $("#grid-handle-note").textContent = state.handle ? ` (@${state.handle.replace(/^@/, "")})` : " (add it in Single post, step 4)";
    renderGridChoices();
    renderGridSpots();
  }

  // ---------- Steps ----------

  const tracks = { single: $("#track"), grid: $("#grid-track") };
  const flow = () => (state.grid ? "grid" : "single");
  const slidesOf = (name = flow()) => $$(".slide", tracks[name]);
  // Each tab keeps its own place.
  const tabSteps = { single: 0, grid: 0 };
  const backBtn = $("#back");
  const nextBtn = $("#next");
  const NEXT_LABELS = {
    single: ["Choose photos", "Add text", "Add your handle", "Pick a style", "Finish", "Start a new post"],
    grid: ["Pick a grid", "Add photos", "Spacing and frames", "Add text", "Finish", "Start a new grid"]
  };

  function showStep(i) {
    step = clamp(i, 0, SAVE_STEP);
    tabSteps[flow()] = step;
    const slides = slidesOf();
    Object.entries(tracks).forEach(([name, t]) => { t.hidden = name !== flow(); });
    tracks[flow()].style.transform = `translateX(${-step * 100}%)`;
    slides.forEach((s, n) => {
      const current = n === step;
      s.classList.toggle("current", current);
      s.inert = !current;
    });
    $("#step-name").textContent = slides[step].dataset.title;
    $("#step-count").textContent = `${step + 1} of ${slides.length}`;
    $("#progress").style.width = `${((step + 1) / slides.length) * 100}%`;
    backBtn.disabled = step === 0;
    backBtn.parentElement.classList.toggle("solo", step === 0);
    nextBtn.textContent = NEXT_LABELS[flow()][step];
    showHint();
    if (step === SAVE_STEP) {
      scheduleExport(0);
    } else {
      exportImg.hidden = true;
      canvas.hidden = false;
    }
  }

  function showHint() {
    const any = state.grid ? gridPhotos.some(Boolean) : buckets.some(Boolean);
    $("#stage-hint").textContent = step === SAVE_STEP
      ? ""
      : any
        ? "Drag to move a photo. Pinch to zoom and twist to rotate."
        : state.grid && step >= 2 ? "Tap a spot to add its photo." : "";
  }

  function photosReady() {
    if (state.mode === "showcase") {
      if (buckets.some(Boolean)) return true;
      toast(pool.length ? "Tap a photo, then tap a spot to place it." : "Choose at least one photo first.");
      return false;
    }
    const filled = (role) => buckets.some((p, i) => p && BUCKETS.ba[i].role === role);
    if (filled("before") && filled("after")) return true;
    toast(pool.length ? "Place at least one Before and one After photo." : "Choose your before and after photos first.");
    return false;
  }

  backBtn.addEventListener("click", () => showStep(step - 1));
  nextBtn.addEventListener("click", () => {
    haptic();
    if (state.grid) {
      if (step === 2 && !gridPhotos.slice(0, gridCount()).some(Boolean)) {
        toast("Add at least one photo first.");
        return;
      }
      if (step === SAVE_STEP) {
        if (gridPhotos.some(Boolean) && !confirm("Start a new grid? Your photos will be cleared. Your look and text stay.")) return;
        gridPhotos.fill(null);
        transition(false);
        gridChanged();
        showStep(0);
        return;
      }
      showStep(step + 1);
      return;
    }
    if (step === 1 && !photosReady()) return;
    if (step === SAVE_STEP) {
      if (pool.length && !confirm("Start a new post? Your photos will be cleared. Your style and text stay.")) return;
      pool.length = 0;
      buckets.fill(null);
      selected = null;
      transition(false);
      photosChanged();
      showStep(0);
      return;
    }
    showStep(step + 1);
  });

  // ---------- Export ----------

  const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  let exportBlob = null;
  let exportUrl = "";
  let exportTimer = 0;

  function toBlob(type, quality) {
    return new Promise((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Export failed"))), type, quality);
    });
  }

  function fileName() {
    if (state.grid) {
      const [gw, gh] = SIZES[state.gridRatio];
      const { cols, rows } = gridDims();
      return `photo-grid-${cols}x${rows}-${gw}x${gh}.jpg`;
    }
    const [w, h] = SIZES[state.ratio];
    return `${state.mode === "ba" ? "before-after" : "showcase"}-${w}x${h}.jpg`;
  }

  // Build the JPEG ahead of time so Save and Share can run straight from the tap,
  // which iOS requires for the share sheet.
  function scheduleExport(delay = 250) {
    exportBlob = null;
    clearTimeout(exportTimer);
    exportTimer = setTimeout(prepareExport, delay);
  }

  async function prepareExport() {
    if (frame) return; // a render is pending; it reschedules us
    render();
    const blob = await toBlob("image/jpeg", 0.95);
    if (exportUrl) URL.revokeObjectURL(exportUrl);
    exportUrl = URL.createObjectURL(blob);
    exportBlob = blob;
    if (step === SAVE_STEP) {
      exportImg.src = exportUrl;
      exportImg.hidden = false;
      canvas.hidden = true;
    }
  }

  function exportFile(blob) {
    return new File([blob], fileName(), { type: "image/jpeg" });
  }

  function canShareFiles(file) {
    try {
      return Boolean(navigator.canShare && navigator.canShare({ files: [file] }));
    } catch {
      return false;
    }
  }

  function download(blob) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName();
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  async function share(file) {
    try {
      await navigator.share({ files: [file], title: "Before & After" });
      return true;
    } catch (err) {
      return err && err.name === "AbortError";
    }
  }

  $$("[data-action=save]").forEach((btn) => btn.addEventListener("click", async () => {
    const blob = exportBlob || await toBlob("image/jpeg", 0.95);
    const file = exportFile(blob);
    // iOS saves to Photos through the share sheet; everywhere else a download works.
    if (isIOS && canShareFiles(file)) {
      if (await share(file)) return;
    }
    download(blob);
    toast(isIOS ? "Saved to your Files. Press and hold the image to save it to Photos." : "Image saved.");
  }));

  $$("[data-action=copy]").forEach((btn) => btn.addEventListener("click", async () => {
    if (!navigator.clipboard || !window.ClipboardItem) {
      toast("This browser can't copy images. Use Save instead.");
      return;
    }
    try {
      render();
      // Passing a promise keeps the copy inside the tap, which Safari requires.
      await navigator.clipboard.write([new ClipboardItem({ "image/png": toBlob("image/png") })]);
      toast("Copied. Paste it into Instagram or a message.");
    } catch {
      toast("Couldn't copy here. Use Save instead.");
    }
  }));

  const canShare = canShareFiles(new File([new Blob(["x"], { type: "image/jpeg" })], "test.jpg", { type: "image/jpeg" }));
  $$("[data-action=share]").forEach((shareBtn) => {
    shareBtn.hidden = !canShare;
    shareBtn.parentElement.classList.toggle("no-share", !canShare);
    shareBtn.addEventListener("click", async () => {
      const blob = exportBlob || await toBlob("image/jpeg", 0.95);
      if (!(await share(exportFile(blob)))) toast("Sharing didn't work here. Use Save instead.");
    });
  });

  // ---------- Toast ----------

  let toastTimer = 0;
  function toast(message) {
    const el = $("#toast");
    el.textContent = message;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 3200);
  }

  // ---------- Start ----------

  syncControls();
  renderTray();
  paintSwatches();
  renderPresets();
  showStep(0);
  update();

  if (document.fonts) {
    const faces = Object.values(FONTS).map((f) => `${f.weight} 40px ${f.family}`).concat("600 40px Inter");
    Promise.all(faces.map((f) => document.fonts.load(f).catch(() => null))).then(() => {
      paintSwatches();
      update();
    });
  }
})();

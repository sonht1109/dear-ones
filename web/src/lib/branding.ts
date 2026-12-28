type HSL = [h: number, s: number, l: number];

const LIGHT_SURFACE = "#ffffff";
const DARK_SURFACE = "#17211b";
const MIN_CONTRAST = 4.5;
const STYLE_ID = "accent-color";

function hexToHsl(hex: string): HSL {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l * 100];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s * 100, l * 100];
}

function hslToHex([h, s, l]: HSL): string {
  const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
  const channel = (n: number) => {
    const k = (n + h / 30) % 12;
    const value = l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(value * 255).toString(16).padStart(2, "0");
  };
  return `#${channel(0)}${channel(8)}${channel(4)}`;
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}

/** Changes the lightness only as much as necessary to make the color readable on the surface. */
function readable([h, s, l]: HSL, surface: string, step: 1 | -1): HSL {
  let next = l;
  const end = step === 1 ? 100 : 0;
  while (next !== end && contrast(hslToHex([h, s, next]), surface) < MIN_CONTRAST) {
    next = Math.min(100, Math.max(0, next + step));
  }
  return [h, s, next];
}

/** The colors of both themes for an accent color. */
export function accentPalette(hex: string) {
  const base = hexToHsl(hex);
  const [h, s] = base;
  const shade = (maxSaturation: number, l: number) =>
    hslToHex([h, Math.min(s, maxSaturation), Math.min(97, Math.max(4, l))]);

  const light = readable(base, LIGHT_SURFACE, -1);
  const dark = readable(base, DARK_SURFACE, 1);
  return {
    light: {
      shell: shade(60, 14),
      primary: hslToHex(light),
      "primary-foreground": "#ffffff",
      "primary-50": shade(60, 95),
      "primary-100": shade(60, 90),
      "primary-200": shade(60, 82),
      "primary-300": shade(60, 68),
      "primary-500": hslToHex(light),
      "primary-600": shade(100, light[2] - 5),
      "primary-700": shade(100, light[2] - 10),
    },
    dark: {
      shell: shade(50, 8),
      primary: hslToHex(dark),
      "primary-foreground": "#0b120e",
      "primary-50": shade(35, 13),
      "primary-100": shade(35, 17),
      "primary-200": shade(35, 22),
      "primary-300": shade(35, 35),
      "primary-500": hslToHex(dark),
      "primary-600": shade(100, dark[2] + 8),
      "primary-700": shade(100, dark[2] + 16),
    },
  };
}

export function applyAccentColor(hex: string) {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return;
  const { light, dark } = accentPalette(hex);
  const rules = (colors: Record<string, string>) =>
    Object.entries(colors).map(([name, value]) => `--color-${name}:${value}`).join(";");

  let style = document.getElementById(STYLE_ID);
  if (!style) {
    style = document.createElement("style");
    style.id = STYLE_ID;
    document.head.append(style);
  }
  style.textContent = `html:root{${rules(light)}}@media screen{html.dark{${rules(dark)}}}`;
}

import type { Config } from "tailwindcss";

// The values are in globals.css. The mix makes opacity classes work, for example bg-primary/10.
const token = (name: string) =>
  `color-mix(in srgb, var(--color-${name}) calc(<alpha-value> * 100%), transparent)`;

const scale = (name: string, steps: (string | number)[]) =>
  Object.fromEntries([["DEFAULT", token(name)], ...steps.map((step) => [step, token(`${name}-${step}`)])]);

const config: Config = {
  darkMode: ["class"],
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        background: token("background"),
        surface: token("surface"),
        "surface-muted": token("surface-muted"),
        border: token("border"),
        shell: token("shell"),
        "text-primary": token("text-primary"),
        "text-secondary": token("text-secondary"),
        "text-muted": token("text-muted"),
        primary: scale("primary", ["foreground", 50, 100, 200, 300, 500, 600, 700]),
        accent: scale("accent", ["foreground", 50, 100, 500, 600, 700]),
        success: scale("success", [50, 200, 500, 600, 700]),
        warning: scale("accent", ["foreground", 50, 100, 500, 600, 700]),
        destructive: scale("destructive", ["foreground", 50, 500, 700]),
      },
      fontFamily: {
        sans: ["var(--font-sans)", "system-ui", "sans-serif"],
      },
      fontSize: {
        xs: ["0.8125rem", { lineHeight: "1.125rem" }],
        sm: ["0.9375rem", { lineHeight: "1.375rem" }],
        base: ["1.0625rem", { lineHeight: "1.6" }],
        lg: ["1.1875rem", { lineHeight: "1.5" }],
        xl: ["1.375rem", { lineHeight: "1.35" }],
        "2xl": ["1.6875rem", { lineHeight: "1.25" }],
        "3xl": ["2.125rem", { lineHeight: "1.2" }],
      },
      borderRadius: {
        lg: "0.625rem",
        md: "0.5rem",
        sm: "0.375rem",
      },
      boxShadow: {
        card: "0 1px 4px rgba(0,0,0,0.06), 0 1px 2px rgba(0,0,0,0.04)",
        "card-hover": "0 4px 12px rgba(0,0,0,0.08), 0 2px 4px rgba(0,0,0,0.04)",
        dialog: "0 8px 32px rgba(0,0,0,0.12)",
      },
      transitionDuration: {
        DEFAULT: "200ms",
      },
      animation: {
        "fade-in": "fadeIn 200ms ease-out",
        "slide-up": "slideUp 250ms ease-out",
        "leaf-tear": "leafTear 600ms cubic-bezier(0.5, 0, 0.75, 0) forwards",
      },
      keyframes: {
        fadeIn: {
          from: { opacity: "0" },
          to: { opacity: "1" },
        },
        leafTear: {
          "0%": { opacity: "1", transform: "none" },
          "25%": { opacity: "1", transform: "rotate(-3deg) translateY(4px)" },
          "100%": { opacity: "0", transform: "rotate(-14deg) translate(-30%, 70%)" },
        },
        slideUp: {
          from: { opacity: "0", transform: "translateY(8px)" },
          to: { opacity: "1", transform: "translateY(0)" },
        },
      },
    },
  },
  plugins: [],
};

export default config;

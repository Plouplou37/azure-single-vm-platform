import type { Config } from "tailwindcss";

// Tailwind v3. The colours are the CSS variables of src/app/styles/globals.css (the charter shared with
// the sibling app): the same class names as there, so a component can move from one app to the other.
const withAlpha = (cssVar: string) => `color-mix(in srgb, var(${cssVar}) calc(<alpha-value> * 100%), transparent)`;

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  darkMode: ["selector", "[data-theme='dark']"],
  theme: {
    extend: {
      colors: {
        surface: {
          DEFAULT: withAlpha("--color-surface"),
          hover: withAlpha("--color-surface-hover"),
          elevated: withAlpha("--color-surface-elevated"),
          bg: withAlpha("--color-bg"),
        },
        content: {
          DEFAULT: withAlpha("--color-text"),
          secondary: withAlpha("--color-text-secondary"),
          muted: withAlpha("--color-text-muted"),
          inverse: withAlpha("--color-text-inverse"),
        },
        theme: {
          success: { DEFAULT: withAlpha("--color-success"), bg: "var(--color-success-bg)", border: "var(--color-success-border)" },
          warning: { DEFAULT: withAlpha("--color-warning"), bg: "var(--color-warning-bg)", border: "var(--color-warning-border)" },
          error: { DEFAULT: withAlpha("--color-error"), bg: "var(--color-error-bg)", border: "var(--color-error-border)" },
        },
        border: { DEFAULT: withAlpha("--color-border"), hover: withAlpha("--color-border-hover") },
        accent: {
          blue: withAlpha("--color-accent-blue"),
          green: withAlpha("--color-accent-green"),
          deep: withAlpha("--color-accent-deep"),
          gold: withAlpha("--color-accent-gold"),
        },
        primary: {
          DEFAULT: withAlpha("--color-primary"),
          light: withAlpha("--color-primary-light"),
          dark: withAlpha("--color-primary-dark"),
        },
        bleu: { DEFAULT: "#2A4869", atlantis: "#3EA0D9", lapis: "#1E69AA", fumee: "#85ACC1" },
      },
      fontFamily: {
        sans: ["var(--font-roboto)", "Arial", "sans-serif"],
        mono: ["ui-monospace", "SFMono-Regular", "Consolas", "monospace"],
      },
    },
  },
  plugins: [],
};

export default config;

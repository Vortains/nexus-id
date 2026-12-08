import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: {
          950: "#070b14",
          900: "#0b1120",
          850: "#0e1628",
          800: "#111c33",
          700: "#1a2947",
          600: "#24365c",
        },
        line: "#22314f",
        accent: {
          DEFAULT: "#38bdf8",
          dim: "#0ea5e9",
        },
        mint: "#34d399",
        amber: "#fbbf24",
        rose: "#fb7185",
      },
      fontFamily: {
        sans: [
          "ui-sans-system",
          "-apple-system",
          "Segoe UI",
          "Roboto",
          "Helvetica Neue",
          "Arial",
          "sans-serif",
        ],
        mono: ["ui-monospace", "SFMono-Regular", "Menlo", "Consolas", "monospace"],
      },
    },
  },
  plugins: [],
};

export default config;

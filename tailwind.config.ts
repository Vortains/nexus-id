import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        navy: {
          50: "#eef3fa", 100: "#d9e4f3", 200: "#b3c9e6", 300: "#84a6d4",
          400: "#4f7cb8", 500: "#2f5d9e", 600: "#1d4a85", 700: "#163a6b",
          800: "#10294d", 900: "#0a1c36", 950: "#061224",
        },
        accent: {
          50: "#eef6ff", 100: "#d9eaff", 200: "#bcdbff", 300: "#8ec4ff",
          400: "#59a2ff", 500: "#3380fc", 600: "#1d63eb", 700: "#154ed8",
          800: "#1840af", 900: "#193a8a",
        },
      },
      fontFamily: {
        sans: ["Inter", "system-ui", "-apple-system", "Segoe UI", "Roboto", "sans-serif"],
        mono: ["ui-monospace", "SFMono-Regular", "Menlo", "monospace"],
      },
    },
  },
  plugins: [],
};
export default config;

/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        navy: {
          900: "#14213D",
          800: "#1E2F54",
          700: "#283E6E",
        },
        brand: {
          blue: "#2563EB",
          teal: "#14B8A6",
          surface: "#F8FAFC",
          ink: "#0F172A",
        },
      },
      fontFamily: {
        sans: ["Inter", "system-ui", "-apple-system", "Segoe UI", "Roboto", "sans-serif"],
      },
    },
  },
  plugins: [],
};

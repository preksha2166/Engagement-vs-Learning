/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./app/**/*.{js,ts,jsx,tsx}",
    "./components/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        indigoDeep: "#1E1B4B",
        indigoSoft: "#4F46E5",
        softWhite: "#F9FAFB",
        accentSky: "#38BDF8",
        accentEmerald: "#10B981",
      },
    },
  },
  plugins: [],
};


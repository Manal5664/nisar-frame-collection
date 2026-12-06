/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./templates/**/*.html", "./static/js/**/*.js"],
  theme: {
    extend: {
      colors: {
        brand: {
          cream: "#FAF8F5", ivory: "#F4EFE6", sand: "#EAE4D8", border: "#E2DBD0",
          charcoal: "#22201E", black: "#131211", gold: "#B89456", goldHover: "#9E7B3E",
          wood: "#7A542E", woodDark: "#4A3018", muted: "#716C64",
        },
        admin: {
          sidebar: "#18181B", bg: "#F4F4F5", card: "#FFFFFF", border: "#E4E4E7",
          primary: "#A16207", primaryHover: "#854D0E",
        },
      },
      fontFamily: {
        serif: ['"Cormorant Garamond"', "Georgia", "serif"],
        sans: ['"Plus Jakarta Sans"', "system-ui", "-apple-system", "sans-serif"],
      },
    },
  },
  plugins: [],
};

import plugin from "tailwindcss/plugin";

/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {},
  },
  plugins: [
    plugin(({ addVariant }) => {
      // used with a finger: bigger buttons, and buttons for what needs keys
      addVariant("coarse", "@media (pointer: coarse)");
      // a phone: the panel opens next to the canvas only when it is asked for
      addVariant(
        "compact",
        "@media (max-width: 767px), (max-height: 500px) and (pointer: coarse)",
      );
      // the same held upright, with everything below the canvas
      addVariant(
        "tall",
        "@media (max-width: 767px) and (orientation: portrait)",
      );
      // too narrow for the whole top bar, with room for a second row
      addVariant(
        "stacked",
        "@media (max-width: 960px) and (orientation: portrait), (max-width: 960px) and (min-height: 501px)",
      );
    }),
  ],
};

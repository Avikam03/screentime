const names = [
  'page',  'card', 'ink', 'muted', 'line', 'control', 'control-hover', 'raised', 'track', 'bar',
  'bar-hover', 'switch', 'accent', 'link', 'danger', 'danger-text',
];

/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      // Values live in public/theme.css, which the blocked page uses too.
      colors: Object.fromEntries(names.map((name) => [name, `var(--${name})`])),
    },
  },
}

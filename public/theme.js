// Runs before the page paints so the theme doesn't flash.
document.documentElement.classList.toggle(
  'dark',
  localStorage.theme ? localStorage.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches,
);

// Sets the saved colour theme before the page is drawn, so a light page never flashes dark (see src/components/theme.ts).
try {
  if (localStorage.getItem("tg_theme") === "light") document.documentElement.dataset.theme = "light";
} catch (e) {
  /* storage unavailable: the dark default stays */
}

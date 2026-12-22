// Sets the saved colour theme before the page is drawn, so a light page never flashes dark (see src/components/theme.ts).
// Also marks a visitor who has finished the first lesson, so the prerendered page hides its first-lesson hint.
try {
  if (localStorage.getItem("tg_theme") === "light") document.documentElement.dataset.theme = "light";
  if (localStorage.getItem("tg.firstLessonCompleted") === "1") document.documentElement.dataset.introDone = "";
} catch (e) {
  /* storage unavailable: the dark default stays */
}

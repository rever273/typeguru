// Sets the saved colour theme before the page is drawn, so a light page never flashes dark (see src/components/theme.ts).
// Also marks a visitor who has finished the first lesson, so the prerendered page hides its first-lesson hint.
try {
  if (localStorage.getItem("tg_theme") === "light") document.documentElement.dataset.theme = "light";
  if (localStorage.getItem("tg.firstLessonCompleted") === "1") document.documentElement.dataset.introDone = "";
} catch (e) {
  /* storage unavailable: the dark default stays */
}

// A built file of the page that fails to load while the page opens (a 404 in the middle of a deploy may be kept by the browser and used
// again without asking, see _headers): the files are asked for past the cache and the page is reloaded. Not after the page has loaded,
// nor after the first key press or touch, so a lesson is never
// thrown away (later pages have lazyPage.tsx); not more than once a minute, and not at all without the stamp.
(function () {
  var asked = false;
  var used = false;
  function use() { used = true; }
  addEventListener("keydown", use, true);
  addEventListener("pointerdown", use, true);
  function recover(event) {
    var el = event.target;
    var url = el && (el.tagName === "SCRIPT" || el.tagName === "LINK") && (el.src || el.href);
    if (asked || used || !url || url.indexOf(location.origin + "/assets/") !== 0) return;
    asked = true;
    var all = document.querySelectorAll('script[src^="/assets/"], link[href^="/assets/"]');
    var urls = [url].concat(Array.prototype.map.call(all, function (e) { return e.src || e.href; }));
    Promise.all(urls.filter(function (u, i) { return urls.indexOf(u) === i; }).map(function (u) { return fetch(u, { cache: "reload" }); }))
      .then(function () {
        // the key of lazyPage.tsx: one reload between the two
        var key = "tg.chunkReloadAt";
        if (used || Date.now() - (Number(sessionStorage.getItem(key)) || 0) < 60000) return;
        sessionStorage.setItem(key, String(Date.now()));
        location.reload();
      })
      .catch(function () {
        /* offline or storage blocked: no reload */
      });
  }
  // capture: the error of a file does not bubble
  addEventListener("error", recover, true);
  addEventListener("load", function () { removeEventListener("error", recover, true); });
})();

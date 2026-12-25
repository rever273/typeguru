import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

/** the button comes after this many pixels */
const SHOW_AFTER = 400;

/** An arrow of voxels on a grass block of TypeWorld: a pixel is 3 units wide, the darker copy behind it is its side. */
const ARROW = "M19.5 4h3v3h3v3h3v3h3v3h-6v6h-9v-6h-6v-3h3v-3h3V7h3z";

/** Back to the top of a long page; the ring round the button fills with the part of the page already scrolled. `onTop` takes the focus over. */
export function ScrollTop({ onTop }: { onTop?: () => void }) {
  const { t } = useTranslation();
  const button = useRef<HTMLButtonElement>(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    let frame = 0;
    const page = document.documentElement;
    const measure = () => {
      frame = 0;
      const room = page.scrollHeight - window.innerHeight;
      // the ring follows every frame, so it is set past React
      button.current?.style.setProperty("--scrolled", String(room > 0 ? Math.min(1, Math.max(0, window.scrollY / room)) : 0));
      // it stops above the footer, whose links stand in the same corner
      const footer = document.querySelector(".app > footer")?.getBoundingClientRect().top ?? Infinity;
      button.current?.style.setProperty("--lift", `${Math.max(0, window.innerHeight - footer)}px`);
      setShown(window.scrollY > SHOW_AFTER);
    };
    const later = () => { frame ||= requestAnimationFrame(measure); };
    measure();
    window.addEventListener("scroll", later, { passive: true });
    window.addEventListener("resize", later);
    // another table or a filter changes the height of the page without a scroll
    const height = new ResizeObserver(later);
    height.observe(document.body);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", later);
      window.removeEventListener("resize", later);
      height.disconnect();
    };
  }, []);
  const up = () => {
    window.scrollTo({ top: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    onTop?.();
  };
  return (
    <button ref={button} type="button" className={`scroll-top${shown ? " scroll-top-on" : ""}`} onClick={up} aria-label={t("top.toStart")} title={t("top.toStart")} data-testid="scroll-top">
      <svg className="scroll-top-ring" viewBox="0 0 60 60" aria-hidden="true">
        <circle cx="30" cy="30" r="27" />
        <circle cx="30" cy="30" r="27" pathLength="1" />
      </svg>
      <svg className="scroll-top-block" viewBox="0 0 42 44" aria-hidden="true">
        <path fill="#79c05a" d="M21 20 37 28 21 36 5 28z" />
        <path fill="#8a5f3c" d="M5 28 21 36v7L5 35z" />
        <path fill="#6b4729" d="M37 28 21 36v7l16-8z" />
        <path fill="#5da544" d="M5 28 21 36v2.6L17 36.6v1.6L13 36.2v-1.6L9 32.6v1.4L5 32z" />
        <path fill="#4b8b37" d="M37 28 21 36v2.6l4-2v1.6l4-2v-1.6l4-2V34l4-2z" />
        <g className="scroll-top-arrow">
          <path fill="#b98a1e" d={ARROW} transform="translate(2 1.6)" />
          <path fill="#ffd45e" d={ARROW} />
          <path fill="#ffeaa6" d="M19.5 4h3v3h-3zM16.5 7h3v3h-3zM13.5 10h3v3h-3zM10.5 13h3v3h-3z" />
        </g>
      </svg>
    </button>
  );
}

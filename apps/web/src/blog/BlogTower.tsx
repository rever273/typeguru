import { useEffect, useState } from "react";
import type { BlogArticle } from "./content.ts";

export type TowerGroup = { id: string; title: string; block: string; color: string; articles: readonly BlogArticle[] };
/** the row of an article in the list */
export const rowId = (slug: string) => `guide-${slug}`;

/**
 * The column beside the list of guides: a block of TypeWorld for every guide, in the material of its topic. The blocks above the reading line are
 * built, the rest are shadows, so scrolling down builds the column. A click goes to the guide. It is an ornament for the mouse and the eye:
 * the topic links above the list do the same for the keyboard and screen readers.
 */
export function BlogTower({ groups, onTopic }: { groups: readonly TowerGroup[]; onTopic: (id: string) => void }) {
  const cubes = groups.flatMap((group) => group.articles.map((article) => ({ slug: article.slug, title: article.title, group })));
  const [built, setBuilt] = useState(1);
  const slugs = cubes.map((cube) => cube.slug).join(" ");
  useEffect(() => {
    const rows = slugs.split(" ").map((slug) => document.getElementById(rowId(slug)));
    let frame = 0;
    const measure = () => {
      frame = 0;
      const line = window.innerHeight * 0.55;
      const atEnd = window.scrollY > 0 && window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
      setBuilt(atEnd ? rows.length : Math.max(1, rows.filter((row) => row && row.getBoundingClientRect().top < line).length));
    };
    const ask = () => { frame ||= requestAnimationFrame(measure); };
    measure();
    window.addEventListener("scroll", ask, { passive: true });
    window.addEventListener("resize", ask);
    return () => { cancelAnimationFrame(frame); window.removeEventListener("scroll", ask); window.removeEventListener("resize", ask); };
  }, [slugs]);
  const current = cubes[Math.min(built, cubes.length) - 1];
  const topic = current?.group.id;
  useEffect(() => { if (topic) onTopic(topic); }, [topic, onTopic]);
  return (
    <div className="blog-tower" style={{ "--cubes": cubes.length, "--tone": current?.group.color } as React.CSSProperties} aria-hidden="true">
      {cubes.map((cube, i) => (
        <span
          key={cube.slug}
          className={`blog-cube${i < built ? " built" : ""}${i === built - 1 ? " now" : ""}`}
          style={{ zIndex: cubes.length - i, backgroundImage: `url(/blocks/${cube.group.block}.webp)` }}
          title={cube.title}
          onClick={() => document.getElementById(rowId(cube.slug))?.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" })}
        />
      ))}
    </div>
  );
}

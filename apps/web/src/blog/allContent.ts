// Every language of the blog at once, for tests and the prerender (vite.config.ts); the app fetches one language at a time (./content.ts).
import type { BlogContent } from "./content.ts";

// a glob, not an import: a checkout without the private folder simply finds nothing
const found = import.meta.glob<{ blogContent: BlogContent }>("../../../../private/blog/index.ts", { eager: true });

/** the blog, or null when this build has none */
export const blogContent: BlogContent | null = Object.values(found)[0]?.blogContent ?? null;

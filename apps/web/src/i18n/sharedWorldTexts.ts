/**
 * The TypeWorld texts that pages outside the world show too: the description under it, the goal and the home offers of Practice. The build puts
 * only these into a language's file (siteContent.ts); the rest comes with the world page (`loadWorldTexts` in ./index.ts). A text of the world used
 * on another page is added here (apps/web/test/i18n.test.ts checks it).
 */
type Texts = (typeof import("./locales/en"))["default"];

export function withSharedWorldTexts(texts: Texts) {
  const { about, close, goal, hints, home, ideas } = texts.world;
  const items = Object.fromEntries(Object.entries(ideas.items).map(([id, item]) => [id, { name: item.name }]));
  return { ...texts, world: { about, close, goal, hints, home: { families: home.families }, ideas: { items } } };
}

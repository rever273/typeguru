declare module "virtual:typeguru-blog-index" {
  const index: import("./blog/blogIndex").BlogIndex | null;
  export default index;
}

/** the interface texts of a language with the site's search texts (siteContent.ts) */
declare module "virtual:typeguru-locale/*" {
  const texts: ReturnType<typeof import("./seo/siteTexts").withSiteTexts<ReturnType<typeof import("./i18n/sharedWorldTexts").withSharedWorldTexts>>>;
  export default texts;
}

declare module "virtual:typeguru-page-heads" {
  const heads: import("./seo/siteTexts").PageHeads;
  export default heads;
}

declare module "virtual:typeguru-blog-ui" {
  const texts: Record<import("./seo/site").SiteLanguage, { ui: (typeof import("./i18n/locales/en").default)["blogUi"]; layouts: Record<string, string> }>;
  export default texts;
}

declare module "virtual:typeguru-blog/*" {
  const text: import("./blog/content").BlogLanguage | null;
  export default text;
}

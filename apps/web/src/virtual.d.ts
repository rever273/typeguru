declare module "virtual:typeguru-blog-index" {
  const index: import("./blog/blogIndex").BlogIndex | null;
  export default index;
}

declare module "virtual:typeguru-blog-ui" {
  const texts: Record<import("./seo/site").SiteLanguage, { ui: (typeof import("./i18n/locales/en").default)["blogUi"]; layouts: Record<string, string> }>;
  export default texts;
}

declare module "virtual:typeguru-blog/*" {
  const text: import("./blog/content").BlogLanguage | null;
  export default text;
}

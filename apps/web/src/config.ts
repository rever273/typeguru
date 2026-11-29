/** Point deployed builds at their exact source revision; local builds fall back to the repository. */
const SOURCE_REPOSITORY = "https://github.com/rever273/typeguru";
const revision = import.meta.env.VITE_SOURCE_REVISION;
export const SOURCE_URL = revision && /^[a-f0-9]{40}$/i.test(revision) ? `${SOURCE_REPOSITORY}/tree/${revision}` : SOURCE_REPOSITORY;
/** a file of the repository at the deployed revision */
export const sourceFile = (file: string): string => (SOURCE_URL === SOURCE_REPOSITORY ? `${SOURCE_REPOSITORY}/blob/main/${file}` : `${SOURCE_URL.replace("/tree/", "/blob/")}/${file}`);
export const SITE_NAME = "TypeGuru";
/** who runs this site and how to reach them, for the privacy policy and terms; a production deployment refuses to start while empty */
export const OPERATOR_NAME = "rever273";
export const CONTACT_EMAIL = "ivan.sendmessage27@gmail.com";
export const CONTACT_TELEGRAM = "https://t.me/IvarCrazy";
export const LEGAL_UPDATED = "29 November 2026";

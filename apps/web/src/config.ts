import { version } from "../../../package.json";

/** Point deployed builds at their exact source revision; local builds fall back to the repository. */
const SOURCE_REPOSITORY = "https://github.com/rever273/typeguru";
const revision = import.meta.env.VITE_SOURCE_REVISION;
const sourceRevision = revision && /^[a-f0-9]{40}$/i.test(revision) ? revision : null;
export const SOURCE_URL = sourceRevision ? `${SOURCE_REPOSITORY}/tree/${sourceRevision}` : SOURCE_REPOSITORY;
const [major, minor, patch] = version.split(".");
const pushNumber = Number(import.meta.env.VITE_PUSH_NUMBER || 0);
export const SITE_VERSION = `v${major}.${minor}.${Number(patch) + pushNumber}`;
/** a file of the repository at the deployed revision */
export const sourceFile = (file: string): string => (SOURCE_URL === SOURCE_REPOSITORY ? `${SOURCE_REPOSITORY}/blob/main/${file}` : `${SOURCE_URL.replace("/tree/", "/blob/")}/${file}`);
export const SITE_NAME = "TypeGuru";

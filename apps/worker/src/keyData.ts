import type { TypingLanguage } from "@typeguru/contracts";
import { buildKeyData, type KeyData } from "@typeguru/core";
import blacklistRu from "../../../content/typing/keybr/blacklist-ru.json";
import modelRuUri from "../../../content/typing/keybr/model-ru.data?inline";
import obsceneRu from "../../../content/typing/obscene-ru.txt?raw";
import wordsRu from "../../../content/typing/words-ru.txt?raw";
import blacklist from "../../../content/typing/keybr/blacklist-en.json";
import modelUri from "../../../content/typing/keybr/model-en.data?inline";
import wordsText from "../../../content/typing/words-en.txt?raw";

/**
 * The keybr letter model, its blacklist and the word list ship inside the Worker bundle (no file system, no extra request). They are
 * parsed at module top level, i.e. when the isolate starts (outside the CPU budget of a request), and kept for every request in it.
 */
const bytes = (uri: string): Uint8Array => Uint8Array.from(atob(uri.slice(uri.indexOf(",") + 1)), (c) => c.charCodeAt(0));
const data: Record<TypingLanguage, KeyData> = {
  en: buildKeyData(bytes(modelUri), blacklist as string[], wordsText),
  ru: buildKeyData(bytes(modelRuUri), blacklistRu as string[], wordsRu, "ru", obsceneRu.split(/\r?\n/)),
};

export const keyData = (lang: TypingLanguage = "en"): KeyData => data[lang];

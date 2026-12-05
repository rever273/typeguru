import { TYPING_LANGUAGES, type TypingLanguage } from "@typeguru/contracts";
import { buildKeyData, type KeyData } from "@typeguru/core";
import blacklistRu from "../../../content/typing/models/blacklist-ru.json";
import modelRuUri from "../../../content/typing/models/model-ru.data?inline";
import obsceneRu from "../../../content/typing/obscene-ru.txt?raw";
import wordsRu from "../../../content/typing/words-ru.txt?raw";
import blacklist from "../../../content/typing/models/blacklist-en.json";
import modelUri from "../../../content/typing/models/model-en.data?inline";
import wordsText from "../../../content/typing/words-en.txt?raw";
import modelEsUri from "../../../content/typing/models/model-es.data?inline";
import blacklistEs from "../../../content/typing/models/blacklist-es.json";
import wordsEs from "../../../content/typing/words-es.txt?raw";
import obsceneEs from "../../../content/typing/obscene-es.txt?raw";

/**
 * The letter model, its blacklist and the word list ship inside the Worker bundle (no file system, no extra request). They are
 * parsed at module top level, i.e. when the isolate starts (outside the CPU budget of a request), and kept for every request in it.
 */
const bytes = (uri: string): Uint8Array => Uint8Array.from(atob(uri.slice(uri.indexOf(",") + 1)), (c) => c.charCodeAt(0));
const data: Partial<Record<TypingLanguage, KeyData>> = {};
const packs = {
  en: [modelUri, blacklist, wordsText, ""],
  ru: [modelRuUri, blacklistRu, wordsRu, obsceneRu],
  es: [modelEsUri, blacklistEs, wordsEs, obsceneEs],
} satisfies Record<TypingLanguage, [string, string[], string, string]>;

export function keyData(lang: TypingLanguage = "en"): KeyData {
  const [model, blacklist, words, blocked] = packs[lang];
  return data[lang] ??= buildKeyData(bytes(model), blacklist, words, lang, blocked ? blocked.trim().split(/\r?\n/) : []);
}

for (const lang of TYPING_LANGUAGES) keyData(lang);

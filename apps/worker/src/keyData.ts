import { TYPING_LANGUAGES, type TypingLanguage } from "@typeguru/contracts";
import { buildKeyData, type KeyData } from "@typeguru/core";
import piecesEn from "../../../content/typing/pieces-en.txt?raw";
import piecesEs from "../../../content/typing/pieces-es.txt?raw";
import piecesRu from "../../../content/typing/pieces-ru.txt?raw";
import wordsEn from "../../../content/typing/words-en.txt?raw";
import wordsEs from "../../../content/typing/words-es.txt?raw";
import wordsRu from "../../../content/typing/words-ru.txt?raw";

/**
 * The pieces of made-up words and the word lists ship inside the Worker bundle (no file system, no extra request). They are
 * parsed at module top level, i.e. when the isolate starts (outside the CPU budget of a request), and kept for every request in it.
 */
const sources: Record<TypingLanguage, [string, string]> = { en: [piecesEn, wordsEn], ru: [piecesRu, wordsRu], es: [piecesEs, wordsEs] };
const data: Partial<Record<TypingLanguage, KeyData>> = {};

export const keyData = (lang: TypingLanguage = "en"): KeyData => (data[lang] ??= buildKeyData(...sources[lang], lang));

for (const lang of TYPING_LANGUAGES) keyData(lang);

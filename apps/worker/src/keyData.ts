import { TYPING_LANGUAGES, type TypingLanguage } from "@typeguru/contracts";
import { buildKeyData, type KeyData } from "@typeguru/core";
import piecesDe from "../../../content/typing/pieces-de.txt?raw";
import piecesEn from "../../../content/typing/pieces-en.txt?raw";
import piecesEs from "../../../content/typing/pieces-es.txt?raw";
import piecesFr from "../../../content/typing/pieces-fr.txt?raw";
import piecesPt from "../../../content/typing/pieces-pt.txt?raw";
import piecesRu from "../../../content/typing/pieces-ru.txt?raw";
import wordsDe from "../../../content/typing/words-de.txt?raw";
import wordsEn from "../../../content/typing/words-en.txt?raw";
import wordsEs from "../../../content/typing/words-es.txt?raw";
import wordsFr from "../../../content/typing/words-fr.txt?raw";
import wordsPt from "../../../content/typing/words-pt.txt?raw";
import wordsRu from "../../../content/typing/words-ru.txt?raw";

/**
 * The pieces of made-up words and the word lists ship inside the Worker bundle (no file system, no extra request). They are
 * parsed at module top level, i.e. when the isolate starts (outside the CPU budget of a request), and kept for every request in it.
 */
const sources: Record<TypingLanguage, [string, string]> = {
  en: [piecesEn, wordsEn], ru: [piecesRu, wordsRu], es: [piecesEs, wordsEs], de: [piecesDe, wordsDe], fr: [piecesFr, wordsFr], pt: [piecesPt, wordsPt],
};
const data: Partial<Record<TypingLanguage, KeyData>> = {};

export const keyData = (lang: TypingLanguage = "en"): KeyData => (data[lang] ??= buildKeyData(...sources[lang], lang));

for (const lang of TYPING_LANGUAGES) keyData(lang);

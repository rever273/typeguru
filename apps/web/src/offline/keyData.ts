import { buildKeyData, type KeyData } from "@typeguru/core";
import blacklist from "../../../../content/typing/models/blacklist-en.json";
import modelUri from "../../../../content/typing/models/model-en.data?inline";
import wordsText from "../../../../content/typing/words-en.txt?raw";

/**
 * The letter model and the word list, built in the browser for offline practice only. This module is imported lazily (dynamic import),
 * so its half a megabyte of words is downloaded only when the server could not be reached and the person asks to practise offline.
 */
const base64 = modelUri.slice(modelUri.indexOf(",") + 1);
const data: KeyData = buildKeyData(Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)), blacklist as string[], wordsText);

export default data;

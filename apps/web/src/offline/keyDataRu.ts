import { buildKeyData, type KeyData } from "@typeguru/core";
import blacklist from "../../../../content/typing/models/blacklist-ru.json";
import modelUri from "../../../../content/typing/models/model-ru.data?inline";
import obscene from "../../../../content/typing/obscene-ru.txt?raw";
import wordsText from "../../../../content/typing/words-ru.txt?raw";

/** the Russian lesson data for offline practice: its own chunk, downloaded only by someone who practises Russian offline */
const base64 = modelUri.slice(modelUri.indexOf(",") + 1);
const data: KeyData = buildKeyData(Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)), blacklist as string[], wordsText, "ru", obscene.split(/\r?\n/));

export default data;

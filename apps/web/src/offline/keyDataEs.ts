import { buildKeyData } from "@typeguru/core";
import blacklist from "../../../../content/typing/models/blacklist-es.json";
import model from "../../../../content/typing/models/model-es.data?inline";
import words from "../../../../content/typing/words-es.txt?raw";
import blocked from "../../../../content/typing/obscene-es.txt?raw";

const bytes = Uint8Array.from(atob(model.slice(model.indexOf(",") + 1)), (char) => char.charCodeAt(0));
export default buildKeyData(bytes, blacklist, words, "es", blocked.trim().split(/\r?\n/));

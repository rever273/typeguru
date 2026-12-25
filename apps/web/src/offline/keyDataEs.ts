import { buildKeyData } from "@typeguru/core";
import pieces from "../../../../content/typing/pieces-es.txt?raw";
import words from "../../../../content/typing/words-es.txt?raw";

/** the lesson data of offline practice, loaded only when it is needed */
export default buildKeyData(pieces, words, "es");

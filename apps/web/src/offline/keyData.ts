import { buildKeyData } from "@typeguru/core";
import pieces from "../../../../content/typing/pieces-en.txt?raw";
import words from "../../../../content/typing/words-en.txt?raw";

/** the lesson data of offline practice, loaded only when it is needed */
export default buildKeyData(pieces, words, "en");

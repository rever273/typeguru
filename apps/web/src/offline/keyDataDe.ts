import { buildKeyData } from "@typeguru/core";
import pieces from "../../../../content/typing/pieces-de.txt?raw";
import words from "../../../../content/typing/words-de.txt?raw";

/** the lesson data of offline practice, loaded only when it is needed */
export default buildKeyData(pieces, words, "de");

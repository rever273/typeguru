/** The lesson rules of every typing language, one file each. How to add one: docs/typing-layouts.md. */
import type { TypingLanguage } from "@typeguru/contracts";
import { de } from "./de.js";
import { en } from "./en.js";
import { es } from "./es.js";
import { fr } from "./fr.js";
import { pt } from "./pt.js";
import { ru } from "./ru.js";
import type { LanguageRules } from "./types.js";

export const LANGUAGE_RULES: Readonly<Record<TypingLanguage, LanguageRules>> = { en, ru, es, de, fr, pt };

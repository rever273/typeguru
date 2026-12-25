/**
 * The rules of the Key Builder: a key's figures, which letters are open and which is in focus, and the forecasts.
 * A key's figures are a running tally that takes one lesson at a time (foldKey). The raw lessons stay the source of truth, and the tally can
 * always be made again from them (see state.ts).
 */
export * from "./guided/rules.js";
export * from "./guided/keyStats.js";
export * from "./guided/lessonKeys.js";
export * from "./guided/forecast.js";

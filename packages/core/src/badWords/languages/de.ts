import type { RudeWords } from "./types.js";

/** German. Roots are wide ("kack" also drops harmless made-up words); families are exact, ordinary words that only look alike stay */
export const de: RudeWords = {
  roots: [
    "fick", "fik", "wichs", "wix", "fotz", "votz", "fut$", "möse", "muschi", "schwanz", "schwänz", "pimmel", "titte", "titt", "brüst", "busen", "hoden", "nackt",
    "vögel", "bums", "bumse", "geil", "nutt", "hure", "huren", "schlamp", "zuhält", "bordell", "porn", "sex", "arsch", "ärsch", "scheiß", "scheiss", "schiss",
    "kack", "kak", "piss", "kotz", "furz", "pups", "popo", "neger", "nigg", "kanak", "kanack", "zigeun", "spast", "mongo", "krüppel", "idiot", "trottel", "depp",
    "bastard", "wichser", "schwuchtel", "tunte", "nazi", "hitl", "fascho", "heil", "tot$", "mord", "töt", "killer", "drog", "koks",
  ],
  families: [
    // swearing and insults
    "scheiß", "scheiss", "beschiss", "geschissen", "^verschissen", "^scheiße", "^arsch", "^ärsch", "arschloch", "arschlöch", "arschgesicht", "^kack", "kacke", "^kacka", "^piss", "angepisst", "^verpiss",
    "^kotz", "^angekotz", "^furz", "^pups", "^fick", "gefickt", "^ficke", "^verfickt", "wichs", "wichser", "fotze", "^nutte", "^hure", "^huren", "hurensohn",
    "^schlampe", "^flittchen", "^luder$", "^miststück", "^dreckstück", "drecksack", "^dreckskerl", "^dreckschwein", "^scheißkerl", "^bastard", "schwuchtel",
    "^tunte", "^kanake", "^neger", "^nigger", "^zigeun", "^spast", "^mongo$", "^krüppel", "^idiot", "idiotin$", "^volltrottel", "^trottel", "^depp", "^deppen$",
    "^schwachkopf", "^schwachköpfe", "^vollidiot", "^blödmann", "^dumpfbacke", "^arschgesicht", "^dickschädel$", "^wichtigtuer", "^penner", "^spinner$", "^verdammt", "^gottverdamm",
    "^verarsch", "verarsch", "^sau$", "^sauerei", "^saustall", "^schweinehund", "^drecksau", "^lümmel", "^tölpel",
    // sex and the body
    "^sex", "^sexy", "^porno", "^pornos", "^penis", "vagina", "^busen", "^brüste", "brustwarze", "^titte", "^titten", "^hoden", "^pimmel",
    "^schwanz$", "^schwänze$", "^muschi", "^möse", "^pobacke", "^bumsen", "^bumst", "^bums$", "^vögeln$", "^vögelst$", "^vögelt$", "^gevögelt",
    "orgasmus", "orgasmen", "^orgie", "^orgien", "^erektion", "^sperma", "^kondom", "masturb", "^prostitu", "bordell", "^zuhälter", "^stripper",
    "^striptease", "^geilen?$", "^geiler", "^geiles", "^geilheit", "^notgeil", "^erotisch", "^erotik",
    // violence of a sexual kind, slurs of history
    "vergewaltig", "^nazi", "^hitler", "^judenhass", "^holocaust",
  ],
};

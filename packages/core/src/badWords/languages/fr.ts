import type { RudeWords } from "./types.js";

/** French */
export const fr: RudeWords = {
  // letters without accents, as they are typed; for made-up words only, so wide
  roots: [
    "merd", "putain", "putan", "pute", "^con$", "conar", "conas", "^conne", "^cul", "cul$", "encul", "couil", "^bite", "bites$", "^bais", "salop", "salaud", "foutr", "fout", "bordel",
    "garce", "petas", "poufi", "^pede", "pede$", "tapet", "gouin", "fiot", "enfoir", "^chie", "^chio", "^chia", "niqu", "branl", "nibar", "nich", "^zob", "zizi", "teub", "^pet$",
    "^vio", "youp", "bougn", "chinto", "boche", "bambou", "abruti", "debil", "mongol", "gogol", "batard", "pucel", "salau",
  ],
  // real words: exact families, so that "culture", "violon", "computer" or "concours" stay
  families: [
    "merd", "^emmerd", "^putains?$", "^putes?$", "^putasse", "^cons?$", "^connes?$", "^connard", "^connass", "^conneries?$", "^déconn(e|es|ez|er|é|ais|ait|ent)$", "^culs?$", "^cucul",
    "^encul", "^couill", "^bites?$", "^bais(e|es|er|ez|é|ée|és|ées|ais|ait|ent|eur|eurs|euse)$", "^salaud", "^salop", "^saligaud", "^fout(re|u|ue|us|ues|ez|ais|ait|ent|ons|oir|aises?|rement|aient|rais)?$", "^foutaises?$",
    "^bordels?$", "^garces?$", "^pétass", "^pouf(f)?iass", "^pédés?$", "^tapettes?$", "^gouines?$", "^fiottes?$", "^tantouz", "^enfoiré", "^chi(er|é|ée|és|ant|ante|ants|antes|asse|asses|otte|ottes|ait|ais)$",
    "^piss(e|es|er|é|ait|ent|eur|euse|otière)?s?$", "^pets?$", "^pét(er|é|ée|és|ez|ait|ais)$", "^pète(s|nt)?$", "^band(er|ant|ante)$", "^branl", "^niqu(e|es|er|é|ée|és|ez|ent)$", "^nibards?$", "^nichons?$", "^zizis?$", "^zobs?$",
    "^seins$", "^tétons?$", "^sexe", "^sexuel", "^sexualité", "^sexy$", "^porn", "^orgasm", "^orgies?$", "^pénis$", "^vagins?$", "^vulves?$", "^clitoris", "^testicules?$", "^anus$", "^sperm", "^sodom", "^fellation",
    "^masturb", "^érotiqu", "^érotisme", "^érection", "^prostitu", "^proxénèt", "^puceaux?$", "^pucelles?$", "^strip", "^lubrique", "^orgiaque", "^préservatifs?$",
    "^viols?$", "^viol(er|é|ée|és|ées|ez|ait|ais|aient|era|eur|eurs|euse)$", "^pédophil", "^inceste", "^incestueu",
    "^nègres?$", "^négr(o|os|esse|esses)$", "^youpin", "^bougnoul", "^chinetoqu", "^boches?$", "^bamboulas?$", "^moricaud", "^bâtards?$", "^bâtarde", "^mongol(ien|ienne|iens|iennes)?s?$", "^gogols?$", "^gonzesses?$", "^homos?$", "^pd$",
    "^idiot", "^imbécil", "^crétin", "^débil", "^abruti", "^taré", "^attardée?s?$", "^salopard",
    "^fesses?$", "^violes?$", "^nazi", "^dégueu", "^gueul", "^cocue?s?$", "^popotin", "^suc(e|es|er|é|ée|ez|ait|ent|eur|eurs|euse)$", "^chattes?$", "^pelot(er|é|ée|ait)$", "^allumeuse", "^catins?$", "^éjacul", "^génita", "^scrotum", "^partouz", "^lopette", "^pédo",
  ],
};

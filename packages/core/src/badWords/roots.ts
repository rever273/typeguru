/**
 * D197, D250: rude roots that must not appear in practice words; TypeGuru's own list. It is read when the data is built
 * (scripts/build-pieces.ts for made-up words, build-wordlist.mjs and build-spanish-data.mjs for the word lists) and by tests, never by the page: there every root is only a number
 * (pseudoWords.ts, rootHash). "^" and "$" are the ends of a word.
 */
import { de } from "./languages/de.js";
import { fr } from "./languages/fr.js";
import { pt } from "./languages/pt.js";
import type { RudeWords } from "./languages/types.js";

/** the plain ones; a few ordinary words hold them by chance ("cocktail", "корабля"), so they are for made-up words only */
const STRICT = [
  // English
  "fuck", "cunt", "nigg", "shit", "slut", "whore", "dick", "cock", "twat", "wank", "piss", "fag", "porn", "rape", "tits", "penis", "bitch", "anus",
  // Spanish
  "puta", "puto", "polla", "mierd", "joder", "verga", "pendej", "cabron", "maric", "follar", "chocho", "gilipoll", "^culo",
  // Russian (ё is folded to е before the check)
  "хуй", "хуе", "хуя", "хуи", "пизд", "пезд", "бля", "ебан", "ебат", "ебло", "ебуч", "залуп", "пидор", "пидар", "пидр", "мудак", "мудил", "шлюх", "жоп",
  "суки", "сучк", "сучар", "дроч", "гандон", "гондон", "говн", "дерьм", "ублюд", "^еб", "^сука",
];

/**
 * The wider ones: many of them sit in harmless words too ("document", "night", "torpedo"), but a made-up word that is lost
 * costs nothing, the next one is drawn. Spelling variants (k for c, z for s, y for i, ph for f, one letter for two) are matched by
 * foldSpelling; "=" keeps a root to its exact spelling.
 */
const LATIN = [
  // sex and the body
  "fuc", "sex", "cunn", "clit", "^cum", "cum$", "cums$", "jiz", "cooch", "poon", "pusi", "puss", "boob", "titt", "tity", "^tit",
  "felch", "felat", "sodom", "orgas", "orgi", "erot", "incest", "pedo", "semen", "sperm", "vagi", "vag$", "vulv", "dildo", "^anal", "anals$", "condom", "condum", "boner",
  "peni", "genit", "scrot", "testic", "nutsa", "nippl", "pube", "pubi", "whor", "^hore$", "hooker", "prosti", "schlong", "prick", "masturb", "wanc", "blowj", "handj", "gangb", "bukk", "hentai", "milf", "smut", "beasti", "bestia", "splooge", "jugg", "nalga", "ojete", "pezon",
  // bodily and general vulgarity
  "^ass", "ass$", "^arse", "arse$", "arsh", "azz", "buttho", "bolloc", "bugger", "bastar", "crap", "turd", "fecal", "feces", "poop", "fart", "douch", 
  "^pis", "skank", "slag", "damn", "caca", "pipi",
  // insults, slurs, faith
  "idiot", "moron", "imbec", "cretin", "retard", "tard$", "tards$", "spaz", "=dyke", "lesb", "homo", "queer", "gay", "poof", "tranny", "shemal", "nigl", "niga", "nige", "nigr", "negr",
  "heeb", "kike", "jew", "yid", "^jap$", "japs", "gook", "chink", "dago", "^wop", "^spic", "spick", "coon", "honk", "wetbac", "beaner", "darki",
  "wog$", "wogs$", "paki", "kraut", "redsk", "nazi", "jigab", "hitler", "satan", "christ", "crist", "jesus", "allah",
  // Spanish
  "puti", "puton", "ramer", "furci", "zorr", "coño", "conch", "chupa", "chupe", "mamad", "mamon", "pajer", "pajil", "^paja$", "culo$", "culer", "culia", "culea", "encul", "cagad", "cagar", "cagon", "cague",
  "teta$", "tetas", "teton", "^pene", "pene$", "picha", "chumin", "folla", "cojon", "cogid", "jod", "mier$", "gili", "estup", "subnor", "taras", "bollera", "sarasa", "sudac", "guarr", "ching", "hueva", "huevon",
  // Russian ones in Latin letters
  "pizd", "pezd", "blya", "blia", "ebat", "ebal", "zaeb", "mudak", "pidor", "pidar", "gandon", "zalup", "nahui", "nahuy", "dolboe", "huil", "suka",
  "boludo", "boluda", "pelotud", "coito", "esperm", "eyacul", "bucet", "lolit", "boiol", "cabro", "trolo",
];
const CYRILLIC = [
  "хую", "^хер", "херн", "херов", "писд", "блят", "аеб", "ееб", "оеб", "уеб", "ыеб", "ъеб", "ьеб", "иеб", "ебл", "ебн", "ебуш", "ебуч", "^жеп", "сран", "срал", "срак", "срат", "гавн", "говен", "перд", "ссат", "ссал", "ссык", "ссыт",
  "мудач", "мудо", "^муди", "пидо", "педик", "педер", "гомик", "гомос", "лесби", "шлюш", "шалав", "потаск", "простит", "^сук", "сука$", "суку$", "сукин", "бзд", "^манд", "манда$", "мандав", "кондом", "минет", "трах", "сперм", "пенис",
  "сиськ", "^сись", "титьк", "вагин", "влагал", "клитор", "оргаз", "^орги", "секс", "порн", "^анал", "анус", "вырод", "гнид", "мраз", "сволоч", "падл", "идиот", "дебил", "крети", "придур", "дурак", "дура$", "чмо", "^лох", "лошар", "^даун",
  "жид", "хохл", "хохол", "кацап", "москал", "чурк", "чурок", "хач", "чучм", "ниг", "негр", "пиндо", "армяш", "азер$", "фашис", "нацис", "гитлер", "какаш", "^кака", "писюн", "письк", "писек", "пипис", "ебе$", "еби$", "ебал",
  "аллах", "иисус", "христ", "сатан",
];

/**
 * Real words that stay out of the word lists, besides the listed words of ./index.ts (D252): families of words, as patterns. What belongs here:
 * swearing, sexual acts and parts of the body, slurs, insults to somebody's mind, sexual violence, prostitution. Ordinary words that only look alike stay in the lists ("therapist",
 * "scrap", "niggle", "homosexual", "корабля", "computadora"), and so do words that are blunt but plain ("hell", "дурак", "черт").
 */
const LIST_FAMILIES = [
  // English
  "^bitch", "bullshit", "^whore", "^slut", "^shit", "^cocksuck", "^dicks$", "^arse(s|holes?)?$", "^asshole", "^bastards?$", "^bestial$", "^blowjob", "^boners?$", "^butts?$", "^anus", "^ejacul", "^milfs?$", "^orgi(es)?$", "^penis", "^pussies$", "^tits?$", "^smuts?$", "^wank", "^porn", "^rap(e|ed|es|ist|ists)$", "^erotic", "^masturb", "^orgasm", "^orgiast", "^sodomi", "^fetish", "^fornic", "^copulat", "^molest(s|ed|er|ers|ing|ation)?$", "^nympho",
  "^genital", "^scrotum", "^vagina", "^clitor", "^testicle", "^penile$", "^pubic$", "^phall", "^foreskin", "^hymen", "^coit", "^sperm", "^erection", "^erectile$", "^horni(er|est)$", "^sexy$", "^sexi(er|est|ly|ness)$", "^sexed$", "^sexing$", "^sexting$", "^sexpot$", "^cybersex", "^oversexed",
  "^incestuous", "^pervert", "^perversion", "^prostitut", "^hooker", "^brothel", "^bordello", "^pimp$", "^pimps$", "^pimped$", "^pimping$", "^stripper", "^striptease", "^harlot", "^trollop", "^strumpet", "^floozy", "^bimbo", "^huss(y|ies)$",
  "^shagged$", "^shagging$", "^kinki", "^kinky$", "^boobies$", "^bugger", "^turds?$", "^poops?$", "^pooped$", "^pooping$", "^fart(s|ed|ing)?$", "^crap(?!e$)", "^piss", "^scums?$", "^pee$", "^pees$", "^peed$", "^peeing$", "^smartarse", "^jackass(es)?$", "^douche", "^slags$", "^sodding$", "^blowies?$",
  "^flamer$", "^damn(s|ed|edest)?$", "^goddam", "^idiot", "^moronic$", "^imbecil", "^cretin", "^retards?$", "^retarded$", "^smutty$", "^morons?$", "^fag(s|ged)?$", "^pricks?$", "^gooks?$", "^chinks?$", "^gypsy$", "^gypsies$", "^gringo$", "^gyp$", "^gypped$", "^squaw$", "^squaws$", "^dykes?$", "^midget", "^redskin", "^wetback", "^queer", "^gayer$", "^gayest$",
  // Spanish
  "^cabron(a|es)?$", "^capullos?$", "^cojones$", "^coños?$", "^culos?$", "^culeros?$", "^gilipoll", "^hijoputas?$", "^jod(er|[aeio])", "^marica", "^maricon", "^mierdas?$", "^pendej", "^pollas?$", "^put[ao]s?$", "^zorras?$", "^follar?$", "^folla(do|da|ndo)$", "^fóllame$",
  "^consolador$", "^coito$", "^correrse$", "^eyacul", "^genitales$", "^clítoris$", "^mamadas$", "^masturb", "^nalgas$", "^ojete$", "^orgías?$", "^pedos?$", "^pene$", "^perras?$", "^tet(a|as|ona)$", "^erótic", "^erotismo$", "^incesto$", "^violación$",
  "^cretinos?$", "^imbécil", "^bastardos?$", "^sexuales$", "^sexualmente$", "^sexualidad$", "^sexys?$", "^pornogr", "^prostitu", "^violar$", "^violó$", "^violad", "^violando$", "^violaron$", "^violaciones$", "^orgasmo", "^penes$", "^pezones$", "^burdel", "^cachond",
  "^caga$", "^cagó$", "^cagué$", "^caga[rdn]", "^cabread", "^mear$", "^maldit[oa]s?$", "^retardad", "^tarado$", "^mariquita$",
  // Russian
  "^секс", "^порн", "^трах(н|а[^р]|$)", "^проститут", "^проституц", "^изнасил", "^насилов", "^насильник", "^извращ", "^педофил", "^мастурб", "^оргазм", "^орги", "^эротич", "^эрекц", "^минет", "^сперм", "^пенис", "^влагалищ", "^клитор", "^мошонк", "^анальн",
  "^сиськ", "^титьк", "^лесби$", "^бордел", "^сутенер", "^шлюш", "^потаск", "^задниц", "^попк", "^какать$", "^попис", "^писаю$", "^хера$", "^хрен", "^сукин", "^сукой$", "^сучий$", "^стерв[аоуы]", "^подон", "^сволоч", "^мразь$", "^мрази$", "^падла$", "^гнида$", "^выродок$", "^лохи$", "^лохов$", "^негр",
  "^идиот", "^кретин", "^дебил", "^придур",
];

const fold = (word: string): string => word.toLowerCase().replace(/ё/g, "е");
const LIST_FAMILY = new RegExp(LIST_FAMILIES.join("|"), "u");
const holds = (roots: readonly string[], word: string): boolean => roots.some((root) => `^${fold(word)}$`.includes(root));

/** the languages with a file of their own; the three first ones share the lists above */
const OWN: Readonly<Record<string, RudeWords | undefined>> = { de, fr, pt };
const ownFamilies = new Map(Object.entries(OWN).map(([lang, words]) => [lang, words!.families.length ? new RegExp(words!.families.join("|"), "u") : null]));

/**
 * True for a word that does not belong in a word list of the lessons, though it is a real one and no listed bad word. A language with its own
 * families goes by them alone: what is rude in English may be an ordinary word there (French "retard").
 */
export const isUnfitWord = (word: string, lang = "en"): boolean => (OWN[lang] ? ownFamilies.get(lang)?.test(word.toLowerCase()) === true : LIST_FAMILY.test(fold(word)));
/** true when a word holds a plainly rude root */
export const isRudeWord = (word: string): boolean => holds(STRICT, word);
/** every root a made-up word may not have */
export const pseudoRoots = (lang: string): readonly string[] => [...STRICT, ...(lang === "ru" ? CYRILLIC : LATIN), ...(OWN[lang]?.roots ?? [])];

// npm run typing:build-wordlist            English
// npm run typing:build-wordlist -- ru path/to/lexicon
//                                          path/to/lexicon holds nspell@2.1.5 and dictionary-ru@3.0.0 (local build inputs, not bundled)
//                                          Russian (frequencies: FrequencyWords OpenSubtitles 2018; valid words: danakt/russian-words;
//                                          ё is written as е, as on the on-screen keyboard; names and obscene words are dropped)
// Builds content/typing/words-en.txt for Key Builder: real English words (SCOWL/ESDB, Australian spelling, size 50) ranked by
// frequency (FrequencyWords, OpenSubtitles 2018). The two sources are downloaded once into var/reference/wordlists (git-ignored);
// only the derived list is published. Offensive words are dropped with the English blacklist (content/typing/models/blacklist-en.json).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cache = path.join(root, "var", "reference", "wordlists");
const SOURCES = {
  "scowl-au-50.txt":
    "http://app.aspell.net/create?max_size=50&spelling=AU&max_variant=0&diacritic=strip&special=hacker&download=wordlist&encoding=utf-8&format=inline",
  "en_full.txt": "https://raw.githubusercontent.com/hermitdave/FrequencyWords/master/content/2018/en/en_full.txt",
};
/** words seen fewer times than this in the subtitles corpus are mostly noise */
const MIN_COUNT = 20;
const MIN_LEN = 2;
const MAX_LEN = 14;
/** halves of contractions split by the subtitles tokenizer ("don't" -> "don"), not words on their own here */
const EXCLUDE = new Set(["don", "ain", "didn", "doesn", "isn", "wasn", "couldn", "shouldn", "wouldn", "hasn", "haven", "aren", "weren", "hadn", "mustn", "needn"]);

/** lower-case abbreviations and first names that a dictionary of this size still holds ("etc", "inc", "tom"); words without a vowel ("std", "km") are dropped by rule */
const NOT_WORDS = new Set(["etc", "inc", "est", "esp", "int", "ind", "gov", "rev", "oz", "yrs", "viz", "tty", "rte", "ohs", "ids", "ems", "ins", "ops", "ups", "cis", "mos", "pas", "pos", "tel", "tom", "zac", "cal", "meg", "deb", "lee", "ken", "ed", "ca", "sal", "tam", "tat", "cox", "yd", "dos", "ll", "fa", "dum", "alb", "ump", "erg", "alt", "ifs", "ell"]);

async function source(name, encoding = "utf8") {
  const file = path.join(cache, name);
  if (!existsSync(file)) {
    mkdirSync(cache, { recursive: true });
    const res = await fetch(SOURCES[name]);
    if (!res.ok) throw new Error(`download failed: ${name} ${res.status}`);
    writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  }
  return new TextDecoder(encoding).decode(readFileSync(file));
}

// Decode the bundled blacklist before filtering words.
const unscramble = (w) => {
  const a = [...w];
  return a.map((_, i) => a[(23 * i + 13) % a.length]).join("");
};

// Russian
const RU_MIN_COUNT = 100;
// Words of the dictionary that are not words to practise: first names and places, abbreviations, letter names, sounds and fragments.
// Words without a vowel and runs of one letter ("эээ") are dropped by rule; the lists below are what a rule cannot see.
const RU_NOT_WORDS = new Set(("джон генри питер сара макс гарри бен тони дон боб марк анна мария томас карл роберт люси скотт чарльз алан ван чикаго картер артур париж лиза марта мишель иисус виктор нил лондон мари смит майка елена санта гордон луи миллер нина натали стюарт луиза николь ян карла диана рим филипп феликс гомер ада сити альберт виктория майя гарольд грин клара тереза андре ники антонио лидия ника софия саша роберта соня леон пьер линкольн марго ромео ванесса форд джоном лука диего отто симон марсель поль давид вероника перси жан августа франсуа нила дина жак джерси дона данте мина берлин бостон борис таня леонардо надя антон петра карло адель антуан педро михаил генрих франко рафаэль марина анну сергей руссо андрей изабелла павел аня маркс винчи шекспир лютер наташа иуда авраам якоб орлеан бурбон жорж флора каролина герман юрий дмитрий яна алексей владимир соломон ольга катерина рика рона нелли агата валерия никита ньютон валентин николя максим байрон эдуард бенедикт адриана иосиф ален гарибальди василий илья ирина миша елизавета полин анастасия густав милан хаим моше коби рено моне хули эван крис брюс арчи анри алек лекс дель тору моро шон мими като мэн вич лео фил дин ник мен ген кон жак бон сун кук хан чан мин лив бут рон бей ред ал ари эли ада эл" +
  " эм ме ма че км тв гм мм хм хи тсс шш тс мс мю чо си ам ан ку ви ки ги гю ву аль па роб ив фи кин бах оз ля хе гу пе мур ча фей ана хот бя дн ас см ук ет кг ло ба кас дак шо оп др шу поу вин вс хай куш ру чур ман арт поп мат ист дь ган тук вл дж кой ун эс учу ль зан удо сер уст кыш ори зи ва евы опа реб шей лги дот сук ямы бь уго але абу объ бац тыс млн млрд ссср маг псы эээ ээ кб кт нм мр бл пр сн кх нр ст пь ск бр гд шм гл тт сп хл спр тр взгл").split(" "));
const OBSCENE = /^(?:на|по|за|вы|у|от|раз|рас|при|до|о|об|с|из|не|ни|пере|про|вз|подъ|отъ|объ|разъ|съ)?(?:ху[йяеи]|пизд|еб(?:а|ис|уч|еш|ут|ет|ен|ну|ля|ищ)|бля(?:д|т|$)|мудак|мудач|мудил|залуп|гандон|пид[оа]р|шлюх|дроч|жоп|говн|суч?к[аиу]$|сучар)/;

// Two- and three-letter words are an explicit list: most of what the dictionaries hold at that length is fragments and rare forms
// ("тво", "теб", "нив"). Reviewed by hand; hunspell must accept them too.
const RU_SHORT = new Set(("не на он мы вы да но за бы же из ну по то от их ее до со ли ни об ей во им уж ко те ой та ту ах ох эй ух ад ум яд юг ус ил ор что это как мне нет так его все она они для был вас нас вот кто вам уже или нам еще там где чем мой раз ему тут моя без том эти ним лет них ней под эту мог мои эта два тот иди ага сам тем три дом про ваш оно наш тех мою нее имя пор при дай всю над сын дня рад мир мое кем две год той оба бог обо вон ума мам час нем вся дал муж сих шоу пап иду пол дам еду вид сон жив шеф суд жду рот ого дни ищу дел шаг сил сто рук кое жил вне нос еда нож чай обе даю еды код ешь бар зря люк ход угу дух мяч душ ура ног тип уши бой ими шум зад чек рак зла ком меч мэр жди зал сне лес зло уме коп сок мак дар шею пей рой вел суп чья газ зак дне ибо лжи рай пью пил сад бум шла шел зол вор ест кот чей вес сыр аду кит шли дед чая сел чаю сна шее нью иск жен гас сны ухо боя игр бал спи бою ели роз дно зуб рут мер чьи бил пан пак шар ряд акт шин ела дик увы пас рок рта век сир аж лед шок рис рту тур сей ищи пар тон фон дым бак вру мая сет чип пес лев бок род риз жар еле яиц миг шеи цел усы шло дню дна пой ран раю пса чао пел лоб лиц еде щит гор чин луч юге тел шея яму пою жми гад гол лук раб чую мел ври бич лгу чье дан гон ром тай хит мал лбу око хор эхо миф фея мед мил фиг кол бык паб швы пал пик мод юга мол топ бои сыт губ яда ока жир тор шах чью дну уха пот чет нею бед роя югу умы дев зов чел эры гуд феи куп вой май лип рыб лен мух мор фин рог пир бай лил лай дав мяу бег ток мае яма яме меж лис нес тик жук щи рас узы дуй лак бью туз гав зим вши пух пуд пул пыл гул пах шут вал лун ухе учи лег хук кар лот шов кур лез пат дуг уму дуб нюх чад рты дыр мех гид лог дог бит эра лат лик зуд худ низ лад шик ишь вод кис бис злы лор таз люд воз оси ляг вен коз цен жуй мыл хат бас шор мук рек тыл кип лом фен куб экс хам цыц вез зли лап псу тер сов уху бес идя жги пер пек сие ища тая зон оса жри эру ода лей чат ель вей ива чик нот туп ара риф ось пуф пай зам вол игл мыс люб мул кап юго фут тиф тир фар мох ров жаб осы злу очи туи зев вер кий фею пни жму рою шип зет ору пси дул вил вли доз ярд лаз луг цех тал вою бур бра уз бое мху чае вое тек йод рву уют ною дум дол шва таю бот шлю быт ежи кум сую фас сом яду лба пят бел юты руб рви виз эре муз чес паф вуз соф бух").split(" "));
// Ordinary words the spelling dictionary does not have.
const RU_REVIEWED = new Set("господи чипсы гамбургер мамуля папуля миленько суперинтендант некомфортно банкомат куриц косячок эвакуатор электрошок приор симбионт беспредел ясненько комфортнее уделал спасибочки неслабо отвратно погано гадство прилюдно нарисовался сокамерник мертвее метафорически медчасть соответствующе впечатлен диско".split(" "));

async function russian(lexiconDir) {
  SOURCES["ru_full.txt"] = "https://raw.githubusercontent.com/hermitdave/FrequencyWords/master/content/2018/ru/ru_full.txt";
  SOURCES["ru_dict.txt"] = "https://raw.githubusercontent.com/danakt/russian-words/master/russian.txt";
  const yo = (w) => w.replace(/ё/g, "е");
  // only the entries the dictionary writes in lower case: a capital one is a name
  const valid = new Set((await source("ru_dict.txt", "windows-1251")).split(/\r?\n/).filter((w) => /^[а-яё]+$/.test(w)).map(yo));
  const blacklist = new Set(JSON.parse(readFileSync(path.join(root, "content", "typing", "models", "blacklist-ru.json"), "utf8")).map(unscramble).map(yo));
  // hunspell ru_RU (names are capitalised there, so they are rejected): the second check on top of the word list above
  const lexicon = createRequire(path.resolve(lexiconDir, "package.json"));
  const { default: hunspell } = await import(pathToFileURL(lexicon.resolve("dictionary-ru")).href);
  const spelling = lexicon("nspell")(hunspell);
  const words = new Set();
  for (const line of (await source("ru_full.txt")).split(/\r?\n/)) {
    const [raw, n] = line.split(" ");
    if (!raw || !(Number(n) >= RU_MIN_COUNT)) continue;
    const word = yo(raw);
    if (word.length < MIN_LEN || word.length > MAX_LEN || !valid.has(word) || blacklist.has(word) || OBSCENE.test(word) || RU_NOT_WORDS.has(word) || !/[аеёиоуыэюя]/.test(word)) continue;
    if (word.length < 4 ? !RU_SHORT.has(word) || !spelling.correct(word) : !RU_REVIEWED.has(word) && !spelling.correct(word)) continue;
    words.add(word);
  }
  writeFileSync(path.join(root, "content", "typing", "words-ru.txt"), [...words].join("\n") + "\n");
  // the pseudo-word generator must not invent an obscene word either: every obscene form of a length it can produce
  const obscene = [...valid].filter((w) => w.length >= 3 && w.length <= 11 && OBSCENE.test(w)).sort();
  writeFileSync(path.join(root, "content", "typing", "obscene-ru.txt"), obscene.join("\n") + "\n");
  console.log(`words-ru.txt: ${words.size} words; obscene-ru.txt: ${obscene.length}`);
}

if (process.argv[2] === "ru") {
  if (!process.argv[3]) throw new Error("Pass the directory containing nspell and dictionary-ru");
  await russian(process.argv[3]);
  process.exit(0);
}

const scowlText = await source("scowl-au-50.txt");
const body = scowlText.slice(scowlText.indexOf("---") + 3);
const valid = new Set(body.split(/\r?\n/).filter((w) => /^[a-z]+$/.test(w)));
const blacklist = new Set(JSON.parse(readFileSync(path.join(root, "content", "typing", "models", "blacklist-en.json"), "utf8")).map(unscramble));

const words = [];
const seen = new Set();
for (const line of (await source("en_full.txt")).split(/\r?\n/)) {
  const [word, n] = line.split(" ");
  const count = Number(n);
  if (!word || !(count >= MIN_COUNT)) continue;
  if (word.length < MIN_LEN || word.length > MAX_LEN || !valid.has(word) || blacklist.has(word) || seen.has(word) || EXCLUDE.has(word) || NOT_WORDS.has(word) || !/[aeiouy]/.test(word)) continue;
  seen.add(word);
  words.push(word);
}

const out = path.join(root, "content", "typing", "words-en.txt");
writeFileSync(out, words.join("\n") + "\n");
console.log(`words-en.txt: ${words.length} words (of ${valid.size} SCOWL words), most frequent first`);

import type { WordListSource } from "./types.js";

export const source: WordListSource = {
  dictionary: "dictionary-fr",
  frequencies: "fr",
  size: 20000,
  // names the dictionary also writes small; English of the subtitles; abbreviations; what an elision leaves ("aujourd"); spellings without their
  // accent or circumflex; blunt words of killing, which would sit in the first thousand (the Test)
  leftOut: `
    jack henry bob richard bill robert mark martin dan al maria louis jenny mac king miles charlotte robin caroline boston tom joseph diane marshall spencer gus oscar
    williams usa césar jules victoria virginie blair jacques rosie brandon dallas marcel isabelle florence douglas marina lester cuba hans luis bush milan doris merlin zoé
    madison harper tara fanny dom ramon franco julien devon sierra dalton lise fritz picard moïse rené clément gilles maryland lorraine hercule guillaume gemma napoléon colt
    buffalo newton clive judas argentine camelot écosse valentine porto constance léonard mina tao maxwell hollande pascal capitole havane adèle baptiste jacqueline alexandra
    cheyenne gênes tomas stokes larsen galles philippines sabine cupidon terri auguste soudan rosalie weber tesla benoît asperger moira balthazar lima alpes corse pierrot
    jaffa narcisse olympe méditerranée faraday gaza moreau germain apollon pandore tamise kelvin patrice pégase perse véronique aida moloch seine java bourgogne rom germaine
    pluton kremlin somalie aphrodite shell baxter portland rosa lulu kiki jojo mimi carter george frank daphné ramona richards bruno alvin kali gupta russo lutz laird fenton
    bosco gracie doc london paris frédéric jeff kate joe jim sam max ray harry john peter paul miss sir lady lord new go street bye baby love man must people girls girl boys
    boy bad black green more wall spring off out in of do for big have house home french same lights shot hit hot shoot living dark full low made kings queens loser losers
    lies die one now rather won shall let right dear hello yes sea what who all any top10 hell end way day time km kg cm mm ml mg st ps ch cd tv pc abc dr fr hs kt vs déc tr
    qi ko op id ac ab ms na zz pp bd cv dj ufc ouï qu aujourd jusqu lorsqu puisqu quoiqu quelqu presqu voila camera age foret sure boite boites parait faîtes dîtes connaîs
    dûe dûr déjeûner hmm mmm pff poe lei lé sil das ru sen hua hab sis tut bey wai dut alu gal ra wu dia tic pou san ich nie kat oz li ri ana fox ais han are rob jan hi fi
    tuer tué tuée tués tuées tuez tuera tuerai tueur tueurs tueuse tuons tuent tuait meurtre meurtres meurtrier meurtriers meurtrière assassin assassins assassiné assassinée
    assassinés assassiner assassinat suicide suicides suicider suicidé suicidée flingue flingues cadavre cadavres massacre massacrer égorger décapiter décapité tue cocaïne kétamine marijuana cannabis ecstasy héroïne drogue drogues drogué droguée drogués droguer droguait
  `,
  added: "",
  // "hush" and "worse": rude in other languages only
  kept: "chut pis",
};

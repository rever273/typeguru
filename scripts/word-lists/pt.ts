import type { WordListSource } from "./types.js";

export const source: WordListSource = {
  dictionary: "dictionary-pt",
  frequencies: "pt_br",
  size: 20000,
  // left out: killing and weapons (the Test takes the first words), names, subtitle English and abbreviations, spellings without their accents,
  // European spellings and words
  leftOut: `
    matar matou matei matado mataram matando morte mortes morto morta mortos mortas morrer morreu morri morrendo morreram morra assassino assassinos assassina assassinato assassinatos assassinado assassinada
    arma armas droga drogas sangue atirar atirou atirando atirei tiro tiros bomba bombas diabo diabos inferno guerra suicídio
    adam pete paul henry jane noel charles jones maria lucas francisco amanda tina sara laura pedro paulo joão mateus lázaro adão mônica selina juliana susana penélope rani lise alba ada eva vera silva bruno constantino ariana fontana nando rafa liza lupe fifi hermes gaia helena diana regina cecília rita sue gus zoe isa bia bel val zé lu jan han ian rex von cassandra romeu nico dante
    maxwell newton weber reyes madonna portland cullen volvo einstein napoleão marte plutão buda judas moisés brasil argentina china paris cairo lisboa frança califórnia áfrica
    in is us uh eh ahn hã ha to ta la lo los las re el sr dr mm kg km cm mg min ab ad id doo soo too soul rush out pat shop hall miss doctor twitter chat yang yin kung und lao tau chu abu abi abc bi co mu om vu jun jin ji nai pio non ona ori odo per ena sta ade adi far gu fan mom oro moi qui quo psi ias tai mai pan goa iá irã csi ps fi es tao atê ate dai cu nu ox ola ice pie sô axe bum boo die ego eve fox mo mi ni are ri
    sera serio amanha historia policia ultima musica irma numero medico ultimo negocio aniversario noticias vitima publico varias estupido maquina silencio contrario cade noticia radio ma espirito duvida arvore video inicio distancia eramos vitimas premio juri obvio porem fabrica estomago papeis africa copia clinica amem cambio anuncio circulo principio media analise influencia pratica pratico policias series gerencia apos ficara
    pára führer facto detective contacto contactar objectivo secção registo equipa casino telemóvel gajo rapariga bebé sémen ténis género fenómeno económico gémeo académico óptimo acção direcção
    lucas francisco santana
  `,
  added: "yoga",
  kept: "",
};

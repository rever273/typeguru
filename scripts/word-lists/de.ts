import type { WordListSource } from "./types.js";

/** first names (the dictionary writes them with a capital, as nouns) */
const FIRST_NAMES = `
sam charlie john jack george tom peter mary alex david max harry michael henry jim billy charles anna martin daniel thomas robert james ben bob richard maria emma andy
robin alice lisa adam simon william harvey julia victor ellen anne annie lucas jacob nina dennis arthur louis walter joseph patrick sophie claude eddie edward jimmy
johnny joey tommy steve frank carl karl kurt erik eric olga betty carol paula tina alf kai jan hans stefan christian oscar oskar audrey nicole tara sebastian mac morris
barbara carlos harold connor gus marie kate laura sarah sara chris brian kevin ryan jason luke lucy emily helen clara lara nick mike josh paul ray roy
jesse jane jill judy jenny amy amanda angela ann betsy bonnie brad bruce bryan cathy christina christine claudia clinton cynthia diana dolly donald donna dora
dorothy eduard edith edmund elias eliza elisabeth emil emilia erich erika ferdinand fernando florian francisco franco franz fritz gabriel gina gloria gregor
gretchen gunther günther gerda gerhard gerd gisela hannes harald heidi heinrich heinz helga helmut helmuth herbert hermann hermine holger homer horst howard hubert
ingrid ira isaac ivan jacqueline jakob jeff jens jerry joe johann johannes jose josef julius jürgen karin karla katharina katia katrin katz kenny kerstin knox
leo leon leonardo leopold lilian liz lloyd lora lorenz lothar lotte louise ludwig lutz luther madeleine manfred manuela margaret marge marianne marilyn marius marlene
martha martina mathilde matthias maurice maximilian meredith merlin michaela michelle mick miriam mohammed moses monika nadine nancy natalie nils noah oleg olaf
olivia oliver pablo pascal paulette paulus pedro penelope penny petra philipp philippe phil rachel rafael rainer ralf ralph raphael raymond rebecca rex rick rico rita
roberta roberto roland rolf ronald rosemary rudi rudolf rupert ruth sabine sabrina sally sammy samson samuel sandra sascha saul scott sean shirley siegfried
simone sofia sonja sophia stanley stefanie stella stephan stevie susan susanne susie sven sylvia tanja teddy terry theo theodore therese theresa tim timmy tobias toby
tony tori travis ulrich ulrike ursula uwe vanessa vera verena veronica victoria viktoria vincent virginia walt wanda warren wayne wendell wendy werner wesley wilhelm
willi willy wilson wolfgang yvonne zoe abby abe ace adalind aidan alan albert alberto alexander alexandra alexandre alfred ali alicia alison allan allen
amber andre andrea andreas andrew andy angel angie anita anja annabelle annette anthony anton antonio antonius april aron ashley astrid attila augustus
barney barry bea beate beatrice becky bella belle benedikt benjamin bennett benny bernard bernd bernhard bert berta bertrand bess beth bettina betty bill
bo bobby boris brandon brenda brent brett bridget britta bud buddy buster caesar caleb calvin cameron candy carla carlo carmen caroline carrie casey casper
cassie catherine cecilia celine chad chandler charlene charley chase chelsea cherry cheryl chester cheyenne christoph chuck cindy claire clarence clark claude
clay clemens cliff clint clyde cody cole colin colleen connie conrad constance cora corey cornelia craig crystal curtis cynthia cyrus daisy dale dallas dalton
damon dan dana dani daniela dante danny danton darcy darlene darren daryl dave davey dawn dean deanna debbie deborah debra dee deirdre della denise derek
desmond dexter dickie diego dina dirk dmitri dolores dominic don donnie doris doug douglas drew duke duncan dustin dwight dylan earl ed eddy edgar
edie edna edwin eileen elaine eleanor elena eli elias elijah elise elizabeth ella ellie elliot elliott elmer elsa elsie elvis emanuel emmett emmy ernest ernie
esme esther ethan etta eugene eva evan eve evelyn faith fanny faye felicia felicity felix fergus fiona florence floyd fran frances francesca francis
frankie franklin fred freddie freddy frederick frieda gabby gabe gabriela gail garrett gary gavin geoff geoffrey georg georges georgia georgie gerald
geraldine gerry gertrude gil gilbert ginger ginny gladys glen glenn gordon grace grady graham grant greg gregory greta gretel grover gus gustav guy gwen hal
haley hank hanna hannah harley harmony harriet harris hattie hayden hazel heath heather hector henrietta herman hilda hillary holden holly hope horatio
hubertus hugh hugo humphrey ian ida ike imogen ines inga ingo irene irma irving isaak isabel isabella isabelle isadora ivy jackie jacky jaime jake
jamie jana janet janice jared jasmine jasper jay jean jeanne jed jeffrey jenkins jenna jennifer jeremiah jeremy jess jessica jessie jethro jim jimbo jo joan
joanie joanna joanne jocelyn jodie jody joel joelle johanna jon jonah jonas jonathan jordan joren jorge josephine joshua joy joyce juan juanita judith
judd judson julian juliana julie juliet julio june justin kara karen karl kassie kate katherine kathleen kathryn kathy katie katja kay kayla keith kelly ken
kendall kenneth kent kerry kieran kim kimberly kirk kirsten kitty klaus kris kristen kristin kristina kyle lacey lana lance larry latisha lauren laurence laurie
lawrence lea leah lee leif leigh lena lenny leonard leroy leslie lester leticia lew lewis lex liam libby lilith lillian lillie lilly lily lina lincoln linda
lindsay lindsey linus lionel lisbeth liv livia lizzie lizzy logan lois lola loni lorelei lorenzo loretta lori lorna lorraine lou louie louisa lowell luca lucia
luciano lucien lucille lucius luis luisa lukas lula lulu luna lydia lyle lynn lynne mabel macey mack mackenzie maddie maddy madeline madge madison mae maeve
magda magdalena maggie magnus maisie malcolm malik mallory mandy manny manolo manuel mara marc marcel marcella marcia marco marcus margarita margie margo
margot marguerite marian mariana marianna maribel marie mariella marina marino mario marion marisa marisol marissa marjorie markus marley marlon marsha
marshall martinez marty marv marvin mary mason mateo matilda matteo matthew maude maura maureen mavis maxine may maya mckenzie meg megan meghan mel
melanie melinda melissa melody melvin mercedes mercy meryl mia micah michel michele mickey miguel mika mikey mila mildred miles millie milo mimi mindy ming
minnie mira miranda mirko missy misty mitch mitchell mitzi moira molly mona monica monroe monty morgan morgana morris mort morton murphy murray myra myrna
nadia nadja nan nanette naomi natascha natasha nate nathan nathaniel ned neil nell nellie nelson nessa nevada neville newt nia niall nicholas nicki nickie
nicky nico nicola nicolas nigel nikki nikolai nina nino nita noel nola nora norah noreen norma norman norris odette ofelia ollie omar oona opal ophelia
oriana orlando orson otis otto owen ozzie paco paddy paige pam pamela pancho pansy paolo parker pat patrice patricia patsy patti patty paulie pauline pearl
pedro peg peggy pepe pepper percy perry pete petey petunia phebe philip philippa phoebe phyllis pia pierce pierre piet pilar piper pippa pippi polly porter
preston primrose prince priscilla queenie quentin quincy quinn rae rafe raffi ralph ramon ramona randall randi randy raoul raquel raul raven ravi rayna
reba rebekah reed reese regan reggie regina reid reilly reinhard reinhold remi remy rena renata rene renee reuben rhea rhett rhoda rhonda ricardo richie
ricki ricky riley rina ringo rio rory rosalie rosalind rosanna roscoe roseanne rosetta rosie rowan rowena roxanne roxie roy ruben ruby
rudy rufus rusty sabina sabine sable sade sadie salim salina sally salma salome sam samantha samir samira sammie sandro sandy sanjay santiago sasha
saskia savannah sawyer scarlett scotty sebastian selena selina selma serena serge sergio seth seymour shane shannon shari sharon shaun shawn shayne sheena
sheila shelby sheldon shelley shelly sheri sheridan sherlock sherman sherri sherry shiloh shonda sid sidney siena sierra silas silke silvia silvio simba
sissy skip sky skye skylar slade slim sly smith sofie sol solomon sondra sonia sonny sonya spencer spike stacey stacy stan stefan stefano steffi
steph sterling stew stewart stu stuart sue suki sullivan sunny sunshine susanna susannah suzanne suzette suzie suzy svetlana sybil sydney sylvester
tabitha tad taffy talia tallulah tamara tami tammy tanner tanya tasha tate tatum taylor ted teddie tess tessa tex thaddeus thea thelma theodor thorsten thor
tiffany tilda tillie tina tisha titus tobi todd tom tomas tommie toni tonia tonya topaz torsten tracey traci tracy trent trevor trey tricia trina trinity
trip trish tristan trixie troy trudy tucker tully tyler tyrone tyson udo ulf ulla uma una ursel usha valentin valentina valentine valeria valerie van vanna
vaughn velma venus vern vernon veronika vicki vickie vicky victoria vida vijay viktor vince vinnie viola violet virgil vito vitus vivian vivienne vlad
waldo walker wallace wallis waltraud ward washington waylon waverly webster weldon wes wheeler whit whitney wilbur wilda wiley wilfred willa
willard willem willie willow wilma winifred winnie winnetou winston winter wolf woody wyatt wylie xander xavier xena yasmin yolanda york yoshi yuri yves
yvette zach zachary zack zane zara zed zeke zelda zeus zoey zola zora
friedrich dieter holger jürgen erwin stefanie lothar bettina michaela matthias christoph bernhard ralf ulrich ulrike cornelia jens katrin karsten daniela beate albrecht
ursula florian detlef norbert joachim uwe konrad konstantin benedikt gregor
bruno lars egon danny stevens henrys connors waltons jims billys lennon samuels robins peters franks bens sams jacks pauls marias simons charlies helene artus pippi caruso
`;

/** surnames, people of history and public life, figures of stories and myth */
const PERSONS = `
washington kennedy hitler johnson taylor lincoln hastings jones adams davis donald kelly jacques aldo disney frankenstein dracula shakespeare mozart beethoven
chopin goethe schubert picasso einstein newton darwin stalin mao churchill roosevelt reagan nixon thatcher clinton bush obama trump castro gandhi sinatra chaplin
marx luther göring caesar cäsar napoleon columbus michelangelo leonardo raphael edison hemingway monroe elvis beatles rockefeller churchills rosenberg goldberg
holden stanford hampton hamptons hamlet franklin smith schmidt meier meyer meyers schulz lehmann hoffmann huber becker berger krüger schiller adolf fitzgerald
kramer miller williams brown wilson jackson anderson harris martinez robinson clark lewis walker allen young wright scott green baker nelson carter mitchell perez
roberts turner phillips campbell parker evans edwards collins stewart morris rogers reed cook morgan bell murphy bailey rivera cooper richardson howard ward
peterson gray ramirez watson brooks sanders price bennett wood barnes ross henderson coleman jenkins perry powell long patterson hughes flores butler simmons foster
gonzales bryant alexander russell griffin hayes reynolds wallace gordon warren dixon hunt gibson graham sullivan kennedys doyle fletcher marlowe spencer quinn
tucker porter montgomery hoover truman eisenhower columbo castor paulus pilatus judas petrus jesu moses noah abraham isaac jakob eliza lourdes shirley
sherlock watson hobbs hobb odyssey asterix obelix superman batman tarzan zorro peter pinocchio aschenputtel rotkäppchen dornröschen schneewittchen hänsel
gretel merlin zeus thor venus apollo jupiter saturn pluto orion nero attila cäsars dante danton holmes moriarty rambo skywalker vader yoda
spock kirk picard data worf sisko janeway kira dax odo bashir riker geordi crusher troi tuvok paris neelix chakotay kes hirogen kazon borg ferengi vulkanier
klingonen romulaner cardassianer bajoraner daniels maxwell armstrong winterfell lannister bentley rolex mccarthy mccoy macdonald mcdonald binford gaulle
cummings barbie bambi chanel boyle doug kessler kennedys wellington marschalls jaffa goldbergs columbus michaels johns johnsons davids richards rogers roberts
arthurs steves marys emmas annas ernies gandhi dietrich brandt krishna buddha allah allahs osiris isis elias lucifer luzifer
khan yang quill borland ramses balboa toto cisco
`;

/** countries, cities, rivers, regions */
const PLACES = `
york london amerika amerikas frankreich frankreichs england englands deutschland deutschlands washington france paris francisco angeles las vegas china japan japans
italien spanien russland mexiko kanada afrika europa europas asien australien indien israel texas boston chicago jersey virginia kansas hollywood hawaii sydney
florida kalifornien arizona nevada oregon ohio indiana illinois kentucky tennessee montana alabama maryland georgia louisiana mississippi michigan minnesota
missouri nebraska arkansas oklahoma colorado utah alaska delaware carolina dakota vermont iowa idaho wyoming maine massachusetts pennsylvania connecticut
hampshire manhattan miami detroit seattle atlanta memphis philadelphia portland dallas denver houston phoenix baltimore brooklyn bronx harlem queens
moskau berlin hamburg münchen frankfurt köln leipzig dresden düsseldorf stuttgart wien prag rom venedig mailand florenz neapel madrid barcelona lissabon
amsterdam brüssel kopenhagen stockholm oslo warschau budapest belgrad athen istanbul kairo tokio peking seoul bangkok singapur hongkong shanghai delhi bombay
kalkutta kabul bagdad beirut jerusalem jericho damaskus teheran odessa kiew leningrad stalingrad petersburg toronto montreal vancouver havanna casablanca
tripolis saigon nassau monaco genf zürich bern luxemburg holland belgien dänemark norwegen schweden finnland polen irland schottland wales island griechenland
türkei ungarn rumänien ukraine sizilien sibirien normandie cornwall ägypten marokko algerien libyen sudan kenia kongo südafrika südamerika nordamerika nordafrika
orient pazifik atlantik mittelmeer karibik antarktis arktis sahara himalaya alpen rhein donau themse amazonas everest kuba jamaika haiti peru chile kolumbien
argentinien brasilien venezuela guatemala salvador vietnam thailand korea nordkorea taiwan philippinen pakistan afghanistan irak iran syrien libanon arabien
palästina tibet bahamas bali dubai bethlehem sodom gomorrha babylon troja sparta versailles buckingham broadway waterloo hastings newport oxford cambridge harvard
dublin belfast edinburgh glasgow liverpool manchester birmingham bristol brighton nizza toulouse marseille bordeaux verona riviera cannes malmö auschwitz
windsor winchester hartford greenwich norway nordwesten westeros atlantis
orleans dover medina alexandria nicaragua kambodscha nil lima deutschlands österreich schweiz bayern sachsen preußen portugal sowjetunion berkeley
`;

/** brands, programmes, services, organisations */
const BRANDS = `
fbi cia usa nsa kgb bbc cnn cdc wdr zdf mdr nasa interpol gestapo stasi google facebook youtube twitter ebay starbucks bmw porsche mercedes volvo audi cadillac ferrari
rolex chanel bosch disneyland disney mcdonald mcdonalds macdonald pepsi valium viagra taliban alf enterprise voyager defiant sovjet visiontext copyright
apple titanic
`;

/** English and other foreign words of film subtitles, and words of a foreign language */
const FOREIGN = `
hey hi wow daddy sorry boy boys joy who nothing after ladys mister miss sir mr ms don san de la le el co tex ai ch ag ad en un yo ya ja' call walk run turn word lost kill
killt love yeah bye please yes no go my me you we the and of to it is on for this that with from can one out up what when yours babys daddys shit fuck
baseballschläger bitte' bugs ice mad rolling office happy easy sexy stop business copyright happy happy gracias
nothing girl girls wanna gonna mum mom dad kids cop cops
hera christi grazie vista chi uno yin dos
homeland lynch
`;

/** abbreviations, letters read one by one, sounds and odd spellings */
const ODD = `
cm km kg mm tv cd cds dvd dvds pc lkw lkws sms dna gps ufo ufos eu bh dns lsd iv ii iii vi xyz ps pr uss ip iq ekg hiv aids vip gmbh abc fr ne nen nee nö hm hmm
ähm äh öh eh he ha haha hach huh pst psst sch tja tjaja juhu juchhu hui pfui igitt autsch aua ups oje ojemine wirjetzt aberjetzt grossartig grossmutter grossvater
schiessen unsre andre hatschi gäb daß muß mc sankt inkl usw bzw dr ca str nr tel
ig pi sos
`;

/** killing and the like: ordinary words, but the first thousand are the Test, taken by children too */
const VIOLENT = `
töten töte tötet tötete töteten getötet tötest umbringen umzubringen umgebracht umbringe umbringt umbringst erschießen erschossen erschieße erschießt erschieß
erschoss ermordet ermorden ermordete ermordeten ermordung mord morde mörder mörderin mordes morden mordkommission morddezernat mordfall mordfälle mordversuch
mordwaffe mordanklage mordopfer mordnacht serienmörder massenmörder völkermord doppelmord killer leiche leichen selbstmord selbstmörder hinrichten hinrichtung
hingerichtet erstochen erstechen erwürgt erwürgen erdrosselt enthauptet geköpft
`;

/** drugs and suicide */
const DRUGS = "kokain heroin marihuana koks opium crack";

/** crude, bodily or about sex, beyond the families of packages/core/src/badWords/languages/de.ts */
const CRUDE = "geil geile geilen geiler heil after po schiss";

/** frequent good words the check by the dictionary misses (mostly compounds whose second word has three letters) */
const ADDED = `
geburtstag tatort bahnhof motorrad standort heimweg haustür weltall glückstag aufenthaltsort jahrestag feiertag straftat vorrat finanzamt bauernhof nordpol arbeitstag
gerichtshof schwimmbad schultag fluchtweg eistee schachzug postamt vollgas tränengas rührei vorort todestag hochmut sozialamt spieluhr muttertag gasthof geburtsort
olivenöl haupttor eingangstür autotür hintertür gegenzug kreuzzug stadtrat jugendamt überleg
jungs spaziergang hochzeitstag sonnenuntergang rückzug rüber rauf drum mami erstmal beeil beeilung wär
`;

export const source: WordListSource = {
  dictionary: "dictionary-de",
  frequencies: "de",
  size: 18000,
  capitals: true,
  compounds: true,
  leftOut: [FIRST_NAMES, PERSONS, PLACES, BRANDS, FOREIGN, ODD, VIOLENT, DRUGS, CRUDE].join(" "),
  added: ADDED,
  // "thick", nothing else in German
  kept: "dick",
};

# TypeGuru

**Learn to type without looking at the keyboard, one letter at a time.** TypeGuru is a free, open-source touch-typing trainer. Short lessons help you learn where the keys are, build accuracy and gradually type faster. You can start as a guest.

[Start practising at typeguru.org](https://typeguru.org) · [Русский](https://typeguru.org/ru/) · [Español](https://typeguru.org/es/) · [中文](https://typeguru.org/zh/) · [हिन्दी](https://typeguru.org/hi/)

![TypeGuru Practice with a lesson in progress and a keyboard that highlights the next key and finger](docs/screenshots/practice.png)

## How practice works

Key Builder starts with six common letters. Lessons focus on the keys you are working on and add a letter once your current keys meet the speed and accuracy requirements. The on-screen keyboard shows the next key and which finger to use. If you make a mistake, press the correct key to continue.

Practise in English, Spanish, German, French, Portuguese or Russian, with separate progress for each layout and shared XP and levels. The interface language is independent of the typing layout. An optional account keeps your progress across devices.

## Site menu

| Section                                   | What you can do                                                                                                                         |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| [Practice](https://typeguru.org/)         | Learn one key at a time with adaptive lessons, finger hints and feedback on what to work on next.                                       |
| [Test](https://typeguru.org/test)         | Measure speed and accuracy with common words or a passage from a classic book, with or without its capitals and punctuation. Tests have their own results and leaderboard. |
| [World](https://typeguru.org/world)       | Explore a shared 3D world, spend points earned in lessons to build in it, and help raise its monuments.                                 |
| [Statistics](https://typeguru.org/stats)  | See lesson history, speed, accuracy, per-key progress and letter pairs that need work.                                                  |
| [Top](https://typeguru.org/top)           | Compare practice, test and TypeWorld building results with other people.                                                                    |
| [Chat](https://typeguru.org/chat)         | Talk with other learners. Sign in to post.                                                                                              |
| [Settings](https://typeguru.org/settings) | Choose a layout, set training targets and adjust lesson length, text, sounds and keyboard hints.                                        |

The footer links to the Blog, source code, licences, privacy, terms and analytics settings.

## Build in TypeWorld

Each correctly typed character in a completed Practice lesson earns **one building point**, and everyone spends those points in the same 3D world. Anyone can look around. A guest can place up to 15 blocks; an account removes that limit and keeps your points across devices.

![TypeWorld showing a shared 3D town and the blocks available for building](docs/screenshots/world.png)

- **Build anything.** Choose from more than 350 blocks: land, walls, roofs, furniture, plants, vehicles and street pieces. Roads and pavements join by themselves, curve at corners and run at 45 degrees when you lay them in steps.
- **Follow a plan.** The Ideas window has ready designs, from a bench to a castle. Try one on the map, then build it with a guide that shows the next block. You can also design a home of your own and plant a tree beside it.
- **Raise the wonders together.** Everybody's lessons build the shared monuments block by block. The first, the Tower of Babel, is finished; what each next one is shows as it grows.
- **Join a community build.** One shared building at a time has a blueprint anyone can add to. When it is finished, the next one opens.
- **Look closer.** Birds, ships, cars and residents move around the map, many blocks react to a click, and the explorer's notebook and letter album collect what you find.

New land connects to existing land, and raised blocks need support. Removing blocks costs points too, more for someone else's work than for your own. Weaker computers can switch to simple graphics.

## More screenshots

| Test                                                                 | Statistics                                                                             |
| -------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| ![Typing test with all letters available](docs/screenshots/test.png) | ![Statistics with speed, accuracy and lesson history](docs/screenshots/statistics.png) |

| Per-key statistics                                                                  | Settings                                                                                                |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| ![Keyboard statistics and progress by lesson](docs/screenshots/statistics-keys.png) | ![Settings for the practice layout, training targets and lesson options](docs/screenshots/settings.png) |

_Screenshots use synthetic local practice and world data._

## Run it locally

Requires Node.js 22.12 or newer and npm 10 or newer. TypeGuru runs on Cloudflare Workers with D1, Durable Objects and Workers Static Assets. Local development uses Miniflare with a local database.

```sh
npm ci
npm run db:migrate:local
npm run dev
```

Open `http://127.0.0.1:5173`. Practice works without credentials. For local sign-in, use the variables listed in `.dev.vars.example` and run `npm run dev:vars`. With `APP_ENV=development`, read the email code using `npm run dev:mail -- you@example.test`. For Google sign-in, configure `{APP_URL}/api/auth/callback/google` in your OAuth client.

| Command                           | What it does                                          |
| --------------------------------- | ----------------------------------------------------- |
| `npm run build`                   | Build the client and Worker and check the output.     |
| `npm run typecheck`               | Check TypeScript across the workspaces.               |
| `npm run lint`                    | Look for likely mistakes with oxlint.                 |
| `npm test`                        | Run the unit tests and local Worker tests.            |
| `npx tsx scripts/build-wordlist.mjs` | Rebuild the English word list. For Russian pass `ru` and a directory with `nspell` and `dictionary-ru`. |
| `npx tsx scripts/build-word-list.ts <language> <directory>` | Rebuild the German, French or Portuguese word list. The directory holds its Hunspell dictionary. |
| `npx tsx scripts/build-pieces.ts <directory>` | Rebuild the data of made-up words after a change of a word list. The directory holds the dictionaries. |

See the [architecture](docs/architecture.md). Report bugs and suggest improvements in [GitHub Issues](https://github.com/rever273/typeguru/issues). Report vulnerabilities privately: see [SECURITY.md](SECURITY.md).

## Privacy

The browser processes keystrokes locally. When a lesson finishes, TypeGuru saves its results and typing metrics. The hosted site offers controls for analytics and describes its data use in the [privacy policy](https://typeguru.org/privacy).

## Licences

TypeGuru is available under the [GNU Affero General Public License v3.0](LICENSE).

The TypeGuru name, logo and icons, the blog articles, and the search and legal texts of typeguru.org are not part of this repository and are not covered by this licence. A build from this repository has no blog and uses neutral placeholders. You may use the code under the AGPL, but not present your copy as TypeGuru: see [TRADEMARKS.md](TRADEMARKS.md).

See [Third-party notices](THIRD_PARTY_NOTICES.md) for details on the components and licence terms. The hosted application also has a [Licences page](https://typeguru.org/licenses).

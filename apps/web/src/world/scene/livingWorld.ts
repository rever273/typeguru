import type * as THREE from "three";
import { Airship, Birds } from "../life/skySights";
import { WATER_Y } from "./blockMap";
import { Butterflies } from "../butterflies";
import { GroundLife } from "../groundLife";
import { HomeLife } from "../homeLife";
import { Interactions } from "../interactions";
import { Kraken } from "../kraken";
import { LetterDrops } from "../letterDrops";
import { Pigeon } from "../pigeon";
import { SailingShip, Ufo } from "../rareSights";
import { SeaLife } from "../sealife";
import type { SightPlaces } from "./sightPlaces";
import { Walkers } from "../walkers";
import { WorldLife } from "../worldLife";

/** Everything that lives and moves in the world by itself (D161): it steps only in the beautiful look while somebody is at the page. */

/** D225: cars drive from this zoom on: a little farther out than the page ever opens (openingZoom), where nothing used to move on the roads */
const TRAFFIC_ZOOM = 0.4;

export class LivingWorld {
  readonly birds = new Birds();
  readonly airship = new Airship();
  /** 2026-12-20: a sailing ship on the sea and a flying saucer, rarer than the airship (rareSights.ts) */
  readonly ship = new SailingShip();
  readonly ufo = new Ufo();
  readonly kraken = new Kraken(WATER_Y);
  readonly walkers = new Walkers();
  /** TG_014: the letters lying around the homes in view */
  readonly drops = new LetterDrops();
  /** D173: the cat on the roofs and the fireworks and applause of the shared celebration clocks (worldLife.ts) */
  readonly life = new WorldLife();
  /** the signs of a lesson just finished at a home (homeSigns.ts sets them) */
  readonly homeLife = new HomeLife();
  /** TG_013 stage 10: the reactions of clicked pieces (clickEffects.ts plays them, in frames of its own) */
  readonly interactions = new Interactions();
  readonly seaLife = new SeaLife(WATER_Y);
  readonly groundLife = new GroundLife();
  /** 2026-12-14: butterflies about the flowers in view (butterflies.ts) */
  readonly butterflies = new Butterflies();
  /** 2026-12-14: now and then a pigeon sits on a letter (pigeon.ts) */
  readonly pigeon = new Pigeon();

  /** what this look shows; the simple one forgets what was on its way */
  show(on: boolean): void {
    this.birds.group.visible = on;
    this.airship.group.visible = on;
    this.ship.group.visible = this.ufo.group.visible = on;
    this.walkers.group.visible = on;
    this.seaLife.group.visible = on;
    this.butterflies.group.visible = on;
    this.pigeon.group.visible = on;
    this.life.group.visible = on;
    if (on) return;
    this.ship.clear();
    this.ufo.clear();
    this.kraken.clear();
    this.butterflies.clear();
    this.groundLife.clear();
    this.pigeon.clear();
    this.life.clear();
  }

  /**
   * one step of `dt` seconds (`elapsed`: the real time since the last one) at the time `t`; `wildlife`: animals on the ground can be seen;
   * `collecting`: a letter on its way up moves the letters in frames of its own
   */
  step(dt: number, t: number, elapsed: number, places: SightPlaces, wildlife: boolean, collecting: boolean): void {
    const camera = places.view.camera;
    const target = places.view.controls.target;
    this.birds.update(dt, t, places.flightPath, places.inSight);
    this.airship.update(dt, t, places.highFlightPath, places.inSight);
    this.ship.update(dt, t, places.seaLane, WATER_Y, places.inSight, places.seaCourse);
    this.ufo.update(dt, t, places.ufoPath, places.groundTop, places.inSight);
    this.walkers.step(dt);
    if (!collecting) this.drops.update(dt);
    if (this.homeLife.moving) this.homeLife.update(dt, t);
    this.seaLife.update(dt, places.seaPlaces);
    this.kraken.update(dt, t, places.krakenPlace, Math.atan2(camera.position.x - target.x, camera.position.z - target.z));
    if (wildlife) this.groundLife.update(Math.min(0.5, elapsed), places.groundLifeSpots, places.groundLifeVisible);
    else this.groundLife.clear();
    this.butterflies.update(dt, t, places.flowerSpots);
    this.pigeon.update(dt, t, places.letterPerches, places.letterStands);
    this.life.update(dt, camera, places.map.blockAt, this.walkers, camera.zoom >= 0.7 && !places.far.shown, camera.zoom >= TRAFFIC_ZOOM && !places.far.shown);
  }

  /** the flock, the balloon or airship, the ship, the saucer and the kraken answer a click (2026-12-21); which one did */
  poke(ray: THREE.Ray, limit: number) {
    return this.birds.poke(ray, limit) ? "birds" : this.airship.poke(ray, limit) ? this.airship.kind : this.ship.poke(ray, limit) ? "ship" : this.ufo.poke(ray, limit) ? "ufo" : this.kraken.poke(ray, limit) ? "kraken" : null;
  }

  dispose(): void {
    this.birds.dispose();
    this.airship.dispose();
    this.ship.dispose();
    this.ufo.dispose();
    this.kraken.dispose();
    this.walkers.dispose();
    this.drops.dispose();
    this.seaLife.dispose();
    this.butterflies.dispose();
    this.groundLife.dispose();
    this.pigeon.dispose();
    this.life.dispose();
  }
}

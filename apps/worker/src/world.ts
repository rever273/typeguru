import type { Hono } from "hono";
import type { AppEnv, Deps } from "./types.js";
import { banRoutes } from "./world/worldAdmin.js";
import { clearBlocksRoute } from "./worldAdminClear.js";
import { buildRoute } from "./world/worldBuild.js";
import { communityIdeaRoutes } from "./worldCommunityIdeas.js";
import { destroyRoute, undoRoute } from "./world/worldDestroy.js";
import { homeRoutes } from "./worldHomes.js";
import { leaveRoute } from "./world/worldLeave.js";
import { letterRoutes } from "./worldLetters.js";
import { mapRoutes } from "./world/worldMap.js";
import { presenceRoutes } from "./world/worldPresence.js";
import { blockRoute, changesRoute, stateRoute } from "./world/worldReads.js";
import { recapRoutes } from "./worldRecap.js";
import { adminReportsRoute, reportRoute } from "./world/worldReports.js";
import { careRoutes } from "./world/worldRestore.js";
import { signRoutes } from "./worldSigns.js";
import { towerRoutes } from "./worldTower.js";

export { worldAwardStatements, worldForgetStatements, worldMergeStatements } from "./world/worldStatements.js";

/**
 * TypeWorld (D126, migration 0020). Reads are open to everybody (the map has no personal data); a paid change needs an account. The rules
 * live in the trigger of world_actions: the modules here validate the payload, price it from the catalog and map the trigger's refusal to a code.
 */
export function worldRoutes(app: Hono<AppEnv>, deps: Deps): void {
  // reading the map
  stateRoute(app, deps);
  mapRoutes(app, deps);
  blockRoute(app, deps);
  changesRoute(app);
  // TG_013 stage 4: protected home plots
  homeRoutes(app, deps);
  // TG_014: the letter album
  letterRoutes(app, deps);
  // D196: name board texts
  signRoutes(app, deps);
  // TG_013 stage 11: the typing tower
  towerRoutes(app, deps);
  recapRoutes(app);
  // D211: community ideas
  communityIdeaRoutes(app, deps);
  // paid changes
  buildRoute(app, deps);
  destroyRoute(app, deps);
  leaveRoute(app, deps);
  undoRoute(app, deps);
  // what an open page sends beside its changes
  reportRoute(app, deps);
  presenceRoutes(app, deps);
  // administrators
  adminReportsRoute(app);
  banRoutes(app, deps);
  // D226: the history of a place, putting removed blocks back, a paused person allowed again
  careRoutes(app, deps);
  clearBlocksRoute(app, deps);
}

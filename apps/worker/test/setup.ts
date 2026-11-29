import { beforeEach } from "vitest";
import { resetDb } from "./helpers.js";

// every test starts from an empty local database with the real migrations applied
beforeEach(resetDb);

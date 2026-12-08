import { config } from "zod";

// Run before importing the app, whose schemas may initialise at module load.
// The browser CSP already disallows generated JavaScript.
config({ jitless: true });

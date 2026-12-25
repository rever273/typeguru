// This only modifies the ignored build output, never the local development config.
import { readFile, rm, writeFile } from "node:fs/promises";
const path = "apps/web/dist/typeguru/wrangler.json";
const legal = await readFile("private/site/contacts.ts", "utf8");
for (const name of ["OPERATOR_NAME", "CONTACT_EMAIL"]) {
  if (!new RegExp(`export const ${name} = "[^"]+";`).test(legal)) throw new Error(`${name} in private/site/contacts.ts is empty: the privacy policy and terms are not complete`);
}
const id = process.env.TYPEGURU_D1_DATABASE_ID ?? "";
if (!/^[0-9a-f]{40}$/i.test(process.env.VITE_SOURCE_REVISION ?? "")) throw new Error("VITE_SOURCE_REVISION must be the deployed commit SHA");
if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) || /^0{8}-0{4}-0{4}-0{4}-0{12}$/.test(id)) {
  throw new Error("TYPEGURU_D1_DATABASE_ID must identify the production database");
}
const config = JSON.parse(await readFile(path, "utf8"));
if (config.name !== "typeguru" || config.d1_databases?.length !== 1 || config.d1_databases[0].binding !== "DB" || config.d1_databases[0].database_name !== "typeguru") {
  throw new Error("Unexpected Worker or D1 binding");
}
if (Object.hasOwn(config.vars ?? {}, "APP_ENV")) throw new Error("APP_ENV must not be set");
if (!config.durable_objects?.bindings?.some(x => x.name === "CHAT" && x.class_name === "ChatRoom") || !config.triggers?.crons?.includes("17 3 * * *")) {
  throw new Error("Missing chat binding or cleanup schedule");
}
config.d1_databases[0].database_id = id;
// D204: the events service is bound only where one is deployed (typeguru.org names its own Worker in a repository variable)
const events = process.env.TYPEGURU_EVENTS_SERVICE ?? "";
if (events) {
  if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(events)) throw new Error("TYPEGURU_EVENTS_SERVICE must be a Worker name");
  config.services = [{ binding: "EVENTS", service: events }];
}
config.vars = { ...config.vars, APP_URL: "https://typeguru.org" };
// the site lives on its own domain only: a workers.dev copy would be duplicate content, and sign-in and chat accept APP_URL alone
// www only so that it answers: the page sends the visitor on to the apex (a Redirect Rule in the dashboard does it better)
config.routes = [{ pattern: "typeguru.org", custom_domain: true }, { pattern: "www.typeguru.org", custom_domain: true }];
config.workers_dev = false;
config.preview_urls = false;
config.d1_databases[0].migrations_dir = "../../../../migrations";
// local development secrets have no place next to a production build
await rm("apps/web/dist/typeguru/.dev.vars", { force: true });
await writeFile(path, JSON.stringify(config, null, 2) + "\n");
console.log("Production build configuration prepared.");

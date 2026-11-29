// Prints the latest sign-in code the LOCAL dev server "sent" to an address (the development mail sink; the route is a 404 in production).
//   npm run dev:mail -- you@example.com [origin]
const [to, origin = "http://127.0.0.1:5173"] = process.argv.slice(2);
if (!to) {
  console.error("usage: npm run dev:mail -- <email> [origin]");
  process.exit(1);
}
const res = await fetch(`${origin}/api/dev/mail?to=${encodeURIComponent(to)}`);
if (!res.ok) {
  console.error(`The sink answered ${res.status}: is the dev server running with APP_ENV=development (npm run dev:vars)?`);
  process.exit(1);
}
const { mails } = await res.json();
const last = mails.at(-1);
console.log(last ? last.text : "No mail yet for that address.");

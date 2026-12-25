import { SITE_NAME } from "../config";

/**
 * Privacy policy, terms and chat rules. The texts of typeguru.org are private content (private/site/Legal.tsx): they are about that site and
 * its operator. A build without them says so; whoever runs such a copy writes their own. They must say what the code does, so a change of
 * what is stored, for how long, or by which provider is a change of those texts too.
 */
const own = Object.values(import.meta.glob<{ Privacy: () => React.ReactNode; Terms: () => React.ReactNode }>("../../../../private/site/Legal.tsx", { eager: true }))[0];

function Missing({ id, title }: { id: string; title: string }) {
  return (
    <section className="card licenses" lang="en" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      <p>This copy of {SITE_NAME} has no text here yet. Whoever runs it must add their own before opening it to other people.</p>
    </section>
  );
}

export const Privacy = own?.Privacy ?? (() => <Missing id="privacy-h" title="Privacy Policy" />);
export const Terms = own?.Terms ?? (() => <Missing id="terms-h" title="Terms of use" />);

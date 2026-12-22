import "./configureValidation";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { languageReady } from "./i18n";
import { App, pageWorthWaiting, preloadPage } from "./App";
import { canonicalAddress } from "./seo/site";
import { applyTheme } from "./components/theme";
import "primeicons/primeicons.css";
import "./styles/01-base.css";
import "./styles/02-shell-analytics.css";
import "./styles/03-look-and-feel.css";
import "./styles/04-header-and-tables.css";
import "./styles/05-typing.css";
import "./styles/06-brand.css";
import "./styles/07-chat.css";
import "./styles/09-header.css";
import "./icons/typeguru.css";

// static files are served without the Worker, so www and plain HTTP are sent to the site's address from the page itself
const better = canonicalAddress(window.location);
if (better) window.location.replace(better);

applyTheme();

// the prerendered page stays on screen until the language's texts and the page's own file are here, so React replaces it once, without
// a flash of English or of "Loading". The world is not waited for: its file (Three.js) is large, so the header and the menu come first
// and the world shows its loading state while it arrives. A file that cannot be fetched is not waited for either.
const pageFile = preloadPage(window.location.pathname).catch(() => undefined);
void Promise.all([languageReady, pageWorthWaiting(window.location.pathname) ? pageFile : undefined]).then(() =>
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  ),
);

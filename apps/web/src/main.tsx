import "./configureValidation";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./i18n";
import { App } from "./App";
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

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

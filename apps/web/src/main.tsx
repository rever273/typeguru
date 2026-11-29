import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./i18n";
import { App } from "./App";
import "primeicons/primeicons.css";
import "./styles/01-base.css";
import "./styles/02-shell-analytics.css";
import "./styles/03-look-and-feel.css";
import "./styles/04-header-and-tables.css";
import "./styles/05-typing.css";
import "./styles/06-brand.css";
import "./styles/07-chat.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

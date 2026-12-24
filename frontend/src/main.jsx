import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
// Inter is bundled with the app (not fetched from Google Fonts), so the UI
// looks the same offline, e.g. on a demo laptop with no internet.
import "@fontsource-variable/inter";
import "./index.css";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <App />
  </StrictMode>
);

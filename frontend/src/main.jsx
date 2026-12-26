import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
// Google Sans is bundled with the app (not fetched from Google Fonts), so the UI
// looks the same offline (e.g. a demo laptop with no internet).
import "@fontsource-variable/google-sans";
import "./index.css";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <App />
  </StrictMode>
);

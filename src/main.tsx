import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App.tsx";
import { loadFonts } from "./core/fonts";
import "./index.css";

// text geometry is built synchronously, so the fonts come first
loadFonts().then(() =>
  ReactDOM.createRoot(document.getElementById("root")!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  ),
);

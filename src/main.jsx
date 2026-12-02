import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import "./style.css";
import "./phone.css";
import { initialiseAndroid } from "./native.js";

initialiseAndroid().catch((error) => {
  window.dispatchEvent(
    new CustomEvent("native-error", { detail: error.message }),
  );
});

createRoot(document.getElementById("root")).render(<App />);

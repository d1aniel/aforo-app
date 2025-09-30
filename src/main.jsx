import React from "react";
import ReactDOM from "react-dom/client";
import AforoApp from "./App";   // importa tu App
import "./index.css";           // importa Tailwind o tu CSS

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <AforoApp />
  </React.StrictMode>
);

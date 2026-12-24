import {EngineSetup} from "./EngineSetup.jsx";
import React from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.jsx";
import "./styles.css";
import "./settings.css";
import "./lyrics.css";
import "./cloud-music.css";
import "./nano-native.css";
import "./floating-settings.css";
import "./settings-charcoal.css";
import "./favorites.css";
import "./settings-simple.css";

createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <App />
    <EngineSetup />
  </React.StrictMode>,
);

if(import.meta.env.MODE==='mobile' && 'serviceWorker' in navigator){
  navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'}).catch(e=>console.warn('Cadovell offline',e))
}

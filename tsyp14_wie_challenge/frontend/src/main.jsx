import React from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { session } from "./api.js";
import Accueil from "./pages/Accueil.jsx";
import { Distillation, MesDistillations } from "./pages/Distillations.jsx";
import { Balance, Commandes, Gains, Stock } from "./pages/Divers.jsx";
import { Carte, Entrer } from "./pages/Entrer.jsx";
import Etiquettes from "./pages/Etiquettes.jsx";
import FichePublique from "./pages/FichePublique.jsx";
import Souk from "./pages/Souk.jsx";
import OuVendre from "./pages/OuVendre.jsx";
import MaBoutique from "./pages/MaBoutique.jsx";
import Boutique, { Suivi } from "./pages/Boutique.jsx";
import Sol from "./pages/Sol.jsx";
import { Collecte, Relais } from "./pages/Bluetooth.jsx";
import { AvisVoix } from "./components/ui.jsx";
import "./styles.css";

document.documentElement.lang = "ar";
document.documentElement.dir = "rtl";

function Protege({ children }) {
  return session() ? children : <Navigate to="/entrer" replace />;
}

function App() {
  return (
    <BrowserRouter>
      <Routes>
        {/* Public */}
        <Route path="/b/:code" element={<FichePublique />} />
        <Route path="/carte/:jeton" element={<Carte />} />
        <Route path="/entrer" element={<Entrer />} />
        <Route path="/boutique" element={<Boutique />} />
        <Route path="/suivi/:code" element={<Suivi />} />
        <Route path="/collecte" element={<Collecte />} />
        {/* Atelier personnel de la productrice */}
        <Route path="/atelier" element={<Protege><Accueil /></Protege>} />
        <Route path="/atelier/distillations" element={<Protege><MesDistillations /></Protege>} />
        <Route path="/atelier/distillations/:id" element={<Protege><Distillation /></Protege>} />
        <Route path="/atelier/distillations/:id/etiquettes" element={<Protege><Etiquettes /></Protege>} />
        <Route path="/atelier/stock" element={<Protege><Stock /></Protege>} />
        <Route path="/atelier/souk" element={<Protege><Souk /></Protege>} />
        <Route path="/atelier/gains" element={<Protege><Gains /></Protege>} />
        <Route path="/atelier/commandes" element={<Protege><Commandes /></Protege>} />
        <Route path="/atelier/boitier" element={<Protege><Balance /></Protege>} />
        <Route path="/atelier/ou-vendre" element={<Protege><OuVendre /></Protege>} />
        <Route path="/atelier/boutique" element={<Protege><MaBoutique /></Protege>} />
        <Route path="/atelier/sol" element={<Protege><Sol /></Protege>} />
        <Route path="/atelier/bluetooth" element={<Protege><Relais /></Protege>} />
        <Route path="*" element={<Navigate to="/atelier" replace />} />
      </Routes>
      <AvisVoix />
    </BrowserRouter>
  );
}

createRoot(document.getElementById("root")).render(<App />);

// Appli installable : le service worker n'est actif qu'en version construite (npm run build).
if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}));
}

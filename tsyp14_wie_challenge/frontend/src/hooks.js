import React from "react";
import { useNavigate } from "react-router-dom";
import { NonConnectee, api } from "./api.js";

/** Charge une ressource de l'atelier ; renvoie vers l'écran « امسحي الكارطة » si la session a expiré. */
export function useDonnees(chemin, { intervalle } = {}) {
  const [donnees, setDonnees] = React.useState(null);
  const [erreur, setErreur] = React.useState("");
  const navigate = useNavigate();
  const charger = React.useCallback(async () => {
    try {
      setDonnees(await api.get(chemin));
      setErreur("");
    } catch (e) {
      if (e instanceof NonConnectee) navigate("/entrer", { replace: true });
      else setErreur("ما فماش كونكسيون. عاودي بعد شوية.");
    }
  }, [chemin, navigate]);
  React.useEffect(() => {
    charger();
    if (!intervalle) return undefined;
    const t = setInterval(charger, intervalle);
    return () => clearInterval(t);
  }, [charger, intervalle]);
  return [donnees, charger, erreur];
}

/** Exécute une action et gère la session expirée. */
export function useAction() {
  const navigate = useNavigate();
  const [occupe, setOccupe] = React.useState(false);
  const [erreur, setErreur] = React.useState("");
  const agir = React.useCallback(async (fn) => {
    setOccupe(true);
    setErreur("");
    try {
      return await fn();
    } catch (e) {
      if (e instanceof NonConnectee) navigate("/entrer", { replace: true });
      else setErreur(e.message);
      return undefined;
    } finally {
      setOccupe(false);
    }
  }, [navigate]);
  return { agir, occupe, erreur };
}

import React from "react";
import { Link, useParams } from "react-router-dom";
import { PRODUITS, api, date } from "../api.js";
import { Chargement } from "../components/ui.jsx";
import { useDonnees } from "../hooks.js";

/** Planche imprimable : une étiquette QR par bouteille (à imprimer à la coopérative ou en librairie). */
export default function Etiquettes() {
  const { id } = useParams();
  const [d] = useDonnees(`/atelier/distillations/${id}`);
  const [bouteilles] = useDonnees(`/atelier/distillations/${id}/bouteilles`);
  if (!d || !bouteilles) return <Chargement />;
  const jour = date(d.debut).toLocaleDateString("fr-FR");
  return (
    <div className="planche-page">
      <div className="pas-imprimer barre-impression">
        <Link to={`/atelier/distillations/${id}`} className="secondaire">رجوع</Link>
        <button className="principal" onClick={() => window.print()}>🖨️ اطبعي</button>
      </div>
      <div className="planche">
        {bouteilles.map((b) => (
          <div className="etiquette" key={b.code}>
            <div className="ar">{PRODUITS[d.produit].ar}</div>
            <img src={api.qrUrl(b.code)} alt={`QR ${b.code}`} />
            <div className="petit" dir="ltr">{b.code} · {b.volume_ml} ml · {jour}</div>
            {/* À l'écran seulement : ouvre la fiche que verra l'acheteur en scannant ce QR */}
            <Link className="voir-fiche pas-imprimer" to={`/b/${b.code}`} target="_blank" rel="noreferrer">
              👁️ شوفي الصفحة
            </Link>
          </div>
        ))}
      </div>
    </div>
  );
}

import React from "react";
import { useNavigate, useParams } from "react-router-dom";
import { NonConnectee, api, setSession } from "../api.js";
import { parler } from "../voix.js";
import { Fleur, Haut } from "../components/ui.jsx";

/** /carte/:jeton — ce que la productrice ouvre en scannant sa carte. */
export function Carte() {
  const { jeton } = useParams();
  const navigate = useNavigate();
  const [refusee, setRefusee] = React.useState(false);
  React.useEffect(() => {
    api.post("/atelier/entrer", { jeton_carte: jeton })
      .then((r) => { setSession(r.jeton); navigate("/atelier", { replace: true }); })
      .catch(() => setRefusee(true));
  }, [jeton, navigate]);
  if (!refusee) {
    return <div className="ecran-centre"><Fleur produit="zhar" taille={96} /><p className="grand-texte">مرحبا بيك</p></div>;
  }
  return (
    <div className="ecran-centre">
      <IconeCarte barree />
      <p className="grand-texte">الكارطة هذي ما عادش تخدم</p>
      <p>اطلبي كارطة جديدة من التعاونية</p>
      <Haut grand texte="الكارطة هذي ما عادش تخدم. اطلبي كارطة جديدة من التعاونية." cle="carte-refusee" />
    </div>
  );
}

/** /entrer — affiché quand il n'y a pas (ou plus) de session.
 *  1re façon : scanner la carte. 2e façon : taper le code de 8 chiffres imprimé sur la carte. */
export function Entrer() {
  const [parCode, setParCode] = React.useState(false);
  React.useEffect(() => setSession(""), []);
  if (parCode) return <EntrerParCode retour={() => setParCode(false)} />;
  return (
    <div className="ecran-centre">
      <IconeCarte />
      <p className="grand-texte">امسحي الكارطة متاعك بالتليفون</p>
      <Haut grand texte="باش تدخلي لورشتك، امسحي الكارطة متاعك بكاميرا التليفون." cle="scanner-carte" />
      <p className="ou" aria-hidden="true">ولّا</p>
      <button type="button" className="secondaire bouton-code" onClick={() => setParCode(true)}>
        <span aria-hidden="true" className="icone-code">🔢</span>
        اكتبي الرمز اللي على الكارطة
      </button>
    </div>
  );
}

const LONGUEUR = 8;
const MSG_CODE = "اكتبي الأرقام اللي مكتوبة على الكارطة متاعك.";

/** Grand pavé de chiffres à l'écran (pas de clavier du téléphone). Entre seule au 8e chiffre. */
function EntrerParCode({ retour }) {
  const navigate = useNavigate();
  const [code, setCode] = React.useState("");
  const [etat, setEtat] = React.useState("");  // "" | "envoi" | "faux" | "bloque" | "reseau"

  async function envoyer(c) {
    setEtat("envoi");
    try {
      const r = await api.post("/atelier/entrer-code", { code: c });
      setSession(r.jeton);
      navigate("/atelier", { replace: true });
    } catch (e) {
      const bloque = !(e instanceof NonConnectee) && e.message.includes("10 minutes");
      const nouvel = e instanceof NonConnectee ? "faux" : bloque ? "bloque" : "reseau";
      setEtat(nouvel);
      setCode("");
      parler(MESSAGES[nouvel]);
    }
  }
  function taper(ch) {
    if (etat === "envoi") return;
    if (etat && etat !== "envoi") setEtat("");
    const c = (code + ch).slice(0, LONGUEUR);
    setCode(c);
    if (c.length === LONGUEUR) envoyer(c);
  }

  return (
    <div className="ecran-centre code-ecran">
      <p className="grand-texte">{MSG_CODE}</p>
      <Haut grand texte={MSG_CODE} />
      <div className={`cases-code ${etat === "faux" ? "secoue" : ""}`} dir="ltr" aria-label={`${code.length} من ${LONGUEUR}`}>
        {Array.from({ length: LONGUEUR }, (_, i) => (
          <span key={i} className={`${i < code.length ? "pleine" : ""} ${i === 4 ? "groupe" : ""}`}>{code[i] ?? ""}</span>
        ))}
      </div>
      {etat && etat !== "envoi" && <p className="erreur" role="alert">{MESSAGES[etat]}</p>}
      <div className="pave" dir="ltr">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((ch) => (
          <button key={ch} type="button" onClick={() => taper(ch)}>{ch}</button>
        ))}
        <button type="button" className="effacer" onClick={() => setCode(code.slice(0, -1))} aria-label="امسحي">⌫</button>
        <button type="button" onClick={() => taper("0")}>0</button>
        <button type="button" className="effacer" onClick={retour} aria-label="رجوع للكارطة">✕</button>
      </div>
    </div>
  );
}

const MESSAGES = {
  faux: "الرمز غالط. شوفي الكارطة وعاودي.",
  bloque: "غلطتي برشا مرات. استنّي عشرة دقايق وعاودي.",
  reseau: "ما فماش كونكسيون. عاودي بعد شوية.",
};

function IconeCarte({ barree }) {
  return (
    <svg viewBox="0 0 120 80" width="180" aria-hidden="true">
      <rect x="4" y="4" width="112" height="72" rx="8" fill="var(--surface)" stroke="var(--glacure)" strokeWidth="3" />
      <rect x="14" y="14" width="44" height="44" fill="var(--glacure)" opacity="0.85" />
      <rect x="22" y="22" width="10" height="10" fill="var(--surface)" />
      <rect x="40" y="40" width="10" height="10" fill="var(--surface)" />
      <rect x="68" y="4" width="48" height="72" rx="0" fill="var(--glacure)" />
      <circle cx="92" cy="34" r="12" fill="var(--papier)" /><circle cx="92" cy="34" r="5" fill="var(--safran)" />
      {barree && <line x1="10" y1="72" x2="110" y2="8" stroke="var(--alerte)" strokeWidth="6" strokeLinecap="round" />}
    </svg>
  );
}

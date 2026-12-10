import React from "react";
import { Link } from "react-router-dom";
import { PRODUITS, date } from "../api.js";
import { parler } from "../voix.js";

/** Bouton haut-parleur : lit le contenu de l'écran à voix haute. */
export function Haut({ texte, cle, grand }) {
  return (
    <button type="button" className={`haut ${grand ? "grand" : ""}`} onClick={() => parler(texte, cle)}
            aria-label={`اسمعي : ${texte}`} title="اسمعي">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor" />
        <path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor"
              strokeWidth="2" strokeLinecap="round" />
      </svg>
    </button>
  );
}

/** En-tête d'écran : retour, titre, haut-parleur. */
export function Entete({ titre, voix, cle, retour = "/atelier" }) {
  return (
    <header className="entete-atelier">
      <Link to={retour} className="retour" aria-label="رجوع">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </Link>
      <h1>{titre}</h1>
      <Haut texte={voix || titre} cle={cle} />
    </header>
  );
}

/** Pictogramme du produit : la fleur, dans la couleur du produit. */
export function Fleur({ produit, taille = 44 }) {
  const c = PRODUITS[produit]?.couleur || "var(--encre-3)";
  const petales = produit === "ward" ? 7 : 5;
  const r = produit === "ward" ? 9 : 10;
  return (
    <svg viewBox="0 0 48 48" width={taille} height={taille} aria-label={PRODUITS[produit]?.court} role="img">
      {produit === "atarchia" && <path d="M24 30 C30 38 38 40 44 40 C40 32 32 28 24 30Z" fill="var(--geranium)" opacity="0.55" />}
      {Array.from({ length: petales }, (_, i) => {
        const a = (i / petales) * Math.PI * 2 - Math.PI / 2;
        return <circle key={i} cx={24 + Math.cos(a) * 11} cy={24 + Math.sin(a) * 11} r={r} fill={c}
                       opacity={produit === "zhar" ? 0.35 : 0.85} stroke={c} strokeWidth="1.5" />;
      })}
      <circle cx="24" cy="24" r="6.5" fill={produit === "zhar" ? "var(--safran)" : "var(--surface)"}
              stroke={c} strokeWidth="2" />
    </svg>
  );
}

/** Compteur – / + : aucun clavier à utiliser. */
export function Compteur({ valeur, onChange, min = 0, max = 999, pas = 1, unite, etiquette }) {
  const fixe = (v) => Math.round(Math.min(max, Math.max(min, v)) * 100) / 100;
  return (
    <div className="compteur" role="group" aria-label={etiquette}>
      <button type="button" onClick={() => onChange(fixe(valeur - pas))} disabled={valeur <= min} aria-label="أقل">−</button>
      <output>{valeur.toLocaleString("fr-FR")}{unite && <small> {unite}</small>}</output>
      <button type="button" onClick={() => onChange(fixe(valeur + pas))} disabled={valeur >= max} aria-label="أكثر">+</button>
    </div>
  );
}

/** Rangée de petites bouteilles : on voit la quantité sans lire le chiffre. */
export function Bouteilles({ n, couleur = "var(--glacure)", max = 12 }) {
  const visibles = Math.min(n, max);
  return (
    <span className="bouteilles" aria-hidden="true">
      {Array.from({ length: visibles }, (_, i) => (
        <svg key={i} viewBox="0 0 12 24" style={{ color: couleur }}>
          <path d="M4 1h4v4l2 3v14H2V8l2-3z" fill="currentColor" />
        </svg>
      ))}
      {n > max && <b>+</b>}
    </span>
  );
}

/** Goutte remplie selon la concentration de l'eau florale. */
export function Goutte({ produit, ratio, taille = 56 }) {
  const plages = { zhar: [0.8, 1.3], ward: [0.8, 1.3], atarchia: [0.8, 1.5] };
  const [bas, haut] = plages[produit] || [0.8, 1.3];
  const r = ratio ?? haut;
  const plein = Math.max(0.15, Math.min(1, 1 - ((r - bas) / (haut - bas)) * 0.7));
  const id = React.useId();
  const c = PRODUITS[produit]?.couleur;
  return (
    <svg viewBox="0 0 56 76" width={taille} height={taille * 76 / 56} aria-hidden="true">
      <defs><clipPath id={id}><path d="M28 2 C28 2 6 30 6 48 a22 22 0 0 0 44 0 C50 30 28 2 28 2Z" /></clipPath></defs>
      <rect x="0" y={74 - plein * 58} width="56" height="76" fill={c} clipPath={`url(#${id})`} opacity="0.85" />
      <path d="M28 2 C28 2 6 30 6 48 a22 22 0 0 0 44 0 C50 30 28 2 28 2Z" fill="none" stroke={c} strokeWidth="2" />
    </svg>
  );
}

/** Température de l'eau de refroidissement, avec le seuil « بدّلي الماء ». */
export function CourbeTemperature({ mesures, seuil = 45 }) {
  const [survol, setSurvol] = React.useState(null);
  const pts = mesures.filter((m) => m.temp_c != null);
  if (pts.length < 2) return null;
  const L = 340, H = 130, g = 10, b = 18;
  const t0 = date(pts[0].ts).getTime();
  const t1 = date(pts[pts.length - 1].ts).getTime();
  const min = Math.min(15, ...pts.map((p) => p.temp_c));
  const max = Math.max(seuil + 5, ...pts.map((p) => p.temp_c));
  // Graphique en RTL : le temps avance de droite à gauche, comme la lecture.
  const x = (ts) => L - g - ((date(ts).getTime() - t0) / Math.max(t1 - t0, 1)) * (L - 2 * g);
  const y = (v) => 8 + (1 - (v - min) / (max - min)) * (H - b - 8);
  const chemin = pts.map((p, i) => `${i ? "L" : "M"}${x(p.ts).toFixed(1)},${y(p.temp_c).toFixed(1)}`).join("");
  const duree = (p) => {
    const m = Math.round((date(p.ts).getTime() - t0) / 60000);
    return m < 60 ? `${m} دقيقة` : `${Math.floor(m / 60)} س ${m % 60} د`;
  };
  function bouger(e) {
    const r = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * L;
    setSurvol(pts.reduce((a, p) => (Math.abs(x(p.ts) - px) < Math.abs(x(a.ts) - px) ? p : a), pts[0]));
  }
  return (
    <div className="courbe">
      <svg viewBox={`0 0 ${L} ${H}`} role="img" aria-label="سخانة ماء التبريد"
           onPointerMove={bouger} onPointerLeave={() => setSurvol(null)}>
        <rect x={g} y={8} width={L - 2 * g} height={Math.max(0, y(seuil) - 8)} fill="var(--alerte-fond)" />
        <line x1={g} x2={L - g} y1={y(seuil)} y2={y(seuil)} stroke="var(--alerte)" strokeWidth="1.5" strokeDasharray="5 4" />
        <path d={chemin} fill="none" stroke="var(--glacure)" strokeWidth="2" strokeLinejoin="round" />
        <text x={L - g} y={H - 3} fontSize="11" textAnchor="end" fill="var(--encre-3)">البداية</text>
        <text x={g} y={H - 3} fontSize="11" fill="var(--encre-3)">{duree(pts[pts.length - 1])}</text>
        {survol && <>
          <line x1={x(survol.ts)} x2={x(survol.ts)} y1={8} y2={H - b} stroke="var(--encre-3)" />
          <circle cx={x(survol.ts)} cy={y(survol.temp_c)} r="4.5" fill="var(--glacure)" stroke="var(--surface)" strokeWidth="2" />
        </>}
      </svg>
      {survol && (
        <div className="bulle" style={{ left: `${(x(survol.ts) / L) * 100}%`, top: `${(y(survol.temp_c) / H) * 100}%` }}>
          {survol.temp_c}° · {duree(survol)}
        </div>
      )}
    </div>
  );
}

export function Chargement() {
  return <div className="chargement" aria-label="…"><Fleur produit="zhar" taille={56} /></div>;
}


/** Message affiché quand le téléphone ou l'ordinateur ne sait pas lire l'arabe à voix haute. */
export function AvisVoix() {
  const [raison, setRaison] = React.useState(null);
  React.useEffect(() => {
    let t;
    const ecouter = (e) => { setRaison(e.detail); clearTimeout(t); t = setTimeout(() => setRaison(null), 9000); };
    window.addEventListener("zhar-voix", ecouter);
    return () => { window.removeEventListener("zhar-voix", ecouter); clearTimeout(t); };
  }, []);
  if (!raison) return null;
  return (
    <div className="avis-voix" role="status">
      <span aria-hidden="true">🔇</span>
      <p>
        {raison === "pas-arabe"
          ? "المتصفّح هذا ما فيهش صوت عربي. حلّي قطرة في Microsoft Edge، ولا زيدي اللغة العربية في التليفون."
          : "الصوت ما خدمش في المتصفّح هذا. جرّبي Microsoft Edge ولا Chrome."}
      </p>
      <button type="button" onClick={() => setRaison(null)} aria-label="سكّر">✕</button>
    </div>
  );
}

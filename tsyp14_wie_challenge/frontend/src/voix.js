/**
 * Voix de l'atelier. Pour chaque phrase, dans cet ordre :
 *  1. un enregistrement d'une femme de la région, s'il existe : public/audio/<cle>.mp3 ;
 *  2. la voix tunisienne synthétique du serveur (Azure, voix « arabe – Tunisie »), si elle est configurée ;
 *  3. sinon la synthèse vocale du téléphone (arabe standard, repli).
 */
import { BASE, session } from "./api.js";

let enCours = null;
let serveur = null; // Promise<boolean> : la voix tunisienne est-elle configurée ?
const memoire = new Map(); // texte → URL du MP3 déjà téléchargé

/** Prévient l'écran quand aucune voix ne peut parler (affiché par <AvisVoix />). */
function signaler(raison) {
  window.dispatchEvent(new CustomEvent("zhar-voix", { detail: raison }));
}

/** Les voix du navigateur arrivent parfois après le chargement de la page (Chrome, Edge). */
function voixChargees() {
  const s = window.speechSynthesis;
  if (s.getVoices().length) return Promise.resolve(s.getVoices());
  return new Promise((ok) => {
    const fin = () => ok(s.getVoices());
    s.addEventListener("voiceschanged", fin, { once: true });
    setTimeout(fin, 1500);
  });
}

async function synthese(texte) {
  if (!("speechSynthesis" in window)) return signaler("aucune");
  const voix = await voixChargees();
  // Voix tunisienne d'abord (Edge en propose), puis n'importe quelle voix arabe
  const v = voix.find((x) => x.lang === "ar-TN") || voix.find((x) => x.lang?.toLowerCase().startsWith("ar"));
  if (!v) return signaler("pas-arabe");
  const s = window.speechSynthesis;
  s.cancel();
  // Chrome ignore parfois une phrase lancée juste après cancel() : on attend un instant.
  setTimeout(() => {
    const u = new SpeechSynthesisUtterance(texte);
    u.lang = v.lang;
    try { u.voice = v; } catch { /* voix non reconnue : la langue suffit */ }
    u.rate = 0.9;
    u.onerror = (e) => { if (e.error !== "interrupted" && e.error !== "canceled") signaler("erreur"); };
    s.speak(u);
  }, 80);
}

function voixServeur() {
  if (!serveur) {
    serveur = fetch(`${BASE}/voix/etat`).then((r) => r.json()).then((d) => !!d.disponible).catch(() => false);
  }
  return serveur;
}

async function mp3Serveur(texte) {
  if (memoire.has(texte)) return memoire.get(texte);
  if (!(await voixServeur())) throw new Error("voix indisponible");
  const s = session();
  const r = await fetch(`${BASE}/voix?t=${encodeURIComponent(texte)}`, {
    headers: s ? { Authorization: `Bearer ${s}` } : {},
  });
  if (!r.ok) throw new Error(`voix ${r.status}`);
  const url = URL.createObjectURL(await r.blob());
  memoire.set(texte, url);
  return url;
}

function jouer(url) {
  const a = new Audio(url);
  enCours = a;
  return a.play();
}

export async function parler(texte, cle) {
  if (enCours) enCours.pause();
  if ("speechSynthesis" in window) window.speechSynthesis.cancel();
  if (cle) {
    try { return await jouer(`/audio/${cle}.mp3`); } catch { /* pas d'enregistrement : on continue */ }
  }
  try {
    await jouer(await mp3Serveur(texte));
  } catch {
    synthese(texte);
  }
}


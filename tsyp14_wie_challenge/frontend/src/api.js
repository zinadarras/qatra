export const BASE = import.meta.env.VITE_API_URL || "http://localhost:8000";
const CLE = "zhar.session";

// --- Session de l'atelier (ouverte en scannant la carte QR) -----------------
export function session() {
  try {
    return localStorage.getItem(CLE) || "";
  } catch {
    return window.__zharSession || "";
  }
}

export function setSession(jeton) {
  window.__zharSession = jeton;
  try {
    if (jeton) localStorage.setItem(CLE, jeton);
    else localStorage.removeItem(CLE);
  } catch {
    /* stockage indisponible : la session reste valable tant que la page est ouverte */
  }
}

export class NonConnectee extends Error {}

async function requete(chemin, options = {}) {
  const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
  const s = session();
  if (s) headers.Authorization = `Bearer ${s}`;
  const r = await fetch(`${BASE}${chemin}`, { ...options, headers });
  if (r.status === 401) throw new NonConnectee();
  if (!r.ok) {
    let detail = `${r.status}`;
    try {
      const corps = await r.json();
      detail = typeof corps.detail === "string" ? corps.detail : JSON.stringify(corps.detail);
    } catch {
      /* corps vide */
    }
    throw new Error(detail);
  }
  return r.json();
}

export const api = {
  get: (c) => requete(c),
  post: (c, corps) => requete(c, { method: "POST", body: JSON.stringify(corps ?? {}) }),
  patch: (c, corps) => requete(c, { method: "PATCH", body: JSON.stringify(corps ?? {}) }),
  qrUrl: (code) => `${BASE}/public/qr/${code}.png`,
};

export const PRODUITS = {
  zhar: { ar: "ماء الزهر", court: "زهر", fr: "Fleur d'oranger", couleur: "var(--safran)" },
  ward: { ar: "ماء الورد", court: "ورد", fr: "Rose", couleur: "var(--rose)" },
  atarchia: { ar: "ماء العطرشية", court: "عطرشية", fr: "Géranium", couleur: "var(--geranium)" },
};

// Le backend en SQLite renvoie des dates sans fuseau : on les lit en UTC.
export function date(iso) {
  if (!iso) return null;
  return new Date(/[zZ]|[+-]\d\d:\d\d$/.test(iso) ? iso : `${iso}Z`);
}

/** « اليوم », « البارح », « قبل 3 أيام » : plus facile à comprendre qu'une date. */
export function quand(iso) {
  const d = date(iso);
  if (!d) return "";
  const jour = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const n = Math.round((jour(new Date()) - jour(d)) / 86400000);
  if (n <= 0) return "اليوم";
  if (n === 1) return "البارح";
  if (n === 2) return "أوّل البارح";
  if (n <= 10) return `قبل ${n} أيام`;
  return d.toLocaleDateString("ar-TN", { day: "numeric", month: "long" });
}

export const nb = (v, d = 1) =>
  v == null ? "—" : Number(v).toLocaleString("fr-FR", { maximumFractionDigits: d });

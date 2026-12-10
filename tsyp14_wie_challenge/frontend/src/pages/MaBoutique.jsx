import React from "react";
import { PRODUITS, api, nb, quand } from "../api.js";
import { Bouteilles, Chargement, Compteur, Entete, Fleur } from "../components/ui.jsx";
import { useAction, useDonnees } from "../hooks.js";

const VOL = (v) => (v === 1000 ? "1 ل" : `${v} مل`);
const RETRAITS = ["سوق نابل", "سوق دار شعبان", "سوق بني خيار", "سوق قربة", "بالتليفون"];
const STATUTS = {
  nouvelle: { ar: "جديدة", classe: "nouvelle" },
  acceptee: { ar: "مقبولة", classe: "ok" },
  prete: { ar: "حاضرة", classe: "ok" },
  remise: { ar: "تسلّمت", classe: "fini" },
  refusee: { ar: "مرفوضة", classe: "fini" },
  annulee: { ar: "تلغات", classe: "fini" },
};
const ACTIONS = {
  nouvelle: [["acceptee", "✅ نقبل"], ["refusee", "✖️ ما نجمش"]],
  acceptee: [["prete", "📦 حاضرة"], ["remise", "🤝 تسلّمت"], ["annulee", "تلغات"]],
  prete: [["remise", "🤝 تسلّمت"], ["annulee", "تلغات"]],
};

/** متجري : ce qu'elle met en vente en ligne, et les commandes des clients. */
export default function MaBoutique() {
  const [offres, rechOffres, erreur] = useDonnees("/atelier/offres");
  const [commandes, rechCommandes] = useDonnees("/atelier/commandes", { intervalle: 20000 });
  const [moi, rechMoi] = useDonnees("/atelier/moi");
  if (!offres || !commandes || !moi) return erreur ? <p className="erreur">{erreur}</p> : <Chargement />;
  const tout = () => { rechOffres(); rechCommandes(); rechMoi(); };

  const enCours = commandes.filter((c) => ACTIONS[c.statut]);
  const finies = commandes.filter((c) => !ACTIONS[c.statut]);
  const sansOffre = moi.stock.filter((s) => s.a_vendre > 0 && !offres.some((o) => o.produit === s.produit && o.volume_ml === s.volume_ml));
  const voix = [
    enCours.filter((c) => c.statut === "nouvelle").length ? `عندك ${enCours.filter((c) => c.statut === "nouvelle").length} طلبية جديدة.` : "ما فماش طلبيات جديدة.",
    `عندك ${offres.filter((o) => o.active).length} عروض في المتجر.`,
  ].join(" ");

  return (
    <div className="atelier">
      <Entete titre="متجري" voix={voix} />
      <Partager />

      <section className="bloc-atelier">
        <h2>🛍️ الطلبيات</h2>
        {enCours.length === 0 && <p className="discret">ما فماش طلبيات توّا. كي حريف يطلب من المتجر، تجي هنا والقطّار يقلّك.</p>}
        {enCours.map((c) => <CarteCommande key={c.id} c={c} onFait={tout} />)}
        {finies.length > 0 && (
          <details className="historique">
            <summary>الطلبيات اللي كملت ({finies.length})</summary>
            {finies.map((c) => <CarteCommande key={c.id} c={c} onFait={tout} />)}
          </details>
        )}
      </section>

      <section className="bloc-atelier">
        <h2>🏷️ عروضي</h2>
        {offres.length === 0 && <p className="discret">ما زلت ما عرضت شي. اختاري قوارير من تحت.</p>}
        {offres.map((o) => <CarteOffre key={o.id} o={o} onFait={tout} />)}
      </section>

      {sansOffre.length > 0 && <NouvelleOffre lignes={sansOffre} onFait={tout} />}
    </div>
  );
}

function Partager() {
  const url = `${window.location.origin}/boutique`;
  const [copie, setCopie] = React.useState(false);
  async function copier() {
    try { await navigator.clipboard.writeText(url); setCopie(true); } catch { setCopie(false); }
  }
  return (
    <div className="partage">
      <p>ابعثي رابط المتجر للحرفاء :</p>
      <code dir="ltr">{url}</code>
      <div className="choix">
        <a className="secondaire" href={`https://wa.me/?text=${encodeURIComponent("ماء الزهر والورد مقطّر في الدار، اطلب من هنا : " + url)}`}
           target="_blank" rel="noreferrer">واتساب</a>
        <button className="secondaire" onClick={copier}>{copie ? "تنسخ ✓" : "انسخ الرابط"}</button>
      </div>
    </div>
  );
}

function CarteCommande({ c, onFait }) {
  const { agir, occupe, erreur } = useAction();
  const s = STATUTS[c.statut];
  async function changer(statut) {
    if (await agir(() => api.post(`/atelier/commandes/${c.id}/statut`, { statut }))) onFait();
  }
  return (
    <div className={`commande-carte ${s.classe}`}>
      <div className="ligne-produit">
        <Fleur produit={c.produit} taille={36} />
        <span><b>{c.nom_client}</b><small className="discret"> · {quand(c.cree_le)}</small></span>
        <span className={`statut ${s.classe}`}>{s.ar}</span>
      </div>
      <div className="rangee">
        <Bouteilles n={c.quantite} couleur={PRODUITS[c.produit].couleur} />
        <b>{c.quantite} × {VOL(c.volume_ml)}</b>
      </div>
      <p>💰 {nb(c.total_dt)} د <span className="discret">· 🏪 {c.retrait}</span></p>
      {c.message && <p className="message">« {c.message} »</p>}
      <p className="discret petit" dir="ltr" style={{ textAlign: "right" }}>
        <a href={`tel:${c.telephone_client.replace(/\s/g, "")}`}>📞 {c.telephone_client}</a>
      </p>
      {ACTIONS[c.statut] && (
        <div className={`choix ${ACTIONS[c.statut].length === 3 ? "trois" : ""}`}>
          {ACTIONS[c.statut].map(([st, l]) => (
            <button key={st} disabled={occupe} onClick={() => changer(st)} className={st === "acceptee" || st === "remise" ? "choisi" : ""}>{l}</button>
          ))}
        </div>
      )}
      {erreur && <p className="erreur">{erreur}</p>}
    </div>
  );
}

function CarteOffre({ o, onFait }) {
  const [prix, setPrix] = React.useState(o.prix_dt);
  const { agir, occupe, erreur } = useAction();
  async function maj(champs) {
    if (await agir(() => api.patch(`/atelier/offres/${o.id}`, champs))) onFait();
  }
  return (
    <div className={`offre-carte ${o.active ? "" : "inactive"}`}>
      <div className="ligne-produit">
        <Fleur produit={o.produit} taille={36} />
        <span><b>{PRODUITS[o.produit].court}</b><small className="discret"> {VOL(o.volume_ml)} · باقي {o.disponible}</small></span>
        <button className={`interrupteur ${o.active ? "on" : ""}`} aria-pressed={o.active} disabled={occupe}
                onClick={() => maj({ active: !o.active })}>{o.active ? "معروض" : "مخبّي"}</button>
      </div>
      <Compteur valeur={prix} onChange={setPrix} min={0.5} max={500} pas={0.5} unite="د" etiquette="السوم" />
      {prix !== o.prix_dt && <button className="principal large" disabled={occupe} onClick={() => maj({ prix_dt: prix })}>سجّل السوم الجديد</button>}
      <p className="discret petit">🏪 {o.retrait}</p>
      {erreur && <p className="erreur">{erreur}</p>}
    </div>
  );
}

function NouvelleOffre({ lignes, onFait }) {
  const [choix, setChoix] = React.useState(0);
  const [prixConseil] = useDonnees(`/atelier/prix?volume_ml=${lignes[choix]?.volume_ml || 500}`);
  const [prix, setPrix] = React.useState(null);
  const [retrait, setRetrait] = React.useState(RETRAITS[0]);
  const { agir, occupe, erreur } = useAction();
  const l = lignes[Math.min(choix, lignes.length - 1)];
  const conseil = prixConseil?.[l.produit];
  React.useEffect(() => { if (conseil) setPrix(Math.round(conseil.prix_conseille * 2) / 2); }, [conseil?.prix_conseille, l.produit]);

  async function creer() {
    if (await agir(() => api.post("/atelier/offres", { produit: l.produit, volume_ml: l.volume_ml, prix_dt: prix, retrait }))) onFait();
  }
  return (
    <section className="bloc-atelier">
      <h2>➕ اعرضي قوارير في المتجر</h2>
      <div className="puces">
        {lignes.map((x, i) => (
          <button key={`${x.produit}-${x.volume_ml}`} className={i === choix ? "choisi" : ""} aria-pressed={i === choix} onClick={() => setChoix(i)}>
            <Fleur produit={x.produit} taille={22} /> {PRODUITS[x.produit].court} {VOL(x.volume_ml)} ({x.a_vendre})
          </button>
        ))}
      </div>
      <label className="question">السوم متاع القارورة</label>
      {prix != null && <Compteur valeur={prix} onChange={setPrix} min={0.5} max={500} pas={0.5} unite="د" etiquette="السوم" />}
      {conseil && <p className="discret petit">السوم المنصوح : {nb(conseil.prix_bas)}–{nb(conseil.prix_haut)} د · ما تنزليش تحت {nb(conseil.prix_plancher)} د</p>}
      <label className="question">وين يستلم الحريف ؟</label>
      <div className="puces">
        {RETRAITS.map((r) => <button key={r} className={retrait === r ? "choisi" : ""} aria-pressed={retrait === r} onClick={() => setRetrait(r)}>{r}</button>)}
      </div>
      <button className="principal large" onClick={creer} disabled={occupe || prix == null}>اعرض في المتجر</button>
      {erreur && <p className="erreur">{erreur}</p>}
    </section>
  );
}

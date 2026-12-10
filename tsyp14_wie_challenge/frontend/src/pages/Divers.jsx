import React from "react";
import { PRODUITS, api, date, nb, quand } from "../api.js";
import { Bouteilles, Chargement, Entete, Fleur } from "../components/ui.jsx";
import { useAction, useDonnees } from "../hooks.js";

const VOL = (v) => (v === 1000 ? "1 ل" : `${v} مل`);

/** قواريري : ce qu'elle a à vendre, ce qu'elle garde, ce qui est au souk. */
export function Stock() {
  const [m, , erreur] = useDonnees("/atelier/moi");
  if (!m) return erreur ? <p className="erreur">{erreur}</p> : <Chargement />;
  const voix = m.stock.length
    ? m.stock.map((s) => `${PRODUITS[s.produit].court} ${VOL(s.volume_ml)}: ${s.a_vendre} للبيع${s.gardees ? `، ${s.gardees} مخبّية` : ""}${s.au_souk ? `، ${s.au_souk} في السوق` : ""}${s.reservees ? `، ${s.reservees} محجوزة لطلبية` : ""}`).join(". ")
    : "ما عندكش قوارير.";
  return (
    <div className="atelier">
      <Entete titre="قواريري" voix={voix} />
      {m.stock.length === 0 && <p className="vide">ما عندكش قوارير. اعملي الإتيكات من صفحة التقطيرة.</p>}
      {m.stock.map((s) => (
        <section className="bloc-atelier stock" key={`${s.produit}-${s.volume_ml}`}>
          <div className="ligne-produit">
            <Fleur produit={s.produit} />
            <span><b>{PRODUITS[s.produit].court}</b><small className="discret"> {VOL(s.volume_ml)}</small></span>
          </div>
          <Rangee icone="🛒" libelle="للبيع" n={s.a_vendre} couleur={PRODUITS[s.produit].couleur} />
          {s.gardees > 0 && <Rangee icone="🏺" libelle="مخبّية" n={s.gardees} couleur="var(--encre-3)" />}
          {s.au_souk > 0 && <Rangee icone="🏪" libelle="في السوق" n={s.au_souk} couleur="var(--glacure)" />}
          {s.reservees > 0 && <Rangee icone="🛍️" libelle="محجوزة لطلبية" n={s.reservees} couleur="var(--encre-2)" />}
        </section>
      ))}
    </div>
  );
}

function Rangee({ icone, libelle, n, couleur }) {
  return (
    <div className="rangee">
      <span aria-hidden="true">{icone}</span><span>{libelle}</span>
      <Bouteilles n={n} couleur={couleur} /><b>{n}</b>
    </div>
  );
}

/** فلوسي : ce qu'elle a gagné. */
export function Gains() {
  const [m, , erreur] = useDonnees("/atelier/moi");
  if (!m) return erreur ? <p className="erreur">{erreur}</p> : <Chargement />;
  const g = m.gains;
  const voix = `هالشهر ربحتي ${nb(g.mois_dt)} دينار. من الأول ربحتي ${nb(g.total_dt)} دينار، من ${g.bouteilles} قارورة.`;
  const maxDt = Math.max(1, ...Object.values(g.par_produit).map((x) => x.dt));
  return (
    <div className="atelier">
      <Entete titre="فلوسي" voix={voix} />
      <div className="gros-chiffre">
        <span className="discret">هالشهر</span>
        <b>{nb(g.mois_dt)}</b><span>دينار</span>
      </div>
      <p className="centre discret">من الأول : {nb(g.total_dt)} د · {g.bouteilles} قارورة</p>
      {Object.entries(g.par_produit).map(([k, v]) => (
        <div className="barre-produit" key={k}>
          <Fleur produit={k} taille={32} />
          <span className="barre"><i style={{ width: `${(v.dt / maxDt) * 100}%`, background: PRODUITS[k].couleur }} /></span>
          <b>{nb(v.dt)} د</b>
        </div>
      ))}
    </div>
  );
}

/** طلبيات : précommandes reçues via les QR de ses bouteilles. */
export function Commandes() {
  const [liste, recharger, erreur] = useDonnees("/atelier/precommandes", { intervalle: 20000 });
  const { agir } = useAction();
  if (!liste) return erreur ? <p className="erreur">{erreur}</p> : <Chargement />;
  const nouvelles = liste.filter((c) => c.statut === "nouvelle" || c.statut === "prete");
  const statut = async (id, s) => { if (await agir(() => api.post(`/atelier/precommandes/${id}/statut`, { statut: s }))) recharger(); };
  const voix = nouvelles.length
    ? nouvelles.map((c) => `${c.nom_client} يحب ${c.quantite} ${PRODUITS[c.produit].court}${c.souk_retrait ? ` في ${c.souk_retrait}` : ""}`).join(". ")
    : "ما فماش طلبيات جديدة.";
  return (
    <div className="atelier">
      <Entete titre="طلبيات" voix={voix} />
      {nouvelles.length === 0 && <p className="vide">ما فماش طلبيات. كي حد يمسح القارورة متاعك ويطلب، تجي هنا.</p>}
      {nouvelles.map((c) => (
        <section className="bloc-atelier commande" key={c.id}>
          <div className="ligne-produit">
            <Fleur produit={c.produit} />
            <span><b>{c.nom_client}</b><small className="discret"> · {quand(c.cree_le)}</small></span>
            <a className="appel" href={`tel:${c.telephone_client.replace(/\s/g, "")}`} aria-label={`كلمي ${c.nom_client}`}>📞</a>
          </div>
          <div className="rangee">
            <Bouteilles n={c.quantite} couleur={PRODUITS[c.produit].couleur} />
            <b>{c.quantite} × {VOL(c.volume_ml)}</b>
          </div>
          {c.souk_retrait && <p>🏪 {c.souk_retrait}</p>}
          <div className="choix trois">
            <button className={c.statut === "prete" ? "choisi" : ""} onClick={() => statut(c.id, "prete")}>✅ حاضرة</button>
            <button onClick={() => statut(c.id, "retiree")}>🤝 تسلّمها</button>
            <button onClick={() => statut(c.id, "annulee")}>✖️ تلغات</button>
          </div>
        </section>
      ))}
    </div>
  );
}

/** الميزان : pesée du contenant vide, à distance. */
export function Balance() {
  const [m, recharger, erreur] = useDonnees("/atelier/moi");
  const { agir, occupe, erreur: errAction } = useAction();
  const [attente, setAttente] = React.useState(null);
  React.useEffect(() => {
    if (!attente) return undefined;
    const t = setInterval(recharger, 1500);
    const fin = setTimeout(() => setAttente(null), 20000);
    return () => { clearInterval(t); clearTimeout(fin); };
  }, [attente, recharger]);
  if (!m) return erreur ? <p className="erreur">{erreur}</p> : <Chargement />;
  if (!m.boitier) return <div className="atelier"><Entete titre="الميزان" /><p className="vide">ما عندكش قطّار ذكي.</p></div>;

  const tareLe = date(m.boitier.tare_le)?.getTime() ?? 0;
  const fait = attente && tareLe > attente;
  async function peser() {
    if (await agir(() => api.post("/atelier/boitier/tare"))) setAttente(Date.now() - 2000);
  }
  return (
    <div className="atelier">
      <Entete titre="الميزان" voix="حطّي البيدون فارغ على الميزان، ومن بعد اضغطي على الزر الكبير." cle="peser-contenant" />
      <div className="illustration" aria-hidden="true">
        <svg viewBox="0 0 160 120" width="200">
          <rect x="20" y="96" width="120" height="14" rx="4" fill="var(--glacure)" />
          <rect x="55" y="40" width="50" height="56" rx="8" fill="none" stroke="var(--encre-2)" strokeWidth="4" />
          <rect x="68" y="28" width="24" height="14" rx="3" fill="var(--encre-2)" />
        </svg>
      </div>
      <p className="centre grand-texte">حطّي البيدون فارغ على الميزان</p>
      <button className="principal large enorme" onClick={peser} disabled={occupe || (attente && !fait) || !m.boitier.en_ligne}>
        ⚖️ وزني البيدون
      </button>
      {!m.boitier.en_ligne && <p className="alerte">القطّار الذكي مطفي. شعليه وعاودي.</p>}
      {attente && !fait && <p className="centre">… نستنّاو الميزان</p>}
      {fait && <p className="resultat-simple">✅ البيدون فارغ : {nb(m.boitier.tare_kg, 2)} كيلو</p>}
      {!attente && <p className="centre discret">آخر وزن : {nb(m.boitier.tare_kg, 2)} كيلو</p>}
      {errAction && <p className="erreur">{errAction}</p>}
    </div>
  );
}

import React from "react";
import { Link, useParams } from "react-router-dom";
import { api, nb } from "../api.js";
import { Compteur, Fleur, Goutte } from "../components/ui.jsx";

const VOL = (v) => (v === 1000 ? "1 L" : `${v} ml`);
const QUALITE = { "concentrée": "مركّز", standard: "عادي", "à vérifier": "قيد التثبت", "non mesuré": "غير مقاس" };
const STATUTS = {
  nouvelle: ["وصلت الطلبية، الحرفية باش تأكّدها", "Reçue : la productrice va la confirmer"],
  acceptee: ["الطلبية مقبولة", "Confirmée"],
  prete: ["الطلبية حاضرة، تنجم تستلمها", "Prête à retirer"],
  remise: ["تسلّمت. يعطيك الصحة", "Remise. Merci !"],
  refusee: ["الحرفية ما نجمتش تلبّي الطلبية", "La productrice n'a pas pu l'accepter"],
  annulee: ["الطلبية تلغات", "Annulée"],
};

/** Boutique publique : eau florale distillée par les productrices, commandée sans compte. */
export default function Boutique() {
  const [offres, setOffres] = React.useState(null);
  const [erreur, setErreur] = React.useState("");
  const [choisie, setChoisie] = React.useState(null);
  const [fait, setFait] = React.useState(null);
  const charger = React.useCallback(() => {
    api.get("/public/boutique").then(setOffres).catch(() => setErreur("ما نجمناش نحلّو المتجر. عاود بعد شوية."));
  }, []);
  React.useEffect(charger, [charger]);

  if (fait) return <Confirmation r={fait} />;
  return (
    <div className="boutique">
      <header>
        <p className="coop">قطرة · نابل</p>
        <h1>ماء الزهر والورد، مقطّر في الدار</h1>
        <p className="fr">Eaux florales distillées au قطّار par des femmes du Cap Bon. Paiement à la remise.</p>
      </header>
      {erreur && <p className="erreur">{erreur}</p>}
      {offres && offres.length === 0 && <p className="vide">ما فماش منتوج متوفّر توّا. ارجع بعد كم يوم.</p>}
      <ul className="catalogue">
        {offres?.map((o) => (
          <li key={o.id} className={`produit-carte ${o.produit}`}>
            <div className="entete-produit">
              <Goutte produit={o.produit} ratio={o.ratio} taille={40} />
              <div>
                <h2>{o.produit_ar}</h2>
                <p className="fr">{o.produit_fr} · {VOL(o.volume_ml)}</p>
              </div>
              <p className="prix"><b>{nb(o.prix_dt)}</b> د</p>
            </div>
            <p className="petit">{o.village} · {o.cooperative}</p>
            <p className="petit discret">
              {QUALITE[o.qualite] || o.qualite}{o.ratio != null && ` · ${nb(o.ratio, 2)} لتر ماء لكل كيلو نوّار`} · باقي {o.disponible}
            </p>
            <p className="petit">🏪 {o.retrait}</p>
            {choisie === o.id
              ? <Commander o={o} onFini={setFait} onAnnuler={() => setChoisie(null)} onErreur={charger} />
              : <button className="principal large" onClick={() => setChoisie(o.id)}>نطلب · Commander</button>}
          </li>
        ))}
      </ul>
      <p className="note">Les productrices restent anonymes : seuls le village et la coopérative sont affichés.</p>
    </div>
  );
}

function Commander({ o, onFini, onAnnuler, onErreur }) {
  const [q, setQ] = React.useState(1);
  const [f, setF] = React.useState({ nom_client: "", telephone_client: "", message: "" });
  const [err, setErr] = React.useState("");
  const [envoi, setEnvoi] = React.useState(false);
  const maj = (k) => (e) => setF({ ...f, [k]: e.target.value });
  async function envoyer(e) {
    e.preventDefault();
    setEnvoi(true);
    setErr("");
    try {
      const r = await api.post("/public/boutique/commandes", { offre_id: o.id, quantite: q, ...f, message: f.message || null });
      onFini({ ...r, produit: o.produit, produit_ar: o.produit_ar, quantite: q, volume_ml: o.volume_ml });
    } catch (ex) {
      setErr(ex.message.includes("reste") ? "ما بقاش العدد هذا. نقّص شوية." : "ما تبعثتش الطلبية. ثبّت في الرقم وعاود.");
      onErreur();
    } finally {
      setEnvoi(false);
    }
  }
  return (
    <form className="form-commande" onSubmit={envoyer}>
      <label className="question">العدد · Quantité</label>
      <Compteur valeur={q} onChange={setQ} min={1} max={Math.min(o.disponible, 50)} etiquette="العدد" />
      <p className="total">المجموع : <b>{nb(q * o.prix_dt)} د</b></p>
      <label>الاسم · Nom<input required minLength={2} value={f.nom_client} onChange={maj("nom_client")} autoComplete="name" /></label>
      <label>الهاتف · Téléphone<input required type="tel" dir="ltr" minLength={6} pattern="[0-9+ ()\-]+" value={f.telephone_client}
                                   onChange={maj("telephone_client")} autoComplete="tel" /></label>
      <label>ملاحظة (اختياري) · Message<textarea rows="2" maxLength={500} value={f.message} onChange={maj("message")} /></label>
      {err && <p className="erreur">{err}</p>}
      <div className="choix">
        <button type="button" className="secondaire" onClick={onAnnuler}>رجوع</button>
        <button className="principal" disabled={envoi}>ابعث الطلبية</button>
      </div>
      <p className="note">رقمك يوصل للحرفية برك باش تكلمك. الخلاص كي تستلم. · Votre numéro n'est transmis qu'à la productrice.</p>
    </form>
  );
}

function Confirmation({ r }) {
  return (
    <div className="boutique">
      <div className="confirmation">
        <Fleur produit={r.produit} taille={64} />
        <h1>وصلت الطلبية</h1>
        <p>{r.quantite} × {r.produit_ar} {VOL(r.volume_ml)} · <b>{nb(r.total_dt)} د</b></p>
        <p>🏪 {r.retrait}</p>
        <p>رقم الطلبية · N° de suivi</p>
        <p className="code" dir="ltr">{r.code_suivi}</p>
        <p className="petit">الحرفية باش تكلمك باش تأكّد. تنجم تتبّع الطلبية من هنا :</p>
        <Link className="secondaire" to={`/suivi/${r.code_suivi}`}>تتبّع الطلبية · Suivre</Link>
      </div>
    </div>
  );
}

/** /suivi/:code — le client suit sa commande. */
export function Suivi() {
  const { code } = useParams();
  const [c, setC] = React.useState(null);
  const [err, setErr] = React.useState("");
  React.useEffect(() => { api.get(`/public/commandes/${code}`).then(setC).catch(() => setErr("الطلبية هذي ما لقيناهاش.")); }, [code]);
  if (err) return <div className="boutique"><p className="erreur">{err}</p></div>;
  if (!c) return <div className="boutique"><p>…</p></div>;
  const [ar, fr] = STATUTS[c.statut] || [c.statut, ""];
  const etapes = ["nouvelle", "acceptee", "prete", "remise"];
  const idx = etapes.indexOf(c.statut);
  return (
    <div className="boutique">
      <div className="confirmation">
        <p className="code" dir="ltr">{c.code_suivi}</p>
        <h1>{ar}</h1>
        <p className="fr">{fr}</p>
        {idx >= 0 && (
          <ol className="etapes-suivi" aria-label="مراحل الطلبية">
            {etapes.map((e, i) => <li key={e} className={i <= idx ? "fait" : ""}>{STATUTS[e][0].split("،")[0]}</li>)}
          </ol>
        )}
        <p>{c.quantite} × {c.produit_ar} {VOL(c.volume_ml)} · <b>{nb(c.total_dt)} د</b></p>
        <p>🏪 {c.retrait}</p>
        <p className="petit">{c.cooperative}{c.contact_telephone && <> · <span dir="ltr">{c.contact_telephone}</span></>}</p>
        <Link className="secondaire" to="/boutique">المتجر · Boutique</Link>
      </div>
    </div>
  );
}

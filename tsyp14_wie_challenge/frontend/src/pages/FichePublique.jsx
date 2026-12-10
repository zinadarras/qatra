import React from "react";
import { useParams } from "react-router-dom";
import { api, date } from "../api.js";
import { Goutte } from "../components/ui.jsx";

const QUALITE_AR = { "concentrée": "مركّز", standard: "عادي", "à vérifier": "قيد التثبت", "non mesuré": "غير مقاس" };

/** Ce que voit l'acheteur en scannant la bouteille. Aucune donnée privée de la productrice. */
export default function FichePublique() {
  const { code } = useParams();
  const [f, setF] = React.useState(null);
  const [erreur, setErreur] = React.useState("");
  React.useEffect(() => {
    api.get(`/public/b/${code}`).then(setF).catch(() => setErreur("هذه القارورة غير مسجّلة."));
  }, [code]);

  if (erreur) return <div className="fiche"><p>{erreur}</p></div>;
  if (!f) return <div className="fiche"><p>…</p></div>;

  const jour = date(f.date_distillation).toLocaleDateString("ar-TN", { day: "numeric", month: "long", year: "numeric" });
  const wa = f.contact_whatsapp?.replace(/[^\d]/g, "");
  return (
    <div className={`fiche ${f.produit}`}>
      <div className="coop">{f.cooperative} · {f.ville}</div>
      <h1 className="produit">{f.produit_ar}</h1>
      <div className="fr">{f.produit_fr} · {f.volume_ml} ml</div>

      <section className="goutte">
        <Goutte produit={f.produit} ratio={f.ratio} />
        <div>
          <strong>مقطّر بالقطّار التقليدي</strong>
          <div>{jour}{f.village ? ` · ${f.village}` : ""}</div>
          {f.ratio != null && (
            <div className="petit discret">
              {f.ratio} لتر ماء لكل كيلو نوّار — {QUALITE_AR[f.qualite] ?? f.qualite}
            </div>
          )}
        </div>
      </section>

      <section>
        <dl>
          <dt>رقم القارورة</dt><dd className="nombre" dir="ltr" style={{ textAlign: "right" }}>{f.code}</dd>
          <dt>الوزن عند التقطير</dt><dd>النوّار والماء موزونين بميزان التعاونية</dd>
        </dl>
        <p className="note">نسبة الماء للنوّار مقاسة آلياً وتعطي فكرة على التركيز. ماهيش شهادة رسمية.</p>
      </section>

      <Recommander f={f} wa={wa} />
    </div>
  );
}

function Recommander({ f, wa }) {
  const [ouvert, setOuvert] = React.useState(false);
  const [envoye, setEnvoye] = React.useState(false);
  const [err, setErr] = React.useState("");
  const [form, setForm] = React.useState({ quantite: 1, nom_client: "", telephone_client: "", souk_retrait: "" });
  const maj = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  async function envoyer(e) {
    e.preventDefault();
    try {
      await api.post("/public/precommandes", { ...form, quantite: +form.quantite, code_origine: f.code });
      setEnvoye(true);
    } catch (ex) {
      setErr("ما تبعثتش الطلبية. ثبّت في الرقم وعاود.");
    }
  }

  return (
    <section>
      <h2>اطلب مرة أخرى</h2>
      {envoye ? (
        <p>وصلت الطلبية للحرفية اللي قطّرت القارورة هذي. باش تكلمك باش تستلمها في السوق.</p>
      ) : !ouvert ? (
        <div className="ligne" style={{ marginTop: 10 }}>
          <button className="principal" onClick={() => setOuvert(true)}>نحب نطلب</button>
          {wa && <a href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer">واتساب التعاونية</a>}
          {f.contact_telephone && <a href={`tel:${f.contact_telephone.replace(/\s/g, "")}`}>اتصل</a>}
        </div>
      ) : (
        <form onSubmit={envoyer}>
          <div className="deux">
            <label>العدد<input type="number" min="1" max="50" value={form.quantite} onChange={maj("quantite")} required /></label>
            <label>السوق<input value={form.souk_retrait} onChange={maj("souk_retrait")} placeholder="سوق نابل" /></label>
          </div>
          <label>الاسم<input value={form.nom_client} onChange={maj("nom_client")} required minLength={2} /></label>
          <label>رقم الهاتف<input type="tel" dir="ltr" value={form.telephone_client} onChange={maj("telephone_client")} required minLength={6} /></label>
          {err && <p className="erreur">{err}</p>}
          <button className="principal" type="submit">ابعث الطلبية</button>
          <p className="note">رقمك يوصل للحرفية اللي عملت القارورة برك، باش تكلمك على الطلبية.</p>
        </form>
      )}
    </section>
  );
}

import React from "react";
import { PRODUITS, api, nb, quand } from "../api.js";
import { Bouteilles, Chargement, Compteur, Entete, Fleur, Haut } from "../components/ui.jsx";
import { useAction, useDonnees } from "../hooks.js";

const SOUKS = ["سوق نابل", "سوق دار شعبان", "سوق بني خيار", "سوق قربة"];
const VOL = (v) => (v === 1000 ? "1 ل" : `${v} مل`);

/**
 * La journée au souk de la productrice :
 *   matin — elle compte les bouteilles qu'elle emporte ;
 *   soir  — elle compte celles qui reviennent et indique son prix ;
 *   ventes = emportées − revenues.
 */
export default function Souk() {
  const [souk, recharger, erreur] = useDonnees("/atelier/souk");
  const [moi, rechargerMoi] = useDonnees("/atelier/moi");
  const [prix] = useDonnees("/atelier/prix");
  const [resultat, setResultat] = React.useState(null);
  if (!souk || !moi || !prix) return erreur ? <p className="erreur">{erreur}</p> : <Chargement />;
  const toutRecharger = () => { recharger(); rechargerMoi(); };

  return (
    <div className="atelier">
      <Entete titre="السوق"
              voix={souk.ouverte ? "انتي في السوق. كي تروّحي، قولي كم قارورة رجعت وبقدّاش بعتي." : "اختاري السوق وقولي كم قارورة باش تهزّي."} />
      {resultat && <Resultat r={resultat} />}
      {souk.ouverte
        ? <Soir session={souk.ouverte} prix={prix} onFini={(r) => { setResultat(r); toutRecharger(); }} />
        : <Matin stock={moi.stock} onOuvert={toutRecharger} />}
      <PrixVu prix={prix} />
      {souk.historique.length > 0 && (
        <section className="bloc-atelier">
          <h2>النهارات اللي فاتت</h2>
          <ul className="liste simple">
            {souk.historique.map((s) => (
              <li key={s.id}><span>{s.souk}</span><span className="discret">{quand(s.jour)}</span><b>{nb(s.total_dt)} د</b></li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function Matin({ stock, onOuvert }) {
  const lignes = stock.filter((s) => s.a_vendre > 0);
  const [nomSouk, setNomSouk] = React.useState(SOUKS[0]);
  const [nombres, setNombres] = React.useState(() => Object.fromEntries(lignes.map((l) => [`${l.produit}-${l.volume_ml}`, Math.min(l.a_vendre, 10)])));
  const { agir, occupe, erreur } = useAction();

  if (lignes.length === 0) {
    return <p className="vide">ما عندكش قوارير للبيع. اختاري « نبيعو » في تقطيرة واعملي الإتيكات.</p>;
  }

  async function partir() {
    const ok = await agir(async () => {
      const s = await api.post("/atelier/souk/ouvrir", { souk: nomSouk });
      await api.post(`/atelier/souk/${s.id}/sortie`, {
        lignes: lignes.map((l) => ({ produit: l.produit, volume_ml: l.volume_ml, nombre: nombres[`${l.produit}-${l.volume_ml}`] || 0 })),
      });
      return true;
    });
    if (ok) onOuvert();
  }

  return (
    <section className="bloc-atelier">
      <h2>🌅 لوين ماشية اليوم؟</h2>
      <div className="puces">
        {SOUKS.map((s) => (
          <button key={s} className={nomSouk === s ? "choisi" : ""} aria-pressed={nomSouk === s} onClick={() => setNomSouk(s)}>{s}</button>
        ))}
      </div>
      <h2>كم قارورة باش تهزّي؟</h2>
      {lignes.map((l) => {
        const k = `${l.produit}-${l.volume_ml}`;
        return (
          <div className="ligne-produit" key={k}>
            <Fleur produit={l.produit} taille={40} />
            <span><b>{PRODUITS[l.produit].court}</b><small className="discret"> {VOL(l.volume_ml)}</small></span>
            <Compteur valeur={nombres[k] ?? 0} min={0} max={l.a_vendre} etiquette={PRODUITS[l.produit].court}
                      onChange={(v) => setNombres({ ...nombres, [k]: v })} />
          </div>
        );
      })}
      <button className="principal large" onClick={partir} disabled={occupe}>🧺 هزّيتهم، نمشي للسوق</button>
      {erreur && <p className="erreur">{erreur}</p>}
    </section>
  );
}

function Soir({ session, prix, onFini }) {
  const [retours, setRetours] = React.useState({});
  const [prixVente, setPrixVente] = React.useState(() => Object.fromEntries(session.emportees.map((e) => {
    const p = prix[e.produit];
    return [`${e.produit}-${e.volume_ml}`, Math.round((p.prix_conseille * e.volume_ml) / p.volume_ml * 2) / 2];
  })));
  const { agir, occupe, erreur } = useAction();

  async function finir() {
    const r = await agir(() => api.post(`/atelier/souk/${session.id}/cloture`, {
      lignes: session.emportees.map((e) => {
        const k = `${e.produit}-${e.volume_ml}`;
        return { produit: e.produit, volume_ml: e.volume_ml, retours: retours[k] || 0, prix_dt: prixVente[k] };
      }),
    }));
    if (r) onFini(r);
  }

  return (
    <section className="bloc-atelier">
      <h2>🌇 {session.souk} · روّحتي؟</h2>
      {session.emportees.map((e) => {
        const k = `${e.produit}-${e.volume_ml}`;
        const p = prix[e.produit];
        const plancher = Math.ceil((p.prix_plancher * e.volume_ml) / p.volume_ml * 2) / 2;
        const vendues = e.nombre - (retours[k] || 0);
        return (
          <div className="carte-soir" key={k}>
            <div className="ligne-produit">
              <Fleur produit={e.produit} taille={40} />
              <span><b>{PRODUITS[e.produit].court}</b><small className="discret"> {VOL(e.volume_ml)}</small></span>
              <Bouteilles n={e.nombre} couleur={PRODUITS[e.produit].couleur} />
            </div>
            <label className="question">↩️ كم قارورة رجعت؟</label>
            <Compteur valeur={retours[k] || 0} min={0} max={e.nombre} etiquette="رجعت"
                      onChange={(v) => setRetours({ ...retours, [k]: v })} />
            <label className="question">🏷️ بقدّاش بعتي القارورة؟</label>
            <Compteur valeur={prixVente[k]} min={0.5} max={500} pas={0.5} unite="د" etiquette="السوم"
                      onChange={(v) => setPrixVente({ ...prixVente, [k]: v })} />
            {prixVente[k] < plancher && <p className="alerte petit">⚠️ أقل من {nb(plancher)} د ما تربحيش</p>}
            <p className="discret">بعتي {vendues} · {nb(vendues * prixVente[k])} د</p>
          </div>
        );
      })}
      <button className="principal large" onClick={finir} disabled={occupe}>✅ كمّلت النهار</button>
      {erreur && <p className="erreur">{erreur}</p>}
    </section>
  );
}

function Resultat({ r }) {
  const texte = `بعتي ${r.vendues} قارورة وربحتي ${nb(r.total_dt)} دينار. يعطيك الصحة!`;
  React.useEffect(() => {
    import("../voix.js").then((v) => v.parler(texte));
  }, [texte]);
  return (
    <div className="resultat">
      <span aria-hidden="true">🎉</span>
      <p><b>{nb(r.total_dt)} د</b><br />بعتي {r.vendues} قارورة · رجعو {r.retours}</p>
      <Haut texte={texte} />
    </div>
  );
}

/** Elle signale le prix vu au souk : il sert à conseiller toutes les productrices. */
function PrixVu({ prix }) {
  const [ouvert, setOuvert] = React.useState(false);
  const [produit, setProduit] = React.useState("zhar");
  const [valeur, setValeur] = React.useState(Math.round(prix.zhar.prix_conseille));
  const [merci, setMerci] = React.useState(false);
  const { agir, occupe } = useAction();
  if (!ouvert) return <button className="secondaire large" onClick={() => setOuvert(true)}>👀 شفت السوم في السوق</button>;
  async function envoyer() {
    if (await agir(() => api.post("/atelier/prix-observe", { produit, souk: "السوق", prix_litre_dt: valeur * 2 }))) {
      setMerci(true);
      setOuvert(false);
    }
  }
  return (
    <section className="bloc-atelier">
      <h2>بقدّاش يبيعو نص لتر في السوق؟</h2>
      <div className="puces">
        {Object.keys(PRODUITS).map((k) => (
          <button key={k} className={produit === k ? "choisi" : ""} aria-pressed={produit === k}
                  onClick={() => { setProduit(k); setValeur(Math.round(prix[k].prix_conseille)); }}>
            <Fleur produit={k} taille={24} /> {PRODUITS[k].court}
          </button>
        ))}
      </div>
      <Compteur valeur={valeur} onChange={setValeur} min={1} max={200} pas={0.5} unite="د" etiquette="السوم" />
      <button className="principal large" onClick={envoyer} disabled={occupe}>بعثت السوم</button>
      {merci && <p>يعطيك الصحة</p>}
    </section>
  );
}

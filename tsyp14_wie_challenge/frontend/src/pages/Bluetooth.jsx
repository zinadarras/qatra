import React from "react";
import { Link } from "react-router-dom";
import { BASE } from "../api.js";
import { bluetoothDispo, connecter, dernierSeq, enAttente, envoyerLot, renvoyerAttente } from "../ble.js";
import { Chargement, Entete } from "../components/ui.jsx";
import { useDonnees } from "../hooks.js";

function SansBluetooth() {
  return (
    <p className="alerte">
      التليفون هذا ما يخدمش بالبلوتوث من المتصفح. استعملي Chrome على أندرويد.
    </p>
  );
}

function useAttente(cle) {
  const [n, setN] = React.useState(enAttente().length);
  React.useEffect(() => {
    const essayer = async () => setN(await renvoyerAttente(cle));
    window.addEventListener("online", essayer);
    if (navigator.onLine && enAttente().length) essayer();
    return () => window.removeEventListener("online", essayer);
  }, [cle]);
  return [n, setN];
}

/** Atelier : le téléphone de la productrice relaie son boîtier quand il n'a pas d'Internet. */
export function Relais() {
  const [m, , erreur] = useDonnees("/atelier/moi");
  const [etat, setEtat] = React.useState("pret"); // pret | connexion | synchro | direct | fini
  const [msg, setMsg] = React.useState("");
  const [compte, setCompte] = React.useState(0);
  const [attente, setAttente] = useAttente();
  const lien = React.useRef(null);
  React.useEffect(() => () => lien.current?.deconnecter(), []);

  if (!m) return erreur ? <p className="erreur">{erreur}</p> : <Chargement />;
  if (!m.boitier) return <div className="atelier"><Entete titre="البلوتوث" /><p className="vide">ما عندكش قطّار ذكي.</p></div>;
  const id = m.boitier.id;

  async function appliquer(r) {
    if (r.garde) setAttente(enAttente().length);
    for (const c of r.commandes || []) await lien.current?.ecrire(c).catch(() => {});
  }

  async function commencer() {
    setMsg("");
    setEtat("connexion");
    try {
      const l = await connecter({
        onLigne: async (ligne) => {
          // relais en direct : un nouveau message part tout de suite au serveur
          const d = ligne.d || {};
          const r = await envoyerLot(id, { info: { b: d.b, t: d.t, lu_le: new Date().toISOString() }, lignes: [ligne] }, "ble");
          setCompte((c) => c + 1);
          await appliquer(r);
        },
        onDeconnexion: () => { setEtat("fini"); lien.current = null; },
      });
      lien.current = l;
      if (l.info.id !== id) {
        l.deconnecter();
        setEtat("pret");
        setMsg("هذا موش الصندوق متاعك.");
        return;
      }
      setEtat("synchro");
      const lignes = await l.synchroniser(await dernierSeq(id, "ble"));
      if (lignes.length) {
        const r = await envoyerLot(id, { info: l.info, lignes }, "ble");
        setCompte((c) => c + lignes.length);
        await appliquer(r);
        if (r.refuse) setMsg("السيرفر رفض. أعطي الكرطة متاعك من جديد.");
      }
      setEtat("direct");
    } catch (e) {
      lien.current?.deconnecter();
      setEtat("pret");
      if (e?.name !== "NotFoundError") setMsg(e?.message || "ما نجّمناش نوصلو للصندوق.");
    }
  }

  return (
    <div className="atelier">
      <Entete titre="البلوتوث" cle="bluetooth"
        voix="إذا ما فماش إنترنت، قرّبي التليفون من الصندوق واضغطي على الزر. التليفون يبعث التقطيرات للسيرفر." />
      <p className="centre grand-texte">قرّبي التليفون من الصندوق</p>
      {!bluetoothDispo() ? <SansBluetooth /> : (
        <button className="principal large enorme" onClick={commencer}
          disabled={etat === "connexion" || etat === "synchro" || etat === "direct"}>
          📶 وصّلي الصندوق
        </button>
      )}
      {etat === "connexion" && <p className="centre">… نلوّجو على الصندوق</p>}
      {etat === "synchro" && <p className="centre">… نقراو الذاكرة متاع الصندوق</p>}
      {etat === "direct" && (
        <>
          <p className="resultat-simple" data-testid="relais-ok">✅ موصول · {compte} رسالة تبعثت</p>
          <p className="centre discret">خلّي التليفون قريب : كل قياس جديد يتبعث وحدو.</p>
          <button className="secondaire large" onClick={() => lien.current?.deconnecter()}>قطع البلوتوث</button>
        </>
      )}
      {etat === "fini" && <p className="centre">البلوتوث مقطوع · {compte} رسالة تبعثت</p>}
      {attente > 0 && <p className="alerte">{attente} مجموعة رسائل تستنّى الإنترنت، تتبعث وحدها كي يرجع.</p>}
      {msg && <p className="erreur">{msg}</p>}
    </div>
  );
}

/** Point de collecte de la coopérative : ramasse les journaux de plusieurs boîtiers. */
export function Collecte() {
  const [cle, setCle] = React.useState(() => { try { return localStorage.getItem("qatra.cle_collecte") || ""; } catch { return ""; } });
  const [saisie, setSaisie] = React.useState("");
  const [ramasses, setRamasses] = React.useState([]);
  const [occupe, setOccupe] = React.useState(false);
  const [msg, setMsg] = React.useState("");
  const [attente, setAttente] = useAttente(cle);

  async function valider(e) {
    e.preventDefault();
    try {
      const r = await fetch(`${BASE}/collecte/verifier`, { headers: { "X-Cle-Collecte": saisie } });
      if (!r.ok) { setMsg("المفتاح غالط."); return; }
    } catch { /* hors ligne : on garde la clé, le serveur la vérifiera à l'envoi */ }
    try { localStorage.setItem("qatra.cle_collecte", saisie); } catch { /* */ }
    setCle(saisie);
    setMsg("");
  }

  async function ramasser() {
    setOccupe(true);
    setMsg("");
    let l;
    try {
      l = await connecter();
      const id = l.info.id;
      const lignes = await l.synchroniser(await dernierSeq(id, "collecte", cle));
      const r = lignes.length ? await envoyerLot(id, { info: l.info, lignes }, "collecte", cle) : { envoye: true, traites: 0 };
      for (const c of r.commandes || []) await l.ecrire(c).catch(() => {});
      setRamasses((x) => [{ id, n: lignes.length, envoye: r.envoye, refuse: r.refuse }, ...x]);
      setAttente(enAttente().length);
    } catch (e) {
      if (e?.name !== "NotFoundError") setMsg(e?.message || "ما نجّمناش نوصلو للصندوق.");
    } finally {
      l?.deconnecter();
      setOccupe(false);
    }
  }

  if (!cle) {
    return (
      <div className="atelier">
        <Entete titre="نقطة التجميع" retour="/boutique" />
        <form onSubmit={valider} className="centre">
          <p>مفتاح نقطة التجميع (تعطيه التعاضدية)</p>
          <input value={saisie} onChange={(e) => setSaisie(e.target.value)} type="password" aria-label="المفتاح" />
          <button className="principal large" type="submit" disabled={!saisie}>دخول</button>
        </form>
        {msg && <p className="erreur">{msg}</p>}
      </div>
    );
  }
  return (
    <div className="atelier">
      <Entete titre="نقطة التجميع" retour="/boutique" />
      <p className="centre">قرّب التليفون من كل صندوق، واحد بواحد.</p>
      {!bluetoothDispo() ? <SansBluetooth /> : (
        <button className="principal large enorme" onClick={ramasser} disabled={occupe}>📶 زيد صندوق</button>
      )}
      {occupe && <p className="centre">… نقراو الصندوق</p>}
      <ul className="liste" data-testid="ramasses">
        {ramasses.map((r, i) => (
          <li key={i}>
            {r.id} · {r.n} رسالة · {r.refuse ? "❌ مرفوض" : r.envoye ? "✅ تبعثت" : "⏳ تستنّى الإنترنت"}
          </li>
        ))}
      </ul>
      {attente > 0 && (
        <button className="secondaire large" onClick={async () => setAttente(await renvoyerAttente(cle))}>
          ابعث {attente} مجموعة تستنّى
        </button>
      )}
      {msg && <p className="erreur">{msg}</p>}
      <p className="centre discret"><Link to="#" onClick={() => { try { localStorage.removeItem("qatra.cle_collecte"); } catch { /* */ } setCle(""); }}>بدّل المفتاح</Link></p>
    </div>
  );
}

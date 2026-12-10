import React from "react";
import { Link, useNavigate } from "react-router-dom";
import { PRODUITS, api, nb, setSession } from "../api.js";
import { Chargement, Fleur, Haut } from "../components/ui.jsx";
import { useDonnees } from "../hooks.js";

function salutation() {
  const h = new Date().getHours();
  return h < 12 ? "صباح الخير" : h < 18 ? "نهارك زين" : "مساء الخير";
}

/** L'atelier : tout ce que la productrice peut faire, en grandes tuiles. */
export default function Accueil() {
  const [m, , erreur] = useDonnees("/atelier/moi", { intervalle: 15000 });
  if (!m) return erreur ? <p className="erreur">{erreur}</p> : <Chargement />;

  const prenom = m.nom.replace(/\s*\(.*\)\s*/, "");
  const aVendre = m.stock.reduce((s, x) => s + x.a_vendre, 0);
  const auSouk = m.stock.reduce((s, x) => s + x.au_souk, 0);

  const resume = [
    `${salutation()} ${prenom}.`,
    m.en_cours ? `تقطيرة ${PRODUITS[m.en_cours.produit].court} خدّامة.` : "",
    m.a_decider ? `عندك ${m.a_decider} تقطيرة تستنّى قرارك.` : "",
    `عندك ${aVendre} قارورة للبيع.`,
    m.precommandes_nouvelles ? `جاتك ${m.precommandes_nouvelles} طلبية جديدة.` : "",
    m.commandes_nouvelles ? `عندك ${m.commandes_nouvelles} طلبية جديدة في المتجر.` : "",
    `هالشهر ربحتي ${nb(m.gains.mois_dt)} دينار.`,
    m.verger?.a_arroser ? "التربة في الجنان شايحة: اسقي الشجر." : "",
  ].filter(Boolean).join(" ");

  return (
    <div className="atelier">
      <header className="accueil-tete">
        <div>
          <p className="discret">{salutation()}</p>
          <h1 className="prenom">{prenom}</h1>
        </div>
        <Haut grand texte={resume} />
      </header>

      <Boitier m={m} />

      {m.conseil && (
        <div className={`conseil ${m.conseil.conseil}`}>
          <span className="icone" aria-hidden="true">{m.conseil.conseil === "stocker" ? "🏺" : "🛒"}</span>
          <p>{m.conseil.message_ar}</p>
          <Haut texte={m.conseil.message_ar} />
        </div>
      )}

      <nav className="tuiles" aria-label="ورشتي">
        <Tuile to="/atelier/distillations" icone="⚗️" titre="تقطيراتي" badge={m.a_decider}
               detail={m.a_decider ? "تستنّى قرارك" : null} />
        <Tuile to="/atelier/stock" icone="🧴" titre="قواريري" detail={`${aVendre} للبيع`} />
        <Tuile to="/atelier/souk" icone="🏪" titre="السوق"
               detail={m.souk_ouvert ? `في ${m.souk_ouvert.souk} · ${auSouk} قارورة` : null}
               actif={!!m.souk_ouvert} />
        <Tuile to="/atelier/gains" icone="💰" titre="فلوسي" detail={`${nb(m.gains.mois_dt)} د هالشهر`} />
        <Tuile to="/atelier/commandes" icone="📦" titre="طلبيات" badge={m.precommandes_nouvelles} />
        <Tuile to="/atelier/boitier" icone="⚖️" titre="الميزان" detail="وزن البيدون" />
        {m.boitier && (
          <Tuile to="/atelier/bluetooth" icone="📶" titre="البلوتوث"
            detail={m.boitier.en_ligne ? "الصندوق موصول" : "بلاش إنترنت"} actif={!m.boitier.en_ligne} />
        )}
        <Tuile to="/atelier/ou-vendre" icone="🧭" titre="وين نبيع" detail="الأسواق والسوم" />
        <Tuile to="/atelier/boutique" icone="🛍️" titre="متجري" badge={m.commandes_nouvelles}
               detail={m.commandes_nouvelles ? "طلبيات جديدة" : "البيع على الإنترنت"} />
        {m.verger && (
          <Tuile to="/atelier/sol" icone="🌳" titre="أرضي" actif={m.verger.a_arroser}
                 detail={m.verger.a_arroser ? "💧 لازم تسقي" : "التربة والسقي"} />
        )}
      </nav>

      <Sortir />
    </div>
  );
}

/** خروج : ferme l'atelier sur ce téléphone (il faudra rescanner la carte ou taper le code). */
function Sortir() {
  const navigate = useNavigate();
  const [confirmer, setConfirmer] = React.useState(false);
  async function sortir() {
    try { await api.post("/atelier/sortir"); } catch { /* hors ligne : on sort quand même de ce téléphone */ }
    setSession("");
    navigate("/entrer", { replace: true });
  }
  if (!confirmer) {
    return (
      <button type="button" className="secondaire sortir" onClick={() => setConfirmer(true)}>
        <span aria-hidden="true">🚪</span> خروج
      </button>
    );
  }
  return (
    <div className="confirmer-sortie" role="group" aria-label="خروج">
      <p>تحبّي تخرجي؟ باش ترجعي لازم تمسحي الكارطة ولا تكتبي الرمز.</p>
      <Haut texte="تحبّي تخرجي؟ باش ترجعي لازم تمسحي الكارطة ولا تكتبي الرمز." />
      <div className="boutons">
        <button type="button" className="principal" onClick={sortir}>إيه، نخرج</button>
        <button type="button" className="secondaire" onClick={() => setConfirmer(false)}>لا، نقعد</button>
      </div>
    </div>
  );
}

function Boitier({ m }) {
  if (!m.boitier) return null;
  if (m.en_cours) {
    return (
      <Link to={`/atelier/distillations/${m.en_cours.id}`} className="bandeau en-cours">
        <Fleur produit={m.en_cours.produit} taille={40} />
        <span>تقطيرة {PRODUITS[m.en_cours.produit].court} خدّامة</span>
        <span className="goutte-anim" aria-hidden="true" />
      </Link>
    );
  }
  return (
    <div className={`bandeau ${m.boitier.en_ligne ? "" : "hors-ligne"}`}>
      <span className={`point ${m.boitier.en_ligne ? "ok" : ""}`} aria-hidden="true" />
      <span>{m.boitier.en_ligne ? "القطّار الذكي مشعول" : "القطّار الذكي مطفي"}</span>
    </div>
  );
}

function Tuile({ to, icone, titre, detail, badge, actif }) {
  return (
    <Link to={to} className={`tuile ${actif ? "actif" : ""}`}>
      <span className="icone" aria-hidden="true">{icone}</span>
      <span className="titre">{titre}</span>
      {detail && <span className="detail">{detail}</span>}
      {badge > 0 && <span className="badge" aria-label={`${badge} جديد`}>{badge}</span>}
    </Link>
  );
}

import React from "react";
import { Link, useParams } from "react-router-dom";
import { PRODUITS, api, nb, quand } from "../api.js";
import { Chargement, Compteur, CourbeTemperature, Entete, Fleur, Goutte } from "../components/ui.jsx";
import { useAction, useDonnees } from "../hooks.js";

const QUALITE = { "concentrée": "ماء مركّز", standard: "ماء عادي", "à vérifier": "لازم نثبتو", "non mesuré": "ما توزنش" };

export function MesDistillations() {
  const [liste, , erreur] = useDonnees("/atelier/distillations", { intervalle: 10000 });
  return (
    <div className="atelier">
      <Entete titre="تقطيراتي" voix="هاذم التقطيرات متاعك. اللي فيها الساعة تستنّى قرارك." />
      {erreur && <p className="erreur">{erreur}</p>}
      {!liste ? <Chargement /> : liste.length === 0 ? (
        <p className="vide">ما زال ما عملتيش حتى تقطيرة. حطّي النوّار على الميزان واضغطي على الزر.</p>
      ) : (
        <ul className="liste">
          {liste.map((d) => (
            <li key={d.id}>
              <Link to={`/atelier/distillations/${d.id}`} className={`carte-ligne ${d.accord === "en_attente" && d.statut === "terminee" ? "attend" : ""}`}>
                <Fleur produit={d.produit} />
                <span className="corps">
                  <b>{PRODUITS[d.produit].court}</b>
                  <span className="discret">{d.statut === "en_cours" ? "خدّامة توّا" : quand(d.debut)}</span>
                </span>
                <span className="chiffre">{d.poids_eau_kg != null ? <>{nb(d.poids_eau_kg)}<small> ل</small></> : "…"}</span>
                <Etat d={d} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Etat({ d }) {
  if (d.statut === "en_cours") return <span className="etat-icone" title="خدّامة">💧</span>;
  if (d.anomalie) return <span className="etat-icone" title="لازم نثبتو">⚠️</span>;
  if (d.accord === "en_attente") return <span className="etat-icone" title="تستنّى قرارك">⏳</span>;
  return <span className="etat-icone" title={d.accord === "accepte" ? "للبيع" : "مخبّية"}>{d.accord === "accepte" ? "🛒" : "🏺"}</span>;
}

export function Distillation() {
  const { id } = useParams();
  const [d, recharger, erreur] = useDonnees(`/atelier/distillations/${id}`, { intervalle: 10000 });
  const { agir, occupe, erreur: errAction } = useAction();
  if (!d) return erreur ? <p className="erreur">{erreur}</p> : <Chargement />;

  const p = PRODUITS[d.produit];
  const terminee = d.statut === "terminee";
  const voix = [
    `تقطيرة ${p.court}، ${quand(d.debut)}.`,
    d.poids_fleurs_kg != null ? `حطّيتي ${nb(d.poids_fleurs_kg)} كيلو نوّار.` : "",
    terminee ? `طلعلك ${nb(d.poids_eau_kg)} لتر ماء. ${QUALITE[d.qualite] || ""}.` : "التقطيرة مازالت خدّامة.",
    d.alertes_refroidissement ? `الماء سخن ${d.alertes_refroidissement} مرات.` : "",
    d.anomalie ? "الماء برشا بالنسبة للنوّار، لازم نثبتو قبل البيع." : "",
    terminee && d.accord === "en_attente" ? "تحبّي تبيعيها والا تخلّيها؟" : "",
  ].filter(Boolean).join(" ");

  async function decider(decision) {
    if (await agir(() => api.post(`/atelier/distillations/${id}/decision`, { decision }))) recharger();
  }

  return (
    <div className="atelier">
      <Entete titre={p.ar} voix={voix} retour="/atelier/distillations" />

      <div className="bilan">
        <div className="pesee">
          <Fleur produit={d.produit} taille={52} />
          <b>{nb(d.poids_fleurs_kg)}</b><small>كيلو نوّار</small>
        </div>
        <span className="fleche" aria-hidden="true">←</span>
        <div className="pesee">
          {terminee ? <Goutte produit={d.produit} ratio={d.ratio} taille={40} /> : <span className="goutte-anim" />}
          <b>{terminee ? nb(d.poids_eau_kg) : "…"}</b><small>لتر ماء</small>
        </div>
      </div>
      {terminee && <p className="centre discret">{QUALITE[d.qualite]} · {nb(d.ratio, 2)} لتر لكل كيلو</p>}

      {d.anomalie && (
        <div className="alerte">
          <span aria-hidden="true">⚠️</span>
          <p>الماء برشا بالنسبة للنوّار. ثبتي في الوزن قبل ما تبيعي.</p>
        </div>
      )}

      {d.mesures.length > 1 && (
        <section className="bloc-atelier">
          <h2>🌡️ ماء التبريد {d.alertes_refroidissement > 0 && <span className="discret">· سخن {d.alertes_refroidissement} مرات</span>}</h2>
          <CourbeTemperature mesures={d.mesures} />
        </section>
      )}

      {terminee && (
        <section className="bloc-atelier">
          <h2>شنوّة تحبّي تعملي بالماء هذا؟</h2>
          <div className="choix">
            <button className={`choix-btn ${d.accord === "accepte" ? "choisi" : ""}`} disabled={occupe}
                    onClick={() => decider("vendre")} aria-pressed={d.accord === "accepte"}>
              <span aria-hidden="true">🛒</span>نبيعو
            </button>
            <button className={`choix-btn ${d.accord === "refuse" ? "choisi" : ""}`} disabled={occupe}
                    onClick={() => decider("garder")} aria-pressed={d.accord === "refuse"}>
              <span aria-hidden="true">🏺</span>نخلّيه
            </button>
          </div>
        </section>
      )}

      {terminee && d.poids_eau_kg != null && <Etiquettes d={d} onFait={recharger} />}
      {errAction && <p className="erreur">{errAction}</p>}
    </div>
  );
}

function Etiquettes({ d, onFait }) {
  const [volume, setVolume] = React.useState(500);
  const restant = Math.max(0, Math.floor((d.poids_eau_kg * 1000 * 1.02 - d.volume_etiquete_ml) / volume));
  const [nombre, setNombre] = React.useState(Math.min(restant, 6));
  const { agir, occupe, erreur } = useAction();
  React.useEffect(() => setNombre((n) => Math.min(n || restant, restant)), [restant]);

  async function creer() {
    if (await agir(() => api.post(`/atelier/distillations/${d.id}/bouteilles`, { nombre, volume_ml: volume }))) onFait();
  }

  return (
    <section className="bloc-atelier">
      <h2>🏷️ الإتيكات {d.nb_bouteilles > 0 && <span className="discret">· {d.nb_bouteilles} قارورة</span>}</h2>
      {restant > 0 ? <>
        <div className="volumes" role="radiogroup" aria-label="حجم القارورة">
          {[250, 500, 1000].map((v) => (
            <button key={v} role="radio" aria-checked={volume === v} className={volume === v ? "choisi" : ""}
                    onClick={() => setVolume(v)}>
              <svg viewBox="0 0 12 24" style={{ height: 14 + v / 50 }} aria-hidden="true"><path d="M4 1h4v4l2 3v14H2V8l2-3z" fill="currentColor" /></svg>
              {v === 1000 ? "1 ل" : `${v} مل`}
            </button>
          ))}
        </div>
        <Compteur valeur={nombre} onChange={setNombre} min={1} max={restant} etiquette="عدد القوارير" unite="قارورة" />
        <button className="principal large" onClick={creer} disabled={occupe || nombre < 1}>اعملي {nombre} إتيكات</button>
      </> : <p className="discret">الماء الكل عندو إتيكات.</p>}
      {d.nb_bouteilles > 0 && (
        <Link className="secondaire large" to={`/atelier/distillations/${d.id}/etiquettes`}>🖨️ اطبعي الإتيكات</Link>
      )}
      {erreur && <p className="erreur">{erreur}</p>}
    </section>
  );
}

import React from "react";
import { date, nb, quand } from "../api.js";
import { Chargement, Entete, Haut } from "../components/ui.jsx";
import { useDonnees } from "../hooks.js";

const FEUX = {
  vert: { signe: "✓", ar: "مزيان" },
  orange: { signe: "!", ar: "ردّي بالك" },
  rouge: { signe: "✕", ar: "لازم تتصرّفي" },
};
const ETATS = { sec: "شايحة", ok: "مزيانة", humide: "فيها برشا ماء", inconnu: "ما نعرفوش", attendre_pluie: "شايحة · المطر جاي" };

/** أرضي : l'humidité du verger (capteur) et la qualité du sol (analyse de laboratoire). */
export default function Sol() {
  const [v, , erreur] = useDonnees("/atelier/sol", { intervalle: 60000 });
  if (!v) return erreur ? <p className="erreur">{erreur}</p> : <Chargement />;
  if (!v.verger) {
    return (
      <div className="atelier">
        <Entete titre="أرضي" voix="ما عندكش جنان مسجّل. كلّمي التعاونية إذا تحبّي تتبّعي الشجر." />
        <p className="discret">ما عندكش جنان مسجّل. كلّمي التعاونية إذا تحبّي تتبّعي الشجر.</p>
      </div>
    );
  }
  return (
    <div className="atelier">
      <Entete titre="أرضي" voix={v.voix} />
      {v.capteurs.map((c) => <Humidite key={c.id} c={c} />)}
      {v.meteo && <Meteo m={v.meteo} conseil={v.conseil_meteo} />}
      {v.estimation && <Estimation e={v.estimation} />}
      {v.analyses.length === 0 ? (
        <section className="bloc-atelier">
          <h2>🧪 تحليل التربة</h2>
          <p>ما عملناش تحليل للتربة متاعك. التعاونية تنجم تهزّ عيّنة للمخبر مرّة في العام.</p>
        </section>
      ) : v.analyses.map((a) => <Analyse key={a.id} a={a} />)}
    </div>
  );
}

function Humidite({ c }) {
  const h = c.humidite;
  return (
    <section className={`bloc-atelier humidite ${c.etat}`}>
      <div className="ligne-titre">
        <h2>💧 الماء في التربة · {c.culture_ar}</h2>
        <Haut texte={`${h != null ? `الرطوبة ${nb(h, 0)} في المية. ` : ""}${c.conseil_ar}`} />
      </div>
      <div className="jauge-sol">
        <output className="grand-chiffre">{h != null ? `${nb(h, 0)}٪` : "—"}</output>
        <div>
          <b className="etat-sol">{ETATS[c.etat]}</b>
          <p>{c.conseil_ar}</p>
        </div>
      </div>
      <Barre h={h} seuils={c.seuils} />
      <CourbeHumidite serie={c.serie} seuil={c.seuils.sec} />
      <p className="discret petit">
        {c.en_ligne ? "🟢 الحسّاس خدّام" : "⚪ الحسّاس ما بعثش من مدّة"}
        {c.derniere_mesure && ` · آخر قياس ${quand(c.derniere_mesure)}`}
        {c.temp_air != null && ` · السخانة ${nb(c.temp_air, 0)}°`}
      </p>
    </section>
  );
}

/** Météo des 7 derniers jours et des 2 prochains (Open-Meteo) : besoin en eau des arbres et pluie. */
function Meteo({ m, conseil }) {
  return (
    <section className="bloc-atelier" data-testid="meteo">
      <div className="ligne-titre">
        <h2>🌦️ الطقس</h2>
        <Haut texte={conseil ? conseil.conseil_ar
          : `الجمعة اللي فاتت صبّ ${nb(m.pluie_7j, 0)} ملم، والشجر حتاج ${nb(m.besoin_7j, 0)} ملم.`} />
      </div>
      {conseil && <p className="resultat-simple">{conseil.conseil_ar}</p>}
      <div className="chiffres-meteo">
        <div><span>☀️</span><b>{nb(m.besoin_7j, 0)}</b><small>ملم حتاجهم الشجر (7 أيام)</small></div>
        <div><span>🌧️</span><b>{nb(m.pluie_7j, 0)}</b><small>ملم صبّو (7 أيام)</small></div>
        <div className={m.pluie_annoncee ? "actif" : ""}><span>☔</span><b>{nb(m.pluie_48h, 0)}</b><small>ملم جايين (يومين)</small></div>
      </div>
      <p className="discret petit">Open-Meteo · {m.pluie_annoncee ? "المطر جاي : استنّي قبل ما تسقي" : `السقي : تقريب ${m.litres_par_plant} لتر لكل شجرة`}</p>
    </section>
  );
}

/** Estimation régionale (SoilGrids, carte mondiale à 250 m) tant qu'il n'y a pas d'analyse de laboratoire. */
function Estimation({ e }) {
  return (
    <section className="bloc-atelier estimation" data-testid="estimation-sol">
      <div className="ligne-titre">
        <h2>🌍 تقدير التربة في {e.village}</h2>
        <span className={`feu ${e.niveau}`} title={FEUX[e.niveau].ar}>{FEUX[e.niveau].signe}</span>
      </div>
      <p className="avertissement">هذا تقدير من خرايط التربة، موش تحليل لجنانك. باش تعرفي الصحيح، اعملي تحليل.</p>
      <ul className="criteres">
        {e.criteres.map((c) => (
          <li key={c.cle} className={c.niveau}>
            <span className={`feu ${c.niveau}`} aria-label={FEUX[c.niveau].ar}>{FEUX[c.niveau].signe}</span>
            <div>
              <b>{c.nom_ar}</b> <bdi className="valeur" dir="ltr">≈ {c.valeur}{c.unite && ` ${c.unite}`}</bdi>
              {c.cle === "ph" && e.ph_bas != null && <span className="discret petit" dir="ltr"> ({nb(e.ph_bas, 1)}–{nb(e.ph_haut, 1)})</span>}
              {c.niveau !== "vert" && <p>{c.conseil_ar}</p>}
            </div>
            {c.niveau !== "vert" ? <Haut texte={`${c.nom_ar}. ${c.conseil_ar}`} /> : <span />}
          </li>
        ))}
        {e.risques?.map((c) => (
          <li key={c.cle} className={c.niveau}>
            <span className={`feu ${c.niveau}`} aria-label={FEUX[c.niveau].ar}>{FEUX[c.niveau].signe}</span>
            <div>
              <b>{c.nom_ar}</b> <bdi className="valeur" dir="ltr">≈ {c.valeur}{c.unite && ` ${c.unite}`}</bdi>
              {c.niveau !== "vert" && <p>{c.conseil_ar}</p>}
            </div>
            {c.niveau !== "vert" ? <Haut texte={`${c.nom_ar}. ${c.conseil_ar}`} /> : <span />}
          </li>
        ))}
        {e.texture_ar && (
          <li className="vert">
            <span aria-hidden="true">🪨</span>
            <div>
              <b>نوع التربة</b> <bdi className="valeur">{e.texture_ar}</bdi>
              <span className="discret petit"> · طين {nb(e.argile_pct, 0)}٪ · رمل {nb(e.sable_pct, 0)}٪</span>
              <p>{e.texture_conseil_ar}</p>
            </div>
            <Haut texte={e.texture_conseil_ar} />
          </li>
        )}
      </ul>
      {e.sol_ar && (
        <p className="petit">🗺️ نوع الأرض في المنطقة : <b>{e.sol_ar}</b> <span className="discret" lang="fr">({e.sol_fr})</span>
          {e.reserve_eau_mm != null && <> · التربة تشدّ تقريب <b>{nb(e.reserve_eau_mm, 0)} ملم</b> ماء</>}</p>
      )}
      {e.mesures_pct != null && (
        <p className="discret petit">
          {e.mesures_pct === 0 ? "⚠️ تقدير ضعيف: الخريطة في منطقتك ما فيهاش قياسات حقيقية." : `مبني على قياسات حقيقية بنسبة ${e.mesures_pct}٪.`}
        </p>
      )}
      <p className="discret petit">{e.source} · الفسفور والبوتاس ما يتعرفوش كان بالتحليل.</p>
    </section>
  );
}

/** Barre de 0 à 60 % : sec (rouge), bon (vert), trop humide (bleu-vert). */
function Barre({ h, seuils }) {
  const max = 60;
  const pc = (v) => `${(Math.min(v, max) / max) * 100}%`;
  return (
    <div className="barre-sol" role="img" aria-label="الرطوبة">
      <span className="zone sec" style={{ width: pc(seuils.sec) }} />
      <span className="zone bon" style={{ width: `calc(${pc(seuils.trop)} - ${pc(seuils.sec)})` }} />
      <span className="zone trop" style={{ flex: 1 }} />
      {h != null && <i className="curseur" style={{ insetInlineStart: pc(h) }} />}
    </div>
  );
}

function CourbeHumidite({ serie, seuil }) {
  const pts = serie.filter((p) => p.h != null);
  if (pts.length < 2) return null;
  const L = 340, H = 110, g = 8, b = 18;
  const t0 = date(pts[0].ts).getTime(), t1 = date(pts[pts.length - 1].ts).getTime();
  const max = Math.max(45, ...pts.map((p) => p.h));
  // RTL : le temps avance de droite à gauche
  const x = (ts) => L - g - ((date(ts).getTime() - t0) / Math.max(t1 - t0, 1)) * (L - 2 * g);
  const y = (v) => 6 + (1 - v / max) * (H - b - 6);
  const chemin = pts.map((p, i) => `${i ? "L" : "M"}${x(p.ts).toFixed(1)},${y(p.h).toFixed(1)}`).join("");
  const jours = Math.round((t1 - t0) / 86400000);
  const fin = pts[pts.length - 1];
  return (
    <div className="courbe">
      <svg viewBox={`0 0 ${L} ${H}`} role="img" aria-label="الرطوبة في الأيام اللي فاتت">
        <rect x={g} y={y(seuil)} width={L - 2 * g} height={H - b - y(seuil)} fill="var(--alerte-fond)" />
        <line x1={g} x2={L - g} y1={y(seuil)} y2={y(seuil)} stroke="var(--alerte)" strokeWidth="1.5" strokeDasharray="5 4" />
        <path d={chemin} fill="none" stroke="var(--glacure)" strokeWidth="2" strokeLinejoin="round" />
        <circle cx={x(fin.ts)} cy={y(fin.h)} r="4" fill="var(--glacure)" stroke="var(--surface)" strokeWidth="2" />
        <text x={L - g} y={H - 3} fontSize="11" textAnchor="end" fill="var(--encre-3)">قبل {jours} أيام</text>
        <text x={g} y={H - 3} fontSize="11" fill="var(--encre-3)">توّا</text>
      </svg>
    </div>
  );
}

function Analyse({ a }) {
  const mauvais = a.criteres.filter((c) => c.niveau !== "vert");
  return (
    <section className="bloc-atelier">
      <div className="ligne-titre">
        <h2>🧪 تربة {a.culture_ar}</h2>
        <span className={`feu ${a.niveau}`} title={FEUX[a.niveau].ar}>{FEUX[a.niveau].signe}</span>
      </div>
      <p className="discret petit">
        تحليل المخبر · {date(a.date).toLocaleDateString("ar-TN", { day: "numeric", month: "long", year: "numeric" })}
        {a.labo && <> · <bdi lang="fr">{a.labo}</bdi></>}
      </p>
      {a.a_refaire && <p className="avertissement">التحليل قديم: لازم تحليل جديد للتربة.</p>}
      {mauvais.length === 0 && <p>التربة مزيانة، كمّلي كيما إنتي.</p>}
      <ul className="criteres">
        {a.criteres.map((c) => (
          <li key={c.cle} className={c.niveau}>
            <span className={`feu ${c.niveau}`} aria-label={FEUX[c.niveau].ar}>{FEUX[c.niveau].signe}</span>
            <div>
              <b>{c.nom_ar}</b> <bdi className="valeur" dir="ltr">{c.valeur}{c.unite && ` ${c.unite}`}</bdi>
              <span className="discret petit" lang="fr"> · {c.nom_fr}</span>
              {c.niveau !== "vert" && <p>{c.conseil_ar}</p>}
            </div>
            {c.niveau !== "vert" ? <Haut texte={`${c.nom_ar}. ${c.conseil_ar}`} /> : <span />}
          </li>
        ))}
      </ul>
      <p className="discret petit">نصايح على قدّ الحال: قبل ما تشري سماد، اسألي الإرشاد الفلاحي.</p>
    </section>
  );
}

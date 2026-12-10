import React from "react";
import { PRODUITS, date, nb } from "../api.js";
import { Chargement, Entete, Fleur, Haut } from "../components/ui.jsx";
import { useDonnees } from "../hooks.js";

const TYPES = { souk: "🏪", festival: "🎉", salon: "🏛️", pic: "📈" };
const ICONES_CANAL = { souk: "🏪", intermediaire: "🤝", patissier: "🍰", herboristerie: "🌿", hotel: "🏨", diaspora: "✈️", neroli: "🌼" };

/** وين نبيع : les souks qui paient le mieux, les autres débouchés, et le calendrier. */
export default function OuVendre() {
  const [d, , erreur] = useDonnees("/atelier/ou-vendre");
  const [produit, setProduit] = React.useState("zhar");
  if (!d) return erreur ? <p className="erreur">{erreur}</p> : <Chargement />;

  const souks = d.souks[produit] || [];
  const meilleur = souks[0];
  const voix = meilleur
    ? `${PRODUITS[produit].court}: أحسن سوم في ${meilleur.souk}، ${nb(meilleur.prix_litre_dt / 2)} دينار نص اللتر.`
    : "ما عندناش سوم من الأسواق للمنتوج هذا. كي تشوفي السوم في السوق ابعثيه.";

  return (
    <div className="atelier">
      <Entete titre="وين نبيع" voix={voix} />

      <div className="puces" role="radiogroup" aria-label="المنتوج">
        {Object.keys(PRODUITS).map((k) => (
          <button key={k} role="radio" aria-checked={produit === k} className={produit === k ? "choisi" : ""}
                  onClick={() => setProduit(k)}>
            <Fleur produit={k} taille={24} /> {PRODUITS[k].court}
          </button>
        ))}
      </div>

      <section className="bloc-atelier">
        <h2>🏪 السوم في الأسواق</h2>
        {souks.length === 0 ? (
          <p className="discret">ما فماش سوم مسجّل في آخر شهرين. من « السوق » ← « شفت السوم في السوق ».</p>
        ) : <>
          <p className="discret petit">سوم نص لتر، حسب اللي شافوه النساء في آخر شهرين.</p>
          <ul className="barres-souk">
            {souks.map((s, i) => (
              <li key={s.souk}>
                <span className="nom">{s.souk}{i === 0 && souks.length > 1 && <b className="pastille">الأحسن</b>}</span>
                <span className="barre" aria-hidden="true">
                  <i style={{ width: `${(s.prix_litre_dt / souks[0].prix_litre_dt) * 100}%`, background: PRODUITS[produit].couleur }} />
                </span>
                <span className="valeur">{nb(s.prix_litre_dt / 2)} د</span>
                <span className="discret petit qui">{s.releves} مرات · {quandCourt(s.dernier)}</span>
              </li>
            ))}
          </ul>
        </>}
      </section>

      {d.prix_publics?.[produit] && <PrixPublics p={d.prix_publics[produit]} />}
      {d.tendances?.[produit] && <Tendances t={d.tendances[produit]} />}

      <section className="bloc-atelier">
        <h2>🧭 وين تنجم تبيع زادة</h2>
        <ul className="canaux">
          {d.canaux.map((c) => {
            const p = c.prix_enquete[produit];
            return (
              <li key={c.id}>
                <span className="icone" aria-hidden="true">{ICONES_CANAL[c.id] || "•"}</span>
                <div>
                  <b>{c.ar}</b> <span className="discret petit" lang="fr">{c.fr}</span>
                  <p>{c.conseil_ar}</p>
                  {p && <p className="prix-enquete">نص اللتر حوالي <b>{nb(p.prix_litre_dt / 2)} د</b>
                    <span className="discret petit"> · حسب {p.ventes} بيعات في البحث الميداني</span></p>}
                </div>
                <Haut texte={`${c.ar}. ${c.conseil_ar}`} />
              </li>
            );
          })}
        </ul>
      </section>

      <section className="bloc-atelier">
        <h2>📅 الرزنامة</h2>
        {d.calendrier.length === 0 ? <p className="discret">ما فماش مواعيد مسجّلة.</p> : (
          <ul className="calendrier">
            {d.calendrier.map((e, i) => (
              <li key={`${e.nom}-${i}`} className={e.type}>
                <span className="icone" aria-hidden="true">{TYPES[e.type] || "•"}</span>
                <div>
                  <b>{e.nom}</b>{e.lieu && <span className="discret"> · {e.lieu}</span>}
                  <p className="petit">
                    {e.recurrent ? `كل ${e.jour_ar} · الجاي ${quandCourt(e.date)}`
                      : e.date ? `${jourMois(e.date)}${e.fin && e.fin !== e.date ? ` ← ${jourMois(e.fin)}` : ""}` : "التاريخ ما تحدّدش"}
                    {e.type === "pic" && <span> · الناس يشريو برشا</span>}
                    {e.source === "enquete" && <span className="discret"> · حسب {e.nb_sources} نساء</span>}
                    {e.a_confirmer && <span className="discret"> · لازم نثبتو</span>}
                  </p>
                  {e.note && <p className="discret petit" lang="fr" dir="ltr">{e.note}</p>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function jourMois(iso) {
  return date(iso).toLocaleDateString("ar-TN", { day: "numeric", month: "long" });
}
function quandCourt(iso) {
  const d = date(iso);
  if (!d) return "";
  const j = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - new Date(new Date().toDateString())) / 86400000);
  if (j === 0) return "اليوم";
  if (j === 1) return "غدوة";
  if (j === -1) return "البارح";
  return j > 0 ? `بعد ${j} أيام` : `قبل ${-j} أيام`;
}

/** Ce que valent les eaux florales ailleurs (prix publics : presse et boutiques en ligne, 2023–2026). */
function PrixPublics({ p }) {
  const voix = `اللتر يتباع مباشرة حوالي ${nb(p.direct_litre, 0)} دينار. القارورة الصغيرة ربع لتر تتباع في الإنترنت حوالي ${nb(p.en_ligne_250, 0)} دينار، يعني أغلى باللتر.`;
  return (
    <section className="bloc-atelier" data-testid="prix-publics">
      <div className="ligne-titre">
        <h2>💡 السوم في البلايص الأخرى</h2>
        <Haut texte={voix} />
      </div>
      <div className="chiffres-meteo">
        <div><span>🧺</span><b>{nb(p.direct_litre, 0)}</b><small>د اللتر · بيع مباشر</small></div>
        <div className="actif"><span>📱</span><b>{nb(p.en_ligne_250, 0)}</b><small>د قارورة ربع لتر · في الإنترنت</small></div>
        <div><span>🏬</span><b>{nb(p.supermarche_litre, 0)}</b><small>د اللتر · الماء متاع المعامل</small></div>
      </div>
      <p>القارورة الصغيرة النظيفة بإتيكة تتباع أغلى باللتر.</p>
      <p className="discret petit">تقريب حسب {p.observations} سوم منشور (جرايد ومتاجر في الإنترنت) · ±{Math.round(p.erreur * 100)}٪</p>
    </section>
  );
}

const MOIS = ["جانفي", "فيفري", "مارس", "أفريل", "ماي", "جوان", "جويلية", "أوت", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
const WILAYAS = { "Sidi Bou Zid": "سيدي بوزيد", Beja: "باجة", Jendouba: "جندوبة", Sfax: "صفاقس", Nabeul: "نابل",
  Tataouine: "تطاوين", Kebili: "قبلي", Siliana: "سليانة", Medenine: "مدنين", Kairouan: "القيروان",
  "La Manouba": "منوبة", Ariana: "أريانة", Gabes: "قابس", "Ben Arous": "بن عروس", Tunis: "تونس", Sousse: "سوسة",
  Monastir: "المنستير", Gafsa: "قفصة", Mahdia: "المهدية", Bizerte: "بنزرت", Tozeur: "توزر", Kasserine: "القصرين" };

/** Quand et où les gens cherchent ce produit sur Internet (Google Trends, Tunisie, 5 ans). */
function Tendances({ t }) {
  const mois = t.mois_forts.map((m) => MOIS[m - 1]).join(" و ");
  const wilayas = t.regions.map((r) => WILAYAS[r] || r).join("، ");
  const voix = `${mois ? `الناس تلوّج عليه في الإنترنت أكثر في ${mois}. ` : ""}${wilayas ? `أكثر الولايات اللي تلوّج عليه: ${wilayas}. ينجمو يشريو من متجرك.` : ""}`;
  return (
    <section className="bloc-atelier" data-testid="tendances">
      <div className="ligne-titre">
        <h2>🔎 شكون يلوّج عليه في الإنترنت</h2>
        <Haut texte={voix} />
      </div>
      {mois && <p>📅 أكثر شهور : <b>{mois}</b></p>}
      {wilayas && <p>📍 أكثر ولايات : <b>{wilayas}</b> <span className="discret petit">· ينجمو يشريو من متجرك</span></p>}
      <p className="discret petit">Google Trends · {t.periode?.[0]?.slice(0, 7)} → {t.periode?.[1]?.slice(0, 7)}</p>
    </section>
  );
}

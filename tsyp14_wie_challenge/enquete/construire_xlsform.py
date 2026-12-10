"""Construit les XLSForms KoboToolbox (productrice, acheteur) à partir de schema.json.

  python construire_xlsform.py   → zhar_productrice.xlsx, zhar_acheteur.xlsx (à importer dans Kobo)
"""
import json
import sys
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill

ICI = Path(__file__).parent
SCHEMA = json.loads((ICI / "schema.json").read_text())

# Conditions d'affichage (relevant) en XPath, par identifiant de question
RELEVANT = {
    "productrice": {
        "village_autre": "${village} = 'autre'",
        "produits_autre": "selected(${produits}, 'autre')",
        "prix_kg_zhar": "(${source_fleurs} = 'achat' or ${source_fleurs} = 'les_deux') and selected(${produits}, 'zhar')",
        "prix_kg_ward": "(${source_fleurs} = 'achat' or ${source_fleurs} = 'les_deux') and selected(${produits}, 'ward')",
        "prix_kg_atarchia": "(${source_fleurs} = 'achat' or ${source_fleurs} = 'les_deux') and selected(${produits}, 'atarchia')",
        "gaz_prix": "${energie} = 'gaz'",
        "gaz_par_taqtira": "${energie} = 'gaz'",
        "bois_dt": "${energie} = 'bois'",
        "v_volume_autre_ml": "${v_volume} = 'autre'",
        "v_souk_nom": "${v_canal} = 'souk'",
        "k_souk_autre": "${k_souk} = 'autre'",
        "stock_mois": "${stocke} != '' and ${stocke} != 'jamais'",
        "stock_lieu": "${stocke} != '' and ${stocke} != 'jamais'",
        "utilise_seule": "${telephone} != '' and ${telephone} != 'aucun'",
        "compose": "${telephone} != '' and ${telephone} != 'aucun'",
        "nb_arbres": "${gere_arbres} = 'oui'",
        "irrigation": "${gere_arbres} = 'oui'",
        "probleme_arbres": "${gere_arbres} = 'oui'",
        "cultures_arbres": "${gere_arbres} = 'oui'",
        "eau_salee": "${gere_arbres} = 'oui'",
        "analyse_sol": "${gere_arbres} = 'oui'",
        "interet_capteur": "${gere_arbres} = 'oui'",
    },
    "acheteur": {
        "volume": "${produit} != '' and ${produit} != 'aucun'",
        "volume_autre_ml": "${volume} = 'autre'",
        "prix_dt": "${produit} != '' and ${produit} != 'aucun'",
    },
}
# Dans XLSForm, les noms de champs doivent être uniques dans tout le formulaire :
# les champs des blocs répétés sont préfixés.
PREFIXE_REPET = {"distillations": "d_", "ventes": "v_", "souks_frequentes": "k_"}
ENTIERS = {"nb_taqtirat", "experience_ans", "changements_eau", "changements", "quantite", "nb_arbres", "distance_min", "stock_mois"}

TITRES = {"productrice": ("ZHAR – Entretien productrice", "zhar_productrice"),
          "acheteur": ("ZHAR – Acheteur au souk", "zhar_acheteur")}


def construire(cle: str) -> Path:
    survey = [["type", "name", "label", "hint", "required", "relevant", "constraint", "constraint_message",
               "appearance", "default", "calculation"]]
    choices = [["list_name", "name", "label"]]
    listes: dict[str, str] = {}
    rel = RELEVANT[cle]

    def liste_pour(nom_q, options):
        cle_opts = json.dumps(options)
        if cle_opts in listes:
            return listes[cle_opts]
        nom = f"l_{nom_q}"
        listes[cle_opts] = nom
        for v, l in options:
            choices.append([nom, v, l])
        return nom

    def ligne(q, nom, contexte_rel):
        t = q["t"]
        label = q["fr"] + (f" ({q['u']})" if q.get("u") and t == "num" else "")
        hint = q["ar"] or ""
        req = "yes" if q["req"] else ""
        relv = contexte_rel.get(nom, "")
        constraint = msg = appearance = default = ""
        if t in ("text",):
            typ = "text"
        elif t == "area":
            typ, appearance = "text", "multiline"
        elif t == "date":
            typ, default = "date", "today()"
        elif t == "num":
            typ = "integer" if q["id"] in ENTIERS else "decimal"
            constraint, msg = ". >= 0", "Le nombre doit être positif."
        elif t in ("one", "sel", "scale"):
            opts = q["o"] or [[str(i), str(i)] for i in range(1, 6)]
            typ = f"select_one {liste_pour(nom, opts)}"
            if t == "sel":
                appearance = "minimal"
        elif t == "many":
            typ = f"select_multiple {liste_pour(nom, q['o'])}"
        else:
            raise ValueError(t)
        if q["id"] == "consentement":
            constraint, msg = ". = 'oui'", "Sans son accord, l’entretien ne peut pas continuer."
        survey.append([typ, nom, label, hint, req, relv, constraint, msg, appearance, default, ""])

    for i, s in enumerate(SCHEMA[cle]):
        g = f"s{i + 1}"
        relv_groupe = "${consentement} = 'oui'" if i > 0 else ""
        survey.append(["begin_group", g, f"{i + 1}. {s['titre']}", "", "", relv_groupe, "", "", "field-list", "", ""])
        if s["aide"]:
            survey.append(["note", f"{g}_aide", s["aide"], "", "", "", "", "", "", "", ""])
        if s["ar"]:
            survey.append(["note", f"{g}_lire", "À lire : " + s["ar"], "", "", "", "", "", "", "", ""])
        for q in s["q"]:
            if q["t"] == "repeat":
                p = PREFIXE_REPET[q["id"]]
                survey.append(["end_group", g, "", "", "", "", "", "", "", "", ""])
                survey.append(["begin_repeat", q["id"], q["nom"], "", "", "${consentement} = 'oui'", "", "", "field-list", "", ""])
                for c in q["champs"]:
                    ligne(c, p + c["id"], rel)
                if q["id"] == "distillations":
                    survey.append(["calculate", "d_ratio_l_par_kg", "", "", "", "", "", "", "", "",
                                   "if(${d_fleurs_kg} > 0 and ${d_eau_l} > 0, round(${d_eau_l} div ${d_fleurs_kg}, 3), '')"])
                if q["id"] == "ventes":
                    survey.append(["calculate", "v_volume_ml", "", "", "", "", "", "", "", "",
                                   "if(${v_volume} = 'autre', ${v_volume_autre_ml}, ${v_volume})"])
                    survey.append(["calculate", "v_prix_litre_dt", "", "", "", "", "", "", "", "",
                                   "if(${v_prix_dt} > 0 and ${v_volume_ml} > 0, round(${v_prix_dt} * 1000 div ${v_volume_ml}, 2), '')"])
                survey.append(["end_repeat", q["id"], "", "", "", "", "", "", "", "", ""])
                survey.append(["begin_group", g + "b", s["titre"] + " (suite)", "", "", "${consentement} = 'oui'", "", "", "field-list", "", ""])
                continue
            ligne(q, q["id"], rel)
        survey.append(["end_group", g + ("b" if any(x["t"] == "repeat" for x in s["q"]) else ""), "", "", "", "", "", "", "", "", ""])

    # nettoie les groupes « suite » vides
    nettoye = []
    for r in survey:
        if r[0] == "end_group" and nettoye and nettoye[-1][0] == "begin_group" and nettoye[-1][1].endswith("b"):
            nettoye.pop()
            continue
        nettoye.append(r)

    titre, form_id = TITRES[cle]
    wb = Workbook()
    ws = wb.active
    ws.title = "survey"
    for r in nettoye:
        ws.append(r)
    wc = wb.create_sheet("choices")
    for r in choices:
        wc.append(r)
    wst = wb.create_sheet("settings")
    wst.append(["form_title", "form_id", "version", "style", "default_language"])
    wst.append([titre, form_id, "2026110201", "pages", "French (fr)"])
    entete = PatternFill("solid", fgColor="DFECE5")
    for f in (ws, wc, wst):
        for c in f[1]:
            c.font = Font(bold=True)
            c.fill = entete
        f.freeze_panes = "A2"
    ws.column_dimensions["B"].width = 22
    ws.column_dimensions["C"].width = 48
    ws.column_dimensions["D"].width = 60
    sortie = ICI / f"{form_id}.xlsx"
    wb.save(sortie)
    return sortie


if __name__ == "__main__":
    for k in ("productrice", "acheteur"):
        print(construire(k))

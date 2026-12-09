/** A producer interview as Kobo's API v2 returns it. */
export function producerSubmission(id = 101, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    _id: id, _uuid: `uuid-${id}`, _submission_time: '2026-10-30T09:15:02',
    'formhub/uuid': 'x', 'meta/instanceID': `uuid:${id}`, __version__: 'v1', start: '2026-10-30T08:40:00',
    's1/enqueteur': ' Sami ', 's1/date': '2026-10-30', 's1/village': 'dar_chaabane', 's1/consentement': 'oui',
    's2/produits': 'zhar ward', 's2/nb_taqtirat': '12',
    's3/energie': 'gaz', 's3/mois_saison': '3 4',
    's5/distillations': [
      { 's5/distillations/d_produit': 'zhar', 's5/distillations/d_mois': '4', 's5/distillations/d_fleurs_kg': '12',
        's5/distillations/d_eau_l': '13,2', 's5/distillations/d_duree_h': '4', 's5/distillations/d_changements': '3',
        's5/distillations/d_qualite': 'bonne' },
      { 's5/distillations/d_produit': 'ward', 's5/distillations/d_fleurs_kg': '8' },
    ],
    ventes: [
      { 'ventes/v_produit': 'zhar', 'ventes/v_volume': '500', 'ventes/v_prix_dt': '16', 'ventes/v_quantite': '10',
        'ventes/v_canal': 'souk', 'ventes/v_souk_nom': 'Nabeul', 'ventes/v_periode': 'ramadan', 'ventes/v_mois': '3' },
      { 'ventes/v_produit': 'ward', 'ventes/v_volume': 'autre', 'ventes/v_volume_autre_ml': '330',
        'ventes/v_prix_dt': '6.6', 'ventes/v_canal': 'intermediaire' },
    ],
    's8/souks_frequentes': [
      { 's8/souks_frequentes/k_souk': 'nabeul', 's8/souks_frequentes/k_jour': 'ven' },
      { 's8/souks_frequentes/k_souk': 'autre', 's8/souks_frequentes/k_souk_autre': 'Souk Tazarka', 's8/souks_frequentes/k_jour': 'mar' },
    ],
    ...extra,
  };
}

# Feuille de route jusqu'à la phase 2 (10 décembre 2026)

## Fait
- v0.1 : contrat MQTT, simulateur, firmware ESP32 (non encore testé sur carte), backend, fiche publique QR
- v0.2 : plus de représentante — atelier personnel par productrice (carte QR, pictogrammes + voix),
  décision vendre / garder, étiquettes, journée au souk par comptage, gains, précommandes reçues
  directement, pesée du contenant vide à distance, inscription et cartes en ligne de commande

## Ensuite
1. Matériel : premiers essais balance + DS18B20, calibration, enregistrement des messages vocaux.
2. Terrain : remplacer les valeurs « À CALIBRER » (ratio, seuil de température, prix, coûts).
3. Recommandations : régression scikit-learn sur les ventes enregistrées (prix selon produit, saison, souk, qualité) quand il y a assez de données ; destinations (pâtissiers, herboristeries, hôtels, diaspora, néroli) ; calendrier des souks, salons et festivals.
4. Détection d'anomalie : modèle appris (Isolation Forest) sur l'historique, toujours indicatif.
5. Atelier : tests avec 2 ou 3 productrices (compréhension des pictogrammes, de la voix, du – / +), enregistrements audio.
6. Module verger (priorité 2) : humidité du sol + DHT22 + solaire, conseil « اسقي الشجر ».
7. Déploiement : authentification, broker sécurisé, migrations, hébergement public pour les QR.

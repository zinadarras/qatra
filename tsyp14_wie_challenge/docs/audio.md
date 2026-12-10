# Messages vocaux

Générés avec la voix tunisienne synthétique (`python -m app.voix --boitier <dossier>`, voir README),
ou enregistrés par des femmes de la région, en dialecte, puis copiés sur la carte micro-SD du
DFPlayer Mini dans le dossier `/mp3/` sous les noms `0001.mp3`, `0002.mp3`, …
(carte FAT32, fichiers copiés dans l'ordre).

| N° | Fichier | Texte (proposition, à adapter avec les productrices) | Déclenché par |
|---|---|---|---|
| 1 | 0001.mp3 | بدينا تقطيرة الزهر | bouton زهر |
| 2 | 0002.mp3 | بدينا تقطيرة الورد | bouton ورد |
| 3 | 0003.mp3 | بدينا تقطيرة العطرشية | bouton عطرشية |
| 4 | 0004.mp3 | بدّلي الماء، الماء سخون | eau de refroidissement trop chaude (+ buzzer) |
| 5 | 0005.mp3 | كملت التقطيرة؟ حطّي الماء على الميزان واضغطي | appui de fin, balance vide |
| 6 | 0006.mp3 | تسجّل الماء، يعطيك الصحة | eau pesée |
| 7 | 0007.mp3 | حطّي الفلور على الميزان | appui de début, balance vide |
| 8 | 0008.mp3 | ما فماش كونكسيون، المعطيات محفوظة | réservé (perte de réseau) |
| 9 | 0009.mp3 | التقطيرة كملت، شوفي التليفون باش تقرري | fin de distillation : décider dans l'atelier |
| 10 | 0010.mp3 | اسقي الشجر | sol sec mesuré par le capteur du verger (au plus 1 fois / 12 h) |
| 11 | 0011.mp3 | عاودي من فضلك | erreur (mauvais bouton, boîtier non associé) |
| 12 | 0012.mp3 | تسجّل وزن البيدون الفارغ | contenant vide pesé depuis l'atelier |
| 13 | 0013.mp3 | جاتك طلبية جديدة | un acheteur a précommandé via le QR d'une de ses bouteilles |

## Voix de l'atelier (téléphone)

Chaque écran de l'atelier a un bouton haut-parleur. Si `frontend/public/audio/<cle>.mp3` existe, il est
joué ; sinon le serveur fournit la phrase dans la voix tunisienne synthétique (`GET /voix?t=...`,
Azure `ar-TN-ReemNeural`, mise en cache) ; sinon la synthèse vocale du téléphone lit le texte. Clés déjà prévues :
`scanner-carte`, `carte-refusee`, `peser-contenant`. Les autres écrans lisent un texte construit avec
les chiffres du moment (stock, gains...) : la voix synthétique les lit tels quels ; pour une voix
enregistrée, il faudra des segments (« عندك », nombres, « قارورة »...).

La correspondance est définie à deux endroits qui doivent rester identiques :
`backend/app/audio.py` (numéros et textes) et `firmware/include/audio.h`.

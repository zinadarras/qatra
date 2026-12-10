# Node-RED de Qatra : tableau de bord MQTT (boîtier قطّار ذكي, verger, test du matériel).
# Les nœuds du tableau de bord sont installés dans l'image ; le dossier nodered/data
# (flows.json, settings.js) est monté dans /data.
FROM nodered/node-red:4.1
RUN npm install --no-fund --no-update-notifier --omit=dev node-red-dashboard@3.6.6

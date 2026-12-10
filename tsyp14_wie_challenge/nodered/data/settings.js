// Réglages Node-RED de Qatra (les clés absentes gardent leur valeur par défaut).
// Variables d'environnement (docker-compose) :
//   MQTT_HOST                    broker Mosquitto (« mqtt » dans Docker)
//   BOITIER_ID                   boîtier affiché au démarrage (ktr-001)
//   TEMP_MAX_C                   seuil d'alerte de l'eau de refroidissement (45)
//   MQTT_USER / MQTT_PASSWORD    identifiants du broker (production) : lus par flows_cred.json,
//                                qui ne contient que ${MQTT_USER} et ${MQTT_PASSWORD}, jamais le mot de passe
//   NODE_RED_ADMIN_HASH          protège l'éditeur par mot de passe (production) :
//                                docker compose run --rm nodered node-red admin hash-pw
module.exports = {
    flowFile: "flows.json",
    flowFilePretty: true,
    credentialSecret: false,  // flows_cred.json ne contient que des ${VARIABLES}, pas de secret
    uiPort: process.env.PORT || 1880,
    adminAuth: process.env.NODE_RED_ADMIN_HASH ? {
        type: "credentials",
        users: [{
            username: process.env.NODE_RED_ADMIN_USER || "admin",
            password: process.env.NODE_RED_ADMIN_HASH,
            permissions: "*"
        }]
    } : undefined,
    ui: { path: "ui" },
    diagnostics: { enabled: false },
    editorTheme: { projects: { enabled: false } },
    logging: { console: { level: "info", metrics: false, audit: false } }
};

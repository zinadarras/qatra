// Bluetooth (Web Bluetooth) : lire le journal du boîtier Qatra et le relayer au serveur.
// Contrat du boîtier : firmware/include/ble_relais.h et docs/bluetooth.md.
// Web Bluetooth marche dans Chrome / Edge sur Android et sur ordinateur (pas sur iPhone).
import { BASE, session } from "./api.js";

export const SERVICE = "6e5a0001-7a1c-4f6b-9d2e-0a7a7a71a001";
const INFO = "6e5a0002-7a1c-4f6b-9d2e-0a7a7a71a001";
const JOURNAL = "6e5a0003-7a1c-4f6b-9d2e-0a7a7a71a001";
const CMD = "6e5a0004-7a1c-4f6b-9d2e-0a7a7a71a001";
const dec = new TextDecoder();
const enc = new TextEncoder();

export const bluetoothDispo = () => typeof navigator !== "undefined" && !!navigator.bluetooth;

/** Se connecte à un boîtier « Qatra-… ». onLigne(ligne) reçoit chaque nouveau message en direct. */
export async function connecter({ onLigne, onDeconnexion } = {}) {
  const appareil = await navigator.bluetooth.requestDevice({
    filters: [{ namePrefix: "Qatra-" }],
    optionalServices: [SERVICE],
  });
  const gatt = await appareil.gatt.connect();
  const svc = await gatt.getPrimaryService(SERVICE);
  const cInfo = await svc.getCharacteristic(INFO);
  const cJournal = await svc.getCharacteristic(JOURNAL);
  const cCmd = await svc.getCharacteristic(CMD);
  const info = JSON.parse(dec.decode(await cInfo.readValue()));
  info.lu_le = new Date().toISOString();

  let collecte = null; // synchro en cours : { lignes, fini }
  await cJournal.startNotifications();
  cJournal.addEventListener("characteristicvaluechanged", (e) => {
    let o;
    try {
      o = JSON.parse(dec.decode(e.target.value));
    } catch {
      return;
    }
    if (collecte) {
      if (o.fin) collecte.fini(o);
      else collecte.lignes.push(o);
    } else if (!o.fin) {
      onLigne?.(o);
    }
  });
  appareil.addEventListener("gattserverdisconnected", () => onDeconnexion?.());

  return {
    info,
    nom: appareil.name,
    /** Demande les messages de numéro > depuis ; se résout quand le boîtier envoie {"fin":true}. */
    synchroniser(depuis = 0, delai = 60000) {
      return new Promise((resoudre, rejeter) => {
        const minuterie = setTimeout(() => { collecte = null; rejeter(new Error("الصندوق ما جاوبش")); }, delai);
        collecte = {
          lignes: [],
          fini: () => { clearTimeout(minuterie); const l = collecte.lignes; collecte = null; resoudre(l); },
        };
        cCmd.writeValue(enc.encode(JSON.stringify({ sync_from: depuis }))).catch((e) => {
          clearTimeout(minuterie); collecte = null; rejeter(e);
        });
      });
    },
    ecrire: (commande) => cCmd.writeValue(enc.encode(JSON.stringify(commande))),
    deconnecter: () => gatt.connected && gatt.disconnect(),
  };
}

// --- File d'attente : lots pas encore envoyés (pas de réseau) ------------------------------
const FILE = "qatra.lots_en_attente";
function lire() {
  try { return JSON.parse(localStorage.getItem(FILE) || "[]"); } catch { return window.__qatraLots || []; }
}
function ecrireFile(l) {
  window.__qatraLots = l;
  try { localStorage.setItem(FILE, JSON.stringify(l)); } catch { /* mémoire de la page seulement */ }
}
export const enAttente = () => lire();

function entetes(canal, cle) {
  const h = { "Content-Type": "application/json" };
  if (canal === "collecte") h["X-Cle-Collecte"] = cle;
  else if (session()) h.Authorization = `Bearer ${session()}`;
  return h;
}
const prefixe = (canal) => (canal === "collecte" ? "/collecte" : "/atelier");

export async function dernierSeq(boitier, canal, cle) {
  try {
    const r = await fetch(`${BASE}${prefixe(canal)}/boitier/${boitier}/dernier-seq`, { headers: entetes(canal, cle) });
    if (r.ok) return (await r.json()).seq;
  } catch { /* hors ligne : le serveur ignorera les doublons */ }
  return 0;
}

/** Envoie un lot ; s'il n'y a pas de réseau, il est gardé et renvoyé plus tard. */
export async function envoyerLot(boitier, lot, canal, cle) {
  try {
    const r = await fetch(`${BASE}${prefixe(canal)}/boitier/${boitier}/lot`, {
      method: "POST", headers: entetes(canal, cle), body: JSON.stringify(lot),
    });
    if (r.ok) return { envoye: true, ...(await r.json()) };
    if (r.status === 401 || r.status === 404) return { envoye: false, refuse: r.status };
  } catch { /* pas de réseau */ }
  ecrireFile([...lire(), { boitier, lot, canal, garde_le: new Date().toISOString() }]);
  return { envoye: false, garde: true };
}

/** Renvoie les lots gardés. Renvoie le nombre de lots encore en attente. */
export async function renvoyerAttente(cle) {
  const reste = [];
  for (const l of lire()) {
    try {
      const r = await fetch(`${BASE}${prefixe(l.canal)}/boitier/${l.boitier}/lot`, {
        method: "POST", headers: entetes(l.canal, cle), body: JSON.stringify(l.lot),
      });
      if (!r.ok && r.status !== 404) reste.push(l);
    } catch {
      reste.push(l);
    }
  }
  ecrireFile(reste);
  return reste.length;
}

#include "ble_relais.h"

#include <NimBLEDevice.h>

#include "config.h"
#include "journal.h"

static NimBLECharacteristic* chInfo = nullptr;
static NimBLECharacteristic* chJournal = nullptr;
static std::function<void(JsonDocument&)> commandeCb;
static volatile bool connecte = false;
static volatile bool syncDemande = false;
static volatile uint32_t syncDepuis = 0;
static String commandeEnAttente;  // traitée dans la boucle principale, pas dans le rappel BLE

class ServeurCb : public NimBLEServerCallbacks {
  void onConnect(NimBLEServer* s) override { connecte = true; }
  void onDisconnect(NimBLEServer* s) override {
    connecte = false;
    NimBLEDevice::startAdvertising();
  }
};

class InfoCb : public NimBLECharacteristicCallbacks {
  void onRead(NimBLECharacteristic* c) override {
    JsonDocument doc;
    doc["id"] = BOITIER_ID;
    doc["fw"] = FW_VERSION;
    doc["b"] = journalBootId();
    doc["t"] = millis();
    doc["seq"] = journalDernierSeq();
    String s;
    serializeJson(doc, s);
    c->setValue(s);
  }
};

class CmdCb : public NimBLECharacteristicCallbacks {
  void onWrite(NimBLECharacteristic* c) override {
    std::string v = c->getValue();
    commandeEnAttente = String(v.c_str());
  }
};

void bleDemarrer(std::function<void(JsonDocument&)> surCommande) {
  commandeCb = surCommande;
  String nom = String("Qatra-") + BOITIER_ID;
  NimBLEDevice::init(nom.c_str());
  NimBLEDevice::setMTU(247);
  NimBLEServer* serveur = NimBLEDevice::createServer();
  serveur->setCallbacks(new ServeurCb());
  NimBLEService* svc = serveur->createService(QATRA_BLE_SERVICE);
  chInfo = svc->createCharacteristic(QATRA_BLE_INFO, NIMBLE_PROPERTY::READ);
  chInfo->setCallbacks(new InfoCb());
  chJournal = svc->createCharacteristic(QATRA_BLE_JOURNAL, NIMBLE_PROPERTY::NOTIFY);
  NimBLECharacteristic* chCmd = svc->createCharacteristic(
      QATRA_BLE_CMD, NIMBLE_PROPERTY::WRITE | NIMBLE_PROPERTY::WRITE_NR);
  chCmd->setCallbacks(new CmdCb());
  svc->start();
  NimBLEAdvertising* pub = NimBLEDevice::getAdvertising();
  pub->addServiceUUID(QATRA_BLE_SERVICE);
  pub->setScanResponse(true);
  pub->start();
  Serial.printf("[ble] visible sous le nom %s\n", nom.c_str());
}

bool bleConnecte() { return connecte; }

void bleNotifierLigne(const String& ligne) {
  if (!connecte || chJournal == nullptr) return;
  chJournal->setValue(ligne);
  chJournal->notify();
}

void bleBoucle() {
  if (commandeEnAttente.length()) {
    String c = commandeEnAttente;
    commandeEnAttente = "";
    JsonDocument doc;
    if (!deserializeJson(doc, c)) {
      if (doc["sync_from"].is<uint32_t>()) {
        syncDepuis = doc["sync_from"].as<uint32_t>();
        syncDemande = true;
      } else if (commandeCb) {
        commandeCb(doc);
      }
    }
  }
  if (syncDemande && connecte) {
    syncDemande = false;
    journalParcourir(syncDepuis, [](uint32_t, const String&, const String&, const String& ligne) {
      if (!connecte) return false;
      bleNotifierLigne(ligne);
      delay(15);  // laisse le téléphone suivre
      return true;
    });
    JsonDocument fin;
    fin["fin"] = true;
    fin["seq"] = journalDernierSeq();
    String s;
    serializeJson(fin, s);
    bleNotifierLigne(s);
  }
}

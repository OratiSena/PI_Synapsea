#pragma once

#include <Arduino.h>
#include <Preferences.h>
#include <functional>
#include <WebServer.h>
#include <WiFi.h>
#include "ThermalPortalPage.h"

class ThermalWiFi {
 public:
  ThermalWiFi(WebServer& server, Stream& console) : server_(server), console_(console) {}

  void begin(std::function<bool(const String&)> serialHandler, std::function<bool()> recentUpload) {
    serialHandler_ = serialHandler;
    WiFi.persistent(false);
    WiFi.mode(WIFI_STA);
    WiFi.setAutoReconnect(false); // The manager retries without overriding a candidate network.
    storageReady_ = storage_.begin("synapsea-wifi");
    if (storageReady_) {
      setupPassword_ = storage_.getString("setup");
      if (storage_.getBytesLength("station") == sizeof(saved_)) {
        storage_.getBytes("station", &saved_, sizeof(saved_));
      }
    }
    const char* headers[] = {"Origin"};
    server_.collectHeaders(headers, 1);
    server_.on("/wifi", HTTP_GET, [this] { showPortal(); });
    server_.on("/wifi", HTTP_POST, [this] { submit(); });
    server_.on("/wifi/scan", HTTP_GET, [this] { scanNetworks(); });
    server_.on("/wifi/status", HTTP_GET, [this, recentUpload] {
      if (!onAccessPoint()) { server_.send(404); return; }
      const bool connected = WiFi.status() == WL_CONNECTED;
      char status[230];
      snprintf(status, sizeof(status), "{\"connected\":%s,\"rssi\":%ld,\"uploaded\":%s,\"message\":\"%s\"}",
               connected ? "true" : "false", connected ? static_cast<long>(WiFi.RSSI()) : 0L,
               connected && recentUpload() ? "true" : "false",
               testing_ ? "Testando a nova rede. Se o celular desconectar, volte para Synapsea-Termico." : result_);
      server_.sendHeader("Cache-Control", "no-store");
      server_.send(200, "application/json", status);
    });

    // Keep protected local viewing available independently of the upstream router.
    if (validSetupPassword(setupPassword_) || !saved_.ssid[0]) openPortal();
    if (saved_.ssid[0]) connect(saved_);
  }

  void tick() {
    readSerial();
    const uint32_t now = millis();
    if (candidateQueued_ && now - candidateQueuedAt_ >= portalResponseDelay &&
        WiFi.scanComplete() != WIFI_SCAN_RUNNING) {
      candidateQueued_ = false;
      connect(candidate_);
    }

    const bool connected = WiFi.status() == WL_CONNECTED;
    const bool joinedRequestedNetwork = connected &&
        WiFi.SSID() == (testing_ ? candidate_.ssid : saved_.ssid);
    if (attempting_ && joinedRequestedNetwork) {
      attempting_ = false;
      if (testing_) {
        testing_ = false;
        if (storage_.putBytes("station", &candidate_, sizeof(candidate_)) == sizeof(candidate_)) {
          saved_ = candidate_;
          result_ = "Rede conectada e salva.";
        } else {
          WiFi.disconnect();
          result_ = "Falha ao salvar a rede. A configuração anterior foi preservada.";
          openPortal();
          lastRetry_ = now;
        }
      }
      if (WiFi.status() == WL_CONNECTED) {
        // The station owns the upstream route while the AP serves the local subnet.
        WiFi.STA.setDefault();
        console_.print("Wi-Fi conectado. IP local: ");
        console_.println(WiFi.localIP());
      }
    } else if (attempting_ && now - attemptSince_ >= connectionTimeout) {
      attempting_ = false;
      WiFi.disconnect();
      if (testing_) {
        testing_ = false;
        result_ = "Não foi possível conectar. Confira a rede e a senha.";
      }
      openPortal();
      lastRetry_ = now;
    }

    if (wasConnected_ && !connected && !attempting_ && !testing_) {
      result_ = "Conexão perdida. Tentando reconectar à última rede.";
      openPortal();
      lastRetry_ = now - retryInterval;
    }
    wasConnected_ = connected;

    if (!connected && !attempting_ && !testing_ && saved_.ssid[0] && now - lastRetry_ >= retryInterval) {
      lastRetry_ = now;
      connect(saved_);
    }
    if (scanStarted_ && now - scanStarted_ >= 25000 && WiFi.scanComplete() != WIFI_SCAN_RUNNING) {
      WiFi.scanDelete();
      scanStarted_ = 0;
    }
  }

  bool onAccessPoint() {
    return portal_ && server_.client().localIP() == WiFi.softAPIP();
  }

 private:
  struct Network {
    char ssid[33] = {};
    char password[65] = {};
  };

  static constexpr uint32_t connectionTimeout = 15000;
  static constexpr uint32_t retryInterval = 30000;
  static constexpr uint32_t portalResponseDelay = 350;

  WebServer& server_;
  Stream& console_;
  Preferences storage_;
  std::function<bool(const String&)> serialHandler_;
  Network saved_, candidate_;
  String setupPassword_, serialLine_;
  const char* result_ = "Informe uma rede Wi-Fi para o ESP32.";
  bool storageReady_ = false, portal_ = false, attempting_ = false, testing_ = false;
  bool discardSerial_ = false, wasConnected_ = false, candidateQueued_ = false;
  uint32_t attemptSince_ = 0, lastRetry_ = 0, scanStarted_ = 0;
  uint32_t candidateQueuedAt_ = 0;

  void connect(const Network& network) {
    WiFi.disconnect();
    WiFi.begin(network.ssid, network.password);
    attemptSince_ = millis();
    attempting_ = true;
  }

  void openPortal() {
    if (portal_) {
      console_.println("Portal Wi-Fi: http://192.168.4.1/wifi");
      return;
    }
    if (!validSetupPassword(setupPassword_)) {
      console_.println("Provisione a senha do ponto de acesso via USB: setup <senha de 12 a 63 caracteres>.");
      return;
    }
    WiFi.mode(WIFI_AP_STA);
    portal_ = WiFi.softAP("Synapsea-Termico", setupPassword_.c_str());
    if (portal_) console_.println("Portal Wi-Fi: http://192.168.4.1/wifi");
    else console_.println("Falha ao iniciar o ponto de acesso.");
  }

  void readSerial() {
    for (unsigned i = 0; i < 64 && console_.available(); ++i) {
      const char character = console_.read();
      if (character == '\r') continue;
      if (character == '\n') {
        if (!discardSerial_) runSerialCommand();
        serialLine_.clear();
        discardSerial_ = false;
      } else if (serialLine_.length() < 390 && !discardSerial_) {
        serialLine_ += character;
      } else {
        discardSerial_ = true;
      }
    }
  }

  void runSerialCommand() {
    if (serialLine_.startsWith("wifi-hex ")) {
      const int split = serialLine_.indexOf(' ', 9);
      String ssid, password;
      if (!storageReady_ || testing_ || split < 0 ||
          !decodeHex(serialLine_.substring(9, split), ssid, 32) ||
          !decodeHex(serialLine_.substring(split + 1), password, 63) ||
          !startCandidate(ssid, password)) {
        console_.println("Configuração Wi-Fi inválida ou indisponível.");
      } else {
        console_.println("Testando a rede Wi-Fi informada.");
      }
    } else if (serialLine_ == "portal") {
      openPortal();
    } else if (serialLine_ == "forget" && storageReady_) {
      if (saved_.ssid[0] && !storage_.remove("station")) {
        console_.println("Falha ao remover a rede armazenada.");
        return;
      }
      saved_ = {};
      candidate_ = {};
      testing_ = attempting_ = candidateQueued_ = false;
      WiFi.disconnect();
      result_ = "Rede armazenada removida.";
      openPortal();
    } else if (serialLine_.startsWith("setup ") && storageReady_) {
      const String password = serialLine_.substring(6);
      if (!validSetupPassword(password)) {
        console_.println("Use de 12 a 63 caracteres ASCII imprimíveis, sem espaços.");
        return;
      }
      if (storage_.putString("setup", password) != password.length()) {
        console_.println("Falha ao salvar a senha do ponto de acesso.");
        return;
      }
      setupPassword_ = password;
      if (portal_) WiFi.softAPdisconnect(true);
      portal_ = false;
      openPortal();
    } else if (serialHandler_) {
      serialHandler_(serialLine_);
    }
  }

  static int hexNibble(char c) {
    if (c >= '0' && c <= '9') return c - '0';
    if (c >= 'a' && c <= 'f') return c - 'a' + 10;
    return -1;
  }

  static bool decodeHex(const String& input, String& output, unsigned maxBytes) {
    if (input.length() % 2 || input.length() / 2 > maxBytes) return false;
    for (unsigned i = 0; i < input.length(); i += 2) {
      const int high = hexNibble(input[i]), low = hexNibble(input[i + 1]);
      if (high < 0 || low < 0 || !(high || low)) return false;
      output += static_cast<char>(high * 16 + low);
    }
    return output.length() == input.length() / 2;
  }

  static bool validSetupPassword(const String& password) {
    if (password.length() < 12 || password.length() > 63) return false;
    for (unsigned i = 0; i < password.length(); ++i) {
      if (password[i] < 33 || password[i] > 126) return false;
    }
    return true;
  }

  void showPortal() {
    if (!onAccessPoint()) {
      server_.send(404);
      return;
    }
    server_.sendHeader("Cache-Control", "no-store");
    server_.send_P(200, "text/html; charset=utf-8", SYNAPSEA_PORTAL_PAGE);
  }

  void scanNetworks() {
    if (!onAccessPoint()) { server_.send(404); return; }
    server_.sendHeader("Cache-Control", "no-store");
    if (testing_ || attempting_) { server_.send(409, "text/plain", "Conexão em andamento."); return; }
    if (!scanStarted_) {
      if (WiFi.scanNetworks(true, false, false, 45) != WIFI_SCAN_RUNNING) {
        server_.send(503, "text/plain", "Busca indisponível.");
        return;
      }
      scanStarted_ = millis();
    }
    const int count = WiFi.scanComplete();
    if (count == WIFI_SCAN_RUNNING) { server_.send(202); return; }
    if (count < 0) { server_.send(503, "text/plain", "Busca indisponível."); return; }
    String result = "[";
    for (int i = 0; i < min(count, 20); ++i) {
      if (i) result += ',';
      result += "{\"ssid\":\"";
      const String ssid = WiFi.SSID(i);
      for (unsigned char c : ssid) {
        if (c < 32) continue;
        if (c == '"' || c == '\\') result += '\\';
        result += static_cast<char>(c);
      }
      result += "\",\"rssi\":";
      result += WiFi.RSSI(i);
      result += '}';
    }
    result += ']';
    server_.send(200, "application/json; charset=utf-8", result);
  }

  void submit() {
    if (!onAccessPoint() || server_.header("Origin") != "http://" + WiFi.softAPIP().toString()) {
      server_.send(403);
      return;
    }
    if (!storageReady_ || testing_) {
      server_.send(409, "text/plain", "Configuração indisponível no momento.");
      return;
    }
    const String ssid = server_.arg("ssid");
    const String password = server_.arg("password");
    if (!startCandidate(ssid, password)) {
      server_.send(400, "text/plain", "SSID ou senha inválida.");
      return;
    }
    server_.sendHeader("Location", "/wifi");
    server_.sendHeader("Cache-Control", "no-store");
    server_.send(303);
  }

  bool startCandidate(const String& ssid, const String& password) {
    if (ssid.isEmpty() || ssid.length() > 32 || password.length() > 63 ||
        (!password.isEmpty() && password.length() < 8) ||
        strlen(ssid.c_str()) != ssid.length() || strlen(password.c_str()) != password.length()) {
      return false;
    }

    candidate_ = {};
    ssid.toCharArray(candidate_.ssid, sizeof(candidate_.ssid));
    password.toCharArray(candidate_.password, sizeof(candidate_.password));
    testing_ = true;
    // Let the browser receive its redirect before AP+STA can switch Wi-Fi channels.
    attempting_ = false;
    candidateQueued_ = true;
    candidateQueuedAt_ = millis();
    return true;
  }
};

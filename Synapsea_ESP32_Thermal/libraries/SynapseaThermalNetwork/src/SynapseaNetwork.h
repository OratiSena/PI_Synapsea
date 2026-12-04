#pragma once

#include <Arduino.h>
#include <WebServer.h>
#include "ThermalWiFi.h"
#include "ThermalTelemetry.h"

template<size_t Columns, size_t Rows>
class SynapseaNetwork {
 public:
  SynapseaNetwork(WebServer& server, const char* ca, Stream& console, BaseType_t networkCore,
                  const char* previewEndpoint = nullptr)
      : server_(server), wifi_(server, console), telemetry_(ca, console, networkCore, previewEndpoint) {}

  void begin() {
    telemetry_.begin();
    wifi_.begin([this](const String& command) { return telemetry_.handleSerial(command); },
                [this] { return telemetry_.recentUpload(); });
    server_.begin();
  }

  bool onAccessPoint() { return wifi_.onAccessPoint(); }

  void offer(const float* nativeFrame) { telemetry_.offer(nativeFrame); }

  void tick() {
    wifi_.tick();
    server_.handleClient();
  }

 private:
  WebServer& server_;
  ThermalWiFi wifi_;
  ThermalTelemetry<Columns, Rows> telemetry_;
};

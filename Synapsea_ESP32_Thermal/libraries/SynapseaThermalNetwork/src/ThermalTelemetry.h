#pragma once

#include <HTTPClient.h>
#include <Preferences.h>
#include <WiFiClientSecure.h>
#include <atomic>
#include <esp_heap_caps.h>
#include <math.h>
#include <memory>
#include <time.h>
#include <sys/time.h>

template<size_t Columns, size_t Rows>
class ThermalTelemetry {
 public:
  ThermalTelemetry(const char* ca, Print& log, BaseType_t networkCore, const char* previewEndpoint)
      : ca_(ca), log_(log), networkCore_(networkCore), previewEndpoint_(previewEndpoint) {}

  void begin() {
    if (!storage_.begin("synapsea-saas")) return;
    storageReady_ = true;
    if (storage_.getBytesLength("config") == sizeof(config_)) {
      storage_.getBytes("config", &config_, sizeof(config_));
    }
    if (isPreviewDestination()) {
      bypass_ = storage_.getString("preview-bypass", "");
      if (!validBypass(bypass_)) bypass_.clear();
    }
    sample_ = static_cast<float*>(heap_caps_malloc(Columns * Rows * sizeof(float), MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT));
    if (!sample_) {
      log_.println("PSRAM indisponível para a transmissão.");
      return;
    }
    // Keep networking on the other core from the MI0802 acquisition loop.
    if (xTaskCreatePinnedToCore(workerEntry, "SynapseaPOST", 8192, this, 1, &worker_, networkCore_) != pdPASS) {
      worker_ = nullptr;
      heap_caps_free(sample_);
      sample_ = nullptr;
      log_.println("Memória insuficiente para a transmissão.");
    }
    enabled_ = ready() && storage_.getBool("enabled", false);
  }

  bool handleSerial(const String& command) {
    if (command == "preview-clear" || command.startsWith("preview-bypass ")) {
      if (!storageReady_ || enabled_ || busy_.load()) {
        log_.println("Pause o envio antes de configurar o Preview.");
        return true;
      }
      if (command == "preview-clear") {
        if (storage_.isKey("preview-bypass") && !storage_.remove("preview-bypass")) {
          log_.println("Falha ao remover a credencial de Preview.");
        } else {
          bypass_.clear();
          log_.println("Credencial de Preview removida.");
        }
      } else {
        const String secret = command.substring(15);
        if (!isPreviewDestination() || !validBypass(secret)) {
          log_.println("Credencial ou destino de Preview inválido.");
        } else if (storage_.putString("preview-bypass", secret) == secret.length()) {
          bypass_ = secret;
          log_.println("Credencial de Preview armazenada.");
        } else {
          log_.println("Falha ao armazenar a credencial de Preview.");
        }
      }
      return true;
    }
    if (command == "saas-off") {
      enabled_ = false;
      if (storageReady_ && !storage_.putBool("enabled", false)) {
        log_.println("Envio pausado nesta sessão. Falha ao salvar a pausa para o próximo boot.");
      } else {
        log_.println("Envio autônomo pausado.");
      }
      return true;
    }
    if (command == "saas-on") {
      if (ready() && storage_.putBool("enabled", true)) {
        enabled_ = true;
        log_.println("Envio autônomo habilitado.");
      } else {
        log_.println("Configure o destino HTTPS, a credencial da PCB e a CA do servidor.");
      }
      return true;
    }
    if (!command.startsWith("saas ")) return false;
    if (!storageReady_ || enabled_ || busy_.load()) {
      log_.println("Pause a transmissão e aguarde o envio atual antes de configurar.");
      return true;
    }

    const int endpointEnd = command.indexOf(' ', 5);
    const int idEnd = endpointEnd >= 0 ? command.indexOf(' ', endpointEnd + 1) : -1;
    if (endpointEnd < 0 || idEnd < 0) {
      log_.println("Formato: saas <URL HTTPS> <ID da PCB> <token>.");
      return true;
    }
    const String endpoint = command.substring(5, endpointEnd);
    const String id = command.substring(endpointEnd + 1, idEnd);
    const String token = command.substring(idEnd + 1);
    if (!validConfig(endpoint, id, token) || (previewEndpoint_ && endpoint != previewEndpoint_)) {
      log_.println("Destino ou credencial da PCB inválidos.");
      return true;
    }
    if (endpoint != config_.endpoint && storage_.isKey("preview-bypass")) {
      if (!storage_.remove("preview-bypass")) {
        log_.println("Falha ao remover a credencial do destino anterior.");
        return true;
      }
      bypass_.clear();
    }
    Config pending;
    endpoint.toCharArray(pending.endpoint, sizeof(pending.endpoint));
    id.toCharArray(pending.id, sizeof(pending.id));
    token.toCharArray(pending.token, sizeof(pending.token));
    if (storage_.putBytes("config", &pending, sizeof(pending)) == sizeof(pending)) {
      config_ = pending;
      log_.println("Configuração do SaaS armazenada.");
    } else {
      log_.println("Falha ao salvar a configuração do SaaS.");
    }
    return true;
  }

  void offer(const float* grid) {
    if (!enabled_ || WiFi.status() != WL_CONNECTED || busy_.load()) return;
    const uint32_t now = millis();
    if (!clockStarted_) {
      configTime(0, 0, "pool.ntp.org");
      clockStarted_ = true;
    }
    timeval captured{};
    if (gettimeofday(&captured, nullptr) != 0 || captured.tv_sec < 1704067200 ||
        now - lastAttempt_ < interval_.load()) return;

    for (size_t i = 0; i < Columns * Rows; ++i) {
      if (!isfinite(grid[i]) || grid[i] < -20 || grid[i] > 120) return;
      sample_[i] = grid[i];
    }
    captured_ = captured;
    lastAttempt_ = now;
    busy_.store(true);
    xTaskNotifyGive(worker_);
  }

 private:
  struct Config {
    char endpoint[241] = {};
    char id[81] = {};
    char token[65] = {};
  };

  const char* ca_;
  Print& log_;
  const BaseType_t networkCore_;
  const char* previewEndpoint_;
  Preferences storage_;
  TaskHandle_t worker_ = nullptr;
  Config config_;
  String bypass_;
  float* sample_ = nullptr;
  timeval captured_{};
  uint32_t lastAttempt_ = 0;
  bool storageReady_ = false, enabled_ = false, clockStarted_ = false;
  std::atomic<bool> busy_{false};
  std::atomic<uint32_t> interval_{2000};
  std::atomic<uint32_t> lastUpload_{0};

 public:
  bool recentUpload() const {
    const uint32_t sent = lastUpload_.load();
    return sent != 0 && millis() - sent < 10000;
  }

 private:
  WiFiClientSecure tls_;
  HTTPClient http_;
  String tlsEndpoint_;

  bool ready() const {
    return worker_ && config_.endpoint[0] && ca_ && ca_[0]
        && (!previewEndpoint_ || (isPreviewDestination() && !bypass_.isEmpty()));
  }

  bool isPreviewDestination() const {
    return previewEndpoint_ && strcmp(previewEndpoint_, config_.endpoint) == 0;
  }

  static bool validBypass(const String& secret) {
    if (secret.length() < 24 || secret.length() > 128) return false;
    for (unsigned i = 0; i < secret.length(); ++i) {
      const char c = secret[i];
      if (!isAlphaNumeric(c) && c != '-' && c != '_') return false;
    }
    return true;
  }

  static bool validConfig(const String& endpoint, const String& id, const String& token) {
    if (!endpoint.startsWith("https://") || endpoint.length() <= 8 || endpoint.length() > 240 ||
        endpoint.indexOf('@') >= 0 || endpoint.indexOf('?') >= 0 || endpoint.indexOf('#') >= 0 ||
        id.isEmpty() || id.length() > 80 || token.length() != 64) return false;
    for (const String* field : {&endpoint, &id}) {
      for (unsigned i = 0; i < field->length(); ++i) {
        if ((*field)[i] < 33 || (*field)[i] > 126) return false;
      }
    }
    for (unsigned i = 0; i < token.length(); ++i) {
      if (!isDigit(token[i]) && (token[i] < 'a' || token[i] > 'f')) return false;
    }
    return true;
  }

  static void workerEntry(void* instance) {
    static_cast<ThermalTelemetry*>(instance)->run();
  }

  void run() {
    for (;;) {
      ulTaskNotifyTake(pdTRUE, portMAX_DELAY);
      const int status = send();
      if (status == HTTP_CODE_CREATED) {
        lastUpload_.store(millis());
        interval_.store(isPreviewDestination() ? 500 : 2000);
        log_.println("SaaS: quadro aceito.");
      } else {
        interval_.store(min(interval_.load() * 2, uint32_t{60000}));
        if (status > 0) log_.printf("SaaS: HTTP %d\n", status);
        else log_.println("SaaS: falha de envio, quadro descartado.");
      }
      busy_.store(false);
    }
  }

  int send() {
    if (WiFi.status() != WL_CONNECTED) return -1;
    constexpr size_t capacity = Columns * Rows * 18 + Rows * 3 + 256;
    std::unique_ptr<char, decltype(&heap_caps_free)> payload(
        static_cast<char*>(heap_caps_malloc(capacity, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT)), heap_caps_free);
    if (!payload) return -1;
    char* cursor = payload.get();

    float low = sample_[0], high = sample_[0];
    double sum = 0;
    size_t hotspot = 0;
    constexpr char prefix[] = "{\"grid\":[";
    memcpy(cursor, prefix, sizeof(prefix) - 1);
    cursor += sizeof(prefix) - 1;
    for (size_t y = 0; y < Rows; ++y) {
      if (y) *cursor++ = ',';
      *cursor++ = '[';
      for (size_t x = 0; x < Columns; ++x) {
        const size_t index = y * Columns + x;
        const float value = sample_[index];
        if (value < low) low = value;
        if (value > high) { high = value; hotspot = index; }
        sum += value;
        if (x) *cursor++ = ',';
        const int count = snprintf(cursor, 18, "%.9g", static_cast<double>(value));
        if (count < 1 || count >= 18) return -1;
        cursor += count;
      }
      *cursor++ = ']';
    }
    tm utc;
    const time_t seconds = captured_.tv_sec;
    if (!gmtime_r(&seconds, &utc)) return -1;
    char timestamp[25];
    const size_t whole = strftime(timestamp, sizeof(timestamp), "%Y-%m-%dT%H:%M:%S", &utc);
    if (whole != 19) return -1;
    snprintf(timestamp + whole, sizeof(timestamp) - whole, ".%03uZ", unsigned(captured_.tv_usec / 1000));
    const size_t tail = capacity - (cursor - payload.get());
    const int statsLength = snprintf(cursor, tail, "],\"minTemp\":%.9g,\"avgTemp\":%.9g,\"maxTemp\":%.9g,"
              "\"hotspotX\":%u,\"hotspotY\":%u,\"timestamp\":\"%s\"}",
              low, sum / (Columns * Rows), high,
              unsigned(hotspot % Columns), unsigned(hotspot / Columns), timestamp);
    if (statsLength < 1 || size_t(statsLength) >= tail) return -1;
    cursor += statsLength;

    if (tlsEndpoint_ != config_.endpoint) {
      tls_.stop();
      tlsEndpoint_ = config_.endpoint;
      tls_.setCACert(ca_);
      tls_.setHandshakeTimeout(5);
    }
    HTTPClient& http = http_;
    http.setReuse(true);
    http.setConnectTimeout(4000);
    http.setTimeout(4000);
    http.setFollowRedirects(HTTPC_DISABLE_FOLLOW_REDIRECTS);
    if (!http.begin(tls_, config_.endpoint)) return -1;
    http.addHeader("Content-Type", "application/json");
    http.addHeader("X-Device-Id", config_.id);
    http.addHeader("X-Device-Token", config_.token);
    http.addHeader("Prefer", "return=minimal");
    if (isPreviewDestination() && !bypass_.isEmpty()) {
      http.addHeader("x-vercel-protection-bypass", bypass_);
    }
    const int status = http.POST(reinterpret_cast<uint8_t*>(payload.get()), cursor - payload.get());
    if (status < 0) {
      char discard[1];
      log_.printf("SaaS: erro de transporte %d; TLS %d; maior bloco interno %u\n", status,
                  tls_.lastError(discard, sizeof(discard)),
                  static_cast<unsigned>(heap_caps_get_largest_free_block(MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT)));
    }
    if (status != HTTP_CODE_CREATED || http.getSize() != 0) http.setReuse(false);
    http.end();
    return status;
  }
};

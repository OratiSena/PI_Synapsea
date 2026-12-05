#pragma once

// Plano B: ESP32 DevKit convencional (ESP32-WROOM-32), somente TFT + touch.
// Pinagem da montagem fisica atual. Nao altere sem refazer a fiacao.

// ---- Fonte de dados ----
// SOURCE_TEST: matriz sintetica, sempre identificada como SIMULACAO na tela.
// SOURCE_HTTP: GET /frame do ESP32-S3 Waveshare via Wi-Fi. Nunca usa dados simulados.
#define SOURCE_TEST 0
#define SOURCE_HTTP 1
#define DATA_SOURCE SOURCE_TEST

// Touch desabilitado ate confirmar o display. Com 1, um toque alterna a interpolacao.
#define ENABLE_TOUCH 0

// ILI9341 2,4" + XPT2046 no mesmo SPI (VSPI), com CS independentes.
constexpr int TFT_SCLK=18, TFT_MISO=19, TFT_MOSI=23;
constexpr int TFT_CS=27, TFT_DC=26, TFT_RST=25, TOUCH_CS=33; // T_IRQ nao conectado
constexpr uint32_t TFT_SPI_HZ=10000000; // 10 MHz como na Rev.C; jumpers longos toleram melhor

// ---- Modo HTTP ----
// O AP "Synapsea-Termico" so serve /frame a clientes conectados nele (network.onAccessPoint()).
// SSID/senha reais ficam em PlanBSecrets.local.h (fora do Git). Veja PlanBSecrets.example.h.
constexpr char SENSOR_FRAME_HOST[]="192.168.4.1";
constexpr uint16_t SENSOR_FRAME_PORT=80;
constexpr uint32_t HTTP_POLL_MS=1000;     // 1 quadro/s; nao sobrecarrega o WebServer da Waveshare
constexpr uint32_t HTTP_TIMEOUT_MS=4000;  // limite para baixar e interpretar ~35 KB de JSON
constexpr uint32_t FRAME_STALE_MS=5000;   // mesmo limite do firmware do sensor

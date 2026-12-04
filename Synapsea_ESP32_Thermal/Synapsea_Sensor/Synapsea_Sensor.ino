// Synapsea - MI0802 80x62 / ESP32-S3
// Dependencia: WaveshareSenxor (adaptador de will-rigby, v0.1.1)
// Arduino-ESP32 3.3.12; OPI PSRAM; Arduino loop no core 1.
// Visualizacao experimental de temperatura superficial, nao clinica.
#include <Arduino.h>
#include <WaveshareSenxor.h>
#include <WiFi.h>
#include <WebServer.h>
#include <math.h>
#include <esp_heap_caps.h>
#include <SynapseaNetwork.h>

#if __has_include("TelemetryCA.local.h")
#include "TelemetryCA.local.h"
#else
static constexpr char SYNAPSEA_TELEMETRY_CA[] = "";
#endif

WaveshareSenxor sensor;
WebServer server(80);
constexpr int W = WaveshareSenxor::Width;
constexpr int H = WaveshareSenxor::Height;
constexpr int N = WaveshareSenxor::Pixels;
constexpr int SENSOR_CORE = 1, NETWORK_CORE = 0;
#ifndef SYNAPSEA_TEST_PREVIEW_URL
#define SYNAPSEA_TEST_PREVIEW_URL nullptr
#endif
SynapseaNetwork<W, H> network(server, SYNAPSEA_TELEMETRY_CA, Serial, NETWORK_CORE, SYNAPSEA_TEST_PREVIEW_URL);
static float* frame = nullptr;
static float* latest = nullptr;
static float tmin, tmax, tavg;
static int hot;
static bool ready = false;
static bool sensorOK = false;
static uint32_t lastFrame = 0, lastSerial = 0;
// Visualizador local opcional, nao substitui o SaaS.
constexpr bool WEB_PREVIEW = true;

static const char PAGE[] PROGMEM = R"HTML(<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Synapsea Termico</title>
<style>body{background:#050816;color:#f0f4f7;font:16px system-ui;margin:24px auto;max-width:650px;padding:0 16px}h1{font-size:26px}header{display:flex;justify-content:space-between;align-items:center;gap:12px}a,.brand{color:#00d4ff}.brand{font-weight:800;letter-spacing:.08em}canvas{width:100%;height:auto;background:#222;border-radius:10px}.stats{display:flex;flex-wrap:wrap;gap:12px;margin:16px 0}.stats div{flex:1;min-width:90px;background:#0c1628;padding:12px;border-radius:8px}strong{display:block;font-size:22px}.bar{height:14px;background:linear-gradient(to right,#000033,#532197,#d03572,#ff9230,#fff9b0);border-radius:7px}.range{display:flex;justify-content:space-between}small{color:#94a3b8}</style></head>
<body><header><span class="brand">SYNAPSEA</span><a href="/wifi">Configurar Wi-Fi</a></header><h1>Imagem térmica</h1><p id="status" role="status">Aguardando sensor...</p><canvas id="cam" width="640" height="496" aria-label="Imagem térmica do MI0802"></canvas><div class="bar"></div><div class="range"><span id="lo">--</span><span id="hi">--</span></div><div class="stats"><div>Mínima<strong id="min">--</strong></div><div>Média<strong id="avg">--</strong></div><div>Máxima<strong id="max">--</strong></div></div><small>80 x 62 pixels reais. Temperatura superficial experimental; nao destinada a diagnostico.</small>
<script>
const ctx=document.getElementById('cam').getContext('2d'); const source=document.createElement('canvas'); source.width=80; source.height=62; const native=source.getContext('2d'); const img=native.createImageData(80,62);const palette=[[0,0,51],[83,33,151],[208,53,114],[255,146,48],[255,249,176]];
const el=id=>document.getElementById(id);const fmt=v=>v.toFixed(1)+' °C';
function color(v){let k=Math.max(0,Math.min(3.9999,v*4)),i=Math.floor(k),t=k-i;return palette[i].map((c,j)=>Math.round(c+(palette[i+1][j]-c)*t));}
async function refresh(){try{const r=await fetch('/frame',{cache:'no-store'});if(!r.ok)throw Error(await r.text());const d=await r.json();if(d.grid.length!==4960||!d.grid.every(Number.isFinite))throw Error('Quadro incompleto');const span=Math.max(1,d.max-d.min);for(let i=0;i<4960;i++){let c=color((d.grid[i]-d.min)/span);img.data.set([c[0],c[1],c[2],255],i*4);}native.putImageData(img,0,0);ctx.imageSmoothingEnabled=true;ctx.drawImage(source,0,0,640,496);const x=d.x*8+4,y=d.y*8+4;ctx.strokeStyle="#fff";ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(x-9,y);ctx.lineTo(x+9,y);ctx.moveTo(x,y-9);ctx.lineTo(x,y+9);ctx.stroke();el('min').textContent=fmt(d.min);el('max').textContent=fmt(d.max);el('avg').textContent=fmt(d.avg);el('lo').textContent=fmt(d.min);el('hi').textContent=fmt(d.min+span);el('status').textContent='Sensor ativo | ponto mais quente: ('+d.x+', '+d.y+')';}catch(e){el('status').textContent='Sem quadro atual: '+e.message;ctx.clearRect(0,0,640,496);for(const id of ['min','max','avg','lo','hi'])el(id).textContent='--';}finally{setTimeout(refresh,700);}}
refresh();
</script></body></html>)HTML";

void sendFrame() {
  if (!ready || millis() - lastFrame > 5000) {
    server.send(503,"text/plain", sensorOK ? "Aguardando quadro valido" : sensor.error());
    return;
  }
  String s;
  if (!s.reserve(N * 10 + 160)) { server.send(503,"text/plain","Memoria insuficiente"); return; }
  s += "{\"min\":"; s += String(tmin,2);
  s += ",\"max\":"; s += String(tmax,2);
  s += ",\"avg\":"; s += String(tavg,2);
  s += ",\"x\":"; s += String(hot % W);
  s += ",\"y\":"; s += String(hot / W);
  s += ",\"grid\":[";
  for (int i=0;i<N;i++) { if(i) s += ','; s += String(latest[i],2); }
  s += "]}";
  server.sendHeader("Cache-Control","no-store");
  server.send(200,"application/json",s);
}

void setup() {
  Serial.begin(115200);
#if ARDUINO_USB_CDC_ON_BOOT
  // Diagnostics must not stall acquisition when the USB host stops reading.
  Serial.setTxTimeoutMs(0);
#endif
  delay(1500);
  Serial.println("\nSYNAPSEA - MODULO TERMICO MI0802");
  Serial.printf("Core: %d | PSRAM: %u bytes\n",xPortGetCoreID(),(unsigned)ESP.getPsramSize());
  if (xPortGetCoreID() != SENSOR_CORE) { Serial.println("Configure Arduino Runs On Core 1"); return; }
  // These buffers hold CPU-converted temperatures. Reserve internal RAM for Wi-Fi and TLS.
  frame = static_cast<float*>(heap_caps_malloc_prefer(2 * N * sizeof(float), 2,
      MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT, MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT));
  if (!frame) {
    Serial.println("Memoria insuficiente para os quadros do MI0802.");
    return;
  }
  latest = frame + N;
  sensorOK = sensor.begin();
  if (!sensorOK) { Serial.printf("Falha MI0802: %s\n",sensor.error()); return; }
  Serial.println("MI0802 iniciado. Aguardando quadros calibrados...");
  if (WEB_PREVIEW) {
    server.on("/", HTTP_GET, []() {
      if (!network.onAccessPoint()) { server.send(404); return; }
      server.send_P(200, "text/html; charset=utf-8", PAGE);
    });
    server.on("/frame", HTTP_GET, []() {
      if (!network.onAccessPoint()) { server.send(404); return; }
      sendFrame();
    });
  }
  network.begin();
}

void loop() {
  if (sensorOK && sensor.read(frame)) {
    float mn=INFINITY,mx=-INFINITY,sum=0;
    int idx=0; bool valid=true;
    for(int i=0;i<N;i++) {
      float v=frame[i];
      if (!isfinite(v) || v < -40.0f || v > 400.0f) {valid=false;break;}
      if (v<mn) mn=v;
      if (v>mx) {mx=v;idx=i;}
      sum+=v;
    }
    if (valid) {
      memcpy(latest, frame, N * sizeof(float));
      tmin=mn;tmax=mx;tavg=sum/N;hot=idx;
      lastFrame=millis();ready=true;
      network.offer(latest);
    }
  }
  if (sensorOK) network.tick();
  if(millis()-lastSerial>=1000) {
    lastSerial=millis();
    if (Serial.availableForWrite() >= 80) {
      if(ready && millis()-lastFrame<=5000)
        Serial.printf("MIN %.2f C | MEDIA %.2f C | MAX %.2f C | HOT (%d,%d)\n",tmin,tavg,tmax,hot%W,hot/W);
      else Serial.printf("Aguardando sensor: %s\n",sensor.error());
    }
  }
  delay(1);
}

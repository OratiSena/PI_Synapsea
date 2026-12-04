// Synapsea - MI0802 + ILI9341 + Wi-Fi / PCB Rev.C v2
// A aquisicao e o contrato /frame foram preservados da versao funcional.
// Interpolacao bicubica limitada, bilinear e original no navegador da placa.
// O executavel Windows anterior continua compativel (nao foi modificado).
// SPI3 externo para TFT/touch; SPI2 interno preservado.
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
#include "RevCHardware.h"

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
SynapseaNetwork<W, H> network(server, SYNAPSEA_TELEMETRY_CA, Serial, NETWORK_CORE);
static float* frame = nullptr;
static_assert(W==80 && H==62, "Esperado MI0802 80x62");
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
<style>body{background:#050816;color:#f0f4f7;font:16px system-ui;margin:24px auto;max-width:700px;padding:0 16px}h1{font-size:26px}header{display:flex;justify-content:space-between;align-items:center;gap:12px}a,.brand{color:#00d4ff}.brand{font-weight:800;letter-spacing:.08em}canvas{width:100%;height:auto;background:#222;border-radius:10px;display:block}.stats{display:flex;flex-wrap:wrap;gap:12px;margin:16px 0}.stats div{flex:1;min-width:90px;background:#0c1628;padding:12px;border-radius:8px}strong{display:block;font-size:22px}.bar{height:14px;background:linear-gradient(to right,#000033,#532197,#d03572,#ff9230,#fff9b0);border-radius:7px}.range{display:flex;justify-content:space-between}small{color:#94a3b8}select{background:#0c1628;color:white;padding:8px;border:1px solid #617076;border-radius:5px;margin-bottom:12px}</style></head>
<body><header><span class="brand">SYNAPSEA</span><a href="/wifi">Configurar Wi-Fi</a></header><h1>Imagem térmica</h1><p id="status" role="status">Aguardando sensor...</p><label>Interpolacao: <select id="mode"><option value="cubic">Bicubica</option><option value="linear">Bilinear</option><option value="native">Original</option></select></label><canvas id="cam" width="640" height="496"></canvas><div class="bar"></div><div class="range"><span id="lo">--</span><span id="hi">--</span></div><div class="stats"><div>Mínima<strong id="min">--</strong></div><div>Média<strong id="avg">--</strong></div><div>Máxima<strong id="max">--</strong></div></div><small>80 x 62 medicoes reais; 640 x 496 na visualizacao. Temperatura superficial experimental, nao destinada a diagnostico.</small>
<script>
const W=80,H=62,OW=640,OH=496,S=8,el=id=>document.getElementById(id),ctx=el('cam').getContext('2d'),img=ctx.createImageData(OW,OH),pal=[[0,0,51],[83,33,151],[208,53,114],[255,146,48],[255,249,176]];let last=null;
const clip=(v,a,b)=>Math.max(a,Math.min(b,v)),fmt=v=>v.toFixed(1)+' °C';
function cubic(a,b,c,d,t){return b+0.5*t*(c-a+t*(2*a-5*b+4*c-d+t*(3*(b-c)+d-a)));}
const xs=Array.from({length:OW},(_,i)=>{const f=clip((i+.5)/S-.5,0,W-1),n=Math.floor(f);return [clip(n-1,0,W-1),n,clip(n+1,0,W-1),clip(n+2,0,W-1),f-n]});
const ys=Array.from({length:OH},(_,i)=>{const f=clip((i+.5)/S-.5,0,H-1),n=Math.floor(f);return [clip(n-1,0,H-1)*W,n*W,clip(n+1,0,H-1)*W,clip(n+2,0,H-1)*W,f-n]});
function render(d){const a=d.grid,span=Math.max(1,d.max-d.min),mode=el('mode').value;for(let y=0;y<OH;y++){const [r0,r1,r2,r3,ty]=ys[y];for(let x=0;x<OW;x++){const [c0,c1,c2,c3,tx]=xs[x];const b=a[r1+c1],c=a[r1+c2],e=a[r2+c1],f=a[r2+c2];let v;if(mode==='native')v=a[Math.floor(y/S)*W+Math.floor(x/S)];else if(mode==='linear')v=(b+(c-b)*tx)*(1-ty)+(e+(f-e)*tx)*ty;else{const row=r=>cubic(a[r+c0],a[r+c1],a[r+c2],a[r+c3],tx);v=clip(cubic(row(r0),row(r1),row(r2),row(r3),ty),Math.min(b,c,e,f),Math.max(b,c,e,f));}const k=clip((v-d.min)/span*4,0,4),i=Math.min(3,Math.floor(k)),t=k-i,p=(y*OW+x)*4;for(let j=0;j<3;j++)img.data[p+j]=pal[i][j]+(pal[i+1][j]-pal[i][j])*t;img.data[p+3]=255;}}ctx.putImageData(img,0,0);const x=d.x*S+S/2,y=d.y*S+S/2;ctx.strokeStyle='white';ctx.lineWidth=1.5;ctx.beginPath();ctx.moveTo(x-9,y);ctx.lineTo(x+9,y);ctx.moveTo(x,y-9);ctx.lineTo(x,y+9);ctx.stroke();for(const k of ['min','avg','max'])el(k).textContent=fmt(d[k]);el('lo').textContent=fmt(d.min);el('hi').textContent=fmt(d.min+span);}
async function refresh(){try{const r=await fetch('/frame',{cache:'no-store'});if(!r.ok)throw Error(await r.text());const d=await r.json();if(d.grid.length!==4960||!d.grid.every(Number.isFinite))throw Error('Quadro invalido');last=d;render(d);el('status').textContent='Sensor ativo | ponto mais quente: ('+d.x+', '+d.y+')';}catch(e){last=null;el('status').textContent='Sem quadro atual: '+e.message;ctx.clearRect(0,0,OW,OH);for(const id of ['min','max','avg','lo','hi'])el(id).textContent='--';}finally{setTimeout(refresh,300);}}
el('mode').onchange=()=>{if(last)render(last)};refresh();
</script></body></html>)HTML";

// PCB Rev.C: DN1/U1, conforme SYNAPSEA_Pinagem_Termica_Benafle.txt.
// ILI9341 assumido conforme esquematico; conferir modulo fisico.
#include <SPI.h>
#include <Adafruit_GFX.h>
#include <Adafruit_ILI9341.h>
// Habilite SOMENTE depois de verificar MISO compartilhado e GPIO48/LED onboard.
#if ENABLE_TOUCH
#include <XPT2046_Touchscreen.h>
#endif

// GPIO8 e apenas entrada. Backlight controlado pela chave/MOSFET da PCB.
// TOUCH_IRQ (SDA): nao utilizado. Sem SD. Nunca reconfigure o SPI2 da camera.
SPIClass lcdSPI(HSPI); // SPI3 no ESP32-S3; FSPI = SPI2 reservado a SenXor.
Adafruit_ILI9341 tft(&lcdSPI,TFT_DC,TFT_CS,TFT_RST);
#if ENABLE_TOUCH
XPT2046_Touchscreen touch(TOUCH_CS); // polling, sem IRQ
#endif
constexpr int MW=240,MH=186,MY=28;
constexpr uint16_t BLACK=0x0000,WHITE=0xFFFF,MUTED=0xBDF7,TEAL=0x5FBD;
static uint16_t rowPixels[MW]; // buffer de linha, sem framebuffer extra na RAM
static uint16_t palette[256];
static bool displayOK=false, staleShown=false;
static uint32_t lastDraw=0;
static int mode=0; // 0 bicubica, 1 bilinear, 2 original
static bool forceDraw=true;
const char* modeName(){return mode==0?"BICUBICA":mode==1?"BILINEAR":"ORIGINAL";}
void nextMode(){mode=(mode+1)%3;forceDraw=true;}
float cubic(float a,float b,float c,float d,float t){return b+0.5f*t*(c-a+t*(2*a-5*b+4*c-d+t*(3*(b-c)+d-a)));}
float samplePixel(int x,int y){return latest[constrain(y,0,H-1)*W+constrain(x,0,W-1)];}
float interpPixel(int x,int y){
  if(mode==2)return latest[(y/3)*W+x/3];
  float fx=constrain((x+0.5f)/3.0f-0.5f,0.0f,float(W-1));
  float fy=constrain((y+0.5f)/3.0f-0.5f,0.0f,float(H-1));
  int ix=(int)fx,iy=(int)fy;float tx=fx-ix,ty=fy-iy;
  float a=samplePixel(ix,iy),b=samplePixel(ix+1,iy),c=samplePixel(ix,iy+1),d=samplePixel(ix+1,iy+1);
  if(mode==1)return (a+(b-a)*tx)*(1-ty)+(c+(d-c)*tx)*ty;
  float v[4];for(int r=-1;r<=2;r++)v[r+1]=cubic(samplePixel(ix-1,iy+r),samplePixel(ix,iy+r),samplePixel(ix+1,iy+r),samplePixel(ix+2,iy+r),tx);
  // Limita overshoot: nao inventa extremos entre amostras vizinhas.
  return constrain(cubic(v[0],v[1],v[2],v[3],ty),fminf(fminf(a,b),fminf(c,d)),fmaxf(fmaxf(a,b),fmaxf(c,d)));
}
void buildPalette(){
  const uint8_t p[5][3]={{0,0,51},{83,33,151},{208,53,114},{255,146,48},{255,249,176}};
  for(int i=0;i<256;i++){float v=i*4.0f/255;int j=min((int)v,3);float t=v-j;uint8_t r=lroundf(p[j][0]+(p[j+1][0]-p[j][0])*t),g=lroundf(p[j][1]+(p[j+1][1]-p[j][1])*t),b=lroundf(p[j][2]+(p[j+1][2]-p[j][2])*t);palette[i]=tft.color565(r,g,b);}
}
void textAt(int x,int y,const char* s,uint16_t color,uint8_t size){tft.setCursor(x,y);tft.setTextColor(color);tft.setTextSize(size);tft.print(s);}
void header(){tft.fillScreen(BLACK);textAt(8,5,"SYNAPSEA",TEAL,2);textAt(174,10,"80 x 62",MUTED,1);tft.drawFastHLine(0,24,240,TEAL);textAt(8,308,"SUPERFICIE | EXPERIMENTAL",MUTED,1);}
void unavailable(const char* message){tft.fillRect(0,MY,240,276,BLACK);textAt(8,104,"SEM QUADRO TERMICO",WHITE,1);textAt(8,121,message,MUTED,1);staleShown=true;}
void drawThermal(){
  const float span=fmaxf(tmax-tmin,1.0f);
  // Escreve linhas RGB565 em bloco; evita 44.640 transacoes SPI individuais.
  tft.startWrite();tft.setAddrWindow(0,MY,MW,MH);
  for(int y=0;y<MH;y++){
    for(int x=0;x<MW;x++)rowPixels[x]=palette[constrain((int)lroundf((interpPixel(x,y)-tmin)*255/span),0,255)];
    tft.writePixels(rowPixels,MW,true,false);
  }
  tft.endWrite();
  int hx=(hot%W)*3+1,hy=MY+(hot/W)*3+1;
  tft.drawFastHLine(max(0,hx-5),hy,min(239,hx+5)-max(0,hx-5)+1,WHITE);
  tft.drawFastVLine(hx,max(MY,hy-5),min(MY+MH-1,hy+5)-max(MY,hy-5)+1,WHITE);
  for(int x=0;x<MW;x++)tft.drawFastVLine(x,219,8,palette[x*255/239]);
  tft.fillRect(0,229,240,75,BLACK);char buf[36];
  snprintf(buf,sizeof(buf),"%.1f C",tmin);textAt(5,230,buf,MUTED,1);
  snprintf(buf,sizeof(buf),"%.1f C",tmin+span);textAt(184,230,buf,MUTED,1);
  textAt(7,247,"MIN",MUTED,1);textAt(86,247,"MEDIA",MUTED,1);textAt(167,247,"MAX",TEAL,1);
  snprintf(buf,sizeof(buf),"%.1f",tmin);textAt(7,260,buf,WHITE,2);
  snprintf(buf,sizeof(buf),"%.1f",tavg);textAt(86,260,buf,WHITE,2);
  snprintf(buf,sizeof(buf),"%.1f",tmax);textAt(167,260,buf,TEAL,2);
  snprintf(buf,sizeof(buf),"HOT %d,%d | %s",hot%W,hot/W,modeName());textAt(8,288,buf,MUTED,1);
  staleShown=false;forceDraw=false;lastDraw=millis();
}
void beginDisplay(){
  pinMode(PWR_SW,INPUT); // NUNCA OUTPUT/PWM; R3 externo faz pull-up.
  pinMode(TFT_CS,OUTPUT);digitalWrite(TFT_CS,HIGH);
  pinMode(TOUCH_CS,OUTPUT);digitalWrite(TOUCH_CS,HIGH);
  lcdSPI.begin(TFT_SCLK,TFT_MISO,TFT_MOSI,-1);
  tft.begin(10000000); // 10 MHz inicial (PCB Rev.C)
  tft.setRotation(0);tft.setTextWrap(false);buildPalette();header();
#if ENABLE_TOUCH
  touch.begin(lcdSPI); // 2 MHz por biblioteca; nao usa interrupcao.
#endif
#if ENABLE_NAV_BUTTON
  pinMode(BTN_NAV,INPUT_PULLUP); // so apos confirmar ausencia de conflito LED
#endif
  displayOK=true;unavailable("Aguardando sensor");
}
void pollControls(){
#if ENABLE_TOUCH
  // Um toque alterna o modo; nao usa coordenadas antes de calibrar o touch.
  static uint32_t lastPoll=0;static bool held=false;
  if(millis()-lastPoll>=80){lastPoll=millis();bool pressed=touch.touched();if(pressed&&!held)nextMode();held=pressed;}
#endif
#if ENABLE_NAV_BUTTON
  static bool raw=HIGH,stable=HIGH;static uint32_t changed=0;
  bool value=digitalRead(BTN_NAV);if(value!=raw){raw=value;changed=millis();}if(stable!=raw&&millis()-changed>=40){stable=raw;if(stable==LOW)nextMode();}
#endif
}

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
  beginDisplay();
  // These buffers hold CPU-converted temperatures. Reserve internal RAM for Wi-Fi and TLS.
  frame = static_cast<float*>(heap_caps_malloc_prefer(2 * N * sizeof(float), 2,
      MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT, MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT));
  if (!frame) {
    Serial.println("Memoria insuficiente para os quadros do MI0802.");
    return;
  }
  latest = frame + N;
  sensorOK = sensor.begin();
  if (!sensorOK) { Serial.printf("Falha MI0802: %s\n",sensor.error()); unavailable("Falha MI0802: veja Serial"); return; }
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
  if(displayOK){
    pollControls();
    if(ready && millis()-lastFrame<=5000){
      if(forceDraw || staleShown || millis()-lastDraw>=400)drawThermal();
    }else if(!staleShown){unavailable("Quadro indisponivel");}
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

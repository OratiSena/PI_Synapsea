// Synapsea - Plano B: display ILI9341 + XPT2046 em ESP32 DevKit convencional
// Interface preservada de Synapsea_Display_RevC: mapa 240x186, paleta, interpolacao
// bicubica limitada/bilinear/original, MIN/MEDIA/MAX e marcacao do ponto mais quente.
// Sem MI0802, sem WaveshareSenxor e sem PSRAM. Placa: "ESP32 Dev Module".
// Dados: SIMULACAO local (teste do display) ou GET /frame da Waveshare via Wi-Fi.
// Visualizacao experimental de temperatura superficial, nao clinica.
#include <Arduino.h>
#include <SPI.h>
#include <WiFi.h>
#include <math.h>
#include <Adafruit_GFX.h>
#include <Adafruit_ILI9341.h>
#include "PlanBConfig.h"
#include "SensorFrameHttp.h"
#if ENABLE_TOUCH
#include <XPT2046_Touchscreen.h>
#endif
#if __has_include("PlanBSecrets.local.h")
#include "PlanBSecrets.local.h"
#else
#include "PlanBSecrets.example.h"
#endif

constexpr int W=80,H=62,N=W*H; // contrato /frame do MI0802
constexpr bool SIMULATION=DATA_SOURCE==SOURCE_TEST;
// Dois quadros nativos (2 x 19,8 KB): o recebido so substitui o exibido apos validacao completa.
static float frameA[N],frameB[N];
static float* latest=frameA;   // quadro exibido
static float* incoming=frameB; // quadro em recepcao/geracao
static float tmin,tmax,tavg;
static int hot;
static bool ready=false,newFrame=false;
static uint32_t lastFrame=0,lastSerial=0,lastFetch=0;
static char waitReason[40]="Aguardando sensor";

// VSPI padrao do DevKit (18/19/23), compartilhado entre TFT e touch.
Adafruit_ILI9341 tft(&SPI,TFT_DC,TFT_CS,TFT_RST);
#if ENABLE_TOUCH
XPT2046_Touchscreen touch(TOUCH_CS); // polling, sem IRQ
#endif
constexpr int MW=240,MH=186,MY=28;
constexpr uint16_t BLACK=0x0000,WHITE=0xFFFF,MUTED=0xBDF7,TEAL=0x5FBD,ORANGE=0xFD20;
static uint16_t rowPixels[MW]; // buffer de linha, sem framebuffer extra na RAM
static uint16_t palette[256];
static bool staleShown=false;
static char shownReason[40]="";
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
void header(){
  tft.fillScreen(BLACK);textAt(8,5,"SYNAPSEA",TEAL,2);tft.drawFastHLine(0,24,240,TEAL);
  if(SIMULATION){textAt(180,10,"SIMULACAO",ORANGE,1);textAt(8,308,"SIMULACAO | NAO E MEDICAO",ORANGE,1);}
  else{textAt(174,10,"80 x 62",MUTED,1);textAt(8,308,"SUPERFICIE | EXPERIMENTAL",MUTED,1);}
}
void unavailable(const char* message){
  tft.fillRect(0,MY,240,276,BLACK);textAt(8,104,"SEM QUADRO TERMICO",WHITE,1);
  textAt(8,121,"Aguardando sensor...",MUTED,1);textAt(8,136,message,MUTED,1);
  strlcpy(shownReason,message,sizeof(shownReason));staleShown=true;
}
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
  // Selo sobre o mapa: dados sinteticos nunca podem parecer medicao.
  if(SIMULATION){tft.fillRect(4,MY+4,116,22,BLACK);tft.drawRect(4,MY+4,116,22,ORANGE);textAt(8,MY+7,"SIMULACAO",ORANGE,2);}
  for(int x=0;x<MW;x++)tft.drawFastVLine(x,219,8,palette[x*255/239]);
  tft.fillRect(0,229,240,75,BLACK);char buf[36];
  snprintf(buf,sizeof(buf),"%.1f C",tmin);textAt(5,230,buf,MUTED,1);
  snprintf(buf,sizeof(buf),"%.1f C",tmin+span);textAt(184,230,buf,MUTED,1);
  textAt(7,247,"MIN",MUTED,1);textAt(86,247,"MEDIA",MUTED,1);textAt(167,247,"MAX",TEAL,1);
  snprintf(buf,sizeof(buf),"%.1f",tmin);textAt(7,260,buf,WHITE,2);
  snprintf(buf,sizeof(buf),"%.1f",tavg);textAt(86,260,buf,WHITE,2);
  snprintf(buf,sizeof(buf),"%.1f",tmax);textAt(167,260,buf,TEAL,2);
  snprintf(buf,sizeof(buf),"HOT %d,%d | %s",hot%W,hot/W,modeName());textAt(8,288,buf,MUTED,1);
  staleShown=false;forceDraw=false;newFrame=false;lastDraw=millis();
}
void beginDisplay(){
  pinMode(TFT_CS,OUTPUT);digitalWrite(TFT_CS,HIGH);
  pinMode(TOUCH_CS,OUTPUT);digitalWrite(TOUCH_CS,HIGH); // touch fica mudo mesmo desabilitado
  SPI.begin(TFT_SCLK,TFT_MISO,TFT_MOSI,-1);
  tft.begin(TFT_SPI_HZ);
  tft.setRotation(0);tft.setTextWrap(false);buildPalette();header();
#if ENABLE_TOUCH
  touch.begin(SPI); // 2 MHz por biblioteca; nao usa interrupcao.
#endif
  unavailable(waitReason);
}
void pollControls(){
#if ENABLE_TOUCH
  // Um toque alterna o modo; nao usa coordenadas antes de calibrar o touch.
  static uint32_t lastPoll=0;static bool held=false;
  if(millis()-lastPoll>=80){lastPoll=millis();bool pressed=touch.touched();if(pressed&&!held)nextMode();held=pressed;}
#endif
}

// Mesma validacao do firmware do sensor: faixa -40..400 C e valores finitos.
bool analyzeFrame(const float* f,float& mn,float& mx,float& av,int& idx){
  mn=INFINITY;mx=-INFINITY;float sum=0;idx=0;
  for(int i=0;i<N;i++){
    float v=f[i];
    if(!isfinite(v)||v<-40.0f||v>400.0f)return false;
    if(v<mn)mn=v;
    if(v>mx){mx=v;idx=i;}
    sum+=v;
  }
  av=sum/N;return true;
}
void commitFrame(float mn,float mx,float av,int idx){
  float* shown=latest;latest=incoming;incoming=shown; // troca de ponteiros, sem memcpy
  tmin=mn;tmax=mx;tavg=av;hot=idx;
  lastFrame=millis();ready=true;newFrame=true;
}

// ---- Modo TESTE: matriz sintetica animada (gradiente + dois focos) ----
void simulateFrame(){
  const float t=millis()/1000.0f;
  const float cx=40+22*sinf(t*0.7f),cy=31+14*sinf(t*0.45f+1.0f);
  for(int y=0;y<H;y++)for(int x=0;x<W;x++){
    float dx=x-cx,dy=y-cy,ex=x-15,ey=y-48;
    incoming[y*W+x]=30.0f+3.0f*x/W+6.0f*expf(-(dx*dx+dy*dy)/60.0f)
                    +2.5f*expf(-(ex*ex+ey*ey)/30.0f)+0.15f*sinf(x*0.9f+y*0.7f);
  }
  float mn,mx,av;int idx;
  if(analyzeFrame(incoming,mn,mx,av,idx))commitFrame(mn,mx,av,idx);
}

// ---- Modo HTTP REAL: GET /frame com parser em fluxo ----
void setReason(const char* r){strlcpy(waitReason,r,sizeof(waitReason));}
void fetchFrame(){
  if(!SENSOR_AP_PASSWORD[0]){setReason("Configure PlanBSecrets.local.h");return;}
  if(WiFi.status()!=WL_CONNECTED){setReason("Wi-Fi: conectando ao sensor");return;}
  WiFiClient client;
  if(!client.connect(SENSOR_FRAME_HOST,SENSOR_FRAME_PORT,(int32_t)HTTP_TIMEOUT_MS)){setReason("Sensor nao responde (HTTP)");return;}
  client.print("GET /frame HTTP/1.0\r\nHost: ");client.print(SENSOR_FRAME_HOST);
  client.print("\r\nConnection: close\r\n\r\n");
  HttpStream s(client,HTTP_TIMEOUT_MS);
  char line[96];
  if(!s.line(line,sizeof(line))){setReason("Sem resposta do sensor");return;}
  int status=0;sscanf(line,"HTTP/%*s %d",&status);
  while(s.line(line,sizeof(line))&&line[0]){} // descarta cabecalhos
  if(status!=200){
    // 503: sensor sem quadro valido (texto curto); 404: cliente fora do AP do sensor.
    char body[28]={0};int n=0,ch;
    while(n<27&&(ch=s.get())>=0)if(ch>=32&&ch<127)body[n++]=ch;
    snprintf(waitReason,sizeof(waitReason),"HTTP %d %s",status,status==404?"fora do AP":body);
    return;
  }
  float mn=NAN,mx=NAN,av=NAN;int hx=-1,hy=-1;
  bool ok=parseFrame(s,incoming,N,mn,mx,av,hx,hy);
  client.stop();
  float cmn,cmx,cav;int cidx;
  if(!ok||hx<0||hx>=W||hy<0||hy>=H||!(mn<=mx)||!analyzeFrame(incoming,cmn,cmx,cav,cidx)){setReason("Quadro invalido recebido");return;}
  setReason("Aguardando sensor");
  commitFrame(mn,mx,av,hy*W+hx); // valores oficiais calculados pelo sensor
}
void beginNetwork(){
  if(SIMULATION||!SENSOR_AP_PASSWORD[0])return;
  WiFi.persistent(false);WiFi.mode(WIFI_STA);WiFi.setSleep(false);WiFi.setAutoReconnect(true);
  WiFi.begin(SENSOR_AP_SSID,SENSOR_AP_PASSWORD);
  Serial.printf("Conectando ao AP %s...\n",SENSOR_AP_SSID);
}

void setup(){
  Serial.begin(115200);
  delay(500);
  Serial.println("\nSYNAPSEA - DISPLAY PLANO B (ESP32 DevKit)");
  Serial.printf("Fonte: %s | Heap livre: %u bytes | PSRAM: %u bytes\n",
                SIMULATION?"SIMULACAO":"HTTP REAL",(unsigned)ESP.getFreeHeap(),(unsigned)ESP.getPsramSize());
  beginDisplay();
  beginNetwork();
}

void loop(){
  pollControls();
  if(SIMULATION){if(millis()-lastFetch>=500){lastFetch=millis();simulateFrame();}}
  else if(millis()-lastFetch>=HTTP_POLL_MS){lastFetch=millis();fetchFrame();}
  if(ready&&millis()-lastFrame<=FRAME_STALE_MS){
    if(forceDraw||staleShown||(newFrame&&millis()-lastDraw>=400))drawThermal();
  }else if(!staleShown||strcmp(shownReason,waitReason)){unavailable(waitReason);}
  if(millis()-lastSerial>=1000){
    lastSerial=millis();
    if(ready&&millis()-lastFrame<=FRAME_STALE_MS)
      Serial.printf("%sMIN %.2f C | MEDIA %.2f C | MAX %.2f C | HOT (%d,%d) | %s\n",
                    SIMULATION?"[SIMULACAO] ":"",tmin,tavg,tmax,hot%W,hot/W,modeName());
    else Serial.printf("Aguardando sensor: %s | Wi-Fi %d\n",waitReason,(int)WiFi.status());
  }
  delay(1);
}

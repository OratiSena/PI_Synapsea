#pragma once

// Leitura em fluxo de GET /frame (contrato do firmware Synapsea_Sensor/RevC).
// O JSON (~35 KB) nunca e armazenado: os numeros vao direto para o quadro em recepcao.
#include <Arduino.h>
#include <WiFi.h>
#include <math.h>

struct HttpStream {
  WiFiClient& client;uint32_t deadline;uint8_t buf[512];int len=0,pos=0;
  HttpStream(WiFiClient& c,uint32_t timeout):client(c),deadline(millis()+timeout){}
  int get(){
    while(pos>=len){
      if((int32_t)(millis()-deadline)>0)return -1;
      int a=client.available();
      if(a>0){len=client.read(buf,min(a,(int)sizeof(buf)));pos=0;if(len<0)len=0;}
      else if(!client.connected())return -1;
      else delay(1);
    }
    return buf[pos++];
  }
  bool line(char* out,size_t size){ // linha de cabecalho sem \r\n; trunca o excesso
    size_t n=0;int ch;
    while((ch=get())>=0&&ch!='\n'){if(ch!='\r'&&n+1<size)out[n++]=ch;}
    out[n]=0;return ch=='\n';
  }
};
static inline bool space(int ch){return ch==' '||ch=='\n'||ch=='\r'||ch=='\t';}
static inline int skipSpace(HttpStream& s,int ch){while(space(ch))ch=s.get();return ch;}
// ch entra com o primeiro caractere do numero e sai com o primeiro apos ele (sem espacos).
static inline bool readNumber(HttpStream& s,int& ch,float& out){
  char tok[24];int n=0;
  while(ch>='0'&&ch<='9'||ch=='-'||ch=='+'||ch=='.'||ch=='e'||ch=='E'){if(n>=23)return false;tok[n++]=ch;ch=s.get();}
  if(!n)return false;
  tok[n]=0;char* end;out=strtof(tok,&end);ch=skipSpace(s,ch);
  return *end==0&&isfinite(out);
}
static inline bool parseFrame(HttpStream& s,float* grid,int cells,float& mn,float& mx,float& av,int& hx,int& hy){
  int ch=skipSpace(s,s.get());if(ch!='{')return false;
  uint8_t seen=0;
  for(;;){
    ch=skipSpace(s,s.get());if(ch!='"')return false;
    char key[16];int k=0;
    while((ch=s.get())!='"'){if(ch<0||k>=15)return false;key[k++]=ch;}
    key[k]=0;
    if(skipSpace(s,s.get())!=':')return false;
    ch=skipSpace(s,s.get());
    if(!strcmp(key,"grid")){
      if(ch!='[')return false;
      int count=0;ch=skipSpace(s,s.get());
      while(ch!=']'){
        float v;if(count>=cells||!readNumber(s,ch,v))return false;
        grid[count++]=v;
        if(ch==',')ch=skipSpace(s,s.get());else if(ch!=']')return false;
      }
      if(count!=cells)return false;
      seen|=32;ch=skipSpace(s,s.get());
    }else{
      float v;if(!readNumber(s,ch,v))return false;
      if(!strcmp(key,"min")){mn=v;seen|=1;}
      else if(!strcmp(key,"max")){mx=v;seen|=2;}
      else if(!strcmp(key,"avg")){av=v;seen|=4;}
      else if(!strcmp(key,"x")){hx=(int)v;seen|=8;}
      else if(!strcmp(key,"y")){hy=(int)v;seen|=16;}
      // Outras chaves numericas sao ignoradas (compatibilidade futura).
    }
    if(ch=='}')return seen==63;
    if(ch!=',')return false;
  }
}

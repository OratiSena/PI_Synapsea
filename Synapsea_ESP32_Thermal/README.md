# Synapsea — módulo térmico ESP32-S3

Protótipo acadêmico de termografia superficial, não validado para diagnóstico clínico.

## Arquivos
- `Synapsea_Sensor/`: firmware de referência da aquisição MI0802 e comunicação local, utilizado nos testes com o Thermal Studio. 
- `Synapsea_Display_RevC/`: firmware de desenvolvimento para ILI9341 e PCB Rev.C; validação física e adaptação Suave HD pendentes.
- `SYNAPSEA_Pinagem_Termica_Benafle.txt`: referência elétrica Rev.C; observar pendências de validação.

## Dependências
- Arduino IDE; Arduino-ESP32 3.3.12 (referência dos sketches); ESP32S3 Dev Module, OPI PSRAM, Arduino Runs On Core 1, USB CDC On Boot Enabled.
- [WaveshareSenxor v0.1.1](https://github.com/will-rigby/ESP32-Thermal-Security-Camera/tree/main/libraries/WaveshareSenxor): adaptador de terceiros; obter na origem e respeitar os avisos de licença do fabricante. Não redistribuído neste pacote.
- Display: Adafruit GFX Library e Adafruit ILI9341.

## Uso local
Abrir somente um sketch por vez no Arduino IDE. Selecionar a porta USB, compilar e gravar. Configurar uma senha própria para o ponto de acesso antes da compilação. O código publicado contém uma senha de exemplo, não uma credencial privada. Conectar à rede Synapsea-Termico e executar o Thermal Studio 3.1 ou acessar http://192.168.4.1. O endpoint `/frame` fornece 4.960 temperaturas em ordem de linhas, além das estatísticas e coordenadas do hotspot. A interpolação Suave HD é executada no computador; não está portada para o TFT.

## Limitações e integração
O sensor mede temperatura superficial. O TFT, alimentação, touch e botão exigem validação física conforme a documentação Rev.C. O SaaS ainda precisa aceitar a matriz 62 × 80 e implementar comunicação autenticada por HTTPS. Não publicar credenciais ou dados de pacientes. Não há alegação de certificação ou conformidade ISO/IEC.

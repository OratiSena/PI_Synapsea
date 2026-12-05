# Synapsea Display — Plano B (ESP32 DevKit)

Solução provisória enquanto a PCB Rev.F não é fabricada. O hardware térmico fica dividido em duas placas:

- **Waveshare ESP32-S3 + MI0802**: aquisição e envio ao SaaS. Firmware original, **sem alterações**.
- **ESP32 DevKit convencional (este sketch)**: somente o TFT ILI9341 2,4" e o touch XPT2046.

A interface é a mesma do `Synapsea_Display_RevC`: tela vertical 240 × 320, mapa 240 × 186 (3× o 80 × 62 nativo), paleta, interpolação bicúbica limitada/bilinear/original, MIN/MÉDIA/MÁX e mira no ponto mais quente. MI0802, WaveshareSenxor, PSRAM e opções do ESP32-S3 foram removidos.

## Arquivos

| Arquivo | Função |
|---|---|
| `Synapsea_Display_PlanB.ino` | Display, interface, modo TESTE e cliente HTTP |
| `PlanBConfig.h` | Fonte de dados (TESTE/HTTP), touch, pinagem, tempos do HTTP |
| `SensorFrameHttp.h` | Leitura em fluxo do JSON de `GET /frame` |
| `PlanBSecrets.example.h` | Modelo para `PlanBSecrets.local.h` (senha do AP, fora do Git) |

## Pinagem (montagem atual — não alterar)

| Display | DevKit | | Touch | DevKit |
|---|---|---|---|---|
| VCC / LED | 3V3 | | T_CLK | GPIO18 |
| GND | GND | | T_CS | GPIO33 |
| CS | GPIO27 | | T_DIN | GPIO23 |
| RESET | GPIO25 | | T_DO | GPIO19 |
| DC | GPIO26 | | T_IRQ | não conectado |
| SDI (MOSI) | GPIO23 | | | |
| SCK | GPIO18 | | | |
| SDO (MISO) | GPIO19 | | | |

TFT e touch compartilham o VSPI (18/19/23) com CS independentes. O touch é lido por polling.

## Arduino IDE

- Placa: **ESP32 Dev Module** (core `esp32` da Espressif 3.x; compilado com 3.3.8).
- PSRAM: **Disabled**. Partition Scheme: Default 4MB. Upload: 921600 (reduza para 115200 se falhar).
- Bibliotecas (Gerenciador de Bibliotecas): **Adafruit ILI9341**, **Adafruit GFX Library** (+ Adafruit BusIO). Com touch: **XPT2046_Touchscreen** (Paul Stoffregen).
- Não precisa da biblioteca `SynapseaThermalNetwork` nem da `WaveshareSenxor`.

Arduino CLI (a partir desta pasta):

```powershell
arduino-cli compile --fqbn esp32:esp32:esp32 .
arduino-cli upload  --fqbn esp32:esp32:esp32 -p COMx .
```

Uso de memória medido: ~88 KB de RAM global (dois quadros float de 19,8 KB + buffer de linha RGB565), ~240 KB livres.

## Etapa 1 — validar o display (modo TESTE, padrão)

`PlanBConfig.h`: `DATA_SOURCE SOURCE_TEST` e `ENABLE_TOUCH 0`.

Esperado na tela: cabeçalho SYNAPSEA, selo laranja **SIMULACAO** sobre o mapa e no cabeçalho, rodapé "SIMULACAO | NAO E MEDICAO", um foco quente se movendo com a mira branca e os valores MIN/MÉDIA/MÁX atualizando. O Serial Monitor (115200) mostra linhas com o prefixo `[SIMULACAO]`.

Problemas comuns:
- Tela branca: confira DC/RESET/CS e alimentação 3V3; teste `TFT_SPI_HZ` em 4000000.
- Imagem espelhada ou girada: o sketch usa `setRotation(0)`, como na Rev.C.
- Depois de validar o display, teste o touch com `ENABLE_TOUCH 1`: cada toque alterna BICUBICA → BILINEAR → ORIGINAL. Em alguns módulos o SDO do ILI9341 não libera o MISO; se o touch não responder, desconecte o SDO do display (o sketch não lê do TFT).

## Etapa 2 — modo HTTP REAL (preparado, ainda não validado em bancada)

1. Na Waveshare, a senha do ponto de acesso `Synapsea-Termico` já deve ter sido definida (`setup <senha>` via serial).
2. Copie `PlanBSecrets.example.h` para `PlanBSecrets.local.h` e preencha `SENSOR_AP_PASSWORD`.
3. Em `PlanBConfig.h`, use `DATA_SOURCE SOURCE_HTTP`.

O DevKit entra no AP da Waveshare como cliente e consulta `http://192.168.4.1/frame` uma vez por segundo. Isso é necessário porque o firmware original só responde `/frame` a clientes do próprio AP (`network.onAccessPoint()`). O firmware da Waveshare não precisa de alteração.

Garantias do modo real:
- O código de simulação nunca é chamado; não há selo SIMULACAO.
- O JSON é lido em fluxo, direto para um quadro de recepção. O quadro exibido só é trocado após validar as 4.960 temperaturas (faixa de −40 a 400 °C) e os campos `min`, `max`, `avg`, `x` e `y`.
- Sem quadro válido há mais de 5 s, a tela mostra "SEM QUADRO TERMICO / Aguardando sensor..." e o motivo: Wi-Fi, sensor sem resposta, `HTTP 503` (sensor sem quadro), `HTTP 404 fora do AP` ou quadro inválido.

Pendências de validação física: estabilidade do AP da Waveshare durante a apresentação, alcance do Wi-Fi e tempo de resposta com o Thermal Studio conectado ao mesmo AP.

Temperatura superficial experimental, sem validação clínica.

# Synapsea — módulo térmico ESP32-S3

Protótipo acadêmico de termografia superficial, não validado para diagnóstico clínico.

## Arquivos
- `Synapsea_Sensor/`: firmware de referência da aquisição MI0802 e comunicação local, utilizado nos testes com o Thermal Studio.
- `Synapsea_Display_RevC/`: firmware para a Rev.C com ILI9341. `RevCHardware.h` reúne as opções de touch, botão, pinagem e núcleos. A validação física da Rev.C é posterior ao teste USB-C.
- `libraries/SynapseaThermalNetwork/`: portal Wi-Fi, reconexão, provisionamento, autenticação, HTTPS e fila em PSRAM usados pelos dois sketches. O módulo recebe um quadro nativo e não controla o sensor ou o TFT.
- `SYNAPSEA_Pinagem_Termica_Benafle.txt`: referência elétrica Rev.C; observar pendências de validação.

## Dependências
- Arduino IDE; Arduino-ESP32 3.3.12 (referência dos sketches); ESP32S3 Dev Module, OPI PSRAM, Arduino Runs On Core 1, USB CDC On Boot Enabled.
- [WaveshareSenxor v0.1.1](https://github.com/will-rigby/ESP32-Thermal-Security-Camera/tree/main/libraries/WaveshareSenxor): adaptador de terceiros; obter na origem e respeitar os avisos de licença do fabricante. Não redistribuído neste pacote.
- Display: Adafruit GFX Library e Adafruit ILI9341.

## Compilação

Na raiz do repositório, use a biblioteca compartilhada nos dois builds:

```powershell
$networkLibrary = (Resolve-Path 'Synapsea_ESP32_Thermal/libraries/SynapseaThermalNetwork').Path
$boardOptions = 'esp32:esp32:esp32s3:PSRAM=opi,LoopCore=1,USBMode=hwcdc,CDCOnBoot=cdc'
arduino-cli compile --fqbn $boardOptions --library $networkLibrary Synapsea_ESP32_Thermal/Synapsea_Sensor
arduino-cli compile --fqbn $boardOptions --library $networkLibrary Synapsea_ESP32_Thermal/Synapsea_Display_RevC
```

Na Arduino IDE, instale o diretório `SynapseaThermalNetwork` como biblioteca local de sketches. Ajuste as opções de PSRAM, USB e flash ao módulo efetivamente instalado. A serial atende ao provisionamento inicial e ao diagnóstico. Wi-Fi, credenciais e ativação ficam na NVS da placa e são recuperados no boot.

## Uso local

Os dois sketches aceitam provisionamento inicial pela serial a 115200 baud, com terminador de nova linha. Antes de entregar uma placa, defina uma senha única para o ponto de acesso com `setup <senha de 12 a 63 caracteres ASCII sem espaços>`. Use um terminal sem eco ou histórico para os comandos com segredos; entregue a senha do ponto de acesso ao responsável pela placa por um canal local. Esse passo é feito uma vez por placa.

Para trocar de rede pelo celular, desligue e religue a alimentação, entre no Wi-Fi protegido `Synapsea-Termico` e abra `http://192.168.4.1/wifi` no navegador. A janela de configuração fica aberta por dois minutos enquanto a placa estiver conectada à rede salva e também abre automaticamente se a conexão cair. Mantenha o celular ligado ao ponto de acesso se o sistema avisar que ele está sem internet. Envie o SSID e a senha da nova rede de 2,4 GHz. O ESP32 testa a conexão antes de gravar e, em caso de falha, mantém a última rede válida e volta a tentar conectá-la. O ponto de acesso pode mudar de canal no teste. Se o celular se desconectar, volte a `Synapsea-Termico` e atualize a página.

O SSID e a senha ficam na NVS do Wi-Fi, separada da configuração do SaaS. Trocar a rede preserva o ID da placa, o token, a URL HTTPS e a autorização de envio. O formulário só aceita alterações pelo ponto de acesso e pela origem local. Enquanto ele estiver ativo, a prévia térmica e `/frame` também ficam disponíveis nesse endereço. Os comandos seriais `portal` e `forget` ficam disponíveis para manutenção; a operação normal e a troca de rede funcionam pelo celular.

## Envio autônomo

Forneça o certificado CA público de confiança do servidor em um arquivo local `TelemetryCA.local.h` ao lado do sketch, definindo `static constexpr char SYNAPSEA_TELEMETRY_CA[]` com a CA em PEM. Configure a PCB previamente no SaaS e grave URL HTTPS, Device ID e token via USB com `saas <URL HTTPS> <Device ID> <Device Token>`. Use `saas-on` para habilitar os envios, inclusive após reiniciar, e `saas-off` para impedir novos envios. Uma requisição já iniciada pode terminar. O provisionamento fica em NVS e o firmware não ecoa seus valores. A proteção contra extração física depende da configuração de criptografia da flash/NVS da placa.

O dispositivo espera conexão Wi-Fi e relógio sincronizado antes de enviar. A cadência mínima é dois segundos. Em caso de falha, descarta o quadro tentado e amplia o intervalo até um minuto. O buffer comporta um quadro e não há fila em flash. Em bancada, use um endpoint HTTPS de teste com a CA correspondente. O modo autônomo do sensor não deve rodar junto com o envio do Studio para a mesma PCB.

## Limitações

O sensor mede temperatura superficial. A interpolação Suave HD continua no computador. TFT, alimentação, touch, estabilidade Wi-Fi e qualidade das medidas precisam de validação física na respectiva revisão de placa. Nenhum resultado representa validação clínica.
# Perfil de compilação da PCB Rev.C

Para a primeira programação da Rev.C, confirme pelo menos 4 MB de flash e PSRAM OPI. Compile `Synapsea_Display_RevC` com `esp32:esp32:esp32s3:PSRAM=opi,CDCOnBoot=cdc,PartitionScheme=min_spiffs` e a biblioteca local `libraries/SynapseaThermalNetwork`. O perfil fornece dois slots OTA de 1.966.080 bytes e mantém as áreas de NVS e metadados OTA nos offsets padrão. O mapa desloca o segundo slot e a área SPIFFS. Na primeira instalação numa Rev.C, grave o mapa junto com o firmware. Para uma placa já em uso, verifique antes o layout existente e preserve seus dados.

O perfil de bancada `Synapsea_Sensor` continua com a partição original. Na atualização da bancada, grave apenas a aplicação se o mapa existente já corresponder ao do build.

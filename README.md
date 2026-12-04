
<div align="center">

# SYNAPSEA

### Sistema Inteligente de Monitoramento de Sinais Vitais

**Projeto Integrador — Engenharia da Computação**<br>
Centro Universitário Senac | 8º Semestre

![ESP32](https://img.shields.io/badge/ESP32-S3-E7352C?style=for-the-badge&logo=espressif&logoColor=white)
![Arduino](https://img.shields.io/badge/Arduino-C%2FC%2B%2B-00979D?style=for-the-badge&logo=arduino&logoColor=white)
![Go](https://img.shields.io/badge/Go-Backend-00ADD8?style=for-the-badge&logo=go&logoColor=white)
![JavaScript](https://img.shields.io/badge/JavaScript-Frontend-F7DF1E?style=for-the-badge&logo=javascript&logoColor=black)
![Status](https://img.shields.io/badge/Status-Em%20Desenvolvimento-2EA44F?style=for-the-badge)

---

**Sistemas embarcados • IoT • Processamento digital de imagens • HealthTech**

</div>

## 01. Sobre o projeto

O Synapsea é um protótipo acadêmico de monitoramento multiparamétrico de sinais vitais, desenvolvido no curso de Engenharia da Computação do Centro Universitário Senac.

O projeto integra sistemas embarcados, sensores, processamento digital de imagens, comunicação sem fio e uma plataforma SaaS, com o objetivo de centralizar a aquisição, visualização e acompanhamento de informações fisiológicas e térmicas.

Sua arquitetura modular permite a integração de diferentes dispositivos e a evolução independente dos componentes de hardware e software.

## 02. Objetivos

- Desenvolver um sistema embarcado de monitoramento multiparamétrico.
- Realizar aquisição e processamento de imagens térmicas.
- Disponibilizar informações por interfaces locais e remotas.
- Integrar hardware, firmware e software em uma arquitetura modular.
- Aplicar princípios de qualidade, segurança e gerenciamento de riscos.
- Desenvolver uma interface intuitiva e responsiva.

## 03. Arquitetura do sistema

```mermaid
flowchart TD
    A["Sensor térmico MI0802"] --> B["ESP32-S3"]
    B --> C["Processamento embarcado"]
    C --> D["Display TFT ILI9341"]
    B --> E["Comunicação Wi-Fi"]
    E --> F["Thermal Studio 3.1"]
    F --> G["Motor de processamento térmico"]
    E --> H["API Express / HTTPS na Vercel"]
    H --> I["PostgreSQL no Supabase"]
    I --> J["Dashboard SaaS"]
    K["Módulo de sinais vitais"] --> H
```

A arquitetura contempla três ambientes de visualização:

| Ambiente | Finalidade |
|---|---|
| Display TFT | Monitoramento embarcado |
| Thermal Studio | Visualização e processamento local |
| SaaS | Monitoramento e gerenciamento remoto |

O ESP32-S3 envia diretamente à API oficial. O [monitoramento no domínio oficial](https://synapsea-rho.vercel.app/pages/monitoring.html) foi validado com o MI0802 real. O Thermal Studio continua disponível para uso local independente. A PCB Rev.C ainda exige validação física.

## 04. Hardware

| Componente | Especificação |
|---|---|
| Microcontrolador | ESP32-S3 |
| Sensor térmico | MI0802 — Waveshare Thermal-45 |
| Resolução térmica nativa | 80 × 62 pixels |
| Pontos de medição | 4.960 por quadro |
| Display | TFT SPI ILI9341 — 2,4 polegadas |
| Resolução do display | 240 × 320 pixels |
| Touchscreen | XPT2046 |
| Conectividade | Wi-Fi |
| PCB térmica | Revisão C — EasyEDA |
| Sensor de sinais vitais | MAX30102 |

## 05. Processamento digital de imagens

O módulo térmico realiza a aquisição de uma matriz de 80 × 62 valores de temperatura superficial.

O Synapsea Thermal Studio utiliza técnicas de processamento digital de imagens para aprimorar a representação visual dos dados.

| Indicador | Valor |
|---|---:|
| Resolução nativa | 80 × 62 |
| Medições originais | 4.960 |
| Resolução visual interpolada | 960 × 744 |
| Pixels de visualização | 714.240 |
| Ampliação visual por dimensão | 12× |

### Técnicas utilizadas

- Interpolação bilinear.
- Interpolação bicúbica limitada.
- Interpolação cúbica monotônica.
- Interpolação adaptativa.
- Perfil de processamento Suave HD.
- Filtragem gaussiana, bilateral e de mediana.
- Filtragem espacial híbrida.
- Suavização temporal.
- Estabilização da escala térmica.

Os algoritmos de interpolação aprimoram a representação visual, mas não aumentam a resolução física ou a precisão metrológica do sensor.

As estatísticas térmicas são calculadas utilizando os valores originais adquiridos.

## 06. Synapsea Thermal Studio 3.1

O Thermal Studio é a aplicação de visualização e análise térmica local do projeto.

### Funcionalidades

- Visualização do mapa térmico em tempo real.
- Temperaturas mínima, média e máxima.
- Identificação do ponto mais quente.
- Seleção de região de interesse (ROI).
- Inspeção individual de pixels.
- Controle de interpolação e filtros.
- Paletas térmicas configuráveis.
- Escala térmica manual e automática.
- Gráficos de evolução temporal.
- Exportação de imagens PNG e histórico CSV.
- Interface responsiva com temas claro e escuro.
- Modo de demonstração com dados simulados identificados.

### Arquitetura de software

| Tecnologia | Responsabilidade |
|---|---|
| C/C++ | Firmware embarcado |
| Go | Servidor local e comunicação |
| JavaScript | Motor térmico e lógica da aplicação |
| HTML5 | Estrutura da interface |
| CSS3 | Identidade visual e responsividade |
| HTTP / JSON | Comunicação local |
| REST / HTTPS | Envio autônomo e monitoramento remoto |

O motor térmico é organizado de forma modular, permitindo seu reaproveitamento na plataforma SaaS.

## 07. PCB térmica — Rev.C

A PCB foi projetada no EasyEDA para integrar o módulo térmico, o display e os controles físicos.

| Função | GPIO |
|---|---:|
| SPI MOSI | 11 |
| SPI SCK | 12 |
| SPI MISO | 13 |
| TFT CS | 14 |
| TFT DC | 47 |
| TFT RESET | 39 |
| Touch CS | 42 |
| Botão de navegação | 48 |
| Leitura da chave backlight | 8 |

A arquitetura prevê barramentos SPI independentes para preservar a comunicação interna da câmera térmica.

A pinagem completa e as restrições elétricas estão disponíveis na documentação do firmware.

A montagem física, a alimentação e a integração simultânea dos periféricos devem ser validadas experimentalmente.

## 08. Organização do repositório

| Diretório | Descrição |
|---|---|
| [Synapsea_Thermal_Studio](./Synapsea_Thermal_Studio) | Software de visualização térmica |
| [Synapsea_ESP32_Thermal](./Synapsea_ESP32_Thermal) | Firmwares e documentação da PCB térmica |
| [SaaS_Site_App](./SaaS_Site_App) | Plataforma SaaS |
| [SaaS](./SaaS) | Componentes da plataforma |
| [Synapsea_ESP_AMG_MAX_Display](./Synapsea_ESP_AMG_MAX_Display) | Firmware multiparamétrico do projeto |

## 09. Instalação e execução

### Firmware térmico

1. Instalar o Arduino IDE.
2. Instalar o pacote de placas ESP32 da Espressif.
3. Instalar a biblioteca WaveshareSenxor conforme a documentação.
4. Selecionar a placa ESP32S3 Dev Module.
5. Configurar USB CDC On Boot e OPI PSRAM.
6. Abrir o firmware do sensor.
7. Configurar a senha local da rede Wi-Fi.
8. Compilar e gravar o firmware no dispositivo.

Consultar o README do módulo térmico para verificar as dependências e configurações específicas.

### Thermal Studio

1. Alimentar o módulo térmico.
2. Conectar o computador à rede Wi-Fi do dispositivo.
3. Executar o Thermal Studio no Windows.
4. Acessar a interface aberta automaticamente no navegador.

A visualização local não depende de conexão com a internet.

As instruções de compilação e testes estão disponíveis na documentação do código-fonte.

## 10. Integração com a plataforma SaaS

A integração remota envia os dados térmicos originais por HTTPS com autenticação individual da placa. O site oficial está em [synapsea-rho.vercel.app](https://synapsea-rho.vercel.app). Consulte a [continuidade](CONTINUIDADE_SYNAPSEA.md) para verificar qual versão está publicada.

O contrato de comunicação inclui:

- Identificação autenticada do dispositivo.
- Timestamp da aquisição.
- Matriz térmica de 62 linhas e 80 colunas.
- Temperaturas em graus Celsius.
- Estatísticas térmicas.
- Coordenadas do ponto mais quente.
- Tratamento de falhas e reconexão.

O Suave HD interpola apenas a imagem no navegador. A API aceita a matriz nativa MI0802 de 80 × 62 e mantém o formato legado AMG8833 de 8 × 8. A mínima, a média, a máxima e o ponto mais quente do MI0802 são calculados a partir dos valores nativos.

O Wi-Fi Manager salva a rede e permite recuperação por meio do AP protegido. O [manual](MANUAL_SYNAPSEA.md) orienta uso no celular, em hotspot de 2,4 GHz, pela internet e offline. Para manutenção, consulte a [pinagem e os perfis de firmware](Synapsea_ESP32_Thermal/README.md) e o plano de homologação e rollback no registro de continuidade.

## 11. Normas técnicas e boas práticas

O desenvolvimento do Synapsea considera referências normativas relacionadas à qualidade de software, segurança da informação, gerenciamento de riscos e dispositivos médicos.

| Referência | Aplicação ao projeto |
|---|---|
| ISO/IEC 25010:2023 | Qualidade de produto de software |
| ISO 14971:2019 | Gerenciamento de riscos de dispositivos médicos |
| ISO 13485:2016 | Sistemas de gestão da qualidade para dispositivos médicos |
| ISO/IEC 27001:2022 | Gestão da segurança da informação |
| IEC 62304 | Processos do ciclo de vida de software de dispositivos médicos |
| IEC 62366-1 | Engenharia de usabilidade |
| LGPD — Lei 13.709/2018 | Proteção de dados pessoais e informações de saúde |

### Princípios de engenharia

- Modularidade e manutenibilidade.
- Rastreabilidade do desenvolvimento.
- Versionamento de código-fonte.
- Testes e validação experimental.
- Preservação dos dados originais.
- Identificação de riscos.
- Segurança e privacidade por projeto.
- Usabilidade e clareza das informações.

As normas são utilizadas como referências de engenharia. O projeto não possui certificação formal ou comprovação de conformidade integral com essas normas.

## 12. Status do desenvolvimento

- [x] Aquisição térmica MI0802.
- [x] Comunicação local via Wi-Fi.
- [x] Visualização térmica no computador.
- [x] Interpolação e filtragem digital.
- [x] Thermal Studio 3.1.
- [x] Organização modular do código-fonte.
- [x] Documentação da pinagem Rev.C.
- [ ] Validação metrológica das temperaturas.
- [ ] Validação física do display e touchscreen.
- [x] Integração térmica com o SaaS validada no Preview com MI0802 real.
- [ ] Validação completa do sistema multiparamétrico.

## 13. Equipe de desenvolvimento

**Engenharia da Computação — Centro Universitário Senac**

- Benafle Soares da Hora
- Bruno Orati Sena
- João Pedro Ferreira Pellegrini
- Vitor Orati Sena
- Victor Eduardo Almeida Bispo

## 14. Considerações de segurança

O Synapsea é um protótipo desenvolvido para fins acadêmicos, experimentais e de pesquisa.

A câmera térmica mede temperaturas superficiais. O sistema não deve ser utilizado para diagnóstico médico ou tomada de decisões clínicas sem as validações, autorizações e certificações aplicáveis.

Não devem ser publicados no repositório dados reais de pacientes, senhas, tokens de acesso ou credenciais privadas.

As bibliotecas e dependências de terceiros permanecem sujeitas às respectivas licenças.

---

<div align="center">

**SYNAPSEA**

Engenharia, tecnologia e inovação aplicadas à saúde.

Centro Universitário Senac — 2026

</div>

# Synapsea Thermal Studio 3.1

Aplicativo local Windows x64. Conecte o PC ao Wi-Fi Synapsea-Termico, abra o EXE e mantenha o console aberto. O navegador acessa um servidor restrito a 127.0.0.1; o servidor consulta http://192.168.4.1/frame. Não requer Python ou internet. Feche o console para encerrar. Se o navegador não abrir, copie o endereço exibido no console. Modo demonstração usa dados simulados, separados da sessão real.

## Integração futura
- `web/engine.js`: módulo ES independente de DOM e rede; normalize aceita grid plano de 4960 valores ou 62 linhas de 80 colunas, ordem y*80+x, Celsius. Estatísticas recalculadas do grid recebido; filtros são só visuais.
- `web/app.js`: camada de interface, polling, histórico em memória, ROI, exportação. Separar o adaptador de aquisição do frontend SaaS e chamar o motor com quadros recebidos pela API autenticada. Não há transmissão ao SaaS nesta versão.
- `web/index.html` e `web/style.css`: interface responsiva, temas e controles.
- `main.go`: servidor local e proxy fixo para o sensor. Compilar: `GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o Synapsea_Thermal_Studio_3.1.exe main.go` (em Linux; no Windows usar variáveis equivalentes). Go 1.16+; sem dependências externas.
- A API anterior do SaaS precisa aceitar 80x62, coordenadas 0..79 e 0..61 e validar dados e identidade do dispositivo. Enviar só os valores nativos; não enviar os pixels interpolados. Usar HTTPS e autenticação de dispositivo, não expor o proxy local à internet.

## Limites
O perfil padrão Suave HD usa interpolação cúbica Hermite monótona separável, limitada ao intervalo local, filtro híbrido moderado (mediana para impulsos isolados e suavização gaussiana) e suavização temporal adaptativa. A interpolação adaptativa anterior foi corrigida: o peso horizontal agora utiliza a fração de posição, não o índice do quarto ponto. O perfil Bilinear clássico (1.0) recupera a interpolação e paleta da primeira versão, sem filtros, em resolução de saída 960×744. Pause um quadro para comparar perfis; o botão ↺ recupera os padrões Suave HD. Não aumenta a resolução física nem a precisão. A taxa de recepção HTTP pode incluir quadros repetidos porque o protocolo atual não traz identificador do quadro. Não há promessa de aumento de FPS. Temperaturas superficiais experimentais, sem validação clínica. Histórico em memória; exporte CSV se necessário.

## Validação
Execute `node test-engine.mjs` para verificar 25 combinações de filtros e modos, preservação dos dados originais, gradiente linear, borda monotônica, ausência de extrapolação, preenchimento RGBA e redução de impulso isolado. Testes usam dados sintéticos; qualidade visual, estabilidade térmica e desempenho com a câmera real precisam de validação física.

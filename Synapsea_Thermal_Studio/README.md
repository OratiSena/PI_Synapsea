# Synapsea Thermal Studio 3.1

Aplicativo local Windows x64. Conecte o PC ao Wi-Fi Synapsea-Termico, abra o EXE e mantenha o console aberto. O navegador acessa um servidor restrito a 127.0.0.1; o servidor consulta http://192.168.4.1/frame. Não requer Python ou internet. Feche o console para encerrar. Se o navegador não abrir, copie o endereço exibido no console. Modo demonstração usa dados simulados, separados da sessão real.

## Envio opcional ao SaaS

Configure as variáveis de ambiente na sessão do Studio. `SYNAPSEA_SAAS_URL` aceita HTTPS ou HTTP para endereço IP de loopback e usa `http://127.0.0.1:3001/api/temperature` por padrão. `SYNAPSEA_DEVICE_ID` e `SYNAPSEA_DEVICE_TOKEN` vêm do provisionamento de uma PCB térmica vinculada a paciente ou grupo. Use um mecanismo local para inserir o token no ambiente sem gravá-lo em scripts, histórico ou repositório.

O envio começa pausado. Use **Iniciar transmissão** no Viewer para liberar um POST por segundo, com uma requisição por vez. **Pausar transmissão** bloqueia novos envios e cancela a requisição em curso. O modo demonstração gera a imagem no navegador, sem solicitar quadros ao ESP32. O Viewer funciona localmente mesmo sem configurar o SaaS.

Compile com `go build -o Synapsea_Thermal_Studio_integrado.exe main.go` no diretório do Studio. Execute `go test main.go main_test.go` para testar a validação de quadros e a integração HTTP com um servidor de teste local. O módulo `web/engine.js` usa os 4.960 valores nativos, em ordem de linhas, para renderizar a imagem e as estatísticas.

## Limites
O perfil padrão Suave HD usa interpolação cúbica Hermite monótona separável, limitada ao intervalo local, filtro híbrido moderado (mediana para impulsos isolados e suavização gaussiana) e suavização temporal adaptativa. A interpolação adaptativa anterior foi corrigida: o peso horizontal agora utiliza a fração de posição, não o índice do quarto ponto. O perfil Bilinear clássico (1.0) recupera a interpolação e paleta da primeira versão, sem filtros, em resolução de saída 960×744. Pause um quadro para comparar perfis; o botão ↺ recupera os padrões Suave HD. Não aumenta a resolução física nem a precisão. A taxa de recepção HTTP pode incluir quadros repetidos porque o protocolo atual não traz identificador do quadro. Não há promessa de aumento de FPS. Temperaturas superficiais experimentais, sem validação clínica. Histórico em memória; exporte CSV se necessário.

## Validação
Execute `node test-engine.mjs` para verificar 25 combinações de filtros e modos, preservação dos dados originais, gradiente linear, borda monotônica, ausência de extrapolação, preenchimento RGBA e redução de impulso isolado. Testes usam dados sintéticos; qualidade visual, estabilidade térmica e desempenho com a câmera real precisam de validação física.

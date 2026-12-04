# Manual de utilização do protótipo Synapsea

## Ligar e visualizar a imagem local

1. Alimente o ESP32-S3 pelo USB-C com uma fonte USB ou power bank. O computador também pode fornecer alimentação. A aquisição e o envio são executados pelo firmware.
2. No celular, abra as configurações de Wi-Fi e conecte-se a **Synapsea-Termico** com a senha provisionada para a placa. Se o celular avisar que a rede está sem internet, selecione a opção de permanecer conectado.
3. Abra **http://192.168.4.1/**. A página apresenta a imagem, a escala, as temperaturas mínima, média e máxima e as coordenadas do ponto mais quente. As medições usam a matriz MI0802 de 80 × 62. A suavização só afeta a imagem.

Na versão originalmente validada, a rede local fecha após dois minutos quando o ESP32 está ligado a um Wi-Fi conhecido. Um ciclo de alimentação reabre a janela. O firmware de consolidação mantém o AP protegido ativo para permitir acesso local também quando o roteador está conectado, mas sem internet. Consulte o registro de continuidade para identificar qual versão está em serviço.

## Configurar outra rede ou recuperar a conexão

1. Entre em **Synapsea-Termico** e abra **http://192.168.4.1/wifi**.
2. Selecione a rede quando a busca estiver disponível ou digite o SSID exatamente como aparece. Use um Wi-Fi de **2,4 GHz** com senha de rede pessoal. Revise a senha com **Mostrar** antes de enviar, se o botão estiver disponível.
3. Toque em **Conectar**. Como o AP e o Wi-Fi externo compartilham o rádio, o celular pode precisar voltar à rede **Synapsea-Termico** durante a troca de canal.
4. Confira o resultado no portal e abra o Preview para verificar novos quadros. A placa só grava uma rede depois de conseguir associar-se a ela. Se a tentativa falhar, a última rede válida é mantida. Confirme SSID, faixa de 2,4 GHz, senha e alcance antes de repetir.

## Universidade e internet do celular

- **Universidade.** Para uma demonstração local, use a rede da própria placa e a página térmica. Para transmitir, use uma rede pessoal de 2,4 GHz cuja utilização seja autorizada. Redes com portal cativo ou autenticação empresarial 802.1X ficam fora do perfil de provisionamento atual.
- **Ponto de acesso móvel.** Configure o compartilhamento do celular com SSID e senha próprios. Selecione 2,4 GHz ou a opção de máxima compatibilidade quando disponível. Use outro celular para abrir o portal da placa se o aparelho que oferece o hotspot não puder entrar simultaneamente em outro Wi-Fi.
- **Monitoramento online.** Abra o [Preview Synapsea](https://synapsea-3bc7n0tv2-synapsea1.vercel.app/pages/monitoring.html) com as credenciais exclusivas de teste e selecione o dispositivo MI0802. Confira a atualização da imagem e do horário do quadro. O celular que acompanha o Preview precisa de acesso à internet.
- **Redes independentes.** No uso online, deixe a placa conectada ao roteador ou hotspot de 2,4 GHz já cadastrado. No celular que visualiza, fique no Wi-Fi convencional ou use 4G/5G e abra o site pelo navegador. Permaneça em `Synapsea-Termico` apenas ao configurar a rede, recuperar a conexão ou visualizar sem internet. O Preview protegido pode solicitar primeiro a autenticação da Vercel. Use uma conta autorizada para esse deployment e depois a conta de teste do Synapsea.
- **Sem internet.** A imagem local continua disponível pelo AP. O site mostra apenas o último quadro aceito até o envio ser restabelecido. A placa não reconstrói o histórico da indisponibilidade.

## Roteiro de aceitação física

1. Ligue numa fonte USB independente. Registre o horário de um quadro real no Preview e confira a imagem local pelo celular.
2. Desligue o USB-C por 10 segundos e religue na mesma fonte. Sem terminal, confirme que o Preview volta a receber quadros pela rede gravada.
3. Pelo portal, tente uma senha incorreta num segundo Wi-Fi de 2,4 GHz. Confirme a mensagem de falha e o retorno de quadros pela primeira rede. Repita com a senha correta e verifique associação, envio e persistência após outro ciclo de energia.
4. Interrompa a internet da segunda rede mantendo o roteador ligado. Confirme que a imagem local segue atualizando e verifique o retorno dos quadros online ao restaurar a internet.

## Migrar para a PCB Rev.C

Use o sketch `Synapsea_Display_RevC`, a configuração [RevCHardware.h](Synapsea_ESP32_Thermal/Synapsea_Display_RevC/RevCHardware.h) e a [referência de pinagem](Synapsea_ESP32_Thermal/SYNAPSEA_Pinagem_Termica_Benafle.txt). Antes de energizar, confira orientação dos conectores, continuidade, alimentação de 3,3 V e terra. O MI0802 usa as conexões internas do módulo Waveshare. O TFT ILI9341 usa SPI com GPIO11/12/13, CS 14, DC 47 e RESET 39. Valide em bancada o display e o backlight. Touch, IRQ e botão requerem validação física de pinagem e conflitos. GPIO8 permanece como entrada de leitura. Provisione uma credencial individual da API e uma senha de AP para cada placa instalada. Repita o roteiro físico acima antes de considerar a migração validada.
## Endereço oficial e manutenção

O [site oficial](https://synapsea-rho.vercel.app/pages/monitoring.html) usa login próprio do Synapsea. Antes de redirecionar a placa, confirme no [registro de continuidade](CONTINUIDADE_SYNAPSEA.md) que o firmware e a credencial individual do dispositivo estão liberados para o ambiente oficial. O roteiro abaixo continua válido para o Preview enquanto a placa estiver configurada para esse ambiente.

Use apenas o dispositivo e a conta restrita da demonstração durante a banca. Guarde credenciais fora do repositório. Para liberar a operação contínua, acompanhe a capacidade do banco e a frequência de gravação. Preserve o binário anterior e sua tabela de partições para recuperação.

# Continuidade do Synapsea

## Entrega de 4 de dezembro de 2026

Auditoria local e integração do Suave HD no SaaS. A branch ativa é `feature/synapsea-mi0802-integration` em `1e7f480`. As referências locais registravam `main` e `origin/main` em `1e7f480` e `origin/feature/thermal-studio` em `b8d6c75`. A auditoria usou os arquivos da versão funcional em modo de leitura.

## Arquitetura e auditoria

- Na integração funcional anterior, o MI0802 enviava quadros pelo ESP32 usando `/frame`. O Thermal Studio em Go encaminhava as leituras para a API Node.js, com persistência em MySQL. O servidor Go, o motor do Viewer e o firmware do sensor importados têm o mesmo SHA-256 dos respectivos arquivos na versão funcional.
- Na branch atual, o SaaS usa Express, `pg` e PostgreSQL. A conexão vem de `DATABASE_URL`. Para hosts Supabase reconhecidos, o backend usa o certificado CA configurado no repositório com validação TLS.
- A migration base define `temperature_readings` com grade nativa e grade visual em JSONB, estatísticas em DECIMAL, timestamp em TIMESTAMPTZ, hotspot em inteiros e chaves para dispositivo e paciente. A migration de dispositivos de grupo acrescenta `group_id` e índice por grupo, dispositivo e timestamp. As rotas de leitura aplicam o escopo do usuário.
- O POST térmico exige `X-Device-Id` e `X-Device-Token`. O middleware compara o hash da credencial, verifica a atribuição ativa a paciente ou grupo e o tipo térmico. O provisionamento de grupos gera 32 bytes aleatórios, entrega o token em hexadecimal e armazena seu hash. O Go importado ainda usa a URL local fixa e não envia os cabeçalhos.
- A rota térmica já tinha alterações locais de validação para 8×8 e 62×80, tolerância de 0,05 °C para estatísticas, grade visual 30×30 exclusiva do AMG8833 e alertas automáticos desativados para MI0802. O hotspot era validado por limites, com a correspondência ao máximo ainda pendente. Essas alterações foram preservadas.
- A busca estática nos diretórios importados não encontrou padrões de chave privada, token hexadecimal de 64 caracteres ou URI PostgreSQL autenticada. Ambos os sketches têm configuração de senha de ponto de acesso no código. O provisionamento Wi-Fi deve tratar essa configuração antes de redistribuir o firmware. A busca não substitui uma revisão completa de segredos antes de publicar.

## Suave HD no SaaS

- O mapa identifica MI0802 (80×62 nativos) e AMG8833 (8×8 nativos). O MI0802 usa o motor já importado, interpolação Suave HD de 960×744, filtro híbrido de 40%, suavização adaptativa de 20%, Ironbow e escala automática estabilizada. Os pixels interpolados são estimativas para visualização.
- O estado acompanha cada canvas e é reiniciado ao mudar dispositivo, origem ou contexto de leitura. O ID da API identifica um quadro repetido. Na ausência de ID, o código usa timestamp ou identidade da grade. Uma repetição redesenha a imagem existente sem avançar o filtro temporal. O buffer de interpolação pertence ao motor, e cada canvas reaproveita seu ImageData.
- A legenda usa os limites e as cores empregados na imagem. Os indicadores continuam usando as estatísticas medidas. O hotspot usa coordenadas nativas e a altura real do canvas. O mapa usa renderização nativa com interpolação do navegador durante a carga do módulo ou na falha de importação.
- O AMG8833 preserva a paleta anterior e o uso da grade visual 30×30 quando válida. As funções globais de validação e renderização continuam disponíveis.

## Arquivos desta entrega

- `SaaS_Site_App/public/js/heatmap.js`, `dashboard.js` e `monitoring.js`.
- `SaaS_Site_App/public/index.html` e `SaaS_Site_App/public/pages/monitoring.html`.
- `SaaS_Site_App/public/css/components.css`, `dashboard.css` e `monitoring.css`.
- `SaaS_Site_App/test/heatmap.test.mjs` e este documento.

## Verificação local

Com Node.js 22.23.5 do Laragon, na raiz do repositório:

```powershell
$node = 'C:/laragon/bin/nodejs/node-v22/node.exe'
& $node Synapsea_Thermal_Studio/test-engine.mjs
& $node --test SaaS_Site_App/test/heatmap.test.mjs
& 'C:/laragon/bin/git/cmd/git.exe' diff --check
```

O teste do motor passou antes e depois, cobrindo 25 combinações de interpolação e filtro, limites, saída RGBA e imutabilidade da grade. O teste do SaaS passou com Canvas simulado, cobrindo proporção e hotspot, limites da legenda, isolamento do estado, quadro repetido, AMG8833 com e sem grade 30×30, entrada inválida e fallback por falha de importação. `node --check` passou nos quatro scripts térmicos e na rota da API. `git diff --check` não reportou erros de whitespace.

## Execução do SaaS

No terminal do Laragon, configure `DATABASE_URL` para um PostgreSQL isolado com as migrations de `supabase/migrations` aplicadas e configure `JWT_SECRET` localmente. Em `SaaS_Site_App`, execute `npm ci` e `npm run dev`. A aplicação serve o dashboard e o monitoramento em `http://localhost:3001` por padrão. Os testes acima podem rodar sem instalar as dependências do SaaS.


## Continuação local — horário, Studio, PostgreSQL e ESP32

- **Horário.** O teste no Chrome headless executou o renderizador com ambos os sensores e exibiu `10:10 UTC` como `07:10` em São Paulo. O histórico também passou a filtrar pelo dia civil nesse fuso. A origem da diferença observada com hardware ainda depende de comparar a captura real com o timestamp gravado.
- **Studio.** O Viewer continua funcionando sem credenciais. O POST é habilitado manualmente pelo painel, lê URL, ID e token das variáveis de ambiente, envia somente quadros do sensor e usa a validação TLS do Go. HTTP fica restrito a IPs de loopback. Os testes Go passaram com 201, 400, 401, 403, 500, bloqueio de redirecionamento, falha de rede e rejeição de grade inválida, inclusive `null`. A interface usa `/saas/status` e o servidor cancela o pedido em curso ao pausar.
- **PostgreSQL.** Usei PostgreSQL 17.12 portátil em diretório temporário, ouvindo apenas em loopback. A migration de matrículas executou seu SQL funcional. A declaração de `pg_cron` e o agendamento ficaram fora da execução local por dependerem dessa extensão. O teste REST passou com Express, `pg` e papel `synapsea_runtime`: persistência JSONB, DECIMAL devolvido como string, timestamp com offset salvo como UTC, inserção vinculada a paciente e grupo, AMG8833 com 30×30, MI0802 nativo, ausência ou erro de credenciais, tipo incompatível, dispositivo sem vínculo e isolamento do histórico. A rota passou a rejeitar hotspot que não aponta para um máximo nativo, aceitando qualquer coordenada empatada no máximo.
- **Firmware.** O sketch `Synapsea_Sensor` ganhou configuração Wi-Fi em NVS, teste de credenciais antes de substituir a configuração anterior, reconexão e portal de recuperação. A telemetria autônoma usa HTTPS com CA configurada, hora UTC após sincronização, um quadro em RAM, limite de frequência e recuo após falhas. O envio parte desabilitado no primeiro provisionamento e memoriza a ativação explícita. O sketch Rev.C de display continua como variante separada. A validação de rede, sensor, alimentação e display no hardware ainda está pendente.

Para repetir os testes, use `node --test SaaS_Site_App/test/heatmap.test.mjs`, `node Synapsea_Thermal_Studio/test-engine.mjs` e `go test main.go main_test.go` a partir de `Synapsea_Thermal_Studio`. O teste opcional `node --test SaaS_Site_App/test/temperature-postgres.test.mjs` requer `npm ci`, um PostgreSQL recém-criado com as migrations e `SYNAPSEA_TEST_DATABASE_URL` apontando para o banco local descartável `synapsea_test`. O URL deve usar um usuário de preparação com permissões para criar e remover os registros sintéticos. As operações da API usam o papel de runtime.

### Investigação da qualidade térmica

A biblioteca instalada lê a calibração de fábrica e converte cada pixel de acordo com o modo do registrador do módulo. A expressão usa um divisor de 10 ou 100 e subtrai 273,15 para converter Kelvin em Celsius. O Viewer e a API usam a matriz recebida para as estatísticas. O Suave HD suaviza apenas a imagem. A inspeção do código não explica, por si só, as mínimas observadas na bancada.

Para retomar com hardware, use um alvo uniforme de referência e um alvo quente em cantos conhecidos. Registre quadros brutos após estabilização, condições da bancada, a referência independente e o horário da captura. Compare mínimos, medianas e dispersão por pixel e entre quadros, confirme a orientação antes de interpretar o hotspot e confronte o timestamp do dispositivo com o persistido. Nenhum fator de calibração foi adicionado.

### Proposta de PR para Pellegrini

**Título sugerido:** Integra MI0802 ao SaaS com Suave HD, autenticação e telemetria experimental

A proposta reúne a visualização dos dois sensores, a serialização UTC, a autenticação da PCB no Studio, o contrato térmico verificado em PostgreSQL e a implementação opcional de Wi-Fi e telemetria no sketch MI0802. A revisão deve conferir o escopo das rotas de leitura, a experiência de provisionamento e as opções de build da PCB Rev.C. Anexar os resultados de bancada quando houver autorização para gravar e testar a placa. A proposta está registrada localmente.


### Verificação do Studio e da branch

`go test -v main.go main_test.go` validou o estado inicial pausado, a restrição de origem e o cancelamento ao pausar usando o handler HTTP com `httptest`. `go build -o <arquivo temporário> main.go` gerou o executável Windows fora do repositório. O PostgreSQL temporário foi encerrado após o teste. O `git status` também listou um cache local não rastreado de PowerShell em `Microsoft/`; ele não faz parte da proposta de PR.

### Compilação final e próxima validação

`arduino-cli compile --jobs 8 --fqbn esp32:esp32:esp32s3:PSRAM=opi --build-path <diretório temporário> Synapsea_ESP32_Thermal/Synapsea_Sensor` passou com o core ESP32 instalado 4.0.0 e WaveshareSenxor 0.1.1. A compilação padrão, sem CA de bancada configurada, usou 1.269.734 bytes de programa (96% da partição) e 242.860 bytes de memória estática (74% da RAM interna declarada pelo compilador). O buffer do quadro e o JSON do envio usam PSRAM em execução. A margem do binário deve ser conferida novamente com a CA e a configuração reais da placa.

A próxima etapa depende da ESP32-S3/MI0802 física e de autorização para gravar o sketch de teste. O aceite de bancada usa o procedimento abaixo. A validação do display Rev.C e a comparação térmica metrológica ficam para depois.

## Escopo prioritário — MI0802 alimentado por USB-C

O alvo de bancada é o ESP32-S3 com o MI0802 conectado na montagem já utilizada com o driver Waveshare. O USB-C alimenta a placa. Após o provisionamento, o próprio ESP32 faz Wi-Fi, sincroniza o relógio, envia a matriz nativa autenticada à API HTTPS e retoma o envio depois de uma interrupção. O site consulta a API e apresenta o Suave HD em Ironbow, com os indicadores da matriz medida. A montagem da PCB definitiva e a calibração metrológica ficam para uma etapa posterior.

O teste PostgreSQL local passou usando as rotas de turma e grupo reais. Um aluno inscrito vinculou uma placa térmica com ID novo, recebeu a credencial e enviou uma leitura que apareceu como a última do grupo. O teste confirmou `Cache-Control: private, no-store` no GET da última leitura. Os testes locais do navegador simulado passaram para consulta sem cache, agendamento da próxima consulta após a resposta, manutenção da imagem com aviso durante falha transitória, sinalização de leitura antiga e limpeza do mapa quando o acesso é negado.

### Procedimento único de teste físico

1. **Prepare o destino autorizado.** Use uma instância de homologação do novo site do Pellegrini executando esta branch, com a API térmica em `https://<host-da-homologacao>/api/temperature` e o Supabase de teste com as migrations aplicadas. Use uma conta de aluno inscrita em um grupo de teste. Em **Turmas**, abra o grupo e conecte uma placa do tipo **Térmica** usando um ID novo, como `MI0802-USB-01`. Reserve a credencial emitida para provisionar a placa localmente, sem colá-la no chat ou no repositório.
2. **Grave uma vez, com autorização.** Conecte o ESP32-S3 e o MI0802 com a montagem conhecida e ligue o USB-C. Compile `Synapsea_Sensor` com a biblioteca local `SynapseaThermalNetwork` e as opções do módulo de bancada. Use OPI PSRAM, Arduino Loop em Core 1 e USB CDC On Boot para a porta USB nativa. Inclua `TelemetryCA.local.h` com a CA pública que valida o certificado HTTPS do host da API. Esse certificado é da conexão **ESP32 → API**. A CA do banco Supabase é usada pelo backend em outra conexão. Confira a margem de flash na compilação antes de gravar.
3. **Provisione pelo USB e pelo portal.** Em um terminal serial a 115200 baud, com nova linha e sem histórico ou eco de segredos, envie `setup <senha própria do ponto de acesso>`. Entre em `Synapsea-Termico` e abra `http://192.168.4.1/wifi`. Informe um Wi-Fi de 2,4 GHz com acesso a DNS, NTP e HTTPS. Após a confirmação de conexão, volte o computador à sua rede habitual. Pelo USB, envie `saas <URL HTTPS da rota térmica> <ID> <token>` e `saas-on`. Aguarde uma confirmação de quadro aceito.
4. **Comprove a operação autônoma.** Feche o terminal serial, Arduino IDE, Thermal Studio e VS Code. Mantenha o USB-C conectado. No navegador, entre no grupo de teste no novo site e abra o **Monitoramento térmico**. Mova um objeto morno dentro do campo do sensor, sem usar dados de pacientes. Confirme que a imagem responde ao movimento, que o mapa informa **MI0802 · 80×62 nativos · Suave HD**, que a paleta é Ironbow e que mínima, média, máxima e horário de sincronização mudam. Observe cerca de 10 minutos. Guarde pelo menos três horários distintos no histórico e confirme a presença das matrizes nativas no Supabase autorizado.
5. **Verifique recuperação e reinício.** Interrompa por cerca de 30 segundos apenas a rede de teste usada pelo ESP32. O site deve sinalizar a última leitura como antiga. Restaure a rede e aguarde até dois minutos para o relógio e as tentativas de envio se estabilizarem. Confirme que chegam novas leituras. Desligue e religue o USB-C com os programas fechados e confirme nova retomada sem reprovisionamento. Se algum passo falhar, anote o horário, o status exibido e o passo exato. O aceite depende de quadros reais no site e persistidos no Supabase, incluindo após reconexão e reinício.


### Evidência física preliminar

A porta nativa USB apareceu como COM3 (VID 303A, PID 1001). Uma escuta serial de sete segundos, sem enviar comandos, reconheceu quatro linhas do formato de estatísticas do sketch. As mínimas ficaram entre 8,15 e 9,35 °C, as médias entre 15,69 e 15,73 °C e as máximas entre 21,75 e 23,05 °C. Isso é evidência local de aquisição no dispositivo conectado. A escuta não identificou a versão gravada, nem verificou HTTPS, persistência no Supabase ou imagem no site. Não use essas leituras para inferir precisão metrológica.

A compilação final com `esp32:esp32:esp32s3:PSRAM=opi,LoopCore=1,USBMode=hwcdc,CDCOnBoot=cdc` e uma CA pública de teste incluída em uma cópia temporária passou no Arduino-ESP32 4.0.0. O resultado foi 1.259.486 bytes de programa (96%) e 242.876 bytes de RAM interna estática (74%). A CA de teste serviu somente à compilação. O sketch passou a limitar as escritas no USB CDC e a omitir estatísticas seriais quando não há espaço de transmissão, para que a aquisição não espere pela leitura de um terminal. O teste PostgreSQL também confirmou a atualização do endpoint `/latest` após dois quadros autenticados em sequência no grupo. A validação final continua condicionada ao procedimento físico acima.

## Compatibilidade entre a bancada USB-C e a PCB Rev.C

Os dois sketches usam agora a biblioteca local `SynapseaThermalNetwork`. O firmware chama a mesma camada para habilitar o portal, recuperar Wi-Fi da NVS, autenticar a placa e enviar a grade MI0802 por HTTPS. Cada sketch entrega o quadro nativo por `network.offer()` e fornece a CA, a interface de provisionamento e o núcleo de rede na configuração de compilação. A biblioteca não inicializa a câmera, não configura GPIO e não comanda o display.

Na Rev.C, `RevCHardware.h` guarda a pinagem e as opções do TFT, touch e botão. A inicialização do MI0802, o SPI reservado ao sensor, o SPI separado do ILI9341, o ciclo de renderização do display e os valores de GPIO documentados foram preservados. O perfil USB-C usa o sketch de bancada. Transferir o projeto para a Rev.C requer selecionar seu perfil, provisionar a placa quando necessário e validar a montagem física. A operação autônoma usa a configuração persistida; o terminal serial atende à configuração inicial e ao diagnóstico.

No procedimento físico anterior, compile o sketch de bancada com `--library Synapsea_ESP32_Thermal/libraries/SynapseaThermalNetwork`. Os comandos completos estão em `Synapsea_ESP32_Thermal/README.md`. O aceite desta fase continua sendo o MI0802 real no site do Pellegrini via Wi-Fi, com alimentação USB-C. A validação da Rev.C é posterior.

O build atualizado de bancada com a biblioteca compartilhada e uma CA de teste passou em Arduino-ESP32 4.0.0, com USB CDC e OPI PSRAM. Usou 1.259.866 bytes de programa e 242.892 bytes de RAM interna estática. A documentação de pinagem tem o mesmo SHA-256 da referência antiga. Os testes locais de mapa e polling passaram novamente.

A compilação da Rev.C com a mesma biblioteca e CA de teste também passou no Arduino-ESP32 4.0.0 com OPI PSRAM, usando as bibliotecas Adafruit GFX 2.0.0 e ILI9341 1.7.1. O binário usou 1.300.866 de 1.310.720 bytes da partição padrão (99%), com 9.854 bytes livres, e 245.532 bytes de RAM interna estática (74%). A margem da partição deve ser revisada com a CA e o perfil definitivos antes de gravar a Rev.C. Esta verificação foi de compilação, sem validar o hardware Rev.C.

## Preparação para publicação e gravação USB-C

O endereço publicado documentado respondeu HTTP 200, e a API exigiu autenticação. O caminho público `/js/thermal-engine.js` respondeu 404, confirmando que o deploy consultado ainda não entrega o motor desta branch. O teste de integração passou carregando o próprio `SaaS_Site_App/app.js` usado pela Vercel. Ele verificou os arquivos estáticos do monitoramento e do motor, além de cadastro do dispositivo, ingestão e leitura no PostgreSQL local descartável.

Após autorização, confirmei o ESP32-S3 na COM3 com PSRAM integrada de 8 MB e conferi que o mapa de partições existente correspondia ao perfil de compilação. Compilei o sketch com a CA raiz da cadeia HTTPS observada no domínio publicado e gravei na COM3. O gravador conferiu o hash dos dados e reiniciou a placa. Na checagem subsequente, o Windows deixou de listar a porta USB, então a aquisição após a gravação ainda não pôde ser confirmada. A próxima verificação começa pela reconexão física do cabo e pela reenumeração da porta.

A publicação aguarda uma conexão autorizada ao projeto Vercel e ao ambiente de teste no Supabase. Ainda falta provisionar a rede Wi-Fi e a credencial da PCB no dispositivo e comprovar a chegada de quadros após o deploy.

## Preparação do Preview no projeto existente

A Vercel CLI 68.6.0 do Laragon, autenticada como `pellegrini05`, confirmou `synapsea1/synapsea` como projeto Express com raiz `.`, Node 26.x e sem ligação Git. Por isso, o diretório de publicação do app é o conteúdo de `SaaS_Site_App`, incluindo `app.js`, `backend`, `public` e o lockfile. Vinculei uma cópia temporária com `vercel link`, sem criar projeto ou versionar a vinculação. A cópia exclui arquivos `.env*` do repositório, dependências locais e dados de pacientes.

A consulta de metadados mostrou `DATABASE_URL` e `JWT_SECRET` somente em Production, sem variáveis ou deploys de Preview. Nenhum valor secreto desses ambientes foi copiado. O Preview precisa de uma conexão exclusiva para o Supabase de teste, migrations aplicadas somente nele, secret de sessão próprio e um grupo/aluno sintéticos. Como este projeto não está ligado ao Git e o backend espera `DATABASE_URL`, esse mapeamento precisa ser explícito mesmo se a integração do Supabase fornecer uma variável `POSTGRES_URL`. Use [um ambiente isolado do Supabase](https://supabase.com/docs/guides/deployment/branching), sem copiar os dados de produção.

A CLI reportou Vercel Authentication para deployments fora dos domínios personalizados. Ao autorizar o Preview, confirme com uma requisição sem sessão Vercel que a API de teste chega ao middleware de dispositivo. Se a proteção bloquear o POST antes da aplicação, a mudança deve ser aprovada e limitada ao domínio de Preview. A autenticação do Synapsea continua exigida. Veja [Vercel Deployment Protection](https://vercel.com/docs/deployment-protection).

A tentativa de `vercel build --environment preview` na CLI nativa falhou com `EPERM` ao criar links simbólicos das dependências do builder no Windows. Em alternativa, `npm ci` e os três testes do SaaS passaram numa cópia limpa sob Node 26.14.0 com PostgreSQL descartável em loopback. Os testes cobriram o monitoramento, Suave HD, vinculação térmica e a persistência e consulta de quadros sintéticos. Não houve deploy ou push.

A COM3 voltou a aparecer. O firmware já gravado respondeu ao comando local `portal`, pediu o provisionamento do ponto de acesso e reportou 11 leituras pela serial. Houve um quadro de partida acima de 120 °C, fora do contrato de ingestão; o firmware descarta quadros fora da faixa na etapa de envio. A aquisição foi comprovada neste firmware. Wi-Fi, credencial da placa, HTTPS do Preview e persistência remota dos quadros reais ainda requerem validação conjunta.

## Supabase isolado autorizado para o Preview

Destino autorizado pelo usuário: Supabase `synapsea-preview` (referência `lgxnrbeaecsfyhzhznhp`) e exclusivamente o ambiente Preview do projeto Vercel `synapsea1/synapsea`. Preparei uma janela local de senha com armazenamento temporário protegido pelo usuário do Windows (DPAPI). Os scripts temporários validam o host, a identidade do banco e a referência antes das migrations. O plano usa uma conta PostgreSQL restrita para o app e fixtures fictícias de aluno, organização, turma, grupo e PCB. Os segredos serão enviados à Vercel pelo stdin, no escopo Preview, após a verificação do runtime.

O backend ganhou uma trava de referência em Preview antes de abrir o pool. O teste automatizado confirmou que ausência de referência ou referência divergente impede conexão. O dry-run da Vercel passou sobre staging separado, vinculado ao projeto existente e sem arquivos `.env*` ou de credenciais. A proteção compartilhada permanece como foi encontrada. Um eventual bloqueio da URL de Preview pela autenticação da Vercel será avaliado após o deploy sem alterar a proteção compartilhada.

A janela foi reaberta em primeiro plano, sobre o VS Code, e a senha foi recebida com proteção local DPAPI. O arquivo temporário da senha administrativa foi descartado após o teste.

- **Supabase de teste** `synapsea-preview` (`lgxnrbeaecsfyhzhznhp`). A conexão TLS e a identidade do destino foram verificadas antes das alterações. Foram aplicadas as 23 migrations, criada uma conta restrita para a aplicação e cadastrados aluno, organização, turma, grupo e dispositivo fictícios. O teste do app em loopback com esse banco remoto passou para login, carregamento do motor térmico, POST com credencial da PCB, persistência e consulta pelo aluno. A leitura sintética foi removida depois do teste.
- **Vercel Preview** de `synapsea1/synapsea`. Foram adicionados exclusivamente em Preview os segredos `SYNAPSEA_PREVIEW_DB_REF`, `DATABASE_URL` e `JWT_SECRET`. O [Preview](https://synapsea-6i32x2r9a-synapsea1.vercel.app) foi verificado na CLI como `Ready`, com alvo `preview` e sem URL de produção atribuída. Não houve push, merge, alteração de domínio oficial, de variáveis de produção ou das proteções do projeto.
- **Bloqueio observado no primeiro deploy.** O POST à URL do Preview sem sessão da Vercel recebeu HTTP 401 na proteção da hospedagem. O teste físico foi retomado após a autorização específica descrita a seguir.

## Protection Bypass dedicado ao teste físico

Foi adicionado um segredo de automação ao projeto existente `synapsea1/synapsea`, com a nota `Synapsea MI0802 ESP32 Preview - bancada 2026-12-04`. A contagem subiu de zero para um e o modo de autenticação da Vercel permaneceu `all_except_custom_domains`. O segredo tem alcance no projeto inteiro. Os testes usam exclusivamente o domínio do [Preview](https://synapsea-6i32x2r9a-synapsea1.vercel.app). O POST com `x-vercel-protection-bypass` e sem credencial de PCB chegou ao middleware e foi recusado pelo Synapsea. O login, a consulta e o motor Suave HD responderam no Preview publicado. Nenhuma proteção geral foi desativada.

O perfil de bancada só envia o cabeçalho para a URL HTTPS exata do Preview definida no build local, com CA validada e redirects desabilitados. O valor do segredo é provisionado separadamente pela serial e guardado em NVS para permitir reinício autônomo. Ele não faz parte do binário, do código ou da URL. A troca de destino remove o segredo armazenado. A entrada das credenciais Wi-Fi usa uma janela local, fora do repositório, e o firmware compartilha com o portal a validação da rede antes de gravá-la. A compilação de bancada para o ESP32-S3 confirmou uso de 1.263.330 bytes de programa e 242.924 bytes de RAM estática.

Ao encerrar os testes, pause a placa com `saas-off` e apague da NVS com `preview-clear`. Em **Settings → Deployment Protection → Protection Bypass for Automation**, revogue apenas a entrada com a nota acima e descarte a cópia local protegida do segredo. Confirme o bloqueio na URL do Preview após revogar. Consulte a [documentação oficial da Vercel](https://vercel.com/docs/deployment-protection/methods-to-bypass-deployment-protection/protection-bypass-automation).

### Aceite físico do fluxo autônomo

O gravador confirmou os hashes do firmware na COM3. A placa recebeu por USB a URL do Preview, a credencial individual e o segredo de teste. A primeira tentativa de Wi-Fi usou o nome do perfil do Windows, que divergia do SSID transmitido. Após substituir pelo SSID de rádio e confirmar disponibilidade em 2,4 GHz, o dispositivo conectou, gravou as configurações e confirmou os primeiros POSTs. A cópia temporária das credenciais Wi-Fi foi descartada.

Com a serial fechada, o Chrome no Preview coletou quadros reais sucessivos às 12:27:16 e 12:27:18 (Brasília). Após reiniciar o ESP32 pela interface USB e encerrar a conexão com a porta, novos quadros chegaram às 12:28:26 e 12:28:28, sem reprovisionamento. No Chrome, foram verificados pixels desenhados, Suave HD 960×744, resolução nativa identificada como 80×62, fundo da legenda Ironbow e sincronização atualizada. Após estabilização, uma nova verificação registrou mínima de 25,0 °C e máxima de 36,5 °C no mapa. O período inicial teve quadros elevados; o ensaio comprova transmissão e exibição, com calibração metrológica ainda fora do aceite.

Uma consulta direta, com o papel restrito no Supabase `lgxnrbeaecsfyhzhznhp`, confirmou matrizes JSONB de 62 linhas por 80 colunas às 12:29:01, 12:29:03 e 12:29:05. Esses registros vieram da placa física. O computador alimentou o ESP32 por USB-C, sem serial aberta durante a observação e sem encaminhamento de quadros por software local.

Nesta etapa, a única alteração Vercel com alcance de projeto foi o acréscimo autorizado do segredo de bancada. O tráfego de teste usou o Preview existente e o Supabase isolado. A implantação de produção, a proteção geral, os domínios oficiais, o banco de produção e a branch main foram preservados. O segredo de bancada permanece ativo durante a observação e deve ser removido pelo procedimento acima ao encerrar os testes.

A Rev.C foi recompilada após a mudança na biblioteca compartilhada. O build passou com 1.303.702 bytes de programa (99% da partição padrão) e 245.564 bytes de RAM estática. A placa física Rev.C não foi gravada ou usada neste teste.

## Wi-Fi Manager sem dependência da rede de bancada

O Wi-Fi Manager compartilhado abre o AP protegido `Synapsea-Termico` no boot por dois minutos quando a placa tem uma rede ativa e uma senha de configuração provisionada. Ao perder a conexão, reabre o portal e tenta reconectar à última rede válida. O celular acessa `http://192.168.4.1/wifi` pelo AP, e a submissão só é aceita pela interface e pela origem locais. O formulário responde antes de tentar trocar de canal. Uma nova rede só é persistida após a associação ao SSID solicitado. Se o teste falhar, a última rede válida permanece na NVS e o dispositivo tenta voltar a ela. O SaaS usa outra área da NVS para URL, token da placa, autorização de envio e credencial de Preview.

`Reginaldo_2` é apenas a rede inicial provisionada na bancada. O nome dela não consta no código dos sketches ou da biblioteca. A senha única do AP é provisionada uma vez por placa. Depois disso, o celular pode trocar a rede após religar a alimentação, sem computador e sem regravação. As instruções estão no README do firmware.

A placa do teste físico atual foi mantida em serviço com o firmware que já estava gravado. O Preview ainda retornou uma matriz real de 62×80 às 12:32:05 (Brasília) durante a preparação das compilações locais. A prova física de troca entre duas redes com esta revisão fica para um teste separado, para não interromper o teste em andamento. A validação física da Rev.C também permanece em etapa posterior.

A revisão compilou no Arduino-ESP32 4.0.0 para ambos os sketches: bancada com 1.263.938 bytes de programa (96%) e Rev.C com 1.304.306 bytes (99%). A placa em serviço continuou transmitindo durante os builds. Após as compilações, o Preview retornou outra matriz real de 62×80 às 12:33:34 (Brasília). Nesta etapa não houve upload, deploy, mudança de credenciais nem alteração de produção.

## Acesso administrativo ao Preview

Foi criada uma conta administrativa exclusiva no Supabase isolado `lgxnrbeaecsfyhzhznhp`, usando o papel de runtime do banco de testes e verificando previamente a identidade e o dispositivo de bancada. A senha aleatória foi protegida em arquivo temporário DPAPI, com entrega por janela local mascarada. O Preview autenticou a conta como administradora. O Chrome abriu o monitoramento com esta sessão e confirmou duas leituras reais sucessivas às 13:23:20 e 13:23:22 (Brasília), com Suave HD ativo e sincronização atualizada. A proteção de hospedagem da Vercel e o login da aplicação são etapas distintas. O teste automatizado local usou apenas o domínio do Preview, e nenhum segredo foi mostrado no chat ou nos logs. Conta, banco e site de produção permaneceram intactos.

## Atualização mais rápida do mapa térmico no Preview

O monitoramento consulta os quadros a cada 1 s com a aba visível, contando o intervalo desde o início de cada consulta e mantendo uma só requisição de quadro por vez. A consulta de dispositivos segue seu próprio intervalo, de modo que a resposta lenta desse painel não bloqueia os pixels. O canvas só é atualizado quando chega outro quadro, com redesenho ao redimensionar a janela. Uma falha transitória preserva o quadro anterior e aumenta o intervalo de repetição. Os testes locais de polling, Suave HD e isolamento do banco passaram.

A Vercel publicou a mudança exclusivamente no [Preview de monitoramento rápido](https://synapsea-gsn5hkdg1-synapsea1.vercel.app/pages/monitoring.html). O ESP32 continua enviando ao endpoint do Preview anterior. Ambos usam exclusivamente o Supabase `lgxnrbeaecsfyhzhznhp`. A cadência da placa continua em torno de 2 s por quadro, sem regravação.

Ao encerrar a medição inicial, uma exceção do navegador de automação registrou cabeçalhos sensíveis. O segredo de automação de bancada foi revogado, a sessão administrativa de teste foi invalidada e o cabeçalho foi reprovisionado na placa pela serial. O novo segredo dedicado tem a nota `Synapsea MI0802 ESP32 Preview - bancada rotacionada 2026-12-04`. Aplique a revogação descrita na seção anterior a essa nota ao encerrar os testes. A proteção geral continuou habilitada.

**Medição com MI0802 real no Chrome.** Em janelas de observação de 22 s, o Preview anterior desenhou quatro quadros distintos, com intervalo médio de 5,60 s. Depois de estabilizar o envio após a rotação, o Preview novo desenhou doze quadros distintos, com intervalo médio de 1,95 s. O Supabase isolado também registrou quadros nativos em passos de 2 s. A idade média estimada do quadro exibido caiu de 3,51 s para 2,65 s. A amostra imediatamente após a rotação foi irregular enquanto o envio retomava e não representa a cadência estável. Não houve regravação ou alteração de produção.

## Redução do atraso da bancada

O [Preview de menor latência](https://synapsea-3bc7n0tv2-synapsea1.vercel.app/pages/monitoring.html) consulta em intervalos de 400 ms com a aba visível. A placa usa marcação de tempo com milissegundos e tenta enviar a cada 500 ms no endereço de bancada, sempre aguardando a requisição em curso. O POST com `Prefer: return=minimal` confirma a gravação com 201 sem devolver o JSON da matriz. O firmware pode reutilizar a sessão HTTPS quando o servidor mantém a conexão aberta e encerra a sessão ao trocar de destino ou ao receber uma resposta incompatível. O ritmo padrão fora do perfil de Preview permanece 2 s.

Os quatro testes locais passaram, incluindo confirmação vazia e persistência de frações de segundo. Ambos os sketches compilaram. A Rev.C usa 1.304.594 bytes (99% da partição) e 245.916 bytes de RAM estática (75%), com alerta de pouca RAM do compilador. O build de bancada passou com 1.264.218 bytes de programa e 243.276 bytes de RAM estática. A gravação na COM3 preservou a rede na NVS. A URL HTTPS foi validada e as credenciais já existentes foram reprovisionadas para o novo Preview, sem alterar produção ou a proteção geral.

O Chrome, com a serial fechada, desenhou 19 quadros reais em uma janela de observação de 22 s. A cadência média exibida passou de 1,95 s para 1,23 s e a idade média estimada da captura ao aparecer na tela passou de 2,65 s para 1,69 s. O Supabase isolado confirmou matrizes 62×80 com marcas distintas em milissegundos. A cadência efetiva ficou acima da meta de 500 ms porque cada requisição precisa terminar antes de iniciar a seguinte.

## Consolidação da integração para futura revisão

### Checkpoint e limites do trabalho

Antes da consolidação, salvei um checkpoint local em `%LOCALAPPDATA%/Synapsea/checkpoints/preview-20261204-134008`. Ele inclui o código do SaaS, migrations e sketches, o firmware de bancada que já estava gravado, o mapa de partições, a CA pública do Preview e hashes SHA-256. O checkpoint exclui credenciais, NVS, arquivos de ambiente, dependências instaladas e dados de pacientes. O destino em serviço é o [Preview de bancada](https://synapsea-3bc7n0tv2-synapsea1.vercel.app/pages/monitoring.html), com Supabase de teste `lgxnrbeaecsfyhzhznhp`. A consolidação não requer regravar um binário idêntico. Os resultados da comparação de flash e do ensaio de recuperação seguem abaixo.

### Troca de rede pelo celular preparada para o próximo ensaio

1. Tenha duas redes Wi-Fi de 2,4 GHz com internet. Use `Reginaldo_2` apenas como rede inicial e confira que a segunda rede aceita DNS, NTP e HTTPS.
2. Com a placa alimentada por USB-C, confirme no Preview que chegam quadros reais. Desligue e religue a placa para abrir a janela do AP. Conecte o celular a `Synapsea-Termico` com a senha única da placa e abra `http://192.168.4.1/wifi`. Se o celular avisar que a rede está sem internet, mantenha a conexão durante a configuração.
3. Envie primeiro uma senha incorreta para a segunda rede. Após a tentativa, confira que a placa volta a enviar pela rede válida anterior. Abra o portal de novo, envie a credencial correta e aguarde novas matrizes 80×62 no Preview. Se o AP mudar de canal, reconecte o celular e atualize a página.
4. Ligue a placa novamente e confirme que ela entrou na segunda rede, que a identidade da placa é a mesma e que o Preview continuou a receber quadros. Para a prova mais forte de autonomia, use um carregador USB-C compatível ou uma fonte independente do computador. Acompanhe o site pelo celular ou por outro computador, sem serial, Studio ou servidor local intermediando os envios.

### Revisão de segurança e capacidade

- A ingestão continua autenticando a placa individual, validando o vínculo, a matriz, o hotspot e a faixa térmica. O destino de bancada é a URL HTTPS exata do Preview, com verificação de CA e redirecionamentos desabilitados. A credencial de automação tem alcance no projeto Vercel e deve ser revogada ao fim da bancada. No produto publicado, a placa usa a autenticação do Synapsea no domínio aprovado. As credenciais em NVS exigem proteção física ou criptografia da flash/NVS conforme o perfil da placa definitiva.
- No Preview, a variável de referência do banco trava a inicialização quando não corresponde à conexão. A conta PostgreSQL de aplicação tem permissões de runtime. O portal de Wi-Fi só aceita configuração pelo AP e pela origem local. A senha única do AP é preparada uma vez por placa. A troca de rede não altera URL ou token SaaS.
- A [Vercel Hobby](https://vercel.com/docs/plans/hobby) inclui 1 milhão de invocações e 4 horas de CPU ativa. A [documentação de limites](https://vercel.com/docs/limits) lista 100 GB de Fast Data Transfer. O [Supabase Free](https://supabase.com/docs/guides/platform/billing-on-supabase) inclui 500 MB de banco por projeto e 5 GB de egress na cota da organização. Confira o consumo real nos respectivos painéis.
- Como teto de estimativa, um navegador visível com consultas a cada 400 ms gera até 216 mil consultas por dia. A cadência de bancada próxima de 1,23 s representa cerca de 70 mil POSTs por dia. Somados, até 286 mil invocações por dia para uma placa e uma aba continuamente abertas, sem contar outras rotas, CPU ou tráfego de produção. Em um orçamento de 1 milhão, esse cenário consumiria a cota em aproximadamente 3,5 dias. A aba oculta suspende a consulta, e o modo de 500 ms no firmware é específico do ambiente de bancada. Antes de produção, defina cadência, janela de testes, retenção e limites de capacidade com o responsável. Não foi contratada capacidade adicional.

### Rev.C e compatibilidade com o legado

O firmware compartilha a aquisição e a rede entre o sketch de bancada e o da Rev.C, e mantém o TFT no SPI separado da câmera. O código de pinagem e o arquivo de referência permanecem preservados. A compilação recente da Rev.C passou na configuração de referência, com 99% da partição de programa e cerca de 75% da RAM interna estática. A Rev.C ainda requer ensaio físico de alimentação e aterramento, PSRAM, firmware e CA reais, margem de flash, TFT/Touch/botão, coexistência entre barramentos e continuidade Wi-Fi com o display em uso. O touch e o botão permanecem desabilitados até a conferência da pinagem. A calibração metrológica é uma etapa separada.

A suíte térmica cobre tamanhos 8×8 e 62×80, renderização do AMG8833 com visualização 30×30 e o caminho anterior de resposta JSON. A confirmação mínima via `Prefer: return=minimal` é optativa. As rotas e recursos do Pellegrini continuam no código. Um teste de regressão com as funções existentes em uma cópia autorizada de produção ainda é critério da revisão de liberação.

### Plano de integração definitiva ao site oficial

1. **Revisão e versão.** Submeter a branch para revisão de Pellegrini sem merge automático. Conferir diff, segredos, permissões, checksums das migrations, opções de build, contrato das APIs de ambos os sensores, testes de contas/organizações/turmas/grupos/relatórios e logs sem tokens. Registrar o commit e os hashes do binário aprovados.
2. **Banco e ensaio.** Com autorização específica de produção, inventariar a versão e o histórico de migrations do banco oficial em modo leitura. Comparar os arquivos por versão e hash, e planejar apenas as migrations ausentes. Preparar backup lógico criptografado e ensaiar restauração em um banco isolado; validar roles, RLS, índices, `pg_cron`, compatibilidade com a versão atual e volume de replay. A referência isolada `lgxnrbeaecsfyhzhznhp` é só para homologação. A trava de Preview deve continuar ativa nesse ambiente; as credenciais e fixtures de teste ficam fora da configuração oficial.
3. **Janela de liberação.** Com aprovação explícita, registrar o ID do deploy de produção funcional, o domínio e a versão do esquema. Aplicar apenas migrations aditivas e verificadas, cada uma na ordem aprovada. Construir a versão de produção com as variáveis de produção já aprovadas e revisar o artefato antes de direcionar o domínio. Validar login, autenticação das duas famílias de sensores, temperaturas, imagem, permissões, relatórios e erros HTTP. Testar firmware novo com provisionamento oficial e TLS no domínio aprovado. A conta de automação de bancada não entra no firmware ou no deploy oficial.
4. **Rollback.** Se houver falha, pausar a nova ingestão conforme a janela aprovada e voltar a rota da Vercel para o deployment oficial imediatamente anterior. No Hobby, esse é o alvo elegível para Instant Rollback. Validar a API e o app após restaurar a rota. A reversão da hospedagem não reverte o banco. Manter as migrations aditivas se a versão anterior for compatível. Para dano de dados ou incompatibilidade, preservar os registros após o corte, restaurar o backup primeiro em ambiente isolado e executar a recuperação por procedimento aprovado. O firmware pode voltar ao binário de checkpoint correspondente, preservando NVS e reemitindo credenciais apenas quando necessário. Veja [Vercel Instant Rollback](https://vercel.com/docs/instant-rollback) e [Supabase Database Backups](https://supabase.com/docs/guides/platform/backups).

Nenhuma etapa de produção acima foi executada nesta consolidação.


### Evidências da estabilidade e regressão

Em aproximadamente três minutos de observação com a placa energizada, o Supabase isolado registrou 152 quadros reais, todos com matriz nativa 62×80. Intervalo médio de 1.203 ms, p95 de 1.319 ms e máximo de 2.041 ms, sem interrupção acima do critério de 15 s. A evidência sem segredos está em `stability-preview.jsonl`, no checkpoint local. No Chrome, a sessão administrativa exibiu 18 quadros distintos, intervalo médio de 1.264 ms e idade estimada de 1.852 ms. As verificações de visualização do MI0802 e AMG8833, polling, isolamento e API com PostgreSQL descartável passaram (4 de 4). O arquivo de pinagem tem o mesmo SHA-256 da referência anterior.

O banco de teste passou de 44.922.547 para 47.093.427 bytes durante a janela. A tabela térmica cresceu 2.170.880 bytes e a média do JSONB de grade foi 12.899 bytes por quadro. A extrapolação desse ensaio é da ordem de 1 GB de crescimento de tabela em 24 horas nesta cadência. Alocações variam entre janelas, mas o modo rápido contínuo pode preencher a franquia de 500 MB em menos de um dia. Use o modo rápido em sessões delimitadas de bancada. Para planejar operação contínua antes da produção, aprove frequência de persistência e política de retenção em teste, com acompanhamento do armazenamento e egress. Nesta etapa nenhum registro histórico foi removido.

### Firmware em serviço e preparação do portal

O `esptool verify-flash` confirmou que a região de aplicação da COM3 coincide byte a byte com o binário do checkpoint. É o firmware atualizado com Wi-Fi Manager já gravado na bancada. Após o reset por RTS provocado pela verificação, o primeiro quadro nativo voltou em 30,0 s e três quadros chegaram em até 34,2 s, pela rede persistida, sem abrir um leitor serial ou reprovisionar. O reset por RTS recarrega a configuração, mas não corta a alimentação.

Foi provisionada uma senha única do AP de bancada, mantida localmente com DPAPI. A placa confirmou a abertura do portal pelo comando de manutenção. O Wi-Fi de estação e as credenciais da API não foram substituídos. A troca bem-sucedida e o teste de senha incorreta na segunda rede precisam da interação física pelo celular e seguem o roteiro acima.

A senha do AP foi disponibilizada em uma janela local mascarada. A janela de observação de corte de energia não detectou a remoção do cabo. Ficam pendentes o desligamento e religamento físicos, a prova com alimentação USB-C independente do computador e a troca física entre duas redes pelo celular. O reset por RTS e a retomada automática por Wi-Fi foram comprovados separadamente.

### Acesso ao portal pela COM3 — 04/12/2026

O comando local portal recebeu a confirmação de abertura em http://192.168.4.1/wifi. No mesmo intervalo, a serial registrou 8 linhas térmicas e mensagens de aceitação pelo SaaS. O código verificado usa AP+STA e inicia Synapsea-Termico com o SSID visível por padrão. Com uma rede conhecida conectada, o AP fecha após 120 segundos e o comando portal reabre ou renova a janela. O scan do Windows não confirmou o anúncio por rádio. A descoberta e a abertura pelo celular seguem pendentes. Não houve reset, regravação, troca de credenciais nem mudança remota.

## Consolidação do protótipo e teste pelo celular — 04/12/2026

O usuário confirmou no celular a associação a `Synapsea-Termico`, a abertura do portal e a visualização real do MI0802 em `192.168.4.1`, incluindo escala, mínima, média, máxima e ponto mais quente. Essa confirmação corresponde ao firmware anterior à modernização. A versão funcional do firmware e do SaaS está preservada no checkpoint `%LOCALAPPDATA%/Synapsea/checkpoints/preview-20261204-134008`, com fonte, binário, tabela de partições e manifesto de hashes. O [manual de utilização](MANUAL_SYNAPSEA.md) reúne o roteiro de aceitação física.

O portal atualizado usa as cores e a assinatura tipográfica do Synapsea. Faz busca assíncrona de redes de 2,4 GHz, oferece escolha ou digitação manual do SSID, alterna a visibilidade da senha e exibe intensidade do sinal e resultado da associação. A confirmação de internet vem exclusivamente de quadros aceitos pelo servidor nos últimos 10 segundos, sem sondas externas. O AP protegido permanece ativo para visualização local mesmo quando o Wi-Fi externo está associado sem internet. Permanecem as verificações de interface e origem da configuração. O visualizador de bancada amplia somente no navegador e preserva medições e coordenadas da matriz 80 × 62. A Rev.C conserva os modos de interpolação já existentes e o código do TFT.

Chrome headless passou o ensaio do portal, do visualizador de bancada e do visualizador Rev.C com respostas locais simuladas. A suíte do SaaS passou 4 de 4 com PostgreSQL 17.12 descartável em loopback, incluindo AMG8833, Suave HD, autenticação e isolamento do Preview. O cluster de ensaio foi encerrado após o teste.

No primeiro ensaio da versão nova, o gravador verificou o hash da aplicação na COM3. O ESP32 associou à rede persistida, abriu o portal e registrou 41 leituras pela serial em 55 s, sem quadros aceitos. Restaurei o binário do checkpoint exclusivamente na partição de aplicação. Ele também registrou falhas de transporte. A consulta somente leitura ao Supabase isolado mostrou que o último quadro daquele dispositivo era de 14:00:26 BRT, anterior à gravação. O ensaio de três minutos observou 0 novos quadros. O computador confirmou a cadeia HTTPS com GTS Root R1 e obteve HTTP 200 com a tela de monitoramento após autenticar no Preview. O usuário confirmou internet na rede inicial pelo celular, com dados móveis desligados. A compilação com diagnóstico registrou TLS `-141` (memória insuficiente na camada PSA) e maior bloco interno de 31.732 bytes depois da falha. Para liberar RAM interna durante o handshake, os dois buffers de temperaturas são alocados preferencialmente em PSRAM, sem mudar o driver ou os cálculos.

A versão corrigida foi gravada e conferida pelo esptool na COM3, exclusivamente no slot de aplicação. Compilou com 1.272.590 bytes de programa (97%) e 203.628 bytes de RAM interna estática (62%). A alocação de buffers reduziu o uso estático em 39.664 bytes. Após o reset pelo gravador, a rede persistida reconectou, o AP abriu e o primeiro quadro foi aceito em 33,6 s. Durante três minutos com a serial fechada, o Supabase isolado registrou 152 quadros, todos 62 × 80. Intervalo médio de 1.190 ms, p95 de 1.293 ms e máximo de 3.090 ms. O checkpoint pós-correção é `%LOCALAPPDATA%/Synapsea/checkpoints/consolidacao-20261204-143234`.

A Rev.C compilou com os buffers em PSRAM e o perfil oficial `PartitionScheme=min_spiffs`. O executável usa 1.312.722 de 1.966.080 bytes no slot (66%) e 206.252 bytes de RAM interna estática (62%). A tabela original de 1.310.720 bytes da Rev.C seria insuficiente. O perfil maior é para a primeira instalação na futura PCB e pressupõe ao menos 4 MB de flash. Ele mantém o offset da NVS, muda os slots de aplicação e reduz o espaço SPIFFS. O binário e o mapa estão no checkpoint, em `firmware-revc`. Nenhum resultado físico de PCB ou calibração foi produzido.

O monitor aguardou 150 s pela remoção física do USB e a COM3 permaneceu enumerada. A reconexão após reset está comprovada. O desligamento completo em fonte independente, a confirmação do portal atualizado no celular, a troca entre duas redes e a recuperação após interrupção do acesso à internet aguardam o roteiro do manual.

### Operação gratuita e credenciais

O SaaS insere uma linha por quadro aceito. No ensaio anterior, 152 quadros em cerca de três minutos aumentaram o tamanho total da tabela em 2,17 MB, incluindo índices e TOAST. A cadência média de 1,203 s equivale a cerca de 72 mil inserções por dia. A extrapolação é de aproximadamente 43 MB por hora e varia com a compressão, a atividade e o espaço já alocado. Com um banco inicial de cerca de 58 MB, esse ritmo pode alcançar 500 MB em aproximadamente 10 horas. O modo rápido é para sessões curtas supervisionadas. Acompanhe o tamanho real do banco e pause o envio após os ensaios. O cálculo anterior de invocações soma leitura e gravação, e a cota do projeto existente também atende outras rotas. Qualquer retenção deve limitar-se aos dispositivos fictícios do Preview após aprovação da política, preservando o histórico existente. [Supabase Free](https://supabase.com/docs/guides/platform/billing-on-supabase) e [Vercel Hobby](https://vercel.com/docs/plans/hobby).

O firmware mantém credenciais de Wi-Fi e AP separadas da credencial individual da API e do segredo de bypass. O portal recebe a senha de rede por POST no AP autenticado e não a devolve nas respostas. Ao encerrar os testes, remover apenas o segredo dedicado de bypass, verificar o retorno do 401 sem cabeçalho e preservar a proteção geral. Se algum token de teste tiver sido compartilhado, emiti-lo novamente no Preview, provisionar por canal local e revogar o anterior após o primeiro quadro aceito. Redefinir a senha do administrador fictício e a senha do AP caso tenham sido compartilhadas. Se credenciais de banco de teste tiverem sido expostas, rotacionar exclusivamente no Preview e validar a referência `lgxnrbeaecsfyhzhznhp` antes de qualquer alteração. Nunca registrar os valores em commits, logs ou no manual.

### Compatibilidade e janela de integração

A modernização local não introduz migration. A análise para o site oficial deve conferir o esquema base `20261128154310_synapsea_postgres.sql`, o vínculo por grupo `20261129015633_synapsea_group_devices.sql` e o inventário `20261129021144_synapsea_pcb_inventory.sql` contra o histórico efetivamente aplicado, seguindo o plano de integração e rollback acima. Revisar separadamente autenticação, acessos por grupo, telas e relatórios do Pellegrini. O ensaio com banco descartável não substitui uma homologação de regressão com esquema equivalente ao oficial. Nenhum deploy, merge ou banco de produção foi operado nesta etapa.
## Experiência online como acesso principal

O monitoramento online recebe quadros via SaaS autenticado e permite que placa e navegador usem redes diferentes. A página local de desenvolvimento agora exibe o horário do último quadro e distingue equipamento online, equipamento offline por falta de quadros recentes e falha de acesso do navegador ao site. O último quadro permanece na tela durante uma falha transitória. A consulta existente e o Suave HD permanecem em uso. O ensaio anterior comprovou a retomada automática após reset e a entrega ao Preview. O teste físico com hotspot de 2,4 GHz e navegador em 4G/5G continua no roteiro do manual. A autenticação do Preview na Vercel continua habilitada, além do login do Synapsea. O segredo de automação é exclusivo da placa e do ambiente de teste. A interface refinada foi validada localmente, sem substituir o deployment em serviço.

O provisionamento BLE é viável com GATT e o protocolo de provisionamento da Espressif. Avaliar uma janela iniciada por ação física, segredo individual por placa (por exemplo QR com credencial de configuração), Security 2 com SRP6a e AES-GCM e encerramento do BLE ao concluir ou expirar. A implementação precisa usar a mesma validação e persistência da rede candidata do Wi-Fi Manager, preservar as credenciais da API e medir o consumo de RAM durante BLE, Wi-Fi, aquisição e TLS. Um aplicativo móvel de provisionamento permite cobertura de Android e iOS sem pressupor Web Bluetooth. O AP protegido continua como recuperação e visualização offline. [Espressif Unified Provisioning](https://docs.espressif.com/projects/esp-idf/en/v5.5/esp32s3/api-reference/provisioning/provisioning.html).
### Primeiro acesso ao Preview pelo celular — 04/12/2026

A CLI confirmou `dpl_FuMm6Q8hPnTSgAoqW4yAhovAnA54` como o Preview em serviço. Foi criado um Shareable Link oficial com validade de 24 horas, restrito ao URL desse deployment de `synapsea1/synapsea`. O teste com sessão limpa confirmou entrada sem conta Vercel, seguida do login interno do Synapsea e leitura do MI0802 no Preview. O link ficou protegido por DPAPI e foi exibido em QR local no Windows, sem registrar o valor neste arquivo. A validação física pelo celular em 4G/5G ainda depende da leitura do QR. Proteção geral, produção e firmware permaneceram intactos. [Gerenciamento de Shareable Links](https://vercel.com/docs/deployment-protection/methods-to-bypass-deployment-protection/sharable-links).
## Entrega ao projeto oficial

O titular confirmou a homologação experimental no computador e no celular pelo QR do Preview. O deploy oficial anterior à integração, `dpl_915wBHWimedTRxQ8SJcWUSsGeEy7`, responde HTTP 200 e continua como ponto de rollback. A Vercel está ligada ao GitHub com produção em `main`. A configuração de Root Directory está vazia e o aplicativo Express está em `SaaS_Site_App`. A publicação automática deve ser verificada antes do merge. O diff térmico usa as tabelas e colunas já previstas nas migrations versionadas. A lista de migrations necessárias só pode ser fechada após verificar o banco oficial e o backup.

A conta de bancada oficial deve ser criada somente depois que a aplicação com a restrição estiver em produção. Configure `SYNAPSEA_THERMAL_DEMO_USER_ID` e `SYNAPSEA_THERMAL_DEMO_DEVICE_ID` com identificadores planejados antes de ativar a conta. Use papel não administrativo em um grupo exclusivo, com somente a placa térmica e sem paciente vinculado. O servidor permite consulta da sessão, listagem apenas do dispositivo indicado, última leitura térmica sem paciente e encerramento de sessão. As demais rotas autenticadas são bloqueadas para essa conta. Testei em PostgreSQL descartável a leitura autorizada, o bloqueio de outro dispositivo e a negação de histórico, pacientes e cardiovascular. A conta oficial e as credenciais ainda não foram provisionadas.

O backup e a inspeção em modo leitura dependem da credencial do Supabase de produção, que é sensível e não pode ser recuperada via Vercel. Foi aberta uma entrada local protegida por DPAPI para a URI e a referência do projeto. Até verificar a referência, o esquema e um backup restaurável, a publicação automática por merge permanece suspensa. Nenhum dado de produção foi gravado.

Os builds candidatos ao ambiente oficial usaram a CA pública GTS Root R1 verificada no domínio oficial, sem URL ou bypass do Preview incorporados. Bancada passou com 1.272.518 bytes de programa e 203.628 bytes de RAM estática. Rev.C passou com 1.312.722 bytes e 206.252 bytes de RAM estática sob `min_spiffs`. Binários e hashes foram preservados em `%LOCALAPPDATA%/Synapsea/checkpoints/candidato-oficial-20261204`. O hardware continuou com o firmware homologado do Preview. Três quadros reais recentes foram consultados no Supabase de teste, todos 62 × 80.

O site oficial e o login responderam HTTP 200. Os endpoints térmico e cardiovascular retornaram HTTP 401 sem credencial. Os 34 commits existentes e o conteúdo textual selecionado para a entrega foram verificados por padrões de chaves, tokens e URI autenticada, sem correspondências. A publicação da branch parou na autenticação do GitHub: o conector retornou HTTP 403 para criação da referência e o Git local não tinha uma credencial de escrita. O corpo do Pull Request foi preparado, mas as verificações de PR ainda dependem do push.
### Retomada da entrega oficial — 04/12/2026

O arquivo DPAPI da conexão oficial foi recebido e pôde ser aberto pelo usuário do Windows. A referência é diferente do Preview e a URI usa o pooler de sessão. A conexão somente leitura com `sslmode=verify-full` chegou à autenticação, mas foi recusada porque a URI ainda contém o marcador de senha do painel. O backup e a auditoria do esquema aguardam a URI corrigida. O `git push --dry-run` também confirmou ausência de credencial GitHub local com escrita.

A integração absorveu o avanço `301037a` da `origin/main` sem conflitos, preservando as mudanças da análise por LLM. Os quatro testes do SaaS voltaram a passar com PostgreSQL descartável após a atualização. Nenhuma operação de escrita atingiu o banco, o GitHub ou a Vercel de produção.
### Rotação da conexão e recuperação do site oficial — 04/12/2026

A senha nova foi recebida por janela local DPAPI. A conexão TLS com o pooler de sessão do Supabase oficial passou. Apenas `DATABASE_URL` de produção foi atualizada na Vercel, preservando o escopo do Preview. O primeiro redeploy do pacote antigo falhou porque ele não contém o diretório `SaaS_Site_App`, que passou a ser configurado por outro operador. O redeploy do pacote Git em serviço, revisão `301037a`, passou. O domínio oficial aponta para `dpl_CQB2K9MRqkKRYZ1XX3rDc49bSkBe`, criado após a atualização da variável. Página e login retornaram HTTP 200. A API rejeitou credencial inválida com HTTP 401 depois de consultar o banco, e as duas APIs de leitura negaram acesso sem sessão. A validação de login válido com uma conta existente depende do titular.

O backup completo foi criptografado com DPAPI fora do repositório em `%LOCALAPPDATA%/Synapsea/release-private/backup-oficial-20261204-164507.dump.dpapi`. A cópia foi descriptografada em memória, conferida contra o original e lida integralmente pelo `pg_restore`. O catálogo inclui usuários, dispositivos e históricos térmico e cardiovascular. O SHA-256 da cópia cifrada consta no manifesto local. Nenhuma restauração foi aplicada a um banco.

A auditoria em transação somente leitura encontrou 23 migrations aplicadas. Seis têm timestamp diferente do repositório, mas o mesmo nome e SQL equivalente. Os objetos e permissões correspondentes estão presentes. A integração térmica não introduz migration adicional, então reaplicar as seis alteraria o histórico sem necessidade.
### Publicação e validação em produção — 04/12/2026

O [PR #2](https://github.com/OratiSena/PI_Synapsea/pull/2) passou pelas verificações da Vercel e foi mesclado em `main` no commit `f5efeea3f6317b8a0d4d7f57b6eefe4eb00ee4f5`. Os quatro testes do SaaS passaram com PostgreSQL descartável. O redeploy `dpl_7Kzg2n29t6iU4TqA4ZUogiBqpWpV` ativou o escopo de demonstração no domínio oficial. O backup completo anterior foi criptografado e lido integralmente. Nenhuma migration foi reaplicada.

A conta da banca é não administrativa e tem acesso apenas a `MI0802-DEMO-BANCA-01`, em grupo exclusivo sem paciente vinculado. O teste oficial confirmou login, visibilidade de uma única placa e HTTP 403 nas rotas de pacientes, histórico e cardiovascular. As credenciais foram entregues em janela local protegida.

O firmware foi gravado somente no slot de aplicação, preservando a configuração de Wi-Fi. O ESP32 confirmou quatro quadros aceitos pela API oficial, usando credencial individual e TLS. Com a serial fechada, o Chrome em viewport móvel apresentou dez quadros distintos de 80 × 62, com intervalo médio de 2.010 ms, renderização Suave HD e indicador online. Uma consulta posterior confirmou três novos quadros entre 17:12:33 e 17:12:39 BRT.

O teste oficial no celular físico por 4G/5G, o ciclo de alimentação em fonte independente e a validação física da PCB Rev.C continuam no roteiro do manual. Os segredos do Preview permanecem disponíveis para o ambiente isolado e rollback. Planeje sessões de demonstração de duração controlada de acordo com os limites de armazenamento.
### Diagnóstico de oscilação do estado térmico em produção — 04/12/2026

Os 350 quadros mais recentes apresentaram intervalo mediano de 2,005 s, p95 de 2,045 s e máximo de 6,333 s. Nenhum ultrapassou 10 s. A diferença entre captura UTC e registro no banco teve p95 de 0,929 s, e o relógio do Windows diferiu cerca de 0,12 s do PostgreSQL no momento da consulta. A API respondeu HTTP 200 nas 12 amostras de 748 a 992 ms. A COM3 registrou 45 linhas térmicas e 33 confirmações de quadro em uma janela de 45 s, sem mensagem de reinicialização, reconexão ou erro de transporte nessa janela. Uma consulta independente recebeu `EMAXCONNSESSION` na porta de sessão, com limite de 15 clientes. A coleta verificou continuidade de ingestão e encontrou um gargalo real no acesso ao banco, sem reproduzir uma interrupção térmica sustentada.

O painel usa a hora de recebimento no banco para determinar a conexão. Até 10 s, online. Acima de 10 s até 30 s, conexão instável. Acima de 30 s, offline. Duas leituras novas confirmam a recuperação. Quando a consulta falha, o painel indica indisponibilidade do site e mantém a imagem com a idade da captura. A consulta térmica passou de 400 ms para 1 s. O pool da aplicação em produção passou a liberar conexões ociosas mais cedo e usar no máximo duas por instância. Nenhum firmware, credencial ou dado do banco foi alterado.

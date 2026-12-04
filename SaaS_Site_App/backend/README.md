# Synapsea Backend

API REST educacional em Node.js, Express e PostgreSQL para dados do ESP32,
MAX30102 e Waveshare 80×62.

## Versão publicada

O [Synapsea](https://synapsea-rho.vercel.app/) está na Vercel e usa o
PostgreSQL do Supabase. O aplicativo publicado está em `SaaS_Site_App`.

## Requisitos

- Node.js 20.19 ou superior
- PostgreSQL com o esquema da migração em `supabase/migrations`
- npm

## Instalacao

1. Aplique a migração PostgreSQL em `supabase/migrations`.
   Os scripts de `backend/sql` documentam o esquema histórico em MySQL.
2. Copie `backend/.env.example` para `backend/.env` e configure `DATABASE_URL`
   com a URI do pooler do Supabase. Use um login PostgreSQL membro de
   `synapsea_runtime`. Gere um `JWT_SECRET` aleatório com pelo menos 32 bytes.
3. Na pasta `SaaS_Site_App`, instale as dependências e inicie a API:

```cmd
npm ci
npm run dev
```

O site abre em `http://127.0.0.1:3001` e a API em `http://127.0.0.1:3001/api`.

## Vercel

Defina `SaaS_Site_App` como diretório raiz do projeto Express. Configure
`DATABASE_URL` e `JWT_SECRET` como variáveis secretas. Com `DEMO_MODE=true`,
use uma conta comum pré-habilitada. O modo de demonstração desabilita
cadastro e recuperação de conta por e-mail.

## Contas e sessões

Fora do modo de demonstração, novas contas confirmam o e-mail antes de entrar.
Configure `ACCOUNT_PUBLIC_URL` com a origem HTTPS do site, `SMTP_URL` e
`MAIL_FROM` para enviar os links. No desenvolvimento, HTTP local é aceito.

O cadastro público sempre cria uma conta de Usuário. A conta tem um perfil de
monitoramento pessoal e pode se tornar Aluno ao aceitar um convite ou ter um
pedido de entrada aprovado. O perfil pessoal continua privado após a mudança.
Em **Administrar usuários**, o administrador pode promover um aluno a professor
dentro do seu escopo. **Pacientes** reúne os perfis de monitoramento e as
simulações disponíveis.

O menu da foto ou das iniciais abre **Minha conta**, onde a pessoa pode editar
o nome, a foto, a data de nascimento e o celular. O e-mail de acesso aparece para
consulta. A troca de senha encerra as sessões existentes. Para excluir a própria
conta, a pessoa confirma com a senha atual. A exclusão inclui o perfil pessoal
e suas medições. O administrador do sistema precisa de outro administrador
ativo para excluir a própria conta.

Em um banco exclusivamente local, defina `DEV_SEED_PASSWORD` e execute
`npm run seed:users` para criar as contas de desenvolvimento.

## Autenticacao

- `POST /api/auth/register`
- `POST /api/auth/login`
- `GET /api/auth/me`
- `GET /api/auth/me/profile` e `PATCH /api/auth/me/profile`
- `GET /api/auth/me/photo`
- `PATCH /api/auth/me/password`
- `DELETE /api/auth/me`
- `GET /api/auth/users` (admin, com `includeUsers=true` o administrador do sistema também lista contas Usuário)
- `PATCH /api/auth/users/:id/role` (admin, promoção de aluno a professor)
- `POST /api/auth/logout`
- `POST /api/auth/verification/request` e `POST /api/auth/verification/confirm`
- `POST /api/auth/password/request` e `POST /api/auth/password/reset`

Envie o JWT em `Authorization: Bearer TOKEN`. Sair ou redefinir a senha encerra
as sessões da conta em todos os dispositivos.

## Organizações, turmas e grupos

`GET /api/organizations` lista as organizações visíveis à conta. O perfil
`system_admin` tem visão geral do sistema. O perfil `admin` tem acesso
limitado à organização vinculada em `synapsea.organization_admins`.

Administradores do sistema criam organizações em **Organizações → Criar organização**
e podem indicar um professor responsável pelo e-mail da conta. Para uma organização
já cadastrada, use **Vincular professor**. Administradores de organização
continuam consultando somente a organização atribuída à sua conta.
`DELETE /api/organizations/:id` remove uma organização e suas turmas no escopo
do administrador. Professores vinculados adicionam turmas e podem editar o nome
das turmas e grupos sob sua responsabilidade.

`GET /api/classes` lista as turmas disponíveis para a conta. Professores
criam turmas e gerenciam grupos, alunos e pacientes compartilhados nas turmas
às quais estão vinculados. **Administrar alunos** lista os alunos que o professor
tem permissão para consultar, com busca por nome, turma ou grupo e opções para
retirar vínculos. **Administrar usuários** mantém os filtros de cargo e a gestão
dos perfis para administradores dentro do seu escopo.

Professores veem os dados dos alunos vinculados às suas turmas. Alunos veem
seus próprios dados e os perfis de pacientes explicitamente compartilhados
com seus grupos. Remover um aluno do grupo também revoga os compartilhamentos
de pacientes dele naquele grupo.

Usuários podem procurar as organizações disponíveis e solicitar entrada.
Alunos consultam somente as organizações em que têm matrícula ativa e
podem solicitar entrada nas turmas e grupos dessas organizações.
Professores decidem pedidos do seu escopo. Administradores também decidem
pedidos de entrada em organizações.
A primeira aprovação cria a matrícula, promove a conta a Aluno e encerra
os pedidos pendentes para outras organizações.

Em **Organizações**, professores podem convidar para a organização, turma ou
grupo em que atuam. O administrador da organização pode convidar alguém para
a própria organização. O destinatário precisa ter confirmado o e-mail da conta
no Synapsea. O convite aparece no sino e em **Organizações → Convites recebidos**.
Ao aceitar, uma conta **Usuário** se torna **Aluno** da organização. Alunos com
matrícula ativa recebem convites dentro da organização em que já estão vinculados.
Um convite de professor para turma ou grupo também cria os vínculos necessários
nos níveis acima. Se o destinatário já tiver um pedido de entrada pendente para
a mesma organização, a equipe pode decidir esse pedido em **Organizações**.

Para compartilhar um perfil acadêmico, cadastre-o em **Pacientes**. Em
**Organizações → Turma → Grupo**, pesquise pelo nome em **Perfis de pacientes
compartilhados** e selecione **Adicionar ao grupo**. Alunos podem compartilhar
seus próprios perfis acadêmicos. O professor pode compartilhar perfis que
cadastrou e perfis acadêmicos dos seus alunos naquele grupo.

### Matrículas e renovações

Cada matrícula de Aluno vale por um ano na organização. As matrículas existentes
recebem um ano a partir da migração. A data de vencimento aparece em
**Organizações → Matrículas**. Nos últimos 15 dias, o aluno pode solicitar
renovação antecipada. A aba **Renovações** aparece para os administradores
da organização enquanto houver pedidos pendentes. Se a organização estiver sem
administrador ativo com e-mail confirmado, o administrador do sistema assume a
análise. A aprovação soma um ano ao vencimento atual. A recusa preserva a data original.

Administradores podem retirar a matrícula em **Administrar usuários**.
Professores podem retirar vínculos em **Administrar alunos** ou nas listas em
**Organizações**, dentro da organização, turma ou grupo sob sua responsabilidade.
Retirar de uma turma inclui seus grupos.
Retirar de uma organização ou deixar vencer encerra os vínculos acadêmicos
daquela organização. A conta volta a **Usuário** se ficar sem matrícula ativa.
Medições e conta pessoal são preservadas. O aluno pode pedir acesso novamente.

`GET /api/enrollments` informa as matrículas do aluno e as pendências da equipe.
`/api/enrollments/renewals` recebe solicitações e decisões. O Supabase Cron
processa os vencimentos a cada 15 minutos. A API confere vencimentos também
ao validar a sessão.

Professores podem excluir as turmas às quais estão vinculados e seus grupos.
`DELETE /api/classes/:classId` remove a turma, seus grupos e os vínculos.
`DELETE /api/classes/groups/:groupId` remove apenas o grupo e seus vínculos.
As contas, os dispositivos e as medições são preservados.

## PCBs dos grupos

O aluno vinculado ao grupo pode conectar uma PCB térmica e uma cardíaca.
No vínculo manual, informe o ID e o tipo da PCB. **Vincular placa** fornece
o ID e um token exibido uma vez para configurar o firmware. Use o ID
em `X-Device-Id` e o token em `X-Device-Token`. Envie a PCB cardíaca a
`POST /api/vitals` e a térmica a `POST /api/temperature` (grade atual de 8 × 8).
O servidor usa o grupo do vínculo ativo e ignora identificadores de grupo ou
paciente enviados no corpo.

O aluno que conectou a placa ou o professor que orienta o grupo pode
desvinculá-la. Uma placa com vínculo ativo precisa ser desvinculada antes
de ser conectada a outro grupo da mesma organização. Uma transferência ou
religação emite um novo token e invalida o anterior.
O histórico permanece no grupo que recebeu as medições. As rotas de histórico
aceitam `groupId` e `deviceId` como filtros dentro do escopo da conta.

Na **Visão Geral**, uma placa cardíaca e uma térmica vinculadas ao mesmo grupo
aparecem juntas no seletor, por exemplo **PCB Grupo 1**. A opção reúne os dados
das duas placas. Uma placa sem par aparece individualmente. O seletor também
mostra as simulações quando estiverem disponíveis para a conta.

### Busca de PCBs por Bluetooth

O firmware precisa anunciar o serviço BLE `68935e11-7750-489e-b404-c3cb8c3ed601`.
A característica `68935e11-7750-489e-b404-c3cb8c3ed602` deve aceitar leitura
e retornar um JSON UTF-8 com `id` (o ID da placa) e `kind` (`thermal` ou
`cardio`). A característica `68935e11-7750-489e-b404-c3cb8c3ed603` recebe
o token hexadecimal em UTF-8 por escrita com resposta. O firmware deve
restringir essa escrita a uma sessão de configuração iniciada na placa,
com conexão criptografada e pareamento autenticado. O site precisa estar
em HTTPS e o navegador precisa oferecer Web Bluetooth.

## Visão Geral, monitoramento térmico e alertas

A **Visão Geral** inclui três indicadores circulares para a fonte selecionada.
Eles mostram a presença de batimentos, SpO₂ e respiração nas leituras, a proporção
de mapas térmicos no histórico exibido e a proporção de alertas críticos. Nas
simulações, o terceiro indicador mostra os momentos com evento. A aba
**Monitoramento térmico** exibe o mapa do sensor Waveshare 80×62.

Na **Central de alertas**, há filtros com contadores por nível. A seta de uma
linha abre os detalhes do evento. Contas com permissão podem marcar o alerta
como lido.

- `GET /api`
- `GET /api/system/status`
- `GET /api/vitals/latest`
- `GET /api/vitals/history`
- `POST /api/vitals`
- `GET /api/temperature/latest`
- `GET /api/temperature/history`
- `POST /api/temperature`
- `GET /api/insights/latest`

Os endpoints de leitura exigem JWT e aceitam os filtros `patientId` e
`deviceId` dentro das permissões da conta. Os sensores enviam `X-Device-Id`
e `X-Device-Token` com um token hexadecimal aleatório de 32 bytes cujo
hash SHA-256 está cadastrado no dispositivo. A API associa as medições ao
paciente vinculado àquele dispositivo.

O endpoint de temperatura aceita a matriz bruta `grid` 8x8 e, opcionalmente,
`interpolatedGrid`, `interpolationWidth`, `interpolationHeight`,
`heatmapPixels` e `heatmapColors`. Clientes antigos continuam compatíveis
usando apenas `grid`.

## Assistente de análise

A interface tem uma caixa de pergunta central, sugestões clicáveis e uma
conversa com a caixa de mensagem na parte inferior. **Nova conversa** limpa
o histórico exibido. A interface informa quando o serviço de IA está desconectado.

A tela **Assistente de análise** usa `GET /api/analysis` para saber se o serviço
está configurado e `POST /api/analysis` para enviar perguntas. Ambos exigem
sessão do Synapsea. O histórico fica na página durante a conversa e o
assistente recebe até quatro turnos anteriores como contexto. Trocar a fonte
das medições limpa a conversa atual.

O backend chama a URL completa de `LLM_ANALYSIS_URL` com `Authorization: Bearer`
e o segredo de `LLM_ANALYSIS_TOKEN`. Configure essas variáveis no servidor
quando o serviço do Vitor estiver disponível. Em produção o endpoint precisa
aceitar HTTPS e ser acessível ao backend da Vercel. Em desenvolvimento é
aceito HTTP apenas no loopback. O serviço deve validar o token e responder
com `Content-Type: application/json` e `{"answer":"..."}` em até 12 segundos.

Contrato enviado pelo Synapsea:

```json
{
  "version": 1,
  "question": "O que significa SpO₂?",
  "history": [],
  "context": null
}
```

Por padrão, `LLM_MEASUREMENTS_ENABLED=false`. Após validar a política de uso
do serviço privado, habilite a opção para que cada solicitação possa incluir
resumos de até oito leituras cardíacas e oito térmicas das últimas 24 horas.
O contexto contém `scope` (`personal` ou `group`), `windowHours`, `cardiac`
(`bpm`, `spo2`, `minutesAgo`) e `temperature` (`minC`, `avgC`, `maxC`,
`minutesAgo`). O servidor verifica a propriedade e o acesso ao grupo antes
da consulta. Nomes, e-mails, IDs, mapas térmicos e sinais brutos são omitidos
do contexto estruturado. A pergunta e o histórico são entradas do usuário.
O serviço da IA deve tratar esses textos como entradas não confiáveis e
aplicar seu próprio controle de volume e retenção.

## Ajuda e navegação

A **Central de ajuda** fica no menu lateral e no menu da conta. O guia
**Primeiros passos** aparece na primeira visita à Visão Geral de cada perfil
no navegador e pode ser reaberto pela ajuda ou pelo menu da conta.
A busca lateral encontra atalhos por termos como “senha”, “turma” e “PCB”.
O sino reúne convites, decisões de acesso e avisos de matrícula. A marcação
de leitura fica salva no navegador por conta, e cada aviso abre a tela correspondente.

## Gestao

- `GET /api/devices`
- `GET /api/devices/assignments`
- `GET /api/patients`
- `POST /api/patients`
- `GET /api/alerts`
- `PATCH /api/alerts/:id/read`
- `GET /api/reports`
- `POST /api/reports`
- `POST /api/reports/generate`
- `PATCH /api/settings`

Respostas de sucesso usam `{ "data": ... }`. Erros usam
`{ "error": "mensagem" }`.

Alertas, insights e relatorios usam linguagem educacional e nao representam
diagnostico, tratamento ou avaliacao medica profissional.

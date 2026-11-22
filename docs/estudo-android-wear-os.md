# Estudo: DevEfficiency no Android e no Wear OS (mostrador de relógio)

> Objetivo: levar o DevEfficiency para um app Android e para um **mostrador (watch face) no Wear OS**, com as mudanças feitas em qualquer lugar (web, celular, MCP, workers) aparecendo **nos dois** quase em tempo real.

---

## 1. Ponto de partida: o que o sistema já oferece

| Aspecto | Situação atual | Impacto para mobile |
|---|---|---|
| API | Fastify v4, REST em `/api/*` (`src/routes.ts`), JSON | Pode ser consumida direto pelo app. Ótimo ponto de partida |
| Auth | JWT de **1h**, sem refresh token (`authController.auth`) | No celular, a sessão cai toda hora. **Precisa de refresh/token de dispositivo** |
| Payload do JWT | `jsonwebtoken.sign({ user })` assina o **registro inteiro do usuário, com o hash da senha** | Hoje já é um problema, e fica pior com o token gravado em aparelhos. Corrigir antes (assinar só `id`/`username`) |
| Dashboard | `assets/js/dashboard.js` faz ~13 chamadas (`/os`, `/billings`, `/payables`, `/bank-accounts`, `/tickets/summary`, `/crm/followups`, `/reports/recurrence`…) e **calcula as métricas no navegador** | No celular, e ainda mais no relógio, isso custa bateria e dados. **Criar um endpoint agregado** |
| Eventos de domínio | Hooks do Sequelize (`src/hooks/*`) com `afterCommit` em OS, protocolo, cobrança, recibo, conta a pagar | **É o gancho certo** para avisar os aparelhos de que algo mudou |
| Rotinas | Workers (`src/jobs.ts`): assinaturas, contas a pagar, saldo, lembretes de cobrança, follow-ups do CRM | Também mudam dados e precisam avisar os aparelhos |
| "OS atual" | `GET /api/utils/currentOs`: só existe uma OS com status `Em correções` (regra em `serviceOrderHooks.beforeSave`) | Informação perfeita para o mostrador: o que estou fazendo agora |
| Tempo real | Não existe (sem WebSocket/SSE/push) | Peça nova, e é ela que garante que tudo se atualize nos dois |

**Conclusão:** o backend continua sendo a única fonte da verdade. O que falta é (a) autenticação para dispositivos, (b) um resumo agregado e (c) um canal de push.

---

## 2. Arquitetura recomendada

```
                    ┌──────────────────────────── Backend DevEfficiency (Fastify + MySQL) ─────────────────────────┐
 Web (Vue) ───────► │ REST /api/*   +  /api/mobile/summary (novo)   +  /api/devices (novo)   +  /api/events SSE (novo) │
 MCP / Workers ───► │ Hooks Sequelize (afterCommit) ──► EventBus ──► debounce ──► FCM (firebase-admin)               │
                    └───────────────────────────────────────────────┬──────────────────────────────────────────────┘
                                                                    │ push "data message" (só o aviso: {type, version})
                                                                    ▼
                                         ┌──────────── App Android (celular) ────────────┐
                                         │ FirebaseMessagingService → WorkManager          │
                                         │   → GET /api/mobile/summary → Room (cache)      │
                                         │   → Wearable Data Layer (DataClient.putDataItem)│
                                         └──────────────────────┬──────────────────────────┘
                                                                │ Bluetooth / Wi-Fi (Data Layer sincroniza sozinho)
                                                                ▼
             ┌──────────────── Relógio Wear OS ─────────────────────────────────────────────┐
             │ App Wear: WearableListenerService → DataStore                                 │
             │   → ComplicationDataSourceUpdateRequester.requestUpdateAll()                  │
             │   → TileService.getUpdater().requestUpdate()                                  │
             │ Mostrador (Watch Face Format, XML) mostra as complicações do próprio app      │
             └───────────────────────────────────────────────────────────────────────────────┘
```

### Por que esse caminho

- **Push leve (FCM) + busca do resumo**: o push só diz "o resumo mudou, versão N". O celular busca um único JSON pequeno. Assim nenhum dado financeiro passa pelos servidores do Google e o payload nunca chega perto do limite de 4 KB do FCM.
- **O relógio não fala com a API**: o celular repassa os dados pela **Wearable Data Layer API**, que já cuida de fila, reenvio e reconexão. O relógio não guarda credencial nem gasta bateria com rede. (Relógios LTE sem o celular por perto ficam como evolução opcional, chamando a API direto.)
- **Redundância**: se um push se perder, um `PeriodicWorkRequest` a cada 15 min no celular busca o resumo, e o próprio app compara `version`/ETag para não reprocessar o que não mudou.
- **Com o app aberto**: SSE em `/api/events` (o Fastify suporta com `reply.raw`) para a tela atualizar na hora, sem depender do FCM.

---

## 3. Wear OS: mostrador, como deve ser feito

### 3.1 Watch Face Format (WFF) é obrigatório
O Google passou a exigir o **Watch Face Format**, um formato declarativo em XML que é o próprio sistema que renderiza, para mostradores publicados no Play. O formato antigo (Jetpack Watch Face / `WatchFaceService` com código) está sendo descontinuado (pela comunicação do Google, novos mostradores no formato antigo não são mais aceitos e a instalação deles deixa de ser suportada a partir de 2026; **confirme o status atual em developer.android.com/training/wearables/wff antes de começar**).

Consequência prática: **o mostrador WFF não roda código nem chama a API**. Os dados do DevEfficiency entram no mostrador por **complicações**, e quem as fornece é o app Wear.

### 3.2 Três peças no relógio

| Peça | Tipo | Papel |
|---|---|---|
| `wear-app` | App Wear OS (Kotlin + Compose for Wear OS) | Recebe dados do celular, expõe as **Complication Data Sources**, os **Tiles** e telas de detalhe |
| `watchface` | Pacote WFF (APK/AAB **só com recursos**, `hasCode=false`) | O visual: hora, layout, cores, modo ambiente, slots de complicação já apontando para as fontes do `wear-app` (`DefaultProviderPolicy`) |
| `phone-app` | App Android | Login, push, sincronização, telas completas |

### 3.3 O que mostrar no mostrador (proposta)

| Slot | Fonte (Complication Data Source) | Tipo de complicação | Origem no backend |
|---|---|---|---|
| Central/grande | **OS em correções**: `#123 · Cliente`, com o tempo desde o início | `LONG_TEXT` / `SHORT_TEXT` + timer (`TimeDifferenceComplicationText`, que conta sozinho sem precisar de update) | `utils/currentOs` + `os-entries` |
| Superior | **Saldo bancário consolidado** | `SHORT_TEXT` | `bank-accounts` |
| Esquerda | **A pagar hoje/7 dias** (qtd + valor) | `RANGED_VALUE` ou `SHORT_TEXT` | `payables` |
| Direita | **Cobranças vencidas** (qtd) | `SHORT_TEXT` com ícone de alerta | `billings` |
| Inferior | **Chamados que pedem atenção + follow-ups do CRM** | `SHORT_TEXT` | `tickets/summary`, `crm/followups` |
| Opcional | **MRR** / meta do mês | `GOAL_PROGRESS` / `RANGED_VALUE` | `reports/recurrence` |

Toque em cada complicação → abre a tela do `wear-app` (lista curta) ou "abrir no celular" (`RemoteActivityHelper`).

**Tiles** (deslizar a partir do mostrador): "Hoje" (a pagar/receber), "OS atual" com botões para *iniciar/encerrar apontamento* e "Alertas".

### 3.4 Privacidade no pulso
Valor financeiro no pulso fica à vista de qualquer um. Proposta:
- **Modo discreto** (configuração sincronizada): mostra `R$ •••` ou só os indicadores (▲/▼, quantidades).
- No **modo ambiente** (AOD), mostrar só a hora e a OS atual, sem valores.
- O WFF tem `UserConfigurations`, então dá para o usuário escolher no próprio editor do mostrador quais slots mostram valores.

### 3.5 Bateria e limites
- Fontes de complicação com `UPDATE_PERIOD_SECONDS = 0` (sem polling) e atualizadas **só por push**, via `requestUpdateAll()`, quando chega um DataItem novo.
- O tempo decorrido da OS é calculado pelo sistema (timer da complicação), então não precisa atualizar a cada minuto.
- O Data Layer agrupa as entregas. O backend deve **agrupar eventos** (por exemplo, janela de 5–10 s) para não mandar 20 pushes quando um protocolo gera várias parcelas.

---

## 4. Sincronização "reflete nos dois": detalhes

### 4.1 Contrato do resumo (`GET /api/mobile/summary`)
Calculado **no servidor**, reaproveitando a lógica que hoje está no `dashboard.js`:

```json
{
  "version": 1842,               // cresce a cada mudança relevante (ou hash do conteúdo)
  "generatedAt": "2026-11-22T13:05:00Z",
  "currentOs": { "id": 123, "subject": "Ajuste checkout", "client": "ACME", "startedAt": "2026-11-22T11:40:00Z", "openEntryId": 991 },
  "bank": { "balance": 48210.55, "accounts": 3 },
  "payables": { "todayCount": 2, "todayValue": 1890.0, "next7Count": 6, "next7Value": 7420.0 },
  "billings": { "overdueCount": 4, "overdueValue": 12300.0, "pendingValue": 30100.0 },
  "tickets": { "attention": 3 },
  "crm": { "followupsToday": 5, "overdue": 1 },
  "subscriptions": { "active": 27, "mrr": 18900.0 }
}
```
Com `ETag` para o app receber `304` quando nada mudou.

### 4.2 Gatilhos no backend
Um `EventBus` simples (`src/utils/events.ts`) chamado dentro dos `afterCommit` já existentes:

| Hook / worker | Evento |
|---|---|
| `serviceOrderHooks.afterCreate/afterUpdate` | `os.changed` (afeta `currentOs`) |
| `Os_entry` (novo hook) | `os.entry` |
| `billingHooks`, `receiptHooks`, `protocolHooks` | `finance.changed` |
| `payableHooks` | `payables.changed` |
| `bankTransfer`, `balanceWorker` | `bank.changed` |
| `ticketsController`, `crmFollowupsWorker` | `attention.changed` |

O listener agrupa por alguns segundos, incrementa `version` (tabela `config` ou uma `sync_state`) e:
1. publica no SSE para os clientes conectados (web e app aberto);
2. envia FCM `data` (`{ "t": "summary", "v": 1842 }`) para os `devices` cadastrados, com `priority: high` só para alertas (OS mudou, cobrança paga) e `normal` para o resto.

### 4.3 Escrita a partir do celular/relógio
- O celular escreve direto na API REST que já existe (`POST /os-entries`, `PUT /service_orders/:id`…). O hook dispara e **todos** os aparelhos recebem o novo estado, inclusive o próprio celular, o que fecha o ciclo.
- O relógio manda a ação pelo `MessageClient` (`/action/os-entry/stop`) → o celular executa na API → o resultado volta pelo fluxo normal. Sem conexão, o celular enfileira no WorkManager (com chave de idempotência) e reenvia depois.
- Atualização otimista na UI, que se acerta com o próximo `summary`.

---

## 5. Mudanças necessárias no backend

1. **Autenticação de dispositivos**
   - Corrigir o payload do JWT (`{ sub: user.id, username }`, sem o hash da senha).
   - `POST /api/auth/refresh` com refresh token rotativo (tabela `user_devices`: `id, UserId, name, platform, fcmToken, refreshTokenHash, lastSeenAt, revokedAt`).
   - Access token curto (15–60 min) + refresh longo (30–90 dias), que pode ser revogado pela tela de Configurações ("Dispositivos conectados").
2. **`/api/devices`**: registrar/atualizar o token FCM e revogar.
3. **`/api/mobile/summary`**: agregação no servidor (e o `dashboard.js` pode passar a usar também, ganhando desempenho na web).
4. **EventBus + FCM** (`firebase-admin`, credencial da service account via `.env`, igual ao padrão S3/Resend).
5. **SSE `/api/events`** (opcional na fase 1).
6. **Hook em `Os_entry`** para avisar início/fim de apontamento.
7. HTTPS obrigatório e domínio público. O docker-compose atual expõe só a porta, então o app precisa de um proxy TLS (Caddy/Traefik/Nginx) na frente.

Nenhuma dessas mudanças quebra a web atual.

---

## 6. Stack recomendada para os apps

| Camada | Escolha | Motivo |
|---|---|---|
| Linguagem | **Kotlin nativo** | Wear OS (complicações, tiles, Data Layer) só é bem suportado nativo. Flutter/RN no celular obrigaria a manter duas stacks |
| Projeto | Gradle multi-módulo: `:core-model`, `:core-data`, `:phone-app`, `:wear-app`, `:watchface` | Modelos e serialização do Data Layer compartilhados entre celular e relógio |
| UI celular | Jetpack Compose + Material 3 | |
| UI relógio | Compose for Wear OS + ProtoLayout (Tiles) | |
| Rede | Retrofit/OkHttp + kotlinx.serialization (ou Ktor) | `Authenticator` do OkHttp faz o refresh automático |
| Cache | Room (celular), DataStore (relógio) | Offline-first |
| Background | WorkManager + FCM | |
| DI | Hilt | |
| Segredos | EncryptedSharedPreferences / Android Keystore para o refresh token | |
| Login | Usuário/senha + biometria para destravar (BiometricPrompt) | |

Alternativa mais rápida para o celular: um **TWA/PWA** do frontend Vue atual dentro de uma casca nativa que cuida de push e Data Layer. Ajuda a entregar o celular mais cedo, mas o relógio continua 100% nativo. Só vale a pena se a prioridade for o relógio e o celular servir apenas de ponte.

---

## 7. Escopo do app Android (celular)

**MVP (útil no dia a dia):**
- Início: o mesmo resumo do dashboard (saldo, a pagar, vencidas, MRR, OS atual, chamados, follow-ups).
- OS: lista, detalhe, mudança de status, **apontamentos (iniciar/encerrar)**.
- Cobranças: lista, marcar como paga, reenviar e-mail, abrir PDF (o `pdfLinkController` já gera link assinado).
- Contas a pagar: vencendo, marcar como paga.
- Chamados: lista e resposta.
- CRM: follow-ups do dia, registrar atividade.
- Notificações: cobrança paga, conta vencendo, chamado novo, follow-up, divergência de saldo (os e-mails que os workers já mandam viram push).

**Depois:** clientes/contatos (com discar/WhatsApp), protocolos, conciliação (só consulta), relatórios em gráfico, widget de tela inicial (Glance) usando o mesmo `summary`.

---

## 8. Plano em fases (estimativa para 1 dev)

| Fase | Entregas | Esforço |
|---|---|---|
| **0. Backend base** | Corrigir JWT, refresh token + `user_devices`, `/mobile/summary` com ETag, HTTPS | 1–1,5 sem. |
| **1. Celular MVP (somente leitura) + push** | Login, Início, listas de OS/cobranças/contas, FCM + EventBus, WorkManager | 2–3 sem. |
| **2. Relógio v1** | `wear-app` com Data Layer, 5 fontes de complicação, mostrador WFF com slots padrão, modo discreto/ambiente | 2–3 sem. |
| **3. Ações** | Apontamentos e status de OS no celular; Tile "OS atual" com iniciar/encerrar no relógio; marcar como pago | 2 sem. |
| **4. Polimento** | SSE, widget Glance, biometria, mais telas, testes em aparelhos reais, publicação no Play (faixa interna → produção) | 2 sem. |

**Total aproximado: 9–12 semanas** até celular + relógio completos. Um protótipo com o relógio funcionando (fases 0 + 2, usando um celular mínimo só como ponte) sai em ~3–4 semanas.

---

## 9. Riscos e cuidados

| Risco | Mitigação |
|---|---|
| Mudanças de política do Wear OS/WFF | Usar só WFF + APIs oficiais (Complications/Tiles). Acompanhar a versão mínima do WFF (Wear OS 4+) |
| Relógios antigos (Wear OS 2/3) sem WFF | Fora do escopo. Público-alvo: Wear OS 4+ (Pixel Watch, Galaxy Watch 4+ atualizados) |
| Dados financeiros em aparelho perdido | Revogar dispositivo, token no Keystore, modo discreto, sem valores no AOD |
| Push que não chega (Doze, fabricantes) | WorkManager periódico + ETag. Push `high` só para alertas |
| Sistema multi-instância (self-hosted) | O app pede a **URL do servidor** no login. Cada instância precisa do próprio projeto Firebase, ou de um relay central de push (decidir) |
| Lógica de métricas duplicada (web × summary) | Migrar o `dashboard.js` para usar `/mobile/summary` (renomear para `/dashboard/summary`) |
| Excesso de atualizações | Agrupar eventos no backend; complicações sem polling |

---

## 10. Decisões em aberto

1. **Uso pessoal ou produto?** Se for só para a Codlinx, dá para distribuir por APK/faixa interna do Play e usar um único projeto Firebase. Se for produto self-hosted, é preciso resolver o push por instância.
2. **Relógio com LTE sem o celular** é necessário? (Muda: o relógio passa a ter credencial própria e chamar a API.)
3. **Quais 4–5 informações** realmente vão no mostrador (a sugestão está no item 3.3).
4. **Ações no relógio**: só leitura no início, ou já com iniciar/encerrar apontamento?
5. Celular **nativo completo** ou **PWA/TWA + ponte nativa** para chegar mais rápido?

---

### Próximo passo sugerido
Começar pela **Fase 0** no repositório (correção do JWT, refresh token, `/api/mobile/summary` e EventBus com FCM). Ela é pequena, não quebra nada e já melhora a web, que ganha um dashboard com uma chamada só.

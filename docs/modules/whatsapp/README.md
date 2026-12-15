# WhatsApp (Meta Cloud API)

Integração oficial com a **WhatsApp Business Cloud API** da Meta.

## O que já funciona

- **Enviar orçamento pelo WhatsApp**: botão verde na coluna Ações da lista de orçamentos. Envia o mesmo PDF do "Baixar PDF".
  - **Modelo aprovado** (padrão): usa o modelo `orcamento_enviado`. Funciona a qualquer momento.
  - **Documento com mensagem livre**: a Meta só entrega se o cliente mandou mensagem para o número nas últimas 24h.
- Telefone sugerido: celular do cadastro do cliente → telefone do orçamento → telefone fixo do cliente.
- Cada envio (sucesso ou erro) fica em `public."whatsappMessages"`, com usuário, cliente e orçamento.

Código:

| Arquivo | Função |
|---|---|
| `backend/services/whatsapp/whatsappCloudClient.js` | Chamadas à Graph API (upload do PDF, envio) |
| `backend/controllers/budgetsWhatsappController.js` | `GET /api/budgets/:id/whatsapp-defaults`, `POST /api/budgets/:id/send-whatsapp` |
| `backend/repositories/whatsappMessages/` | Histórico (tabela criada sozinha) |
| `backend/public/budgets/js/budgets.whatsapp.js` | Modal de envio |

Testes: `cd backend && node --test services/whatsapp/`

## Configuração (.env do serviço / secret ENV_FILE do GitHub)

```
WHATSAPP_TOKEN=<token permanente do usuário do sistema>
WHATSAPP_PHONE_NUMBER_ID=<Phone Number ID do número que envia>
# opcionais
WHATSAPP_API_VERSION=v25.0
WHATSAPP_BUDGET_TEMPLATE=orcamento_enviado
WHATSAPP_TEMPLATE_LANG=pt_BR
```

Sem `WHATSAPP_TOKEN` e `WHATSAPP_PHONE_NUMBER_ID` o botão avisa que o WhatsApp não está configurado; nada mais muda no ERP.

Cada cliente (serviço Cloud Run) usa o próprio `.env`, então cada um pode ter o seu número.

## Modelo a cadastrar na Meta

WhatsApp Manager → Modelos de mensagem → Criar modelo.

- **Nome:** `orcamento_enviado`
- **Categoria:** Utilidade
- **Idioma:** Português (BR)
- **Cabeçalho:** Documento
- **Corpo:**

```
Olá, {{1}}! Segue o orçamento nº {{2}}, no valor de {{3}}, enviado por {{4}}. Se tiver qualquer dúvida, é só responder esta mensagem.
```

- **Exemplos das variáveis:** `{{1}}` Maria Silva · `{{2}}` 1234 · `{{3}}` R$ 1.500,00 · `{{4}}` Consart
- **Rodapé (opcional):** nome da empresa.

As 4 variáveis precisam ficar nessa ordem: o ERP envia cliente, número, valor e empresa.
Se mudar o nome do modelo, ajuste `WHATSAPP_BUDGET_TEMPLATE`.

## Testar com o número de teste da Meta

1. No app da Meta, "Etapa 1. Experimente": use o Phone Number ID do número de teste e o token (temporário, 24h, ou o permanente).
2. Cadastre o seu celular como destinatário de teste (o número de teste só envia para até 5 números cadastrados).
3. Crie o modelo `orcamento_enviado` na conta de teste e espere a aprovação.
4. Coloque as variáveis no `.env` local (`npm run start:local`) e envie um orçamento para o seu celular.

## Próximas fases

- Webhook (`/api/webhooks/whatsapp`): status entregue/lido e mensagens recebidas.
- Caixa de entrada com vários atendentes no mesmo número (atribuir/transferir conversa).
- Nota fiscal emitida e lembretes de pagamento.

## Conectar o número do app WhatsApp Business (coexistência)

Página só para admin: `/public/whatsappConnect/whatsappConnect.html`.

1. No app da Meta, crie uma configuração do **Login do Facebook para Empresas** com o modelo *WhatsApp Embedded Signup* e anote o ID dela (`WHATSAPP_ES_CONFIG_ID`).
2. Em Configurações > Básico, informe o domínio `erp.consart.com.br`, e no Login do Facebook para Empresas, os domínios permitidos para o SDK JavaScript.
3. Abra a página, clique em **Conectar com o Facebook** e escolha conectar o app WhatsApp Business existente. Leia o QR code no celular.
4. O ERP troca o code (com `WHATSAPP_APP_SECRET`) ou usa o `WHATSAPP_TOKEN`, inscreve o app na WABA (`subscribed_apps`) e pede a sincronização de contatos e histórico (`smb_app_data`, até 24 h após conectar).
5. Atribua a nova WABA ao usuário do sistema, recrie o modelo `orcamento_enviado` nela e atualize `WHATSAPP_PHONE_NUMBER_ID`.

O deploy (`modo=completo`) aplica `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_APP_SECRET` e `WHATSAPP_ES_CONFIG_ID` de secrets próprios do GitHub, quando existirem, por cima do ENV_FILE.

## Painel de contas de WhatsApp por CNPJ

Página só para admin: `/public/whatsappAccounts/whatsappAccounts.html`.

Liga o CNPJ de cada empresa cliente da Consart ERP ao seu número de WhatsApp Business: nome, número, Phone Number ID, WABA ID, Business ID, token, modelo de orçamento e situação (ativa/inativa). O botão **Buscar** preenche o nome pelo cadastro de clientes Consart (`customersConsart`); o botão **Testar** confere o número e o token na Meta. Quem conecta pela página *Conectar WhatsApp* informando o CNPJ já fica salvo aqui (com o token de negócio, quando há `WHATSAPP_APP_SECRET`).

Tabela: `public."whatsappAccounts"` (criada sozinha, um CNPJ por linha). O token nunca volta inteiro para a tela; com `WHATSAPP_ACCOUNTS_ENC_KEY` no `.env` ele fica cifrado (AES-256-GCM) no banco.

| Rota | Quem | O que faz |
|---|---|---|
| `GET /api/whatsapp/accounts?q=&active=` | admin | lista |
| `POST /api/whatsapp/accounts` | admin | cria |
| `GET/PUT/DELETE /api/whatsapp/accounts/:id` | admin | lê / edita (token vazio = mantém) / exclui |
| `POST /api/whatsapp/accounts/:id/test` | admin | testa na Meta |
| `GET /api/whatsapp/accounts/customer-lookup?cnpj=` | admin | dados do cliente Consart |
| `GET /api/whatsapp/accounts/by-cnpj/:cnpj` | usuário logado | conta do CNPJ, sem token |
| `GET /api/whatsapp/accounts/by-cnpj/:cnpj` + header `X-WhatsApp-Accounts-Key` | outro serviço | conta do CNPJ **com** `access_token` |

### Como o envio escolhe o número

`services/whatsapp/whatsappAccountResolver.js` (`resolveWhatsAppConfig()`), usado pelo envio de orçamento:

1. Conta ativa do painel com o CNPJ da empresa ativa deste ERP (tabela `enterprises`).
2. Se não tiver, pergunta ao ERP central (`WHATSAPP_ACCOUNTS_API_URL` + `WHATSAPP_ACCOUNTS_API_KEY`).
3. Se não tiver, usa `WHATSAPP_TOKEN` / `WHATSAPP_PHONE_NUMBER_ID` do `.env`, como antes.

O modelo da conta (`template_name`/`template_language`) vale mais que `WHATSAPP_BUDGET_TEMPLATE`.

```
# no ERP central (00000): libera a API by-cnpj com token para as cópias
WHATSAPP_ACCOUNTS_API_KEY=<chave longa aleatória>
WHATSAPP_ACCOUNTS_ENC_KEY=<outra chave, para cifrar os tokens>   # opcional
# nas cópias de cliente (00001, 00002...)
WHATSAPP_ACCOUNTS_API_URL=https://erp.consart.com.br/bh3supplys
WHATSAPP_ACCOUNTS_API_KEY=<a mesma chave do central>
```

Atenção: se ligar `WHATSAPP_ACCOUNTS_ENC_KEY` depois de ter tokens salvos, os antigos continuam legíveis (texto); se trocar ou apagar a chave, os tokens cifrados param de funcionar e precisam ser colados de novo.

Testes: `cd backend && node --test repositories/whatsappAccounts/*.test.js services/whatsapp/*.test.js`

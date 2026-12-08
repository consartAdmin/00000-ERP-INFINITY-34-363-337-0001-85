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

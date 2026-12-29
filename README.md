<p align="center">
    <img src="./assets/logo-full-shopixturbo-1536x1024.png" width="640" height="auto" alt="ShopixTurbo" />
</p>

**A documentação também está disponível via Swagger na rota GET /api/v1/docs**

# ShopixTurbo Backend

Uma API RESTful para fazer a integração e consumo da API oficial da Shopee e futuramente outros marketplaces.

## ⚠️ Antes de continuar

Este projeto ainda está em desenvolvimento, se você encontrar algum problema, comportamento inesperado, bugs, por favor reporte o problema ao desenvolvedor:

Ao reportar, inclua:

- Passos para reproduzir o bug
- O que você esperava que acontecesse
- O que realmente aconteceu
- Logs ou prints se possível

👉 [Reportar bug ao desenvolvedor](https://github.com/developer-gilberto/shopixturbo-backend/issues/new)

## Sumário

- [Sobre o Projeto](#sobre-o-projeto)
- [Tecnologias](#tecnologias)
- [Estrutura do Projeto](#estrutura-do-projeto)
- [Pré-requisitos](#pré-requisitos)
- [Instalação](#instalação)
- [Configuração](#configuração)
- [Executando a Aplicação](#executando-a-aplicação)
- [API e Documentação](#api-e-documentação)
- [Banco de Dados](#banco-de-dados)
- [Filas e Cache](#filas-e-cache)
- [Testes](#testes)
- [Scripts Disponíveis](#scripts-disponíveis)
- [Segurança](#segurança)
- [Desenvolvimento](#desenvolvimento)
- [Deploy](#deploy)

---

## Documentação para IA

Este projeto utiliza **OpenCode** com agentes e skills especializados:

| Arquivo                                 | Propósito                       |
| --------------------------------------- | ------------------------------- |
| `.opencode/agents/core-rules.md`        | Regras, padrões e proibições    |
| `.opencode/skills/docs-writer/SKILL.md` | Workflow de atualização de docs |

> **Para IA/Desenvolvedores:** Sempre siga as regras definidas em `core-rules.md` ao fazer alterações no código.

---

## Sobre o Projeto

ShopixTurbo Backend é uma API RESTful desenvolvida com NestJS para integração e consumo da API oficial da Shopee. O projeto foi arquitetado para suportar múltiplos marketplaces no futuro, oferecendo uma camada de abstração robusta para operações de e-commerce. Além da integração com a Shopee, a API inclui autenticação de usuários, assinaturas recorrentes via Stripe e geração de relatórios de custos e lucros.

### Funcionalidades Principais

- **Autenticação de Usuários**: Registro, login com JWT e verificação de e-mail
- **Assinaturas com Stripe**: Checkout mensal, período de teste configurável (`STRIPE_TRIAL_DAYS`), Customer Portal e webhooks assinados com idempotência
- **Gestão de Usuários**: Consulta de usuário por ID com autenticação JWT
- **Integração Shopee**: Autorização de loja, gerenciamento e renovação automática de tokens, consulta de informações e sincronização de produtos após a autorização
- **Gestão de Produtos**: Listagem, informações detalhadas, sincronização e atualização de preço de custo/impostos no catálogo interno
- **Gestão de Pedidos**: Consulta de pedidos e detalhes de pagamento/escrow (`get_escrow_detail_batch`)
- **Relatório de Custos e Lucros**: Cruzamento dos dados financeiros da Shopee com o preço de custo e impostos do governo armazenados no catálogo interno, gerando relatório completo de receita, custo, lucro líquido e margem por pedido/item
- **Envio de E-mails**: Sistema de filas com BullMQ para envio assíncrono via API do Mailtrap, com fallback para SMTP local (Mailpit)
- **Documentação API**: Swagger/OpenAPI integrado com autenticação, com descrições e exemplos de request/response em todos os endpoints
- **Validação de Dados**: Pipe global de validação com class-validator e validação de variáveis de ambiente com Zod
- **Queue System**: Processamento assíncrono de tarefas com Redis + BullMQ (e-mail e sincronização automática de produtos)
- **Rate Limiting**: Controle de requisições à API da Shopee durante a sincronização (`RateLimitService`)
- **Cache**: Redis para cache de usuário, tokens Shopee, dados completos da loja, páginas da listagem de pedidos, detalhes e escrow por pedido e controle de rate limit

---

## Tecnologias

| Categoria       | Tecnologia             | Versão                    |
| --------------- | ---------------------- | ------------------------- |
| Framework       | NestJS                 | ^11.0.1                   |
| Linguagem       | TypeScript             | ^5.7.3                    |
| Banco de Dados  | PostgreSQL             | 18                        |
| ORM             | Prisma                 | ^7.5.0                    |
| Fila/Cache      | Redis + BullMQ         | Redis 7 / BullMQ ^5.71.0  |
| Pagamentos      | Stripe                 | ^23.2.0                   |
| Documentação    | Swagger/OpenAPI        | @nestjs/swagger ^11.2.6   |
| E-mail          | Nodemailer + Mailtrap  | ^8.0.3 + ^4.10.0          |
| Autenticação    | JWT                    | @nestjs/jwt ^11.0.2       |
| Validação       | class-validator + Zod  | ^0.15.1 + ^4.3.6          |
| Segurança       | Helmet                 | ^8.1.0                    |
| Linting         | Biome                  | 2.4.5                     |
| Testes          | Jest                   | ^30.0.0                   |
| Package Manager | pnpm (fixado via `packageManager`) | 10.26.0         |

---

## Estrutura do Projeto

```
shopixturbo-backend/
├── .opencode/                      # Configuração OpenCode (IA)
│   ├── agents/                     # Agentes de regras
│   │   └── core-rules.md           # Regras e padrões do projeto
│   └── skills/                     # Skills especializadas
│       └── docs-writer/            # Workflow de documentação
├── assets/                         # Assets estáticos (logos, imagens)
├── data/                           # Dados PostgreSQL (volume Docker)
├── prisma/                         # Schema e migrations do banco
│   ├── migrations/                 # Migrations do banco de dados
│   └── schema.prisma               # Definição do schema Prisma
├── src/                            # Código fonte
│   ├── main.ts                     # Ponto de entrada da aplicação
│   ├── app.module.ts               # Módulo raiz
│   ├── app.controller.ts           # Controller raiz (health check)
│   ├── app.service.ts              # Serviço raiz
│   ├── configs/                    # Configurações
│   │   ├── env.schema.ts           # Validação Zod de env vars
│   │   ├── constants.config.ts     # Constantes da aplicação
│   │   └── cache.config.ts         # Configuração de cache Redis
│   ├── database/                   # Serviços de banco
│   │   ├── database.module.ts      # Módulo de banco
│   │   ├── prisma.service.ts       # Prisma ORM service
│   │   └── redis.service.ts        # Redis service (cache)
│   ├── common/                     # Utilitários compartilhados
│   │   ├── decorators/             # Decorators (@CurrentUser, etc)
│   │   ├── guards/                 # Guards (JwtAuthGuard)
│   │   ├── pipes/                  # Pipes (DateRangeValidationPipe)
│   │   ├── types/                  # Types (TokenPayload)
│   │   ├── services/               # Serviços globais
│   │   │   └── rate-limit/         # Rate limiting da API
│   │   └── encryption/             # Criptografia AES-256-GCM (tokens/state)
│   ├── modules/                    # Módulos de features
│   │   ├── auth/                   # Módulo de autenticação
│   │   ├── users/                  # Módulo de usuários
│   │   ├── mail/                   # Módulo de e-mail (BullMQ)
│   │   ├── shops/                  # Módulo de lojas (Shopee)
│   │   ├── orders/                 # Módulo de pedidos (listagem e detalhes)
│   │   ├── products/               # Módulo de produtos (custo e impostos)
│   │   ├── products-sync/          # Módulo de sincronização de produtos
│   │   ├── orders-report/          # Relatório de custos e lucros dos pedidos
│   │   ├── subscriptions/          # Assinaturas, checkout, portal e webhook Stripe
│   │   │   ├── stripe.service.ts   # Cliente e operações da API do Stripe
│   │   │   └── subscriptions.*     # Controller, service, repository, DTOs e types
│   │   └── integrations/           # Módulo de integrações
│   │       └── shopee/             # Autenticação, tokens e chamadas à Shopee
│   ├── utils/                      # Utilitários (intervalos de tempo)
│   └── generated/                  # Cliente Prisma gerado
├── test/                           # Testes E2E
├── .env                            # Variáveis de ambiente
├── .env.example                    # Template de variáveis
├── .env.test                       # Variáveis para testes
├── biome.json                      # Configuração do Biome
├── docker-compose.yaml             # Serviços Docker
├── nest-cli.json                   # Configuração NestJS CLI
├── package.json                    # Dependências e scripts
├── prisma.config.ts                # Configuração Prisma
├── README.md                       # Documentação do projeto
└── tsconfig.json                   # Configuração TypeScript
```

---

## Pré-requisitos

Antes de começar, certifique-se de ter instalado:

- **Node.js** (versão 20.x ou superior)
- **pnpm** (gerenciador de pacotes)
- **Docker** e **Docker Compose** (para banco de dados e serviços)
- **PostgreSQL** 18 (ou via Docker)
- **Redis** 7 (ou via Docker)

---

## Instalação

1. **Clone o repositório:**

```bash
git clone https://github.com/developer-gilberto/shopixturbo-backend
cd shopixturbo-backend
```

2. **Instale as dependências:**

```bash
pnpm install
```

3. **Configure as variáveis de ambiente:**

```bash
cp .env.example .env
```

4. **Inicie os serviços Docker:**

```bash
docker-compose up -d
```

5. **Execute as migrations do banco de dados:**

```bash
pnpm run prisma:migrate
```

---

## Configuração

### Variáveis de Ambiente

Edite o arquivo `.env` com suas configurações:

```env
# Ambiente
NODE_ENV=development

# Servidor
SERVER_PORT=8000

# URLs
# BASE_API_URL é usada para montar o link de verificação de e-mail:
# ${BASE_API_URL}/api/v1/auth/verify-email
BASE_API_URL=http://localhost:8000
FRONTEND_URL=http://localhost:3000

# JWT
JWT_SECRET=sua_chave_super_secreta_com_mais_de_32_chars
JWT_EXPIRES_IN=1d

# Encryption
ENCRYPTION_KEY=string_com_64_caracteres

# Banco de dados
DATABASE_URL=postgresql://postgres:1234@localhost:5432/shopixturbo
POSTGRES_USER=postgres
POSTGRES_PASSWORD=1234
POSTGRES_DB=shopixturbo

# Redis
REDIS_URL=redis://localhost:6379
REDIS_HOST=localhost
REDIS_PASSWORD=12345678
REDIS_PORT=6379

# Email
# Preencha MAILTRAP_TOKEN para usar a API do Mailtrap. Sem ele, usa o SMTP local (Mailpit) abaixo.
MAILTRAP_TOKEN=
MAIL_FROM=hello@demomailtrap.co
MAIL_FROM_NAME=ShopixTurbo

# SMTP (fallback local) — usado apenas quando MAILTRAP_TOKEN está vazio
SMTP_HOST=localhost
SMTP_PORT=1025
SMTP_USER=
SMTP_PASS=

# Stripe
STRIPE_SECRET_KEY=sk_test_mock_secret_key
STRIPE_WEBHOOK_SECRET=whsec_mock_webhook_secret
STRIPE_PRICE_ID_MONTHLY=price_mock_monthly
STRIPE_TRIAL_DAYS=7

# Shopee
SHOPEE_PARTNER_ID=123456
SHOPEE_PARTNER_KEY=mock-partner-key-for-testing
SHOPEE_AUTH_PARTNER_HOST=https://openplatform.sandbox.test-stable.shopee.sg
REDIRECT_URL=frontend_url

# Paths da API Shopee
AUTHORIZATION_URL_PATH=/api/v2/shop/auth_partner
GET_ACCESS_TOKEN_PATH=/api/v2/auth/token/get
GET_REFRESH_TOKEN_PATH=/api/v2/auth/access_token/get
GET_SHOP_INFO_PATH=/api/v2/shop/get_shop_info
GET_SHOP_PROFILE_PATH=/api/v2/shop/get_profile
GET_ITEM_LIST_PATH=/api/v2/product/get_item_list
GET_ITEM_BASE_INFO_PATH=/api/v2/product/get_item_base_info
GET_ORDER_LIST_PATH=/api/v2/order/get_order_list
GET_ORDER_DETAIL_PATH=/api/v2/order/get_order_detail
GET_ESCROW_DETAIL_BATCH_PATH=/api/v2/payment/get_escrow_detail_batch
```

### Descrição das Variáveis

| Variável                   | Descrição                                                  | Padrão                   |
| -------------------------- | ---------------------------------------------------------- | ------------------------ |
| **Ambiente**               |
| `NODE_ENV`                 | Ambiente de execução (`development`, `production`, `test`) | `development`            |
| **Servidor**               |
| `SERVER_PORT`              | Porta do servidor HTTP                                     | `8000`                   |
| **URLs**                   |
| `BASE_API_URL`             | URL base da API, usada nos links de e-mail (sem `/api/v1`) | -                        |
| `FRONTEND_URL`             | URL do frontend para CORS e redirecionamentos              | `http://localhost:3000`  |
| **JWT**                    |
| `JWT_SECRET`               | Chave secreta para assinatura JWT (mín. 32 caracteres)     | -                        |
| `JWT_EXPIRES_IN`           | Tempo de expiração do token JWT                            | `1d`                     |
| **Criptografia**           |
| `ENCRYPTION_KEY`           | Chave para criptografia AES-256 (64 caracteres)            | -                        |
| **Banco de Dados**         |
| `DATABASE_URL`             | String de conexão PostgreSQL completa                      | -                        |
| `POSTGRES_USER`            | Usuário do PostgreSQL                                      | -                        |
| `POSTGRES_PASSWORD`        | Senha do PostgreSQL                                        | -                        |
| `POSTGRES_DB`              | Nome do banco de dados                                     | -                        |
| **Redis**                  |
| `REDIS_URL`                | URL completa de conexão Redis (BullMQ)                     | `redis://localhost:6379` |
| `REDIS_HOST`               | Host do Redis (cliente ioredis)                            | `localhost`              |
| `REDIS_PASSWORD`           | Senha do Redis (obrigatória)                               | -                        |
| `REDIS_PORT`               | Porta do Redis                                             | `6379`                   |
| **Cache**                  |
| `CACHE_ENABLED`            | Habilita o cache de payloads da Shopee (`true`/`false`)    | `true`                   |
| **Email**                  |
| `MAILTRAP_TOKEN`           | Token da API do Mailtrap. Se preenchido, usa a API do Mailtrap em vez de SMTP | -                        |
| `MAIL_FROM`                | Endereço de e-mail do remetente                            | `hello@demomailtrap.co`  |
| `MAIL_FROM_NAME`           | Nome exibido do remetente                                  | `ShopixTurbo`            |
| **SMTP (fallback local)**  |
| `SMTP_HOST`                | Host do servidor SMTP (fallback local/Mailpit)             | `localhost`              |
| `SMTP_PORT`                | Porta do servidor SMTP                                     | `1025`                   |
| `SMTP_USER`                | Usuário do SMTP                                            | -                        |
| `SMTP_PASS`                | Senha do SMTP                                              | -                        |
| **Stripe**                 |
| `STRIPE_SECRET_KEY`        | Chave secreta da API do Stripe (somente no backend)        | -                        |
| `STRIPE_WEBHOOK_SECRET`    | Segredo usado para validar a assinatura dos webhooks       | -                        |
| `STRIPE_PRICE_ID_MONTHLY`  | ID do Price recorrente mensal criado no Stripe             | -                        |
| `STRIPE_TRIAL_DAYS`        | Dias de teste gratuito concedidos na primeira assinatura (`0` = sem trial) | `7` |
| **Shopee**                 |
| `SHOPEE_PARTNER_ID`        | ID do parceiro na API Shopee                               | -                        |
| `SHOPEE_PARTNER_KEY`       | Chave do parceiro na API Shopee                            | -                        |
| `SHOPEE_AUTH_PARTNER_HOST` | Host de autenticação da Shopee                             | -                        |
| `REDIRECT_URL`             | URL de redirecionamento após autenticação                  | -                        |
| **Paths da API Shopee**    |
| `AUTHORIZATION_URL_PATH`   | Path para autorização de loja                              | -                        |
| `GET_ACCESS_TOKEN_PATH`    | Path para obter access token                               | -                        |
| `GET_REFRESH_TOKEN_PATH`   | Path para atualizar access token                           | -                        |
| `GET_SHOP_INFO_PATH`       | Path para obter informações da loja                        | -                        |
| `GET_SHOP_PROFILE_PATH`    | Path para obter perfil da loja                             | -                        |
| `GET_ITEM_LIST_PATH`       | Path para listar produtos                                  | -                        |
| `GET_ITEM_BASE_INFO_PATH`  | Path para obter info base de produtos                      | -                        |
| `GET_ORDER_LIST_PATH`      | Path para listar pedidos                                   | -                        |
| `GET_ORDER_DETAIL_PATH`    | Path para obter detalhe de pedido                          | -                        |
| `GET_ESCROW_DETAIL_BATCH_PATH` | Path para obter detalhes de pagamento/escrow em lote   | -                        |

---

## Executando a Aplicação

```bash
# Desenvolvimento (com watch mode)
pnpm run start:dev

# Produção
pnpm run build
pnpm run start:prod

# Modo debug
pnpm run start:debug
```

---

## API e Documentação

### Swagger UI

A documentação interativa da API está disponível em:

```
http://localhost:8000/api/v1/docs
```

Todos os endpoints possuem **descrições** e **exemplos de request/response** (payloads realistas) mapeados via `@ApiProperty({ example })` nos DTOs e `@ApiResponse` nos controllers. Use o botão **Authorize** para testar endpoints autenticados.

> **Prefixo das rotas:** todas as rotas da API usam `/api/v1`, com exceção do health check em `GET /`. Nos exemplos abaixo, o prefixo `/api/v1` é omitido nas tabelas por questões de legibilidade.

### Endpoints Principais

#### Autenticação (`/api/v1/auth`)

| Método | Endpoint                          | Descrição                      | Auth |
| ------ | --------------------------------- | ------------------------------ | ---- |
| POST   | `/auth/signup`                    | Registrar novo usuário         | Não  |
| POST   | `/auth/signin`                    | Login de usuário               | Não  |
| GET    | `/auth/verify-email`              | Verificar e-mail com token     | Não  |
| POST   | `/auth/resend-verification-email` | Reenviar e-mail de verificação | Não  |
| GET    | `/auth/me`                        | Obter usuário autenticado      | Sim  |

- `POST /auth/signup` cria o usuário e enfileira o e-mail de verificação.
- `POST /auth/signin` exige e-mail verificado (`is_email_verified = true`) e retorna `{ "user_auth_token": "<jwt>" }`.
- `GET /auth/verify-email` valida o token e redireciona (`303 See Other`) para `${FRONTEND_URL}/verification/email?status=...`, com `status` igual a `verified_email`, `invalid_token` ou `expired_token`.
- `POST /auth/resend-verification-email` não revela se o e-mail existe, por segurança.

#### Usuários (`/api/v1/users`)

| Método | Endpoint          | Descrição            | Auth      |
| ------ | ----------------- | -------------------- | --------- |
| GET    | `/users/:user_id` | Obter usuário por ID | Sim (JWT) |

#### Assinaturas (`/api/v1/subscriptions`)

| Método | Endpoint                          | Descrição                                                        | Auth                   |
| ------ | --------------------------------- | ---------------------------------------------------------------- | ---------------------- |
| GET    | `/subscriptions/me`               | Status da assinatura do usuário autenticado                      | Sim (JWT)              |
| POST   | `/subscriptions/checkout-session` | Cria sessão do Stripe Checkout (mensal, com trial configurável)  | Sim (JWT)              |
| POST   | `/subscriptions/portal-session`   | Cria sessão do Customer Portal do Stripe                         | Sim (JWT)              |
| POST   | `/subscriptions/webhook`          | Recebe e processa eventos assinados do Stripe                    | Não (`Stripe-Signature`) |

**Comportamento:**

- `GET /subscriptions/me` retorna `status`, `plan`, `current_period_end`, `cancel_at_period_end` e `trial_end`. Quando o usuário ainda não possui registro, retorna `status: "NONE"` e os demais campos nulos.
- Apenas os status `ACTIVE` e `TRIALING` liberam o acesso. `PAST_DUE`, `CANCELED`, `UNPAID`, `INCOMPLETE`, `INCOMPLETE_EXPIRED` e `PAUSED` bloqueiam o uso no frontend.
- `POST /subscriptions/checkout-session` aceita um body opcional `{ "idempotency_key": "<uuid-v4>" }` para evitar sessões duplicadas em retries. Retorna `409 Conflict` se o usuário já tiver assinatura `ACTIVE` ou `TRIALING`.
- O período de teste é definido por `STRIPE_TRIAL_DAYS` (`0` omite o trial e cobra imediatamente; o Stripe exige no mínimo 1 dia quando o campo é enviado).
- O cancelamento feito no Customer Portal é agendado para o fim do período (`cancel_at_period_end`); o acesso só é revogado quando o Stripe envia `customer.subscription.deleted`.
- O webhook valida a assinatura com `STRIPE_WEBHOOK_SECRET`, exige o corpo bruto (`rawBody`) e é idempotente via tabela `stripe_webhook_events` + timestamp do último evento processado (`last_event_created_at`).

**Exemplo de checkout:**

```bash
curl -X POST http://localhost:8000/api/v1/subscriptions/checkout-session \
  -H "Authorization: Bearer <seu_token_jwt>" \
  -H "Content-Type: application/json" \
  -d '{
    "idempotency_key": "d290f1ee-6c54-4b01-90e6-d701748f0851"
  }'
```

A resposta contém `{ "url": "https://checkout.stripe.com/..." }` para redirecionar o usuário ao Stripe.

#### Health Check

| Método | Endpoint | Descrição                   | Auth |
| ------ | -------- | --------------------------- | ---- |
| GET    | `/`      | Verificação de saúde da API | Não  |

#### Lojas (`/api/v1/shops`)

| Método | Endpoint                  | Descrição                     | Auth      |
| ------ | ------------------------- | ----------------------------- | --------- |
| GET    | `/shops/info/:shop_id`    | Obter informações da loja     | Sim (JWT) |
| GET    | `/shops/profile/:shop_id` | Obter perfil da loja          | Sim (JWT) |
| GET    | `/shops/full/:shop_id`    | Obter dados completos da loja | Sim (JWT) |

#### Integração Shopee (`/api/v1/integration`)

| Método | Endpoint                              | Descrição                              | Auth      |
| ------ | ------------------------------------- | -------------------------------------- | --------- |
| GET    | `/integration/shopee/auth-url`        | Obter URL de autenticação da Shopee    | Sim (JWT) |
| GET    | `/integration/shopee/callback/access-token` | Callback para obter token de acesso | Sim (JWT) |

- `GET /integration/shopee/auth-url` retorna `{ "auth_url": "..." }` para redirecionar o usuário à autorização da Shopee.
- `GET /integration/shopee/callback/access-token` recebe `code` e `shop_id`, troca os tokens, cria/atualiza a loja, armazena os tokens criptografados, atualiza o cache e dispara a sincronização inicial de produtos.

#### Produtos (`/api/v1/products`)

| Método | Endpoint                       | Descrição                                          | Auth      |
| ------ | ------------------------------ | -------------------------------------------------- | --------- |
| GET    | `/products/list/:shop_id`      | Listar produtos da loja com paginação e filtros    | Sim (JWT) |
| GET    | `/products/info/:shop_id`      | Obter informações detalhadas dos produtos Shopee   | Sim (JWT) |
| GET    | `/products/full/:shop_id`      | Obter produtos completos do catálogo interno       | Sim (JWT) |
| GET    | `/products/:shop_id`           | Obter dados de um produto específico (`?product_id=`) | Sim (JWT) |
| PATCH  | `/products/cost-taxes/:shop_id` | Atualizar custo e impostos de um lote de produtos | Sim (JWT) |

**Parâmetros de consulta:**

- `GET /products/list/:shop_id`: `offset` (padrão `0`), `page_size` (padrão `100`, máximo `100`), `update_time_from`/`update_time_to` (timestamps Unix em segundos) e `item_status` (`NORMAL`, `BANNED`, `UNLIST`, `REVIEWING`, `SELLER_DELETE`, `SHOPEE_DELETE`).
- `GET /products/info/:shop_id`: `item_id_list` como lista separada por vírgula (máximo `50` IDs).
- `GET /products/full/:shop_id`: `offset` e `page_size` (máximo `100`).
- `GET /products/:shop_id`: `product_id` obrigatório (UUID interno ou `external_id` da Shopee).
- `PATCH /products/cost-taxes/:shop_id`: body `{ "products": [{ "id", "cost_price_cents", "government_taxes" }] }` com no máximo `100` produtos por requisição.

#### Sincronização (`/api/v1/sync/products`)

| Método | Endpoint                  | Descrição                              | Auth      |
| ------ | ------------------------- | -------------------------------------- | --------- |
| POST   | `/sync/products/:shop_id` | Sincronizar produtos da loja (manual)  | Sim (JWT) |

A sincronização automática também é disparada após o callback de autorização da Shopee, via fila BullMQ (`products-sync`). O endpoint manual executa a sincronização de forma síncrona e retorna `shop`, `latest_sync`, `products_inserted` e `products_updated`. Aceita `update_time_from` e `update_time_to` (timestamps Unix em segundos) como filtros opcionais.

A sincronização percorre os status `NORMAL`, `UNLIST`, `BANNED` e `DELETED` da Shopee e grava o status em `products.item_status`, para que itens de pedidos antigos (ex.: despublicados) também existam no catálogo local.

Sincronização completa para todas as lojas (ignora janela de tempo e cursor anterior; roda pela fila `products-sync`):

```bash
pnpm run products:full-sync
```

Em produção (ex.: Railway), use o build compilado, que não depende de devDependencies:

```bash
pnpm run build && pnpm run products:full-sync:prod
```

#### Pedidos (`/api/v1/orders`)

| Método | Endpoint               | Descrição                                                      | Auth      |
| ------ | ---------------------- | -------------------------------------------------------------- | --------- |
| GET    | `/orders/list/:shop_id`    | Listar pedidos da loja com paginação e filtros            | Sim (JWT) |
| GET    | `/orders/details/:shop_id` | Retornar detalhes de pedidos específicos                  | Sim (JWT) |

**Parâmetros de consulta:**

- `GET /orders/list/:shop_id`: `offset`, `page_size` (`1` a `100`), `order_status` (opcional quando `my_orders=true`), `time_range_field` (`create_time` ou `update_time`), `interval_days` (`1` a `30`), `my_orders` (opcional, booleano) e `cursor` opcional (valor de `next_cursor` da resposta anterior).
  - Com `my_orders=true` (filtro "Pagamento aprovado"), a consulta à `v2.order.get_order_list` da Shopee envia somente os parâmetros obrigatórios (`time_range_field`, `time_from`, `time_to` e `page_size`), além dos parâmetros comuns de autenticação. `order_status`, `response_optional_fields` e `request_order_status_pending` não são enviados; `cursor` só é enviado a partir da segunda página para paginação. O relatório resultante representa o **total de pedidos pagos no período, exceto cancelados ou devolvidos/reembolsados**: são excluídos pedidos sem registro de escrow (não pagos, como `UNPAID`), com status de cancelamento/devolução ou `cancel_by`/`cancel_reason`, e com `return_order_sn_list` não vazio no escrow.
  - `interval_days=1` ("hoje") considera o período **de 00:00 ao início do dia seguinte no fuso `America/Sao_Paulo`** (dia inteiro), critério usado pela Shopee para contar pedidos aprovados em um dia. Para os demais valores, a janela é rolante (últimas N × 24h).
  - A API da Shopee limita cada consulta a 15 dias. Quando `interval_days` é maior que 15, o backend divide o período em janelas de até 15 dias e faz uma requisição à Shopee para cada janela, combinando os resultados em uma única resposta paginada.
  - O `cursor` retornado nesses casos é composto e deve ser reenviado sem alterações, pois ele guarda a posição de paginação de cada janela.
- `GET /orders/details/:shop_id`: `order_id_list` como lista separada por vírgula (máximo `50` IDs).

#### Relatórios (`/api/v1/report`)

| Método | Endpoint                                              | Descrição                                  | Auth      |
| ------ | ----------------------------------------------------- | ------------------------------------------ | --------- |
| GET    | `/report/orders/:shop_id`                             | Relatório completo de custos e lucros dos pedidos (usa `get_escrow_detail_batch` da Shopee + preço de custo/impostos do catálogo interno) | Sim (JWT) |
| GET    | `/report/orders/totals/:shop_id`                      | Totais (`summary`) e rankings (`product_rankings`) do período inteiro, percorrendo todas as páginas da listagem. Mesmos filtros de `/report/orders` sem paginação | Sim (JWT) |
| GET    | `/report/orders/payment/escrow_detail_batch/:shop_id` | Detalhes de pagamento/escrow em lote da Shopee para os pedidos informados | Sim (JWT) |

**Parâmetros de consulta:**

- `GET /report/orders/:shop_id`: aceita os mesmos filtros de `/orders/list` (`offset`, `page_size`, `order_status`, `time_range_field`, `interval_days` de `1` a `30`, `my_orders`, `cursor`). A resposta inclui `orders`, `summary` e `pagination` com `more` e `next_cursor`. O frontend envia `time_range_field=create_time` e `my_orders=true` no filtro "Pagamento aprovado" (sem `order_status`).
- `GET /report/orders/totals/:shop_id`: aceita `order_status` (ou `my_orders=true`), `time_range_field` e `interval_days`. Percorre todas as páginas (até 5.000 pedidos; acima disso retorna 400) e busca o escrow em lotes de 50 pedidos. Os totais não dependem da página exibida; com `my_orders=true`, `summary.total_orders` é o total de pedidos pagos no período, exceto cancelados e devolvidos/reembolsados.
- `GET /report/orders/payment/escrow_detail_batch/:shop_id`: `order_sn` como lista separada por vírgula.

O relatório de custos e lucros (`GET /report/orders/:shop_id`) entrega, por pedido e por item:
- O **resumo** (`summary`) agrega os pedidos retornados com: total de pedidos (`total_orders`), receita total (`total_revenue`), frete (`total_shipping`), tarifa Shopee (`total_shopee_commission`), custo de aquisição dos itens (`total_items_cost`), impostos (`total_government_taxes`), custo total (`total_cost`), lucro líquido (`total_net_profit`) e margem geral (`overall_margin_percent`).
- **Data do pedido** (`create_time`): timestamp Unix (segundos) de criação do pedido na Shopee, obtido via `get_order_detail` e cacheado por pedido. Retorna `null` quando os detalhes não puderam ser carregados, sem impedir o restante do relatório.
- **Transportadora** (`shipping_carrier`, `logistics_channel_id`): nome do canal logístico e ID do primeiro pacote, também obtidos via `get_order_detail`. Exemplos: `Shopee Xpress` e `Shopee Entrega Direta` (canal `90022` no Brasil). Retorna `null` quando indisponível, sem impedir o restante do relatório.
- **Receita** (`total_amount`, `shipping_paid_by_seller`, `unit_price`, `revenue`): `total_amount` é a soma de `unit_price × quantity` dos itens (sem frete); demais campos vêm dos dados financeiros da Shopee.
- **Frete pago pelo vendedor** (`shipping_paid_by_seller`) calculado como `actual_shipping_fee - buyer_paid_shipping_fee - shopee_shipping_rebate - shipping_fee_discount_from_3pl`.
- **Tarifa Shopee** (`shopee_commission`) = `commission_fee` + `service_fee` dos dados financeiros da Shopee (comissão + taxa de serviço).
- **Custo dos itens** (`items_cost`) = soma de `unit_cost × quantity` (sem impostos, sem frete) obtidos do catálogo interno; `total_cost` = `items_cost` + `total_government_taxes` + `shopee_commission` + `shipping_paid_by_seller` (quando positivo). Impostos do governo: `unit_government_taxes` unitário e `total_government_taxes` por item no pedido (campos `cost_price_cents` e `government_taxes` do catálogo).
- **Lucro líquido** (`net_profit_margin`) e **margem** (`margin_percent` em percentual, `net_profit_margin` em dinheiro) calculados pela diferença entre receita e custo.
- Flags de integridade: `is_matched_to_product`, `has_partial_cost_data`, `orders_with_missing_cost_data`, `products_with_missing_cost_data` e `unmatched_item_skus` para sinalizar itens sem custo cadastrado ou não encontrados no catálogo.

### Exemplo de Uso

**Registro de Usuário:**

```bash
curl -X POST http://localhost:8000/api/v1/auth/signup \
  -H "Content-Type: application/json" \
  -d '{
    "name": "João Silva",
    "email": "joao@exemplo.com",
    "password": "senha123"
  }'
```

**Login:**

```bash
curl -X POST http://localhost:8000/api/v1/auth/signin \
  -H "Content-Type: application/json" \
  -d '{
    "email": "joao@exemplo.com",
    "password": "senha123"
  }'
```

**Usando um endpoint protegido (ex.: obter dados da loja):**

Após o login, use o token JWT retornado no header `Authorization`:

```bash
curl -X GET http://localhost:8000/api/v1/shops/info/123456 \
  -H "Authorization: Bearer <seu_token_jwt>"
```

Todos os endpoints protegidos (autenticados) exigem o header `Authorization: Bearer <token>` e são marcados com o selo "Auth" nas tabelas de endpoints acima. A documentação interativa do Swagger (`/api/v1/docs`) já vem configurada com o botão "Authorize" para facilitar os testes.

---

## Banco de Dados

### Schema Prisma

O projeto utiliza Prisma ORM com PostgreSQL. O schema define os seguintes modelos:

| Modelo                 | Descrição                                              | Tabela                  |
| ---------------------- | ------------------------------------------------------ | ----------------------- |
| `User`                 | Usuários da plataforma                                 | `users`                 |
| `Subscription`         | Assinatura Stripe do usuário (status, cliente, preços, trial e período atual) | `subscriptions` |
| `StripeWebhookEvent`   | Registro idempotente dos eventos recebidos do Stripe    | `stripe_webhook_events` |
| `Shop`                 | Lojas conectadas (Shopee, Amazon, Mercado Livre)       | `shops`                 |
| `MarketplaceToken`     | Tokens de acesso/refresh criptografados por loja       | `marketplace_tokens`    |
| `Product`              | Produtos do catálogo interno (custo, impostos, estoque)| `products`              |
| `ProductsSyncControl`  | Controle de sincronização de produtos por loja         | `products_sync_control` |

**Enums:** `UserRole` (USER, ADMIN), `SubscriptionStatus` (INCOMPLETE, INCOMPLETE_EXPIRED, TRIALING, ACTIVE, PAST_DUE, CANCELED, UNPAID, PAUSED), `ShopStatus` (NORMAL, BANNED, FROZEN), `MarketplaceType` (SHOPEE, MERCADO_LIVRE, AMAZON), `SyncStatus` (PENDING, RUNNING, COMPLETED, FAILED), `SyncType` (FULL, INCREMENTAL).

Todos os nomes de tabelas e colunas usam **snake_case** no banco de dados.

Exemplo do modelo `User`:

```prisma
model User {
  id                                  String    @id @default(uuid())
  name                                String
  email                               String    @unique
  password                            String
  role                                UserRole  @default(USER)
  is_email_verified                   Boolean   @default(false)
  email_verification_token            String?
  email_verification_token_expires_at DateTime?
  created_at                          DateTime  @default(now())
  updated_at                          DateTime  @updatedAt

  shops        Shop[]
  subscription Subscription?

  @@map("users")
}

enum UserRole {
  USER
  ADMIN
}
```

Exemplo do modelo `Subscription`:

```prisma
model Subscription {
  id                         String             @id @default(uuid())
  user_id                    String             @unique
  stripe_customer_id         String?
  stripe_subscription_id     String?            @unique
  stripe_checkout_session_id String?            @unique
  stripe_price_id            String?
  status                     SubscriptionStatus @default(INCOMPLETE)
  current_period_end         DateTime?
  cancel_at_period_end       Boolean            @default(false)
  trial_end                  DateTime?
  last_event_created_at      DateTime?
  created_at                 DateTime           @default(now())
  updated_at                 DateTime           @updatedAt

  user User @relation(fields: [user_id], references: [id], onDelete: Cascade)

  @@index([stripe_customer_id])
  @@map("subscriptions")
}
```

> A tabela `stripe_webhook_events` usa o `id` do evento do Stripe como chave primária. O campo `processed` indica se o evento já foi aplicado; eventos com `last_event_created_at` anterior ao registro atual são ignorados para evitar regressão de status por entrega fora de ordem.

### Migrations

As migrations são gerenciadas via Prisma:

```bash
# Aplicar migrações pendentes ao banco (produção/deploy)
pnpm run prisma:migrate

# Criar nova migration em desenvolvimento
npx prisma migrate dev --name "descricao_da_mudanca"

# Gerar cliente Prisma
pnpm run prisma:generate

# Resetar banco (cuidado: apaga dados)
npx prisma migrate reset
```

### Serviços Docker

O `docker-compose.yaml` inclui:

| Serviço        | Imagem                 | Portas     | Propósito                 |
| -------------- | ---------------------- | ---------- | ------------------------- |
| `postgres`     | postgres:18            | 5432       | Banco de dados            |
| `redis`        | redis:7-alpine         | 6379       | Fila e Cache              |
| `redisinsight` | redis/redisinsight     | 5540       | Interface web do Redis    |
| `mailpit`      | axllent/mailpit        | 1025, 8025 | Servidor SMTP local (Mailpit) para testes — fallback quando `MAILTRAP_TOKEN` está vazio |

> O cliente ioredis envia `REDIS_PASSWORD` em toda conexão (variável obrigatória no `env.schema.ts`). O serviço `redis` do `docker-compose.yaml` atual não define `requirepass`; para usar o Compose com autenticação, configure a senha no serviço (ex.: `command: redis-server --requirepass $REDIS_PASSWORD`) e use o mesmo valor no `.env`.

---

## Filas e Cache

### BullMQ Integration

O projeto utiliza BullMQ com Redis para processamento assíncrono de tarefas.

**Mail Queue** (`mail`):

- **Job:** `send-verification-email`
- **Produtor** (`mail.producer.ts`): Adiciona jobs de e-mail à fila
- **Processador** (`mail.processor.ts`): Processa os jobs de envio de e-mail
- O envio é feito pelo `MailService` via **API do Mailtrap** quando `MAILTRAP_TOKEN` está definido; caso contrário, usa **SMTP local (Mailpit)** como fallback. O remetente é definido por `MAIL_FROM`/`MAIL_FROM_NAME` (padrão `ShopixTurbo <hello@demomailtrap.co>`).

**Products Sync Queue** (`products-sync`):

- **Job:** `products-sync-job`
- **Produtor** (`products-sync.producer.ts`): enfileira a sincronização automática após o callback de autorização da Shopee
- **Processador** (`products-sync.processor.ts`): processa a sincronização com concorrência `5`
- Cada job é identificado por `products-sync-shop-{shopId}-user-{userId}` (idempotente)
- O endpoint manual `POST /sync/products/:shop_id` executa a sincronização de forma síncrona, sem passar pela fila

**Configurações:**

- Retry: 3 tentativas
- Backoff: Exponencial (delay de 2s)
- Remove on complete: Sim
- Remove on fail: Não

### Cache Redis

| Chave                                      | Conteúdo                         | TTL      |
| ------------------------------------------ | -------------------------------- | -------- |
| `user:me:{userId}`                         | Dados do usuário autenticado     | 5 min    |
| `shopee:access_token:{userId}:{shopId}`    | Access token Shopee descriptografado | 3 horas |
| `shopee:full_shop:{userId}:{shopId}`       | Dados completos da loja          | 1 hora   |
| `shopee:shop_info:v1:{userId}:{shopId}`    | Informações gerais da loja (`get_shop_info`) | 1 hora |
| `shopee:shop_profile:v1:{userId}:{shopId}` | Perfil da loja (`get_shop_profile`) | 1 hora |
| `shopee:orders:list:v1:{...}`              | Página da listagem de pedidos da Shopee (por janela/cursor) | 4 min (`interval_days=1`) / 5 min (demais) |
| `shopee:order_detail:v1:{userId}:{shopId}:{orderSn}` | Detalhes individuais do pedido | 10 minutos |
| `shopee:escrow_detail:v1:{userId}:{shopId}:{orderSn}` | Escrow (financeiro) individual do pedido | 24 horas |
| `orders:report:v1:{shopId}:{userId}:...`   | Relatório composto de pedidos (listagem + escrow + custos/impostos) | 45 segundos |
| `rate_limit:{resource}:{shopId}:{janela}`  | Contador de requisições          | 2 s      |

- O cache de usuário é invalidado quando os dados do usuário são atualizados.
- Informações (`get_shop_info`) e perfil (`get_shop_profile`) da loja são cacheados por usuário/loja por 1 hora, pois mudam com pouca frequência.
- O token Shopee é renovado automaticamente quando expira no banco e então armazenado no cache.
- A listagem de pedidos usa cache-aside com lock no Redis para evitar stampede. A chave é ancorada em um bucket de tempo igual ao TTL (`240s` para "hoje" e `300s` para 7/15/30 dias), mantendo `time_from`/`time_to` estáveis durante a reutilização.
- O cache de pedidos guarda apenas o payload da Shopee; custos, impostos e lucro continuam sendo calculados com os dados atuais do banco.
- Os detalhes do pedido são cacheados **por pedido** (`orderSn`) com TTL de 10 min: apenas os pedidos ausentes no cache são enviados em uma única chamada `get_order_detail`.
- O escrow é cacheado **por pedido** (`orderSn`) e não por lote: ao gerar o relatório, apenas os pedidos ausentes no cache são enviados em uma única chamada `get_escrow_detail_batch`. Pedidos sem escrow disponível não são cacheados negativamente, então voltam a ser consultados nas próximas requisições.
- O cache em lote usa um lock único por conjunto de chaves para evitar stampede, mantendo o ganho de quota do batch da Shopee.
- Os totais do período (`GET /report/orders/totals/:shop_id`) usam o mesmo TTL de 45 segundos e o mesmo prefixo de invalidação do relatório.
- O relatório composto (`GET /report/orders/:shop_id`) é cacheado por 45 segundos, com a chave incluindo todos os parâmetros que alteram a resposta (filtros, `offset`, `page_size`, cursor). Ele é a única camada que mistura dados da Shopee com dados do banco, então é curto por design.
- Ao atualizar custo/impostos de produtos (`PATCH /products/cost-taxes/:shop_id`) ou gravar produtos sincronizados da Shopee (`upsertBulkProducts`, usado pelo `products-sync`, que altera preço e estoque), todas as entradas `orders:report:v1:{shopId}:*` da loja são invalidadas via SCAN. A invalidação só ocorre quando há linhas gravadas, para que o próximo relatório reflita a mudança imediatamente.
- Fase 5 é opcional: pode ser desligada removendo o `getOrSet` de `getOrdersReport` sem afetar as demais camadas.
- Falhas do Redis degradam para consulta direta à Shopee, sem derrubar a rota.
- O cache pode ser desativado temporariamente com `CACHE_ENABLED=false`.
- O `RateLimitService` usa `INCR` + `PEXPIRE` no Redis e é aplicado às chamadas da Shopee durante a sincronização (limite de `5` requisições a cada `2` segundos por loja).

---

## Testes

### Testes Unitários

```bash
# Executar todos os testes
pnpm run test

# Modo watch
pnpm run test:watch

# Com cobertura
pnpm run test:cov
```

### Testes E2E

```bash
pnpm run test:e2e
```

### Estrutura dos Testes

- **Unitários**: Arquivos `*.spec.ts` junto aos módulos
- **E2E**: Diretório `test/` com configuração em `jest-e2e.json` (atualmente cobrindo o health check da aplicação)

### Estado Atual da Cobertura

O projeto conta com **39 suítes de teste e 248 testes**, cobrindo as principais camadas da aplicação:

- **Repositories**: testes com Prisma mockado para todos os módulos (orders, products, users, subscriptions, shopee-token, products-sync-control)
- **Services**: lógica de negócio (auth, users, shops, products, products-sync, orders, orders-report/calculator, subscriptions, rate-limit, encryption)
- **Processors** (BullMQ): `mail.processor` e `products-sync.processor`
- **Producers** (BullMQ): `mail.producer` e `products-sync.producer`
- **Controllers**: validação de rotas HTTP
- **Guards/Pipes**: `JwtAuthGuard`, `RateLimitService` e validações de DTOs

A cobertura de código na última execução de `pnpm test:cov` foi de **81,39% de statements / 82,39% de lines / 73,66% de branches / 67,36% de functions** (considerando todo o diretório `src`).

---

## Scripts Disponíveis

| Script                     | Descrição                      |
| -------------------------- | ------------------------------ |
| `pnpm run build`           | Compila o projeto              |
| `pnpm run start`           | Inicia o servidor              |
| `pnpm run start:dev`       | Inicia em modo desenvolvimento |
| `pnpm run start:debug`     | Inicia em modo debug           |
| `pnpm run start:prod`      | Inicia em produção             |
| `pnpm run lint`            | Executa o linter Biome         |
| `pnpm run format`          | Formata código com Biome       |
| `pnpm run test`            | Executa testes unitários       |
| `pnpm run test:watch`      | Executa testes em watch mode   |
| `pnpm run test:cov`        | Executa testes com cobertura   |
| `pnpm run test:debug`      | Executa testes em modo debug   |
| `pnpm run test:e2e`        | Executa testes E2E             |
| `pnpm run compodoc`        | Gera documentação com Compodoc |
| `pnpm run prisma:generate` | Gera cliente Prisma            |
| `pnpm run prisma:migrate`  | Executa migrations             |

---

## Segurança

O projeto implementa múltiplas camadas de segurança:

1. **Helmet**: Headers HTTP de segurança
2. **CORS**: Origem controlada por `FRONTEND_URL`, com credenciais habilitadas
3. **JWT Authentication**: Validação de tokens Bearer via `JwtAuthGuard`
4. **Password Hashing**: bcrypt com 12 rounds de salt
5. **Email Tokens**: Tokens aleatórios de 32 bytes, persistidos como hash SHA-256 e com expiração de 30 minutos
6. **Criptografia**: Tokens de marketplace e `state` OAuth criptografados com AES-256-GCM; o `state` expira em 15 minutos
7. **Validation Pipes**: Validação global de payloads de requisição com class-validator e validação de env com Zod
8. **Rate Limiting**: Controle de requisições à Shopee via `RateLimitService` (Redis) para evitar abuso e bloqueios por excesso de chamadas
9. **Stripe Webhooks**: Validação de assinatura com `STRIPE_WEBHOOK_SECRET`, uso de `rawBody` e idempotência por evento
10. **Idempotência**: Checkout com `idempotency_key` opcional e jobs de fila com `jobId` determinístico

---

## Desenvolvimento

### Linting e Formatação

O projeto utiliza Biome para linting e formatação:

```bash
# Verificar código
pnpm run lint

# Formatar código
pnpm run format
```

### Configuração Biome

Principais configurações (o arquivo completo está em `biome.json`):

```json
{
  "$schema": "https://biomejs.dev/schemas/2.4.5/schema.json",
  "vcs": {
    "enabled": true,
    "clientKind": "git",
    "useIgnoreFile": true
  },
  "assist": {
    "actions": {
      "source": {
        "organizeImports": "on"
      }
    }
  },
  "linter": {
    "enabled": true,
    "rules": {
      "recommended": true,
      "style": {
        "useImportType": "off",
        "noNonNullAssertion": "off"
      },
      "suspicious": {
        "noExplicitAny": "warn"
      },
      "correctness": {
        "noUnusedImports": "error"
      }
    }
  },
  "formatter": {
    "enabled": true,
    "formatWithErrors": false,
    "indentStyle": "space",
    "indentWidth": 2,
    "lineWidth": 120
  },
  "javascript": {
    "formatter": {
      "quoteStyle": "single",
      "trailingCommas": "all",
      "semicolons": "always"
    },
    "parser": {
      "unsafeParameterDecoratorsEnabled": true
    }
  }
}
```

---

## 🧑‍💻 Desenvolvedor

Feito com muito ❤️ por **Gilberto Lopes** Full Stack Developer.

### Saiba mais sobre o desenvolvedor

- Email: developer.gilberto@gmail.com
- [Site pessoal](https://gilbertolopes.dev)
- [LinkedIn](https://linkedin.com/in/gilbertolopes-dev)
- [GitHub](https://github.com/developer-gilberto)
- [Instagran](https://www.instagram.com/developer.gilberto/)

## Licença e Direitos

### ShopixTurbo 🚀

**Exceto conforme expressamente estabelecido de outra forma por escrito, o titular dos direitos autorais deste software e qualquer outra pessoa que controle os direitos autorais reserva todos os direitos a respeito do software distribuído.**

**Nenhuma permissão é concedida para cópia, distribuição, modificação ou sublicenciamento do software. O uso comercial deste software requer uma licença comercial válida emitida pelo titular dos direitos autorais.**

**Para obter permissão, entre em contato com o criador e desenvolvedor do ShopixTurbo® Gilberto Lopes developer.gilberto@gmail.com**

ShopixTurbo®
All Rights Reserved®
© Copy Right
Todos os Direitos Reservados

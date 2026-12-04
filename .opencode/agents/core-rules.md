---
name: core-rules
description: Define as regras, padrões e decisões arquiteturais. Cria módulos NestJS seguindo o padrão do shopixturbo (controller,
service, repository, DTO, swagger). Use sempre que o usuário pedir
para criar um módulo, endpoint, recurso, entidade, ou qualquer
feature nova, mesmo que não mencione NestJS explicitamente.
license: Copyright(c) 2026. Todos os direitos reservados. Este software é proprietário.
compatibility: opencode
author: Gilberto Lopes
tags: [nestjs, backend, api]
---

## 📌 Objetivo

Este documento define as regras, padrões e decisões arquiteturais deste projeto (**ShopixTurbo**).
Toda inteligência artificial ou desenvolvedor deve seguir estas diretrizes para manter consistência, segurança e escalabilidade.

---

## 🏗️ Stack Oficial

### Backend

- NestJS
- TypeScript
- PostgreSQL
- Prisma ORM
- Redis
- BullMQ
- Stripe (assinaturas e pagamentos)
- Mailtrap (API de e-mail) com fallback SMTP/Mailpit

---

## 📁 Estrutura do Backend

- O projeto segue arquitetura modular do NestJS

Cada domínio deve conter:

- `*.controller.ts` → Recebe requisições HTTP (sem regra de negócio)
- `*.service.ts` → regra de negócio, lógica de aplicação
- `*.repository.ts` → acesso ao banco de dados via Prisma
- `*.module.ts` → organização do módulo
- `*.dto.ts` → validação e tipagem de entrada
- `*.type.ts` → tipagem para o módulo
- `*.spec.ts` → testes unitários e de integração

### Regras importantes

- Controllers NÃO devem conter lógica de negócio
- Services NÃO devem acessar diretamente request/response
- Repository é a única camada que deve interagir com o banco de dados
- Um módulo nunca deve interagir diretamente com o repository de outro módulo, use o service do outro módulo para interagir com o repository dele
- Regras devem ser reutilizáveis
- Sempre analisar o código gerado em busca de vulnerabilidades e informar caso for encontrada
- Nunca acessar `process.env` diretamente fora de configs/

---

## Commands

| Command                | Script                               | Description                                      |
| ---------------------- | ------------------------------------ | ------------------------------------------------ |
| `pnpm prisma:generate` | `pnpm exec prisma generate`          | Gera o cliente Prisma baseado no schema          |
| `pnpm prisma:migrate`  | `pnpm exec prisma migrate deploy`    | Aplica migrações pendentes ao banco PostgreSQL   |
| `pnpm build`           | `nest build`                         | Compila TypeScript para JavaScript (pasta dist/) |
| `pnpm format`          | `biome format --write .`             | Formata código com Biome (auto-fix)              |
| `pnpm start`           | `nest start`                         | Inicia a aplicação em modo produção              |
| `pnpm start:dev`       | `nest start --watch`                 | Inicia em modo de desenvolvimento com hot-reload |
| `pnpm start:debug`     | `nest start --debug --watch`         | Like dev + debug mode do Node                    |
| `pnpm start:prod`      | `node dist/main.js`                  | Roda o bundle compilado                          |
| `pnpm lint`            | `biome check`                        | Análise estática com Biome (sem auto-fix)        |
| `pnpm test`            | `jest`                               | Executa todos os testes (Jest)                   |
| `pnpm test:watch`      | `jest --watch`                       | Executa testes em modo watch                     |
| `pnpm test:cov`        | `jest --coverage`                    | Executa testes e gera relatório de cobertura     |
| `pnpm test:e2e`        | `jest --config ./test/jest-e2e.json` | Executa testes end-to-end                        |

---

## Workflow

1. Entender a tarefa
2. Escrever testes primeiro (TDD)
3. Implementar
4. Rodar `build` (typecheck) + `test` + `lint`
5. Depois de todos os testes passarem, tarefa concluída

---

## ⚙️ Validação e Configuração

- Variáveis de ambiente devem ser validadas via arquivos de configuração (`env.config.ts`, etc.)
- Nunca acessar `process.env` diretamente fora da camada de config
- Dados de entrada devem ser validados (DTO ou Zod)
- Parâmetros de url e requisições devem ser escritos em snake_case

---

## 🔐 Segurança

- Senhas devem ser criptografadas (bcrypt)
- Nunca retornar mensagens que permitam enumeração de usuários
- Tokens devem ter expiração definida
- Dados sensíveis nunca devem ser expostos

---

## 🔑 Autenticação

- Baseada em JWT
- Guards devem ser usados para proteger rotas
- Payload do token deve ser tipado (`TokenPayload`)
- Nunca confiar em dados vindos do cliente

---

## 💳 Assinaturas e Pagamentos (Stripe)

- A integração fica no módulo `subscriptions`
- O acesso à aplicação é liberado apenas quando o status da assinatura é `ACTIVE` ou `TRIALING`
- Status `PAST_DUE`, `CANCELED`, `UNPAID`, `INCOMPLETE`, `INCOMPLETE_EXPIRED`, `PAUSED` e `NONE` bloqueiam o acesso
- O checkout mensal usa `STRIPE_PRICE_ID_MONTHLY` e trial configurável via `STRIPE_TRIAL_DAYS`
  - `STRIPE_TRIAL_DAYS=0` omite o campo `trial_period_days`; o Stripe exige no mínimo 1 dia quando o campo é enviado
- O checkout aceita `idempotency_key` opcional para evitar sessões duplicadas em retries
- Webhooks do Stripe:
  - exigem `rawBody` e o header `Stripe-Signature`
  - a assinatura DEVE ser validada com `STRIPE_WEBHOOK_SECRET`
  - o processamento DEVE ser idempotente via `StripeWebhookEvent` (`id` do evento como chave única)
  - eventos fora de ordem não podem regredir o status: comparar `last_event_created_at`
- Nunca confiar no status de assinatura enviado pelo cliente
- Nunca expor `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` ou IDs internos do Stripe no frontend
- Cancelamentos no Customer Portal usam `cancel_at_period_end`; o acesso só é revogado quando chega `customer.subscription.deleted`

---

## ⏱️ Rate Limiting

- A aplicação possui `RateLimitModule`/`RateLimitService` global
- Atualmente é aplicado às chamadas da API da Shopee durante a sincronização de produtos:
  - limite de 5 requisições a cada 2 segundos por loja
  - chave Redis `rate_limit:{resource}:{shopId}:{janela}`
- Usar para proteger rotas sensíveis contra abuso e ataques de força bruta
- Configuração de limites deve ser centralizada em `src/configs/cache.config.ts` e no serviço de rate limit

---

## 📬 Filas (BullMQ)

- Toda operação pesada deve ser feita via fila
  - envio de email
  - tarefas assíncronas

### Regras

- Jobs devem ser idempotentes
- Sempre configurar retry
- Processadores devem ser isolados (`*.processor.ts`)
- Producers devem ser usados para disparar jobs (`*.producer.ts`)

---

## ⚡ Cache (Redis)

- Redis é usado para:
  - cache
  - suporte a filas

### Regras

- Definir TTL sempre que possível
- Evitar cache de dados sensíveis
- Nomear chaves de forma padronizada e única (centralizadas em `src/configs/cache.config.ts`):
  - `user:me:{userId}` (TTL 5 min)
  - `shopee:access_token:{userId}:{internalShopId}` (TTL 3 h)
  - `shopee:full_shop:{userId}:{shopId}` (TTL 1 h)
  - `rate_limit:{resource}:{shopId}:{janela}` (TTL 2 s)

---

## 🛒 Integração Shopee

### ShopeeTokenService

Serviço para gerenciar access tokens da API da Shopee de forma automática:

- **Fluxo de obtenção de token válido**:
  1. Busca no cache (Redis) primeiro
  2. Se não encontrar no cache, busca no banco de dados
  3. Se o token do DB estiver expirado, renova automaticamente usando o refresh_token
  4. Armazena o token válido no cache e retorna

- **Método `isTokenExpired(expiresAt: Date | null)`**: Verifica se o token está expirado comparando `expiresAt` com `now` (sem margem)

- **TTL do cache**: definido em `cache.shopeeAccessTokenTTL` (3 horas)

### Tokens

Tokens são armazenados criptografados no banco de dados usando o `EncryptionService` (AES-256-GCM).
O campo `expires_at` é usado para verificar a validade do token.

### Sincronização de Produtos

- Após o callback de autorização da Shopee, a aplicação cria o `ProductsSyncControl` e enfileira a sincronização via `ProductsSyncProducer`
- A fila `products-sync` usa `jobId` determinístico (`products-sync-shop-{shopId}-user-{userId}`) para evitar jobs duplicados
- O endpoint manual `POST /sync/products/:shop_id` executa a sincronização de forma síncrona, sem passar pela fila
- As chamadas à Shopee devem respeitar o rate limit de 5 requisições a cada 2 segundos por loja
- O parâmetro `item_id_list` da Shopee aceita no máximo 50 IDs por chamada

---

## 🗄️ Banco de Dados (PostgreSQL)

- Modelagem relacional
- Evitar queries duplicadas ou desnecessárias
- Acesso ao banco deve ocorrer apenas via repository

### Regras

- Os nomes de todas as tabelas, colunas e linhas devem ser escritas no banco de dados em snake_case
- Assinaturas usam os modelos `Subscription` e `StripeWebhookEvent`
- `Subscription.user_id` é único (uma assinatura por usuário)
- `StripeWebhookEvent.id` é o ID do evento do Stripe e funciona como chave de idempotência

---

## 📧 Sistema de Email

- Envio de email deve ocorrer via fila (NUNCA direto na request)
- Provedor principal: API do Mailtrap via `MAILTRAP_TOKEN` (usada quando o token está preenchido)
- Fallback local: SMTP via Mailpit (quando `MAILTRAP_TOKEN` está vazio)
- Remetente configurado via `MAIL_FROM` (endereço) e `MAIL_FROM_NAME` (nome exibido)
- Templates devem ser HTML responsivo
- Tokens de verificação devem expirar
- Implementar reenvio com segurança

---

## 📦 Padrão de Código

- TypeScript obrigatório (evitar `any`)
- Nomes claros e descritivos
- Funções com responsabilidade única
- Código deve ser legível antes de ser “inteligente”

---

## 🧾 Padrão de Commits

Seguir Conventional Commits:

- feat: nova funcionalidade
- fix: correção de bug
- refactor: refatoração
- chore: tarefas internas
- docs: documentação

---

## 🚫 Proibições

- ❌ Não usar `any` — use `unknown` e narrowing
- ❌ Não colocar regra de negócio em controller
- ❌ Não acessar banco fora de repository
- ❌ Não enviar email fora de fila
- ❌ Não acessar `process.env` diretamente
- ❌ Não expor dados sensíveis
- ❌ Não apagar dados do banco de dados
- ❌ Não processar webhook Stripe sem validar a assinatura
- ❌ Não liberar acesso sem status de assinatura `ACTIVE` ou `TRIALING`
- ❌ Não instalar ou desinstalar nada sem a aprovação do usuário (desenvolvedor)

---

## Testes

- Sempre use variáveis de ambiente nos testes com valores falsos/mockados no arquivo .env.test

---

## 📈 Evolução Esperada

- Testes automatizados (unitários, integração e e2e)
- Rate limiting (✅ implementado via `RateLimitService` global)
- Cache em endpoints necessários
- Monitoramento e logs estruturados
- CI/CD
- Deploy em cloud

---

## 🧠 Observação Final

Este projeto segue padrões de nível profissional.
Qualquer alteração no código deve atualizar a documentação do projeto usando a SKILL .opencode/skills/docs-writer/SKILL.md

# [SPEC-005] Autenticação, Controle de Acesso e Persistência de Dados

## 1. Visão Geral
Esta especificação detalha a arquitetura de produção do **Lógica Dinâmica**, integrando autenticação federada com Google Workspace, controle de acesso baseado em papéis (RBAC), banco de dados relacional em nuvem (Neon PostgreSQL) gerenciado via Prisma ORM, e persistência atômica tanto do conteúdo pedagógico (fases e questões) quanto do progresso dos estudantes (submissões).

---

## 2. Stack Tecnológica
- **Autenticação:** NextAuth.js (Auth.js) v4
- **Provedor de Identidade:** Google OAuth 2.0 (`GoogleProvider`)
- **Banco de Dados:** Neon (PostgreSQL Serverless)
- **ORM:** Prisma v6
- **Gerenciamento de Sessão:** Estratégia de Sessão híbrida (NextAuth com persistência no Prisma e JWT/Session tokens)
- **Proteção de Rotas:** Next.js Middleware (`src/middleware.ts`)

---

## 3. Fluxo de Autenticação e Experiência do Usuário

### 3.1. Provedor Google OAuth
O sistema autentica estudantes e docentes via conta Google institucional ou pessoal autorizada.

### 3.2. Middleware de Proteção de Rotas (`src/middleware.ts`)
1. **Rotas Protegidas (`/`, `/editor`):** Qualquer requisição sem token de sessão válido é automaticamente interceptada e redirecionada para `/login?callbackUrl=...`.
2. **Rota Administrativa (`/editor`):** Além de estar autenticado, o usuário deve possuir a role `TEACHER`. Usuários com papel `STUDENT` recebem redirecionamento ou bloqueio ao tentar acessar o editor.
3. **Página de Login (`/login`):** Tela minimalista contendo a identidade visual oficial do projeto (logo com gradiente e badge "Lógica Dinâmica"), informações sobre a plataforma e o botão oficial "Entrar com Google".

### 3.3. Menu de Perfil na Navbar (`ProfileMenu.tsx`)
A interface elimina links soltos e poluição visual na barra de navegação:
- Exibe o avatar do Google com fallback para as iniciais do usuário.
- Dropdown flutuante com:
  - Nome completo e e-mail institucional.
  - Pílula de perfil: `PROFESSOR` (badge azul) ou `ESTUDANTE` (badge cinza).
  - Atalho para o **Modo Editor** (exclusivo para quem possui role `TEACHER`).
  - Botão de **Sair da conta (Logout)** com confirmação e redirecionamento seguro para `/login`.

---

## 4. Regras de Negócio e Controle de Acesso (RBAC)

O sistema define duas roles no enum do Prisma: `STUDENT` e `TEACHER`.

### 4.1. Estudantes (`STUDENT`)
- **Atribuição:** Papel padrão atribuído a qualquer novo usuário criado no banco de dados.
- **Permissões:**
  - Acessar o lobby de fases (`/`).
  - Resolver exercícios (diagramação, tabela-verdade e formalização).
  - Registrar submissões corretas via `POST /api/submissions`.
  - Consultar seu progresso persistido via `GET /api/submissions`.
- **Restrições:** Acesso estritamente bloqueado à rota `/editor` e endpoints de escrita administrativa.

### 4.2. Professores (`TEACHER`)
- **Atribuição:** Gerenciada via variável de ambiente `TEACHER_EMAILS` (lista de e-mails separados por vírgula) e normalizada pelo helper centralizado `src/lib/teacherAuth.ts` (`getTeacherEmails()`, `isTeacherEmail()`, `isTeacherSessionUser()`). Em ambiente `VERCEL_ENV=preview`, também é possível autenticar como `Professor (Preview)` (`preview-teacher@logica-dinamica.local`).
- **Mecanismo de Atribuição e Sincronização no Login:** No callback `jwt` do NextAuth (executado após o `PrismaAdapter` garantir o usuário persistido), contas Google têm `User.role` sincronizado no PostgreSQL (`STUDENT` ↔ `TEACHER`, dentro de `try/catch` para não bloquear o login em caso de falha transitória), além de refletir o papel no token JWT e na `session`.
- **Isolamento no Modo Estudo (`/`):** Professores (`role = 'TEACHER'`, contas de `TEACHER_EMAILS` ou `Professor (Preview)`) podem testar questões normalmente na interface, sem gravar na tabela `Submission`: `GET /api/submissions` retorna `200 { submissions: [] }` e `POST /api/submissions` retorna `200 { success: true, persisted: false }` sem persistir.
- **Permissões:**
  - Acesso total ao Modo Editor (`/editor`).
  - Criar, editar, reordenar, importar e excluir fases e questões com persistência remota granular no Neon DB via `/api/phases/*` (`POST /api/phases`, `PATCH /api/phases/[id]`, `GET /api/phases/[id]/impact`, `DELETE /api/phases/[id]`, `PATCH /api/phases/reorder`, `POST /api/phases/import`) e `/api/questions/*` (`POST /api/phases/[id]/questions`, `PATCH /api/questions/[id]`, `GET /api/questions/[id]/impact`, `DELETE /api/questions/[id]`, `PATCH /api/phases/[id]/questions/reorder`).
  - Exportar fases individuais ou todas as fases em pacote JSON único ("Exportar Tudo").
  - Importar pacotes JSON com sincronização atômica imediata para o banco de dados.

---

## 5. Modelagem do Banco de Dados (Schema Prisma)

```prisma
generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

// ==========================================
// ROLES & TIPOS
// ==========================================
enum Role {
  STUDENT
  TEACHER
}

enum QuestionType {
  DIAGRAMACAO
  TABELA_VERDADE
  FORMALIZACAO
}

// ==========================================
// NEXTAUTH & USUÁRIOS
// ==========================================
model User {
  id            String       @id @default(cuid())
  name          String?
  email         String?      @unique
  emailVerified DateTime?
  image         String?
  role          Role         @default(STUDENT) 

  accounts      Account[]
  sessions      Session[]
  submissions   Submission[]

  createdAt     DateTime     @default(now())
  updatedAt     DateTime     @updatedAt
}

model Account {
  id                String  @id @default(cuid())
  userId            String
  type              String
  provider          String
  providerAccountId String
  refresh_token     String? @db.Text
  access_token      String? @db.Text
  expires_at        Int?
  token_type        String?
  scope             String?
  id_token          String? @db.Text
  session_state     String?

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)
  @@unique([provider, providerAccountId])
}

model Session {
  id           String   @id @default(cuid())
  sessionToken String   @unique
  userId       String
  expires      DateTime
  user         User     @relation(fields: [userId], references: [id], onDelete: Cascade)
}

model VerificationToken {
  identifier String
  token      String   @unique
  expires    DateTime

  @@unique([identifier, token])
}

// ==========================================
// DOMÍNIO PEDAGÓGICO (LÓGICA DINÂMICA)
// ==========================================
model Phase {
  id        String     @id @default(cuid())
  title     String
  icon      String
  order     Int
  
  questions Question[]

  createdAt DateTime   @default(now())
  updatedAt DateTime   @updatedAt
}

model Question {
  id        String       @id @default(cuid())
  phaseId   String
  type      QuestionType
  topic     String
  enunciado String
  order     Int
  
  // JSON estruturado correspondente à interface TypeScript BaseQuestion
  content   Json         

  phase       Phase        @relation(fields: [phaseId], references: [id], onDelete: Cascade)
  submissions Submission[]

  createdAt DateTime     @default(now())
  updatedAt DateTime     @updatedAt
}

model Submission {
  id         String   @id @default(cuid())
  userId     String
  questionId String
  
  isCorrect  Boolean
  answer     Json     // Resposta submetida pelo aluno
  
  user       User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  question   Question @relation(fields: [questionId], references: [id], onDelete: Cascade)

  createdAt  DateTime @default(now())
  
  @@unique([userId, questionId]) 
}
```

---

## 6. Endpoints de API Criados

### 6.1. Fases e Questões
- **`GET /api/phases`:**
  - Retorna todas as fases ordenadas pelo campo `order` com suas respectivas questões.
  - Se o banco estiver vazio, aciona a carga inicial (*seed*) a partir de `src/data/questions.ts`.
- **`POST /api/phases`:**
  - Exclusivo para docentes (`role: TEACHER`).
  - Cria uma única fase (`{ phase: { id, titulo, icone, oculta? } }`) ao final da ordem (`_max.order + 1`) via `createPhaseInDb`, retornando `201 Created`.
- **`PATCH /api/phases/[id]`:**
  - Exclusivo para docentes (`role: TEACHER`).
  - Atualiza apenas metadados da fase (`titulo`, `icone`, `oculta`) via `updatePhaseMetadataInDb`, sem reescrever questões.
- **`GET /api/phases/[id]/impact`:**
  - Exclusivo para docentes (`role: TEACHER`).
  - Retorna contagens de questões, submissões e alunos afetados antes da exclusão explícita da fase (`getPhaseDeletionImpact`).
- **`DELETE /api/phases/[id]`:**
  - Exclusivo para docentes (`role: TEACHER`).
  - Exclui exclusivamente a fase alvo via `deletePhaseFromDb` (bloqueando exclusão da última fase com `409 Conflict`) e compacta a ordem das fases subsequentes.
- **`PATCH /api/phases/reorder`:**
  - Exclusivo para docentes (`role: TEACHER`).
  - Recebe `{ orderedIds: string[] }`, aplica *merge* seguro preservando fases criadas externamente por outros professores (`hasExternalChanges`) e atualiza apenas a coluna `order` em lote via `reorderPhasesInDb`.
- **`POST /api/phases/import`:**
  - Exclusivo para docentes (`role: TEACHER`).
  - Recebe `{ phases: Phase[] }` contendo apenas as fases recém-importadas e persiste em lote via `createMany` (`importPhasesToDb`), sem apagar fases existentes.
- **`POST /api/phases/[id]/questions`:**
  - Exclusivo para docentes (`role: TEACHER`).
  - Cria 1 única questão na fase `id` ao final da ordem (`_max.order + 1`) via `createQuestionInDb`, retornando `201 Created`.
- **`PATCH /api/questions/[id]`:**
  - Exclusivo para docentes (`role: TEACHER`).
  - Atualiza apenas `type`, `topic`, `enunciado` e `content` (incluindo `oculta`) da questão alvo via `updateQuestionInDb`, sem reescrever outras questões ou a fase.
- **`GET /api/questions/[id]/impact`:**
  - Exclusivo para docentes (`role: TEACHER`).
  - Retorna contagens de submissões e alunos afetados antes da exclusão explícita da questão (`getQuestionDeletionImpact`).
- **`DELETE /api/questions/[id]`:**
  - Exclusivo para docentes (`role: TEACHER`).
  - Exclui exclusivamente a questão alvo via `deleteQuestionFromDb` e compacta a ordem das irmãs posteriores na fase.
- **`PATCH /api/phases/[id]/questions/reorder`:**
  - Exclusivo para docentes (`role: TEACHER`).
  - Recebe `{ orderedIds: string[] }`, aplica *merge* seguro preservando questões criadas externamente (`hasExternalChanges`) e atualiza somente `order` em lote via `reorderQuestionsInDb`.

### 6.2. Driver de Conexão Neon Serverless (@prisma/adapter-neon)
- O Prisma Client utiliza o `@prisma/adapter-neon` em conjunto com `@neondatabase/serverless` e `ws`.
- As transações interativas e consultas executam sobre conexões de WebSocket/HTTP otimizadas para ambientes Serverless (Vercel Lambdas), prevenindo esgotamento de conexões TCP e erros de timeout (`P2028: Transaction not found`).

### 6.2. Submissões e Progresso
- **`GET /api/submissions`:**
  - Retorna as submissões corretas do usuário logado (`{ submissions: [{ questionId, isCorrect, ... }] }`).
- **`POST /api/submissions`:**
  - Registra a resolução de uma questão (`{ questionId, isCorrect, answer }`) usando `upsert` na chave `[userId, questionId]`.

---

## 7. Variáveis de Ambiente Necessárias

```env
# Banco de Dados Neon (PostgreSQL)
DATABASE_URL="postgresql://user:password@endpoint.neon.tech/neondb?sslmode=require"

# NextAuth.js
NEXTAUTH_URL="http://localhost:3000"
NEXTAUTH_SECRET="chave-criptografica-gerada-com-openssl"

# Provedor Google OAuth
GOOGLE_CLIENT_ID="seu-client-id.apps.googleusercontent.com"
GOOGLE_CLIENT_SECRET="seu-client-secret"

# E-mails de Professores / Administradores
TEACHER_EMAILS="professor@exemplo.com,admin@exemplo.com"
ADMIN_EMAILS="coordenador@exemplo.com"
```

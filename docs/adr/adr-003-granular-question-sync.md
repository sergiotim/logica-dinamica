# [ADR-003] Sincronização Granular de Operações em Questões Individuais

## Status
**Aceito & Implementado** (Dezembro/2026) — Resolução da **Issue #6**

---

## Contexto & Problema

Após a resolução da **Issue #5** no [ADR-002](./adr-002-granular-phase-structural-sync.md), todas as operações estruturais e de metadados de **Fases** passaram a utilizar endpoints REST granulares e não-destrutivos. Contudo, todas as operações pontuais em **questões individuais** no Modo Editor (`/editor`) continuaram convergindo para `persistSinglePhase` (`src/app/editor/page.tsx`) → `saveSinglePhaseApi` (`src/lib/api.ts`) → `PUT /api/phases/[id]` → `syncSinglePhaseToDb` (`src/lib/db.ts`):

- Criar 1 questão (`handleSaveQuestion`)
- Editar 1 questão existente (`handleSaveQuestion`)
- Alternar visibilidade de 1 questão (`onToggleQuestionVisibility` em `PhaseEditor.tsx`, que delega para `handleSaveQuestion`)
- Excluir 1 questão (`handleDeleteQuestion`)
- Reordenar questões via drag-and-drop (`handleReorderQuestions`)

Esse fluxo mantém dois problemas críticos e três lacunas periféricas no Editor:

1. **Payload e escrita proporcionais ao tamanho da fase ($O(N)$):** editar uma palavra, alternar a visibilidade (`oculta`) ou trocar a ordem de duas questões em uma fase com $N$ exercícios reenvia o objeto integral da fase pela rede e executa `phase.findUnique`, `phase.upsert`, `question.deleteMany` e $N$ chamadas `question.upsert` no Neon PostgreSQL.
2. **Exclusão acidental em cascata (`onDelete: Cascade`):** `syncSinglePhaseToDb` executa `tx.question.deleteMany({ where: { phaseId: phase.id, id: { notIn: questionIds } } })`. Se dois professores editarem questões distintas da mesma fase sem recarregar a página, o salvamento de um apaga questões recém-criadas pelo outro e expurga em cascata todas as linhas de `Submission` vinculadas no Analytics e no progresso dos alunos.
3. **Ausência de trava durante hidratação na lista de questões:** `QuestionList` não recebe `isStructuralDisabled`, permitindo edições/exclusões/reordenações sobre cache desatualizado do `localStorage` enquanto `syncStatus === 'hydrating'`.
4. **Ausência de rollback local em falha de sincronização:** diferentemente das operações granulares de fases, `persistSinglePhase` apenas exibe aviso se `saveSinglePhaseApi` falhar, deixando o estado local e o `localStorage` dessincronizados do banco.
5. **Ausência de aviso de impacto em submissões na exclusão de questão:** o modal de confirmação de `QuestionList` não consulta quantas submissões/alunos serão perdidos antes de disparar `onDelete: Cascade`.

---

## Decisões Arquiteturais (Zero-DDL)

Nenhuma alteração no `prisma/schema.prisma` é necessária (`Phase`, `Question` e `Submission` permanecem inalterados).

### 1. Eliminação do Sync Completo por Fase Ativa
- Remoção de `syncSinglePhaseToDb` (`src/lib/db.ts`), `saveSinglePhaseApi` (`src/lib/api.ts`), `persistSinglePhase` (`src/app/editor/page.tsx`) e do handler `PUT /api/phases/[id]` (`src/app/api/phases/[id]/route.ts`).
- Todas as rotas de escrita abaixo utilizam o helper RBAC centralizado `isTeacherRequest()` (`src/lib/apiAuth.ts`), retornando `403 Forbidden` para não docentes.

### 2. Endpoints REST Granulares por Operação de Questão

- **`POST /api/phases/[id]/questions` (`createQuestionInDb`):**
  - Recebe `{ question: Question }` e cria **exclusivamente 1 questão** na fase `id`.
  - Dentro de `prisma.$transaction`, valida a existência da fase (`PhaseNotFoundError` → `404 Not Found`), calcula `nextOrder` via `tx.question.aggregate({ where: { phaseId }, _max: { order: true } })` (`(_max.order ?? -1) + 1`) e executa `tx.question.create`.
  - Mapeia colisão de chave primária (`P2002`) para `DuplicateQuestionError` (`409 Conflict`).
  - Retorna `201 Created` com `{ success: true, questionId, phaseId, order }`.

- **`PATCH /api/questions/[id]` (`updateQuestionInDb`):**
  - Recebe `{ question: Question }` (incluindo alterações de conteúdo, enunciado, gabarito ou visibilidade `oculta` no `content` JSON).
  - Atualiza **apenas** os campos `type`, `topic`, `enunciado` e `content` da questão `id` via `prisma.question.update`, sem tocar em `order`, em outras questões ou na tabela `Phase`.
  - Mapeia `P2025` para `QuestionNotFoundError` (`404 Not Found`).
  - Retorna `200 OK` com `{ success: true, questionId: id }`.

- **`GET /api/questions/[id]/impact` (`getQuestionDeletionImpact`):**
  - Consulta Zero-DDL antes da exclusão explícita no modal de `QuestionList`: retorna `{ questionId, submissionsCount, studentsAffectedCount }` usando `prisma.submission.count` e `prisma.submission.groupBy` (`by: ['userId']`), ou `404` se a questão não existir mais no banco.
  - O modal de confirmação de exclusão da questão exibe o alerta de impacto (ou mensagem segura quando `submissionsCount === 0`), seguindo o mesmo padrão de `GET /api/phases/[id]/impact`.

- **`DELETE /api/questions/[id]` (`deleteQuestionFromDb`):**
  - Em `prisma.$transaction`, localiza `{ id, phaseId, order }` (`QuestionNotFoundError` → `404` se ausente), executa `tx.question.delete({ where: { id } })` e compacta as ordens posteriores na mesma fase (`tx.question.updateMany({ where: { phaseId: existing.phaseId, order: { gt: existing.order } }, data: { order: { decrement: 1 } } })`).
  - Retorna `200 OK` com `{ success: true, deletedId: id, phaseId: existing.phaseId }`.

- **`PATCH /api/phases/[id]/questions/reorder` (`reorderQuestionsInDb`):**
  - Recebe `{ orderedIds: string[] }` (deduplicados no servidor).
  - Dentro de `prisma.$transaction`, verifica se a fase existe (`404` se ausente) e busca apenas `{ id, order }` das questões da fase no banco.
  - Aplica *merge* seguro preservando questões criadas externamente por outro professor (`unseenDbIds` concatenados ao final de `validRequestedIds`) e sinalizando `hasExternalChanges: boolean`.
  - Atualiza **somente** `order` e `updatedAt` das questões cuja ordem mudou em **1 único `UPDATE ... FROM (VALUES ...)`** parametrizado via `$executeRaw` (com casts explícitos `::text` e `::int`).
  - Retorna `200 OK` com `{ orderedIds: finalOrder, hasExternalChanges }`.

### 3. Resiliência Multi-Professor e UX no Modo Editor (`/editor`)
- **Bloqueio durante hidratação e importação:** `QuestionList` recebe `isStructuralDisabled` (`syncStatus === 'hydrating' || Boolean(importProgress)`), desabilitando criação, edição, toggle de visibilidade, exclusão e drag-and-drop enquanto o estado real do banco não termina de carregar.
- **Serialização de criações pendentes:** estender a coordenação de promessas pendentes (`pendingCreatesRef` por `phaseId` e `pendingQuestionCreatesRef` por `questionId`) para que ações rápidas logo após criar uma fase ou uma questão (como alternar visibilidade, editar ou excluir) aguardem o `POST` concluir antes de disparar `PATCH`/`DELETE`, evitando corridas `404`.
- **Tratamento de falhas e rollback:** em caso de erro de rede/servidor (`500`, `409`), reverter o estado local otimista (`editorState` + `localStorage`) e notificar o usuário; em caso de `404` (fase ou questão excluída em outra sessão) ou `hasExternalChanges === true` pós-reorder, executar `fetchPhasesApi()` para re-sincronizar a lista com o banco.

---

## Consequências, Trade-offs e Evolução Futura

### Positivas
- **Redução drástica de payload e queries:** edições e toggles de visibilidade passam a trafegar e gravar apenas 1 registro (`O(1)`), e reordenações executam 1 único `UPDATE` em lote sem reescrever `content` JSON.
- **Fim da perda em cascata entre professores:** nenhuma operação de questão executa `deleteMany({ notIn })`; questões criadas concorrentemente na mesma fase são preservadas tanto em edições quanto em reordenações.
- **Transparência antes da exclusão:** professores passam a ver quantas submissões e alunos serão afetados antes de confirmar a remoção definitiva de uma questão.
- **Simetria arquitetural:** o ciclo de vida de `Question` espelha integralmente o de `Phase` ([ADR-002](./adr-002-granular-phase-structural-sync.md)).

### Trade-offs & Limite Conhecido
- **Edição simultânea na *mesma* questão:** como `PATCH /api/questions/[id]` adota *Last-Write-Wins* sobre a questão alvo, se dois professores editarem a **exata mesma questão** ao mesmo tempo, o segundo salvamento sobrescreverá os campos dessa questão (sem afetar as demais questões da fase). Caso no futuro seja necessário impedir sobrescrita na mesma questão, o campo `Question.updatedAt` já existente no `prisma/schema.prisma` permite evoluir o `PATCH /api/questions/[id]` com controle de concorrência otimista (`409 Conflict`) de forma também Zero-DDL.

### Documentação a Atualizar no PR de Implementação
Ao implementar este ADR no código, atualizar no mesmo PR:
- Status deste arquivo (`ADR-003`) para **Aceito & Implementado**
- [ADR-001](./adr-001-granular-sync-neon-adapter.md) (nota de substituição definitiva do `PUT /api/phases/[id]`)
- [SPEC-005 — Autenticação, RBAC e Neon Postgres](../specs/auth-db-spec.md) (seção 6.1 de endpoints)
- [SPEC-008 — Visibilidade de Fases e Questões](../specs/visibility-spec.md) (seção 3.3 substituindo referência a `syncSinglePhaseToDb` por `updateQuestionInDb` / `createQuestionInDb`)
- [CHANGELOG.md](../../CHANGELOG.md)

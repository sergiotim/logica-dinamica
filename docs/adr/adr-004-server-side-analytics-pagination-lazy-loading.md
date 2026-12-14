# [ADR-004] Paginação Server-Side e Lazy Loading Completo no Dashboard de Analytics

## Status
**Aceito & Implementado** (Dezembro/2026) — Resolução da **Issue #15**

---

## Contexto & Problema

Na primeira iteração da [SPEC-010](../specs/analytics-pagination-spec.md) (v2.10.0), o dashboard `/editor/analytics` introduziu paginação client-side na tabela de estudantes e criou o endpoint `GET /api/analytics/students/[id]` para o Raio-X. Contudo, com o crescimento do número de estudantes e submissões — e após a adição da aba **"Conteúdo & Dificuldade"** ([SPEC-009](../specs/content-analytics-spec.md)) — quatro gargalos estruturais combinados passaram a degradar a latência inicial, o consumo de memória no servidor e o tamanho do payload RSC:

1. **Carga irrestrita de submissões no RSC (`getStudentAnalyticsOverview`):**
   Ao acessar `/editor/analytics`, o Server Component executava `getStudentAnalyticsOverview()` buscando a totalidade de usuários (`prisma.user.findMany`) e a totalidade de submissões da turma (`prisma.submission.findMany` sem paginação ou filtragem no banco), processando todas as métricas em memória no Node.js antes de devolver o HTML/RSC payload.
2. **Lazy loading do Raio-X anulado por `fases` populado em `buildStudentMetricItem`:**
   Embora o endpoint `GET /api/analytics/students/[id]` já existisse, a listagem inicial ainda populava o array `fases` completo em cada `StudentMetricItem`, mantendo no payload inicial toda a árvore de fases, questões e últimas respostas que deveria ser carregada sob demanda. Além disso, `getStudentDetailAnalytics(studentId)` não restringia a consulta de submissões apenas às questões ativas.
3. **Paginação estritamente client-side em `StudentAnalyticsDashboard`:**
   A busca textual (`search`), filtro por status (`status`), ordenação (`sortField`/`sortDirection`) e fatiamento de páginas (`pageSize`) aconteciam apenas no navegador sobre o array integral serializado pelo RSC, impedindo escalabilidade para turmas maiores e mantendo o payload inicial proporcional a $O(\text{alunos})$.
4. **Eager loading e ausência de paginação em `ContentAnalyticsView`:**
   A aba **"Conteúdo & Dificuldade"** era pré-calculada na carga inicial da página `/editor/analytics` mesmo quando o professor permanecia apenas na aba de Estudantes. Adicionalmente, `ContentAnalyticsView` renderizava todas as fases e todas as questões sem paginação e recebia `topErrors` (com parsing de JSON `answer`) e `studentBreakdown` completos para **cada questão** na carga inicial, multiplicando o tempo de banco e o tamanho do payload.

---

## Decisões Arquiteturais (Zero-DDL)

Nenhuma alteração no `prisma/schema.prisma` foi necessária (`User`, `Phase`, `Question` e `Submission` permanecem inalterados). Toda a otimização baseia-se em agregação SQL no PostgreSQL (Neon), paginação server-side e carregamento sob demanda.

### 1. Separação em 4 Fluxos Sob Demanda e Paginados no Servidor

#### Fluxo A — `/editor/analytics` (RSC) + `GET /api/analytics/students`
- **Payload enxuto e focado:** O Server Component (`src/app/editor/analytics/page.tsx`) chama `getStudentAnalyticsOverview({ page: 1, pageSize: 10 })`, retornando **apenas** os KPIs globais (`kpis`), a página atual de estudantes (`students` sem o campo `fases`) e os metadados de paginação (`pagination`). Não retorna `contentAnalytics`.
- **Fast-Path em 2 RTTs (sem busca/filtro e ordenação padrão):** Quando não há filtro textual (`search`), o status é `'todos'` e a ordenação é padrão, `getStudentAnalyticsOverview` executa:
  1. Busca paginada de estudantes (`prisma.user.findMany` com `take`/`skip` + `prisma.user.count`) e consulta `$queryRaw` única para os KPIs globais;
  2. `prisma.submission.groupBy` restrito exclusivamente aos `userIds` da página atual e `questionId: { in: activeQuestionIds }`, combinando os resultados via `buildStudentMetricFromGroups()`.
- **Caminho filtrado/ordenado via `$queryRaw` paginado:** Quando há `search`, `status !== 'todos'` ou ordenação por métricas agregadas (`porcentagemConcluida`, `totalErros`, `acertosDePrimeira`, `ultimaAtividade`), a filtragem, ordenação e paginação acontecem diretamente no PostgreSQL via `$queryRaw` com `LIMIT` / `OFFSET` e `COUNT(*) OVER() AS total_count`.
- **Endpoint `GET /api/analytics/students` (`src/app/api/analytics/students/route.ts`):** Aceita `page`, `pageSize` (`10 | 25 | 50`), `search`, `status`, `sortField`, `sortDirection` e `includeKpis` (`false` em trocas de página/filtro para evitar recomputar KPIs globais).

#### Fluxo B — `GET /api/analytics/students/[id]` (Raio-X do Estudante)
- **Sob demanda real:** O array `fases` é omitido da listagem principal e carregado exclusivamente ao abrir o `StudentDetailModal` (`src/components/editor/analytics/StudentDetailModal.tsx`).
- **Filtro por questões ativas:** `getStudentDetailAnalytics(studentId)` filtra `prisma.submission.findMany` com `where: { userId: studentId, questionId: { in: activeQuestionIds } }`, ignorando submissões órfãs ou de questões ocultas.
- **Cache em memória:** `StudentDetailModal` mantém cache em memória (`Map` / ref por `studentId`) para evitar requisições repetidas ao reabrir o mesmo estudante na sessão.

#### Fluxo C — `GET /api/analytics/content` (Aba Conteúdo & Dificuldade)
- **Lazy Loading da aba:** A aba **"Conteúdo & Dificuldade"** só é buscada quando o professor alterna para ela pela primeira vez (e ao alterar seus filtros, lentes ou páginas).
- **Agregação no PostgreSQL sem leitura de JSON `answer`:** `getContentAnalyticsOverview()` (`src/lib/analytics.ts`) agrega métricas por questão e por fase diretamente no PostgreSQL via `$queryRaw` utilizando funções de janela (`ROW_NUMBER()` e `LAG()`) sobre `Submission` (`isCorrect`, `createdAt`, `userId`, `questionId`), sem trafegar linhas individuais nem desserializar `answer`.
- **Paginação dupla:** Retorna `phases` com `phasesPagination` (`phasePage`, `phasePageSize` em `6 | 12 | 24`) e `questions` com `questionsPagination` (`questionPage`, `questionPageSize` em `10 | 15 | 25 | 50`), além dos filtros `phaseId`, `lens` (`mais_dificeis | mais_faceis | gargalos | ordem_curso`), `type` e `search`.
- **Omissão de detalhes pesados:** Na visão geral de conteúdo, os campos `topErrors` e `studentBreakdown` são omitidos dos itens de questão (`QuestionContentMetric`).

#### Fluxo D — `GET /api/analytics/questions/[id]` (Raio-X da Questão)
- **Endpoint dedicado:** `src/app/api/analytics/questions/[id]/route.ts` chama `getQuestionDetailAnalytics(id)` para retornar `QuestionDetailData` apenas quando o professor clica em uma questão no `ContentAnalyticsView`.
- **Diagnóstico focado:** Calcula no servidor apenas para aquela questão o `topErrors` (Top 5 erros mais frequentes extraídos do campo `answer`) e o `studentBreakdown` priorizado (ordenando alunos com mais erros / não resolvidos primeiro).
- **Cache em memória:** `QuestionDetailModal` (`src/components/editor/analytics/QuestionDetailModal.tsx`) armazena os resultados em cache em memória na sessão para reabertura instantânea.

### 2. Helper RBAC Centralizado `checkTeacherAuth()`
- Em `src/lib/apiAuth.ts`, o helper `checkTeacherAuth()` centraliza a validação de sessão (`getServerSession(authOptions)`) e autorização docente (`session.user.role === 'TEACHER'` ou presença na variável `TEACHER_EMAILS`), distinguindo explicitamente **`401 Unauthorized`** (não autenticado) de **`403 Forbidden`** (autenticado sem papel de professor).
- Todas as novas rotas (`GET /api/analytics/students`, `GET /api/analytics/content`, `GET /api/analytics/questions/[id]`) utilizam `checkTeacherAuth()`, enquanto `isTeacherRequest()` passa a delegar para `checkTeacherAuth()`.

### 3. Componente Reutilizável `PaginationBar.tsx`
- Criado `src/components/editor/analytics/PaginationBar.tsx`, compartilhado entre a tabela de Estudantes (`StudentAnalyticsDashboard`), a grade de Fases e a lista de Questões (`ContentAnalyticsView`).
- Implementa janelamento de páginas (`getVisiblePages` com reticências `ellipsis-left` / `ellipsis-right` quando `totalPages > 7`), seletor configurável de `pageSizeOptions`, estado de carregamento (`isLoading`) e contagem acessível de registros.

---

## Consequências & Trade-offs

### Positivas
- **Payload inicial reduzido e constante ($O(\text{pageSize})$):** A rota `/editor/analytics` deixa de carregar árvores de `fases`, `contentAnalytics`, `topErrors` e `studentBreakdown` na carga inicial, transferindo apenas 10 estudantes e 4 KPIs.
- **Fim da carga irrestrita de submissões:** Todas as visões passam a agregar no PostgreSQL ou filtrar por `activeQuestionIds` e IDs da página atual, evitando leitura integral da tabela `Submission` em memória Node.js.
- **Escalabilidade simétrica:** Tanto a aba de Estudantes quanto a aba de Conteúdo & Dificuldade operam com paginação server-side, busca/ordenação no banco e modais de Raio-X sob demanda com cache local.
- **Zero-DDL:** Nenhuma migração de banco de dados ou alteração em `prisma/schema.prisma` foi necessária.

### Trade-offs
- **Latência de rede em trocas de página/filtro e primeira abertura de aba:** Navegar entre páginas, digitar na busca (mitigado com debounce) ou abrir a aba de Conteúdo pela primeira vez passa a realizar chamadas HTTP (`fetch`), exigindo estados visuais de carregamento (`isLoading`) e tratamento de erro na UI.
- **Queries SQL nativas (`$queryRaw`):** As consultas analíticas paginadas e de janelamento (`ROW_NUMBER()`, `LAG()`, `COUNT(*) OVER()`) em `src/lib/analytics.ts` dependem da sintaxe PostgreSQL e exigem atenção caso o schema das tabelas envolvidas seja alterado futuramente.
- **Cache em memória por sessão nos modais:** Os caches de `StudentDetailModal` e `QuestionDetailModal` não sofrem invalidação automática durante a mesma sessão aberta, assumindo que o professor recarregará a página se precisar acompanhar novas submissões em tempo real.

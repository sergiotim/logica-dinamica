# [SPEC-010] Otimização de Performance, Paginação Server-Side e Lazy Loading no Analytics

- **Autor(es):** Equipe Lógica Dinâmica
- **Status:** Implementado e Validado (Issue #15)
- **Data de Criação:** 2026-10-18
- **Última Atualização:** 2026-12-08
- **Target Release / Milestone:** v2.10.0 → Evolução Server-Side (Issue #15 / [ADR-004](../adr/adr-004-server-side-analytics-pagination-lazy-loading.md))

---

## 1. Visão Geral & Motivação

### 1.1 Contexto e Evolução Arquitetural
Na versão v2.9.0 ([SPEC-007](./analytics-spec.md)), a rota `/editor/analytics` foi migrada para um modelo centrado no estudante, com métricas individuais e modal **"Raio-X do Estudante"**. Na primeira etapa da v2.10.0, introduziu-se paginação client-side em `StudentAnalyticsDashboard.tsx` e o endpoint `GET /api/analytics/students/[id]`.

Entretanto, com o aumento do volume de submissões e a introdução da aba **"Conteúdo & Dificuldade"** ([SPEC-009](./content-analytics-spec.md)), identificaram-se quatro gargalos combinados (detalhados no [ADR-004](../adr/adr-004-server-side-analytics-pagination-lazy-loading.md)):

1. **Carga irrestrita no RSC (`getStudentAnalyticsOverview`):** Leitura integral de `prisma.user.findMany` e `prisma.submission.findMany` no servidor a cada carregamento de `/editor/analytics`.
2. **Lazy loading do Raio-X anulado:** `buildStudentMetricItem` continuava populando `fases` na listagem principal, inflando o payload inicial do RSC; além disso, `getStudentDetailAnalytics` não filtrava submissões por questões ativas.
3. **Paginação apenas client-side:** Busca, filtro, ordenação e fatiamento em `StudentAnalyticsDashboard.tsx` dependiam do envio de toda a turma para o navegador.
4. **Eager loading e ausência de paginação em `ContentAnalyticsView`:** A aba **"Conteúdo & Dificuldade"** era calculada na carga inicial mesmo sem ser aberta, renderizava todas as fases e questões sem paginação e incluía `topErrors` e `studentBreakdown` completos para cada questão.

### 1.2 Objetivos (Goals)
- [x] **Paginação Server-Side de Estudantes:** Carregar no RSC e em `GET /api/analytics/students` apenas os KPIs globais (quando solicitados) e a página atual (`page=1, pageSize=10`), com busca, filtro de status e ordenação executados no PostgreSQL.
- [x] **Desacoplamento Real do Raio-X do Estudante:** Omitir `fases` da listagem principal e carregar o histórico sob demanda via `GET /api/analytics/students/[id]` (restrito a `activeQuestionIds`), com cache em memória no `StudentDetailModal`.
- [x] **Lazy Loading Real da Aba Conteúdo & Dificuldade:** Não calcular nem serializar `contentAnalytics` no RSC inicial; carregar sob demanda via `GET /api/analytics/content` apenas ao alternar para a aba.
- [x] **Paginação Dupla em `ContentAnalyticsView`:** Paginar independentemente a grade de **Fases** (`phasePage`, `phasePageSize`) e a lista de **Questões** (`questionPage`, `questionPageSize`) com filtros e lentes (`mais_dificeis`, `mais_faceis`, `gargalos`, `ordem_curso`) no servidor.
- [x] **Lazy Loading do Raio-X da Questão:** Omitir `topErrors` e `studentBreakdown` da listagem de conteúdo e carregá-los sob demanda via `GET /api/analytics/questions/[id]` ao abrir o `QuestionDetailModal`, com cache em memória.
- [x] **Componente Reutilizável de Paginação:** Unificar os controles de paginação no componente `PaginationBar.tsx` com janelamento de páginas.
- [x] **Cobertura de Testes Automatizados:** Cobrir paginação server-side, lazy loading de abas e modais, RBAC (`checkTeacherAuth`) e rotas de API na suíte Jest/RTL.

### 1.3 Escopo Preservação Pedagógica
- As regras de cálculo de conclusão, contagem de erros, acertos de primeira, taxa de acerto e diagnóstico pedagógico definidas nas [SPEC-007](./analytics-spec.md) e [SPEC-009](./content-analytics-spec.md) permanecem inalteradas.

---

## 2. Experiência do Usuário (UX/UI)

### 2.1 Barra de Paginação Reutilizável (`PaginationBar.tsx`)
Todas as listagens paginadas (Estudantes, Fases e Questões) compartilham o componente `src/components/editor/analytics/PaginationBar.tsx`:

```
┌──────────────────────────────────────────────────────────────────────────────────┐
│ [ Conteúdo paginado (Estudantes / Fases / Questões) ]                            │
├──────────────────────────────────────────────────────────────────────────────────┤
│ Exibir: [ 10 ▾ ] por página  |  Mostrando 1–10 de 54 estudantes                  │
│                                      [ < Anterior ] [ 1 ] 2  3 ... 6 [ Próximo > ] │
└──────────────────────────────────────────────────────────────────────────────────┘
```

- **Janelamento de Páginas (`getVisiblePages`):** Quando `totalPages <= 7`, exibe todas as páginas; acima disso, exibe a primeira, a última, a vizinhança da página atual e elipses (`...`).
- **Seletor de Limite:**
  - **Estudantes:** `10`, `25`, `50` (padrão `10`).
  - **Fases (`ContentAnalyticsView`):** `6`, `12`, `24` (padrão `6`).
  - **Questões (`ContentAnalyticsView`):** `10`, `15`, `25`, `50` (padrão `10`).
- **Reset de Página:** Ao alterar filtros, busca, ordenação ou `pageSize`, a respectiva listagem retorna à página `1`.
- **Feedback de Carregamento:** Indicadores visuais (`isLoading`) desabilitam controles durante a requisição sem perder o contexto da tela.

### 2.2 Modais de Raio-X Sob Demanda (`StudentDetailModal` e `QuestionDetailModal`)
1. Ao clicar em um estudante ou em uma questão, o respectivo modal abre imediatamente com o cabeçalho resumido já disponível na linha/card.
2. Enquanto os detalhes são buscados na API (`GET /api/analytics/students/[id]` ou `GET /api/analytics/questions/[id]`), exibe indicador de carregamento (`Loader2`).
3. Em caso de falha de rede/API, exibe mensagem de erro amigável com opção de tentar novamente.
4. Após carregado, um cache em memória na sessão evita novas requisições caso o professor reabra o mesmo item.

---

## 3. Arquitetura Técnica & Contratos de Dados

```mermaid
sequenceDiagram
    autonumber
    actor Professor
    participant RSC as /editor/analytics (RSC)
    participant UI as StudentAnalyticsDashboard
    participant Content as ContentAnalyticsView
    participant APIStudents as /api/analytics/students
    participant APIStudentId as /api/analytics/students/[id]
    participant APIContent as /api/analytics/content
    participant APIQuestionId as /api/analytics/questions/[id]

    Professor->>RSC: Acessa /editor/analytics
    RSC->>UI: getStudentAnalyticsOverview({ page: 1, pageSize: 10 })
    Note over RSC,UI: Apenas KPIs globais + 10 estudantes (sem 'fases' e sem 'contentAnalytics')

    Professor->>UI: Altera página, busca (debounce), status ou ordenação
    UI->>APIStudents: GET /api/analytics/students?page=...&includeKpis=false
    APIStudents-->>UI: StudentAnalyticsOverviewData paginado

    Professor->>UI: Clica em "Ver Raio-X" de um estudante
    UI->>APIStudentId: GET /api/analytics/students/[id]
    APIStudentId-->>UI: StudentDetailData (fases e questões ativas)

    Professor->>UI: Alterna para aba "Conteúdo & Dificuldade"
    UI->>Content: Monta / ativa aba sob demanda
    Content->>APIContent: GET /api/analytics/content?phasePage=1&questionPage=1...
    APIContent-->>Content: ContentAnalyticsOverviewData (sem topErrors/studentBreakdown)

    Professor->>Content: Clica em uma questão para detalhes
    Content->>APIQuestionId: GET /api/analytics/questions/[id]
    APIQuestionId-->>Content: QuestionDetailData (Top 5 topErrors + studentBreakdown priorizado)
```

### 3.1 Tipos TypeScript (`src/types/index.ts`)
- **`PaginationMeta`:** `{ page, pageSize, totalItems, totalPages }`.
- **`StudentAnalyticsQueryOptions`:** `{ page?, pageSize?, search?, status?, sortField?, sortDirection?, includeKpis? }`.
- **`StudentAnalyticsOverviewData`:** Inclui `kpis`, `students` (com `fases?: StudentPhaseDetail[]` opcional e omitido na listagem) e `pagination: PaginationMeta`.
- **`ContentAnalyticsQueryOptions`:** `{ phasePage?, phasePageSize?, questionPage?, questionPageSize?, phaseId?, lens?, type?, search? }`.
- **`ContentAnalyticsOverviewData`:** Inclui métricas agregadas de resumo, `phases` + `phasesPagination: PaginationMeta` e `questions` + `questionsPagination: PaginationMeta` (omitindo `topErrors` e `studentBreakdown` nos itens).
- **`QuestionDetailData`:** Retornado pelo Raio-X da questão com `topErrors` (Top 5) e `studentBreakdown` priorizado.

### 3.2 Camada de Dados (`src/lib/analytics.ts`)
- **`getStudentAnalyticsOverview(options)`:**
  - **Fast-Path (2 RTTs):** Quando não há `search`, `status === 'todos'` e ordenação padrão, executa busca paginada de usuários (`prisma.user.findMany` + `prisma.user.count`), 1 query `$queryRaw` para KPIs globais (quando `includeKpis !== false`) e `prisma.submission.groupBy` apenas para os `userIds` da página atual e `activeQuestionIds`.
  - **Caminho Filtrado/Ordenado:** Executa consulta `$queryRaw` paginada com `LIMIT`/`OFFSET` e `COUNT(*) OVER()` diretamente no PostgreSQL.
- **`getStudentDetailAnalytics(studentId)`:** Filtra `prisma.submission.findMany` por `userId: studentId` e `questionId: { in: activeQuestionIds }`.
- **`getContentAnalyticsOverview(options)`:** Agrega métricas no PostgreSQL via `$queryRaw` usando funções de janela (`ROW_NUMBER()` e `LAG()`) sem ler a coluna JSON `answer`, aplicando paginação dupla para fases e questões.
- **`getQuestionDetailAnalytics(questionId)`:** Consulta submissões apenas da questão alvo, computando Top 5 `topErrors` e `studentBreakdown` ordenado por prioridade pedagógica.

### 3.3 Endpoints de API & RBAC (`src/lib/apiAuth.ts`)
Todos os endpoints abaixo validam acesso docente via `checkTeacherAuth()` (`401` se não autenticado, `403` se não for `TEACHER` nem estiver em `TEACHER_EMAILS`):

1. **`GET /api/analytics/students`** (`src/app/api/analytics/students/route.ts`): Lista paginada, filtrada e ordenada de estudantes.
2. **`GET /api/analytics/students/[id]`** (`src/app/api/analytics/students/[id]/route.ts`): Raio-X individual do estudante.
3. **`GET /api/analytics/content`** (`src/app/api/analytics/content/route.ts`): Visão paginada de Fases e Questões para a aba Conteúdo & Dificuldade.
4. **`GET /api/analytics/questions/[id]`** (`src/app/api/analytics/questions/[id]/route.ts`): Raio-X individual da questão (`topErrors` + `studentBreakdown`).

---

## 4. Verificação & Testes (TDD)

- **`src/__tests__/StudentAnalytics.test.tsx`:** Valida renderização inicial enxuta, troca de páginas via `fetch`, busca com debounce, alteração de `pageSize`, lazy loading da aba de Conteúdo, paginação dupla (fases e questões) e abertura sob demanda de `StudentDetailModal` e `QuestionDetailModal` com cache.
- **`src/__tests__/apiStudentAnalytics.test.ts`, `src/__tests__/apiContentAnalytics.test.ts` (e testes unitários de `analytics.ts`):** Validam contratos HTTP (`401`, `403`, `200`, `400`/`404`), sanitização de query params, Fast-Path vs `$queryRaw` e agregação de métricas.

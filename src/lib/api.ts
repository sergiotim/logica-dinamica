import type {
  Phase,
  Question,
  PhaseMetadataPayload,
  PhaseDeletionImpact,
  ReorderPhasesResult,
  ImportPhasesResponse,
  CreateQuestionResult,
  QuestionDeletionImpact,
  ReorderQuestionsResult,
  StudentAnalyticsQueryOptions,
  StudentAnalyticsOverviewData,
  ContentAnalyticsQueryOptions,
  ContentAnalyticsOverviewData,
  QuestionDetailData,
} from '@/types';

/**
 * Erro HTTP estruturado retornado pelas chamadas de API do cliente.
 */
export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function parseApiResponse<T>(res: Response, fallbackMessage: string): Promise<T> {
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    const message =
      typeof (errorData as { error?: unknown }).error === 'string'
        ? (errorData as { error: string }).error
        : fallbackMessage;
    throw new ApiError(message, res.status);
  }
  return (await res.json()) as T;
}

/**
 * Busca a lista de fases e questões persistidas no Neon PostgreSQL.
 */
export async function fetchPhasesApi(): Promise<Phase[]> {
  const res = await fetch('/api/phases', { cache: 'no-store' });
  const data = await parseApiResponse<{ phases?: Phase[] }>(
    res,
    'Falha ao carregar fases do banco de dados'
  );
  return data.phases || [];
}

/**
 * Cria uma única fase no Neon PostgreSQL via POST /api/phases.
 */
export async function createPhaseApi(
  phase: PhaseMetadataPayload
): Promise<{ id: string; order: number }> {
  const res = await fetch('/api/phases', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phase }),
  });
  const data = await parseApiResponse<{ phase: { id: string; order: number } }>(
    res,
    'Falha ao criar fase no banco de dados'
  );
  return data.phase;
}

/**
 * Atualiza apenas metadados da fase (título, ícone e visibilidade) via PATCH /api/phases/[id].
 */
export async function updatePhaseMetadataApi(phase: PhaseMetadataPayload): Promise<void> {
  const res = await fetch(`/api/phases/${phase.id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phase }),
  });
  await parseApiResponse<{ success: boolean }>(
    res,
    'Falha ao atualizar metadados da fase no banco de dados'
  );
}

/**
 * Consulta o impacto (questões, submissões e alunos afetados) antes de excluir uma fase.
 */
export async function fetchPhaseImpactApi(phaseId: string): Promise<PhaseDeletionImpact> {
  const res = await fetch(`/api/phases/${phaseId}/impact`, { cache: 'no-store' });
  return parseApiResponse<PhaseDeletionImpact>(
    res,
    'Falha ao verificar impacto de exclusão da fase'
  );
}

/**
 * Exclui exclusivamente a fase informada no Neon PostgreSQL via DELETE /api/phases/[id].
 */
export async function deletePhaseApi(
  phaseId: string
): Promise<{ deletedId: string; remainingCount: number }> {
  const res = await fetch(`/api/phases/${phaseId}`, {
    method: 'DELETE',
  });
  return parseApiResponse<{ deletedId: string; remainingCount: number }>(
    res,
    'Falha ao excluir fase no banco de dados'
  );
}

/**
 * Reordena a lista de fases enviando apenas o array de IDs via PATCH /api/phases/reorder.
 */
export async function reorderPhasesApi(orderedIds: string[]): Promise<ReorderPhasesResult> {
  const res = await fetch('/api/phases/reorder', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ orderedIds }),
  });
  return parseApiResponse<ReorderPhasesResult>(
    res,
    'Falha ao reordenar fases no banco de dados'
  );
}

/**
 * Importa um lote de fases e suas questões via POST /api/phases/import.
 */
export async function importPhasesApi(phases: Phase[]): Promise<ImportPhasesResponse> {
  const res = await fetch('/api/phases/import', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phases }),
  });
  return parseApiResponse<ImportPhasesResponse>(
    res,
    'Falha ao importar pacote de fases no banco de dados'
  );
}

/**
 * Cria uma única questão dentro de uma fase via POST /api/phases/[id]/questions.
 */
export async function createQuestionApi(
  phaseId: string,
  question: Question
): Promise<CreateQuestionResult> {
  const res = await fetch(`/api/phases/${phaseId}/questions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question }),
  });
  return parseApiResponse<CreateQuestionResult>(
    res,
    'Falha ao criar questão no banco de dados'
  );
}

/**
 * Atualiza exclusivamente uma questão existente via PATCH /api/questions/[id].
 */
export async function updateQuestionApi(question: Question): Promise<void> {
  const res = await fetch(`/api/questions/${question.id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question }),
  });
  await parseApiResponse<{ success: boolean }>(
    res,
    'Falha ao atualizar questão no banco de dados'
  );
}

/**
 * Consulta o impacto (submissões e alunos afetados) antes de excluir uma questão.
 */
export async function fetchQuestionImpactApi(
  questionId: string
): Promise<QuestionDeletionImpact> {
  const res = await fetch(`/api/questions/${questionId}/impact`, { cache: 'no-store' });
  return parseApiResponse<QuestionDeletionImpact>(
    res,
    'Falha ao verificar impacto de exclusão da questão'
  );
}

/**
 * Exclui exclusivamente a questão informada via DELETE /api/questions/[id].
 */
export async function deleteQuestionApi(
  questionId: string
): Promise<{ deletedId: string; phaseId: string }> {
  const res = await fetch(`/api/questions/${questionId}`, {
    method: 'DELETE',
  });
  return parseApiResponse<{ deletedId: string; phaseId: string }>(
    res,
    'Falha ao excluir questão no banco de dados'
  );
}

/**
 * Reordena questões de uma fase enviando apenas o array de IDs via PATCH /api/phases/[id]/questions/reorder.
 */
export async function reorderQuestionsApi(
  phaseId: string,
  orderedIds: string[]
): Promise<ReorderQuestionsResult> {
  const res = await fetch(`/api/phases/${phaseId}/questions/reorder`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ orderedIds }),
  });
  return parseApiResponse<ReorderQuestionsResult>(
    res,
    'Falha ao reordenar questões no banco de dados'
  );
}

/**
 * Busca todas as questões resolvidas pelo aluno autenticado no Neon PostgreSQL.
 */
export async function fetchUserSubmissionsApi(): Promise<{ questionId: string; isCorrect: boolean }[]> {
  const res = await fetch('/api/submissions', { cache: 'no-store' });
  const data = await parseApiResponse<{ submissions?: { questionId: string; isCorrect: boolean }[] }>(
    res,
    'Falha ao buscar submissões do usuário'
  );
  return data.submissions || [];
}

/**
 * Salva a resposta de uma questão enviada pelo aluno no Neon PostgreSQL.
 */
export async function saveUserSubmissionApi(
  questionId: string,
  isCorrect: boolean,
  answer: unknown
): Promise<void> {
  const res = await fetch('/api/submissions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ questionId, isCorrect, answer }),
  });
  await parseApiResponse<{ success: boolean }>(
    res,
    'Falha ao salvar resposta no banco de dados'
  );
}

/**
 * Busca uma página de analytics dos estudantes com filtros e ordenação no servidor.
 */
export async function fetchStudentAnalyticsPageApi(
  options: StudentAnalyticsQueryOptions = {},
  signal?: AbortSignal
): Promise<StudentAnalyticsOverviewData> {
  const params = new URLSearchParams();
  if (options.page !== undefined) params.set('page', String(options.page));
  if (options.pageSize !== undefined) params.set('pageSize', String(options.pageSize));
  if (options.search) params.set('search', options.search);
  if (options.status) params.set('status', options.status);
  if (options.sortField) params.set('sortField', options.sortField);
  if (options.sortDirection) params.set('sortDirection', options.sortDirection);
  if (options.includeKpis !== undefined) {
    params.set('includeKpis', String(options.includeKpis));
  }

  const query = params.toString();
  const url = query ? `/api/analytics/students?${query}` : '/api/analytics/students';
  const res = await fetch(url, { cache: 'no-store', signal });
  return parseApiResponse<StudentAnalyticsOverviewData>(
    res,
    'Falha ao carregar analytics de estudantes'
  );
}

/**
 * Busca os dados paginados de analytics de conteúdo (fases e questões).
 */
export async function fetchContentAnalyticsApi(
  options: ContentAnalyticsQueryOptions = {},
  signal?: AbortSignal
): Promise<ContentAnalyticsOverviewData> {
  const params = new URLSearchParams();
  if (options.phasePage !== undefined) params.set('phasePage', String(options.phasePage));
  if (options.phasePageSize !== undefined) params.set('phasePageSize', String(options.phasePageSize));
  if (options.questionPage !== undefined) params.set('questionPage', String(options.questionPage));
  if (options.questionPageSize !== undefined) params.set('questionPageSize', String(options.questionPageSize));
  if (options.phaseId) params.set('phaseId', options.phaseId);
  if (options.lens) params.set('lens', options.lens);
  if (options.type) params.set('type', options.type);
  if (options.search) params.set('search', options.search);

  const query = params.toString();
  const url = query ? `/api/analytics/content?${query}` : '/api/analytics/content';
  const res = await fetch(url, { cache: 'no-store', signal });
  return parseApiResponse<ContentAnalyticsOverviewData>(
    res,
    'Falha ao carregar analytics de conteúdo'
  );
}

/**
 * Busca os detalhes completos de uma questão específica para o modal de diagnóstico.
 */
export async function fetchQuestionDetailAnalyticsApi(
  questionId: string,
  signal?: AbortSignal
): Promise<QuestionDetailData> {
  const res = await fetch(
    `/api/analytics/questions/${encodeURIComponent(questionId)}`,
    { cache: 'no-store', signal }
  );
  return parseApiResponse<QuestionDetailData>(
    res,
    'Falha ao carregar detalhes da questão'
  );
}

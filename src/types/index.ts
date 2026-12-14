export type QuestionType = 'diagramacao' | 'tabela_verdade' | 'formalizacao' | 'formalizacao_argumento' | 'multipla_escolha';

export interface BaseQuestion {
  id: string;
  tipo: QuestionType;
  topico: string;
  enunciado: string;
  oculta?: boolean;
}

export interface DiagramacaoQuestion extends BaseQuestion {
  tipo: 'diagramacao';
  frases: { id: string; texto: string }[];
  resposta_esperada: Record<string, 'P' | 'C'>;
}

export interface TabelaVerdadeQuestion extends BaseQuestion {
  tipo: 'tabela_verdade';
  variaveis: string[];
  linhas: { valores: string[]; id: string }[];
  expressao: string;
  resposta_esperada: string[];
  celulas_reveladas?: Record<string, boolean>;
}

export interface FormalizacaoQuestion extends BaseQuestion {
  tipo: 'formalizacao';
  dicas: string[];
  teclado_virtual: string[];
  resposta_esperada: string;
  respostas_alternativas?: string[];
  modo_validacao?: 'semantico' | 'estrito';
}

export interface FormalizacaoArgumentoQuestion extends BaseQuestion {
  tipo: 'formalizacao_argumento';
  dicas: string[];
  teclado_virtual: string[];
  resposta_esperada: {
    premissas: string[];
    conclusao: string;
  };
  respostas_alternativas?: {
    premissas?: string[][];
    conclusao?: string[];
  };
  modo_validacao?: 'semantico' | 'estrito';
}

export interface MultiplaEscolhaQuestion extends BaseQuestion {
  tipo: 'multipla_escolha';
  opcoes: { id: string; texto: string }[];
  resposta_esperada: string;
}

export type Question =
  | DiagramacaoQuestion
  | TabelaVerdadeQuestion
  | FormalizacaoQuestion
  | FormalizacaoArgumentoQuestion
  | MultiplaEscolhaQuestion;

// --- Novos tipos para o Editor (SPEC-002) ---

export type LucideIconName =
  | 'Network'
  | 'Table2'
  | 'PenLine'
  | 'BookOpen'
  | 'Brain'
  | 'Target'
  | 'Lightbulb'
  | 'GraduationCap'
  | 'Puzzle'
  | 'FlaskConical';

export interface Phase {
  id: string;
  titulo: string;
  icone: LucideIconName;
  questoes: Question[];
  oculta?: boolean;
}

export interface EditorState {
  version: number;
  phases: Phase[];
  updatedAt: string;
}

// --- Tipos de Exportação e Importação de Pacotes (SPEC-005) ---

export interface ExportedPhase {
  titulo: string;
  icone: LucideIconName;
  originalQuestionIds: string[];
}

export type ExportedQuestion = Question & {
  originalId: string;
};

export interface PhasePackageExport {
  metadata: {
    version: number;
    type: 'logica-dinamica:package_export';
    exportedAt: string;
  };
  phases: ExportedPhase[];
  questions: ExportedQuestion[];
}

export interface ImportPackageResult {
  state: EditorState;
  importedPhases: Phase[];
  importedPhasesCount: number;
  importedQuestionsCount: number;
}

// --- Contratos de API Granular de Fases (Issue #5) ---

export interface PhaseMetadataPayload {
  id: string;
  titulo: string;
  icone: LucideIconName;
  oculta?: boolean;
}

export interface PhaseDeletionImpact {
  phaseId: string;
  questionsCount: number;
  submissionsCount: number;
  studentsAffectedCount: number;
}

export interface ReorderPhasesResult {
  orderedIds: string[];
  hasExternalChanges: boolean;
}

export interface ImportPhasesResponse {
  importedPhasesCount: number;
  importedQuestionsCount: number;
  phaseOrders: { id: string; order: number }[];
}

// --- Contratos de API Granular de Questões (Issue #6 / ADR-003) ---

export interface CreateQuestionResult {
  questionId: string;
  phaseId: string;
  order: number;
}

export interface QuestionDeletionImpact {
  questionId: string;
  submissionsCount: number;
  studentsAffectedCount: number;
}

export interface ReorderQuestionsResult {
  orderedIds: string[];
  hasExternalChanges: boolean;
}

// --- Tipos de Analytics do Professor (SPEC-007) ---

export interface QuestionTypePerformance {
  type: 'DIAGRAMACAO' | 'TABELA_VERDADE' | 'FORMALIZACAO' | 'FORMALIZACAO_ARGUMENTO' | 'MULTIPLA_ESCOLHA' | QuestionType;
  totalSubmissions: number;
  correctSubmissions: number;
  successRate: number; // 0 - 100%
}

export interface HardestQuestionSummary {
  questionId: string;
  enunciado: string;
  topic: string;
  type: QuestionType | 'DIAGRAMACAO' | 'TABELA_VERDADE' | 'FORMALIZACAO' | 'FORMALIZACAO_ARGUMENTO' | 'MULTIPLA_ESCOLHA';
  failureCount: number;
  totalAttempts: number;
  failureRate: number; // 0 - 100%
}

export interface CommonErrorItem {
  answer: unknown;
  count: number;
  percentage: number;
}

export interface QuestionErrorAnalysis {
  questionId: string;
  enunciado: string;
  totalErrors: number;
  topErrors: CommonErrorItem[];
}

export interface PhaseAnalytics {
  phaseId: string;
  phaseTitle: string;
  totalQuestions: number;
  totalSubmissions: number;
  hardestQuestions: HardestQuestionSummary[];
  errorAnalysis: QuestionErrorAnalysis[];
}

export interface GlobalAnalyticsData {
  totalActiveStudents: number;
  totalStudents: number;
  globalCompletionRate: number; // 0 - 100%
  performanceByType: QuestionTypePerformance[];
  phases: PhaseAnalytics[];
}

// --- Analytics Centrado no Aluno (SPEC-007 v2.8.0) ---

export type QuestionStudentStatus =
  | 'de_primeira'
  | 'com_dificuldade'
  | 'pendente_com_erros'
  | 'nao_iniciada';

export interface QuestionAnswerOptionRef {
  id: string;
  texto: string;
}

export interface QuestionAnswerContext {
  frases?: QuestionAnswerOptionRef[];
  opcoes?: QuestionAnswerOptionRef[];
}

export interface StudentQuestionDetail {
  questionId: string;
  enunciado: string;
  topico: string;
  tipo: QuestionType | string;
  status: QuestionStudentStatus;
  errosCount: number;
  tentativasTotal: number;
  ultimaResposta: unknown;
  answerContext?: QuestionAnswerContext;
}

export interface StudentPhaseDetail {
  phaseId: string;
  titulo: string;
  totalQuestoes: number;
  questoesConcluidas: number;
  questoes: StudentQuestionDetail[];
}

export interface StudentMetricItem {
  id: string;
  name: string;
  email: string;
  image?: string | null;
  questoesConcluidas: number;
  totalQuestoesAtivas: number;
  porcentagemConcluida: number;
  porcentagemRestante: number;
  totalErros: number;
  acertosDePrimeira: number;
  ultimaAtividade: string | null;
  fases?: StudentPhaseDetail[];
}

export interface StudentDetailData {
  student: StudentMetricItem;
  fases: StudentPhaseDetail[];
}

export interface PaginationMeta {
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
}

export type StudentFilterStatus = 'todos' | 'em_andamento' | 'concluidos' | 'nao_iniciados';

export type StudentSortField =
  | 'name'
  | 'porcentagemConcluida'
  | 'totalErros'
  | 'acertosDePrimeira'
  | 'ultimaAtividade';

export type AnalyticsSortDirection = 'asc' | 'desc';

export interface StudentAnalyticsQueryOptions {
  page?: number;
  pageSize?: number;
  search?: string;
  status?: StudentFilterStatus;
  sortField?: StudentSortField;
  sortDirection?: AnalyticsSortDirection;
  includeKpis?: boolean;
}

export type ContentQuestionLens = 'mais_dificeis' | 'mais_faceis' | 'gargalos' | 'ordem_curso';

export interface ContentAnalyticsQueryOptions {
  phasePage?: number;
  phasePageSize?: number;
  questionPage?: number;
  questionPageSize?: number;
  phaseId?: string | null;
  lens?: ContentQuestionLens;
  type?: string;
  search?: string;
}

export interface StudentAnalyticsOverviewData {
  totalStudents: number;
  mediaConclusaoTurma: number;
  concluidosTotal: number;
  naoIniciadosTotal: number;
  students: StudentMetricItem[];
  pagination?: PaginationMeta;
  contentAnalytics?: ContentAnalyticsOverviewData;
}

// --- Analytics de Conteúdo e Dificuldade (SPEC-009) ---

export type DifficultyLevel = 'facil' | 'moderada' | 'dificil' | 'critica';

export interface QuestionStudentBreakdownItem {
  studentId: string;
  name: string;
  email: string;
  status: QuestionStudentStatus;
  errosCount: number;
  tentativasTotal: number;
  ultimaResposta: unknown;
  hasRapidGuess: boolean;
}

export interface QuestionAnalyticsItem {
  questionId: string;
  phaseId: string;
  phaseTitle: string;
  phaseOrder: number;
  questionOrder: number;
  enunciado: string;
  topico: string;
  tipo: QuestionType | string;
  totalStudents: number;
  attemptedCount: number;
  resolvedCount: number;
  firstTryCount: number;
  completedWithErrorsCount: number;
  stuckCount: number;
  notStartedCount: number;
  completionRate: number;
  firstTryRate: number;
  failureRate: number;
  stuckRate: number;
  avgAttemptsToSuccess: number;
  totalAttempts: number;
  totalErrors: number;
  rapidGuessCount: number;
  difficultyScore: number;
  difficultyLevel: DifficultyLevel;
  answerContext?: QuestionAnswerContext;
  topErrors?: CommonErrorItem[];
  studentBreakdown?: QuestionStudentBreakdownItem[];
}

export interface QuestionDetailData {
  question: QuestionAnalyticsItem;
  topErrors: CommonErrorItem[];
  studentBreakdown: QuestionStudentBreakdownItem[];
}

export interface PhaseAnalyticsSummaryItem {
  phaseId: string;
  titulo: string;
  ordem: number;
  totalQuestions: number;
  attemptedQuestionsCount: number;
  completionRate: number;
  firstTryRate: number;
  failureRate: number;
  totalErrors: number;
  totalAttempts: number;
  stuckStudentsCount: number;
  avgAttemptsToSuccess: number;
  difficultyScore: number;
  difficultyLevel: DifficultyLevel;
  distribution: {
    firstTryPct: number;
    completedWithErrorsPct: number;
    stuckPct: number;
    notStartedPct: number;
  };
}

export interface ContentAnalyticsOverviewData {
  globalFirstTryRate: number;
  totalQuestionsActive: number;
  hardestPhase: PhaseAnalyticsSummaryItem | null;
  easiestPhase: PhaseAnalyticsSummaryItem | null;
  criticalQuestion: QuestionAnalyticsItem | null;
  phases: PhaseAnalyticsSummaryItem[];
  questions: QuestionAnalyticsItem[];
  phasesPagination?: PaginationMeta;
  questionsPagination?: PaginationMeta;
}



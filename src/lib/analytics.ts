import { prisma } from '@/lib/prisma';
import { isPreviewUserEmail, PREVIEW_EMAIL_DOMAIN } from '@/lib/previewAuth';
import type {
  GlobalAnalyticsData,
  PhaseAnalytics,
  QuestionTypePerformance,
  HardestQuestionSummary,
  QuestionErrorAnalysis,
  CommonErrorItem,
  QuestionStudentStatus,
  StudentQuestionDetail,
  StudentPhaseDetail,
  StudentMetricItem,
  StudentDetailData,
  StudentAnalyticsOverviewData,
  DifficultyLevel,
  QuestionStudentBreakdownItem,
  QuestionAnalyticsItem,
  PhaseAnalyticsSummaryItem,
  ContentAnalyticsOverviewData,
  PaginationMeta,
  ContentQuestionLens,
  ContentAnalyticsQueryOptions,
  QuestionDetailData,
} from '@/types';
import { Prisma } from '@prisma/client';
import type { QuestionType } from '@prisma/client';

/**
 * Motor de agregação de métricas e analytics (SPEC-007)
 */
export async function getPhaseAnalytics(phaseId: string): Promise<PhaseAnalytics> {
  const phase = await prisma.phase.findUnique({
    where: { id: phaseId },
    include: {
      questions: true,
    },
  });

  if (!phase) {
    throw new Error(`Fase não encontrada para o id: ${phaseId}`);
  }

  const questions = phase.questions || [];
  const questionIds = questions.map((q) => q.id);

  const submissions = questionIds.length > 0
    ? await prisma.submission.findMany({
        where: { questionId: { in: questionIds } },
      })
    : [];

  // Mapear cada questão para métricas de dificuldade
  const hardestQuestions: HardestQuestionSummary[] = questions.map((q) => {
    const qSubs = submissions.filter((s) => s.questionId === q.id);
    const totalAttempts = qSubs.length;
    const failureCount = qSubs.filter((s) => !s.isCorrect).length;
    const failureRate =
      totalAttempts > 0 ? Number(((failureCount / totalAttempts) * 100).toFixed(1)) : 0;

    return {
      questionId: q.id,
      enunciado: q.enunciado,
      topic: q.topic,
      type: q.type.toLowerCase() as unknown as QuestionType,
      failureCount,
      totalAttempts,
      failureRate,
    };
  });

  // Ordenar decrescente por falhas e taxa de falha
  hardestQuestions.sort((a, b) => b.failureCount - a.failureCount || b.failureRate - a.failureRate);

  // Análise qualitativa de erros mais frequentes
  const errorAnalysis: QuestionErrorAnalysis[] = questions.map((q) => {
    const wrongSubs = submissions.filter((s) => s.questionId === q.id && !s.isCorrect);
    const totalErrors = wrongSubs.length;

    if (totalErrors === 0) {
      return {
        questionId: q.id,
        enunciado: q.enunciado,
        totalErrors: 0,
        topErrors: [],
      };
    }

    const errorCountMap = new Map<string, { answer: unknown; count: number }>();

    for (const sub of wrongSubs) {
      const key = typeof sub.answer === 'string' ? sub.answer : JSON.stringify(sub.answer);
      const existing = errorCountMap.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        errorCountMap.set(key, { answer: sub.answer, count: 1 });
      }
    }

    const topErrors: CommonErrorItem[] = Array.from(errorCountMap.values())
      .map((item) => ({
        answer: item.answer,
        count: item.count,
        percentage: Number(((item.count / totalErrors) * 100).toFixed(1)),
      }))
      .sort((a, b) => b.count - a.count);

    return {
      questionId: q.id,
      enunciado: q.enunciado,
      totalErrors,
      topErrors,
    };
  });

  return {
    phaseId: phase.id,
    phaseTitle: phase.title,
    totalQuestions: questions.length,
    totalSubmissions: submissions.length,
    hardestQuestions,
    errorAnalysis,
  };
}

export async function getAnalyticsOverview(): Promise<GlobalAnalyticsData> {
  const rawStudents = await prisma.user.findMany({
    where: { role: 'STUDENT' },
  });
  const students = rawStudents.filter(
    (s) => !isPreviewUserEmail((s as { email?: string | null }).email)
  );

  const totalStudents = students.length;
  const studentIds = new Set(students.map((s) => s.id));

  const totalQuestions = await prisma.question.count();

  const submissions = await prisma.submission.findMany({
    include: {
      question: true,
    },
  });

  // 1. Alunos ativos (estudantes com pelo menos 1 submissão)
  const activeStudentIds = new Set<string>();
  for (const sub of submissions) {
    if (studentIds.has(sub.userId)) {
      activeStudentIds.add(sub.userId);
    }
  }
  const totalActiveStudents = activeStudentIds.size;

  // 2. Taxa global de conclusão
  // Média do percentual de questões resolvidas com sucesso por aluno
  let globalCompletionRate = 0;
  if (totalStudents > 0 && totalQuestions > 0) {
    let sumRates = 0;
    for (const student of students) {
      const correctQuestionIds = new Set(
        submissions
          .filter((s) => s.userId === student.id && s.isCorrect)
          .map((s) => s.questionId)
      );
      const studentRate = (correctQuestionIds.size / totalQuestions) * 100;
      sumRates += studentRate;
    }
    globalCompletionRate = Number((sumRates / totalStudents).toFixed(1));
  }

  // 3. Desempenho por tipo de questão
  const questionTypes: QuestionType[] = ['DIAGRAMACAO', 'TABELA_VERDADE', 'FORMALIZACAO', 'FORMALIZACAO_ARGUMENTO', 'MULTIPLA_ESCOLHA'];
  const performanceByType: QuestionTypePerformance[] = questionTypes.map((type) => {
    const typeSubs = submissions.filter((s) => s.question?.type === type);
    const totalSubmissions = typeSubs.length;
    const correctSubmissions = typeSubs.filter((s) => s.isCorrect).length;
    const successRate =
      totalSubmissions > 0
        ? Number(((correctSubmissions / totalSubmissions) * 100).toFixed(1))
        : 0;

    return {
      type,
      totalSubmissions,
      correctSubmissions,
      successRate,
    };
  });

  // 4. Buscar métricas de todas as fases configuradas
  const phases = await prisma.phase.findMany({
    select: { id: true },
    orderBy: { order: 'asc' },
  });

  const phasesAnalytics: PhaseAnalytics[] = [];
  for (const p of phases) {
    try {
      const pAnalytics = await getPhaseAnalytics(p.id);
      phasesAnalytics.push(pAnalytics);
    } catch {
      // Ignora erro se fase for removida durante execução
    }
  }

  return {
    totalActiveStudents,
    totalStudents,
    globalCompletionRate,
    performanceByType,
    phases: phasesAnalytics,
  };
}

/**
 * Filtra fases ativas (sem sufixo `:oculta`) e suas respectivas questões ativas (`oculta !== true`).
 */
function filterActivePhasesWithQuestions<
  TPhase extends { icon: string | null; questions: { content?: unknown }[] }
>(rawPhases: TPhase[]): TPhase[] {
  return rawPhases
    .filter((p) => {
      const [, flag] = (p.icon || '').split(':');
      return flag !== 'oculta';
    })
    .map((phase) => ({
      ...phase,
      questions: phase.questions.filter((q) => {
        const content =
          typeof q.content === 'object' && q.content !== null
            ? (q.content as Record<string, unknown>)
            : {};
        return content.oculta !== true;
      }),
    }));
}

/**
 * Agrega métricas de um estudante considerando apenas submissões pertencentes às questões ativas.
 */
function buildStudentMetricItem(
  student: { id: string; name: string | null; email: string | null; image: string | null },
  studentSubs: {
    questionId: string;
    isCorrect: boolean;
    answer: unknown;
    createdAt: Date | string;
  }[],
  phasesWithActiveQuestions: {
    id: string;
    title: string;
    questions: {
      id: string;
      type: string;
      topic: string;
      enunciado: string;
    }[];
  }[],
  allActiveQuestions: { id: string }[],
  activeQuestionIds: Set<string>
): StudentMetricItem {
  const activeStudentSubs = studentSubs.filter((s) => activeQuestionIds.has(s.questionId));
  const totalQuestoesAtivas = allActiveQuestions.length;

  const subsByQuestion = new Map<string, typeof activeStudentSubs>();
  for (const sub of activeStudentSubs) {
    const existing = subsByQuestion.get(sub.questionId) || [];
    existing.push(sub);
    subsByQuestion.set(sub.questionId, existing);
  }

  const completedQuestionIds = new Set<string>();
  let acertosDePrimeira = 0;

  for (const q of allActiveQuestions) {
    const qSubs = subsByQuestion.get(q.id) || [];
    const hasCorrect = qSubs.some((s) => s.isCorrect);
    if (hasCorrect) {
      completedQuestionIds.add(q.id);
      // Foi de primeira se a primeira tentativa já foi correta (0 erros antes)
      if (qSubs[0]?.isCorrect) {
        acertosDePrimeira++;
      }
    }
  }

  const questoesConcluidas = completedQuestionIds.size;
  const porcentagemConcluida =
    totalQuestoesAtivas > 0
      ? Number(((questoesConcluidas / totalQuestoesAtivas) * 100).toFixed(1))
      : 0;
  const porcentagemRestante =
    totalQuestoesAtivas > 0
      ? Number((100 - porcentagemConcluida).toFixed(1))
      : 100;

  const totalErros = activeStudentSubs.filter((s) => !s.isCorrect).length;

  let ultimaAtividade: string | null = null;
  if (activeStudentSubs.length > 0) {
    const lastSub = activeStudentSubs[activeStudentSubs.length - 1];
    ultimaAtividade =
      lastSub.createdAt instanceof Date
        ? lastSub.createdAt.toISOString()
        : String(lastSub.createdAt);
  }

  // Detalhamento do Raio-X por fase
  const fases: StudentPhaseDetail[] = phasesWithActiveQuestions.map((phase) => {
    let phaseCompletedCount = 0;
    const questoes: StudentQuestionDetail[] = phase.questions.map((q) => {
      const qSubs = subsByQuestion.get(q.id) || [];
      const tentativasTotal = qSubs.length;
      const errosCount = qSubs.filter((s) => !s.isCorrect).length;
      const isResolved = qSubs.some((s) => s.isCorrect);
      const ultimaResposta = qSubs.length > 0 ? qSubs[qSubs.length - 1].answer : null;

      let status: QuestionStudentStatus = 'nao_iniciada';
      if (isResolved && errosCount === 0) {
        status = 'de_primeira';
        phaseCompletedCount++;
      } else if (isResolved && errosCount > 0) {
        status = 'com_dificuldade';
        phaseCompletedCount++;
      } else if (!isResolved && errosCount > 0) {
        status = 'pendente_com_erros';
      }

      return {
        questionId: q.id,
        enunciado: q.enunciado,
        topico: q.topic,
        tipo: q.type.toLowerCase(),
        status,
        errosCount,
        tentativasTotal,
        ultimaResposta,
      };
    });

    return {
      phaseId: phase.id,
      titulo: phase.title,
      totalQuestoes: phase.questions.length,
      questoesConcluidas: phaseCompletedCount,
      questoes,
    };
  });

  return {
    id: student.id,
    name: student.name || 'Estudante sem nome',
    email: student.email || '',
    image: student.image,
    questoesConcluidas,
    totalQuestoesAtivas,
    porcentagemConcluida,
    porcentagemRestante,
    totalErros,
    acertosDePrimeira,
    ultimaAtividade,
    fases,
  };
}

/**
 * Agregação de métricas centrada no estudante (SPEC-007 v2.8.0)
 */
export async function getStudentAnalyticsOverview(): Promise<StudentAnalyticsOverviewData> {
  const rawStudents = await prisma.user.findMany({
    where: { role: 'STUDENT' },
    select: {
      id: true,
      name: true,
      email: true,
      image: true,
    },
    orderBy: { name: 'asc' },
  });
  const students = rawStudents.filter((s) => !isPreviewUserEmail(s.email));

  const studentIds = students.map((s) => s.id);

  const rawPhases = await prisma.phase.findMany({
    orderBy: { order: 'asc' },
    include: {
      questions: {
        orderBy: { order: 'asc' },
      },
    },
  });

  const phasesWithActiveQuestions = filterActivePhasesWithQuestions(rawPhases);
  const allActiveQuestions = phasesWithActiveQuestions.flatMap((p) => p.questions);
  const activeQuestionIds = new Set(allActiveQuestions.map((q) => q.id));

  // Busca todas as submissões dos alunos cadastrados ordenadas por data crescente
  const submissions = studentIds.length > 0
    ? await prisma.submission.findMany({
        where: { userId: { in: studentIds } },
        orderBy: { createdAt: 'asc' },
      })
    : [];

  const studentMetricItems: StudentMetricItem[] = students.map((student) => {
    const studentSubs = submissions.filter((s) => s.userId === student.id);
    return buildStudentMetricItem(
      student,
      studentSubs,
      phasesWithActiveQuestions,
      allActiveQuestions,
      activeQuestionIds
    );
  });

  const totalStudents = students.length;
  let sumRates = 0;
  let concluidosTotal = 0;
  let naoIniciadosTotal = 0;

  for (const s of studentMetricItems) {
    sumRates += s.porcentagemConcluida;
    if (s.porcentagemConcluida === 100) {
      concluidosTotal++;
    }
    if (s.questoesConcluidas === 0 && s.totalErros === 0) {
      naoIniciadosTotal++;
    }
  }

  const mediaConclusaoTurma =
    totalStudents > 0 ? Number((sumRates / totalStudents).toFixed(1)) : 0;

  const contentAnalytics = buildContentAnalyticsOverview(
    students,
    phasesWithActiveQuestions,
    submissions
  );

  return {
    totalStudents,
    mediaConclusaoTurma,
    concluidosTotal,
    naoIniciadosTotal,
    students: studentMetricItems,
    contentAnalytics,
  };
}

function classifyDifficultyLevel(
  score: number,
  stuckRate: number,
  stuckCount: number
): DifficultyLevel {
  if (score >= 75 || (stuckRate >= 50 && stuckCount >= 2)) {
    return 'critica';
  }
  if (score >= 50) {
    return 'dificil';
  }
  if (score >= 25) {
    return 'moderada';
  }
  return 'facil';
}

const STATUS_PRIORITY: Record<QuestionStudentStatus, number> = {
  pendente_com_erros: 0,
  com_dificuldade: 1,
  de_primeira: 2,
  nao_iniciada: 3,
};

function buildContentAnalyticsOverview(
  students: { id: string; name: string | null; email: string | null }[],
  phasesWithActiveQuestions: {
    id: string;
    title: string;
    order?: number;
    questions: {
      id: string;
      type: string;
      topic: string;
      enunciado: string;
      order?: number;
    }[];
  }[],
  submissions: {
    userId: string;
    questionId: string;
    isCorrect: boolean;
    answer: unknown;
    createdAt: Date | string;
  }[]
): ContentAnalyticsOverviewData {
  const totalStudents = students.length;

  // Indexar submissões por questionId
  const subsByQuestion = new Map<string, typeof submissions>();
  for (const sub of submissions) {
    const existing = subsByQuestion.get(sub.questionId) || [];
    existing.push(sub);
    subsByQuestion.set(sub.questionId, existing);
  }

  const allQuestionsAnalytics: QuestionAnalyticsItem[] = [];
  const phaseSummaries: PhaseAnalyticsSummaryItem[] = [];

  phasesWithActiveQuestions.forEach((phase, phaseIdx) => {
    const phaseOrder = typeof phase.order === 'number' ? phase.order : phaseIdx;
    const phaseQuestions: QuestionAnalyticsItem[] = [];
    const stuckStudentIdsInPhase = new Set<string>();

    phase.questions.forEach((q, qIdx) => {
      const questionOrder = typeof q.order === 'number' ? q.order : qIdx;
      const qSubs = subsByQuestion.get(q.id) || [];

      let attemptedCount = 0;
      let resolvedCount = 0;
      let firstTryCount = 0;
      let completedWithErrorsCount = 0;
      let stuckCount = 0;
      let notStartedCount = 0;
      let sumAttemptsToSuccess = 0;
      let rapidGuessCount = 0;

      const studentBreakdown: QuestionStudentBreakdownItem[] = students.map((student) => {
        const studentQSubs = qSubs.filter((s) => s.userId === student.id);
        const tentativasTotal = studentQSubs.length;
        const errosCount = studentQSubs.filter((s) => !s.isCorrect).length;
        const firstCorrectIdx = studentQSubs.findIndex((s) => s.isCorrect);
        const isResolved = firstCorrectIdx !== -1;
        const ultimaResposta =
          studentQSubs.length > 0 ? studentQSubs[studentQSubs.length - 1].answer : null;

        let status: QuestionStudentStatus = 'nao_iniciada';
        if (isResolved && errosCount === 0) {
          status = 'de_primeira';
          attemptedCount++;
          resolvedCount++;
          firstTryCount++;
          sumAttemptsToSuccess += firstCorrectIdx + 1;
        } else if (isResolved && errosCount > 0) {
          status = 'com_dificuldade';
          attemptedCount++;
          resolvedCount++;
          completedWithErrorsCount++;
          sumAttemptsToSuccess += firstCorrectIdx + 1;
        } else if (!isResolved && errosCount > 0) {
          status = 'pendente_com_erros';
          attemptedCount++;
          stuckCount++;
          stuckStudentIdsInPhase.add(student.id);
        } else {
          notStartedCount++;
        }

        // Detector de chute rápido (< 5s entre tentativa incorreta e a tentativa seguinte)
        let hasRapidGuess = false;
        for (let i = 1; i < studentQSubs.length; i++) {
          const prev = studentQSubs[i - 1];
          const curr = studentQSubs[i];
          if (!prev.isCorrect && prev.createdAt && curr.createdAt) {
            const prevTime = new Date(prev.createdAt).getTime();
            const currTime = new Date(curr.createdAt).getTime();
            const deltaMs = currTime - prevTime;
            if (!Number.isNaN(deltaMs) && deltaMs >= 0 && deltaMs < 5000) {
              hasRapidGuess = true;
              break;
            }
          }
        }
        if (hasRapidGuess) {
          rapidGuessCount++;
        }

        return {
          studentId: student.id,
          name: student.name || 'Estudante sem nome',
          email: student.email || '',
          status,
          errosCount,
          tentativasTotal,
          ultimaResposta,
          hasRapidGuess,
        };
      });

      studentBreakdown.sort(
        (a, b) =>
          STATUS_PRIORITY[a.status] - STATUS_PRIORITY[b.status] ||
          b.errosCount - a.errosCount ||
          a.name.localeCompare(b.name)
      );

      const totalAttempts = qSubs.length;
      const wrongSubs = qSubs.filter((s) => !s.isCorrect);
      const totalErrors = wrongSubs.length;

      const completionRate =
        totalStudents > 0 ? Number(((resolvedCount / totalStudents) * 100).toFixed(1)) : 0;
      const firstTryRate =
        attemptedCount > 0 ? Number(((firstTryCount / attemptedCount) * 100).toFixed(1)) : 0;
      const stuckRate =
        attemptedCount > 0 ? Number(((stuckCount / attemptedCount) * 100).toFixed(1)) : 0;
      const failureRate =
        totalAttempts > 0 ? Number(((totalErrors / totalAttempts) * 100).toFixed(1)) : 0;
      const avgAttemptsToSuccess =
        resolvedCount > 0 ? Number((sumAttemptsToSuccess / resolvedCount).toFixed(1)) : 0;

      const difficultyScore =
        attemptedCount > 0
          ? Math.round(0.4 * (100 - firstTryRate) + 0.4 * failureRate + 0.2 * stuckRate)
          : 0;
      const difficultyLevel =
        attemptedCount > 0 ? classifyDifficultyLevel(difficultyScore, stuckRate, stuckCount) : 'facil';

      // Top respostas incorretas (Top 5)
      const errorCountMap = new Map<string, { answer: unknown; count: number }>();
      for (const sub of wrongSubs) {
        const key = typeof sub.answer === 'string' ? sub.answer : JSON.stringify(sub.answer);
        const existing = errorCountMap.get(key);
        if (existing) {
          existing.count += 1;
        } else {
          errorCountMap.set(key, { answer: sub.answer, count: 1 });
        }
      }

      const topErrors: CommonErrorItem[] =
        totalErrors > 0
          ? Array.from(errorCountMap.values())
              .map((item) => ({
                answer: item.answer,
                count: item.count,
                percentage: Number(((item.count / totalErrors) * 100).toFixed(1)),
              }))
              .sort((a, b) => b.count - a.count)
              .slice(0, 5)
          : [];

      const qItem: QuestionAnalyticsItem = {
        questionId: q.id,
        phaseId: phase.id,
        phaseTitle: phase.title,
        phaseOrder,
        questionOrder,
        enunciado: q.enunciado,
        topico: q.topic,
        tipo: q.type.toLowerCase(),
        totalStudents,
        attemptedCount,
        resolvedCount,
        firstTryCount,
        completedWithErrorsCount,
        stuckCount,
        notStartedCount,
        completionRate,
        firstTryRate,
        failureRate,
        stuckRate,
        avgAttemptsToSuccess,
        totalAttempts,
        totalErrors,
        rapidGuessCount,
        difficultyScore,
        difficultyLevel,
        topErrors,
        studentBreakdown,
      };

      phaseQuestions.push(qItem);
      allQuestionsAnalytics.push(qItem);
    });

    const totalQuestions = phaseQuestions.length;
    const attemptedQuestions = phaseQuestions.filter((q) => q.attemptedCount > 0);
    const attemptedQuestionsCount = attemptedQuestions.length;
    const resolvedQuestions = phaseQuestions.filter((q) => q.resolvedCount > 0);

    const phaseTotalAttempts = phaseQuestions.reduce((acc, q) => acc + q.totalAttempts, 0);
    const phaseTotalErrors = phaseQuestions.reduce((acc, q) => acc + q.totalErrors, 0);

    const phaseCompletionRate =
      totalQuestions > 0
        ? Number(
            (phaseQuestions.reduce((acc, q) => acc + q.completionRate, 0) / totalQuestions).toFixed(1)
          )
        : 0;

    const phaseFirstTryRate =
      attemptedQuestionsCount > 0
        ? Number(
            (
              attemptedQuestions.reduce((acc, q) => acc + q.firstTryRate, 0) / attemptedQuestionsCount
            ).toFixed(1)
          )
        : 0;

    const phaseFailureRate =
      phaseTotalAttempts > 0
        ? Number(((phaseTotalErrors / phaseTotalAttempts) * 100).toFixed(1))
        : 0;

    const phaseAvgAttempts =
      resolvedQuestions.length > 0
        ? Number(
            (
              resolvedQuestions.reduce((acc, q) => acc + q.avgAttemptsToSuccess, 0) /
              resolvedQuestions.length
            ).toFixed(1)
          )
        : 0;

    const phaseDifficultyScore =
      attemptedQuestionsCount > 0
        ? Math.round(
            attemptedQuestions.reduce((acc, q) => acc + q.difficultyScore, 0) /
              attemptedQuestionsCount
          )
        : 0;

    const totalSlots = totalQuestions * totalStudents;
    const sumFirstTry = phaseQuestions.reduce((acc, q) => acc + q.firstTryCount, 0);
    const sumWithErrors = phaseQuestions.reduce((acc, q) => acc + q.completedWithErrorsCount, 0);
    const sumStuck = phaseQuestions.reduce((acc, q) => acc + q.stuckCount, 0);

    const firstTryPct =
      totalSlots > 0 ? Number(((sumFirstTry / totalSlots) * 100).toFixed(1)) : 0;
    const completedWithErrorsPct =
      totalSlots > 0 ? Number(((sumWithErrors / totalSlots) * 100).toFixed(1)) : 0;
    const stuckPct =
      totalSlots > 0 ? Number(((sumStuck / totalSlots) * 100).toFixed(1)) : 0;
    const notStartedPct =
      totalSlots > 0
        ? Number(Math.max(0, 100 - firstTryPct - completedWithErrorsPct - stuckPct).toFixed(1))
        : 100;

    const phaseDifficultyLevel =
      attemptedQuestionsCount > 0
        ? classifyDifficultyLevel(phaseDifficultyScore, stuckPct, stuckStudentIdsInPhase.size)
        : 'facil';

    phaseSummaries.push({
      phaseId: phase.id,
      titulo: phase.title,
      ordem: phaseOrder,
      totalQuestions,
      attemptedQuestionsCount,
      completionRate: phaseCompletionRate,
      firstTryRate: phaseFirstTryRate,
      failureRate: phaseFailureRate,
      totalErrors: phaseTotalErrors,
      totalAttempts: phaseTotalAttempts,
      stuckStudentsCount: stuckStudentIdsInPhase.size,
      avgAttemptsToSuccess: phaseAvgAttempts,
      difficultyScore: phaseDifficultyScore,
      difficultyLevel: phaseDifficultyLevel,
      distribution: {
        firstTryPct,
        completedWithErrorsPct,
        stuckPct,
        notStartedPct,
      },
    });
  });

  const attemptedPhases = phaseSummaries.filter((p) => p.totalAttempts > 0);
  const hardestPhase =
    attemptedPhases.length > 0
      ? [...attemptedPhases].sort(
          (a, b) =>
            b.difficultyScore - a.difficultyScore ||
            b.failureRate - a.failureRate ||
            b.totalErrors - a.totalErrors
        )[0]
      : null;

  const easiestPhase =
    attemptedPhases.length > 0
      ? [...attemptedPhases].sort(
          (a, b) =>
            a.difficultyScore - b.difficultyScore ||
            b.firstTryRate - a.firstTryRate ||
            b.completionRate - a.completionRate
        )[0]
      : null;

  const attemptedQuestionsAll = allQuestionsAnalytics.filter((q) => q.attemptedCount > 0);
  const criticalQuestion =
    attemptedQuestionsAll.length > 0
      ? [...attemptedQuestionsAll].sort(
          (a, b) =>
            b.difficultyScore - a.difficultyScore ||
            b.stuckCount - a.stuckCount ||
            b.totalErrors - a.totalErrors
        )[0]
      : null;

  const totalResolvedGlobal = allQuestionsAnalytics.reduce((acc, q) => acc + q.resolvedCount, 0);
  const totalFirstTryGlobal = allQuestionsAnalytics.reduce((acc, q) => acc + q.firstTryCount, 0);
  const globalFirstTryRate =
    totalResolvedGlobal > 0
      ? Number(((totalFirstTryGlobal / totalResolvedGlobal) * 100).toFixed(1))
      : 0;

  return {
    globalFirstTryRate,
    totalQuestionsActive: allQuestionsAnalytics.length,
    hardestPhase,
    easiestPhase,
    criticalQuestion,
    phases: phaseSummaries,
    questions: allQuestionsAnalytics,
  };
}

/**
 * Busca os detalhes de Raio-X de um estudante específico sob demanda (SPEC-009 / SPEC-010)
 */
export async function getStudentDetailAnalytics(studentId: string): Promise<StudentDetailData> {
  const student = await prisma.user.findUnique({
    where: { id: studentId },
    select: {
      id: true,
      name: true,
      email: true,
      image: true,
      role: true,
    },
  });

  if (!student) {
    throw new Error(`Estudante não encontrado para o id: ${studentId}`);
  }

  const rawPhases = await prisma.phase.findMany({
    orderBy: { order: 'asc' },
    include: {
      questions: {
        orderBy: { order: 'asc' },
      },
    },
  });

  const phasesWithActiveQuestions = filterActivePhasesWithQuestions(rawPhases);
  const allActiveQuestions = phasesWithActiveQuestions.flatMap((p) => p.questions);
  const activeQuestionIds = new Set(allActiveQuestions.map((q) => q.id));

  const studentSubs = await prisma.submission.findMany({
    where: { userId: studentId },
    orderBy: { createdAt: 'asc' },
  });

  const studentMetric = buildStudentMetricItem(
    student,
    studentSubs,
    phasesWithActiveQuestions,
    allActiveQuestions,
    activeQuestionIds
  );

  return {
    student: studentMetric,
    fases: studentMetric.fases || [],
  };
}

/**
 * Constrói o filtro base de estudantes reais (excluindo contas de preview).
 */
function buildBaseStudentWhere() {
  return {
    role: 'STUDENT' as const,
    OR: [
      { email: null },
      { NOT: { email: { endsWith: PREVIEW_EMAIL_DOMAIN, mode: 'insensitive' as const } } },
    ],
  };
}

export interface QuestionAggregateRow {
  questionId: string;
  attemptedCount: number | bigint;
  resolvedCount: number | bigint;
  firstTryCount: number | bigint;
  completedWithErrorsCount: number | bigint;
  stuckCount: number | bigint;
  totalAttempts: number | bigint;
  totalErrors: number | bigint;
  sumAttemptsToSuccess: number | bigint;
  rapidGuessCount: number | bigint;
  stuckStudentsCount?: number | bigint;
  stuck_students_count?: number | bigint;
}

function normalizeContentOverviewOptions(options?: ContentAnalyticsQueryOptions): {
  phasePage: number;
  phasePageSize: 6 | 12 | 24;
  questionPage: number;
  questionPageSize: 10 | 25 | 50;
  phaseId: string | null;
  lens: ContentQuestionLens;
  type: string;
  search: string;
} {
  const rawPhasePage = options?.phasePage;
  const phasePage =
    typeof rawPhasePage === 'number' && Number.isFinite(rawPhasePage) && rawPhasePage >= 1
      ? Math.floor(rawPhasePage)
      : 1;
  const phasePageSize: 6 | 12 | 24 =
    options?.phasePageSize === 12 || options?.phasePageSize === 24 ? options.phasePageSize : 6;

  const rawQuestionPage = options?.questionPage;
  const questionPage =
    typeof rawQuestionPage === 'number' &&
    Number.isFinite(rawQuestionPage) &&
    rawQuestionPage >= 1
      ? Math.floor(rawQuestionPage)
      : 1;
  const questionPageSize: 10 | 25 | 50 =
    options?.questionPageSize === 25 || options?.questionPageSize === 50
      ? options.questionPageSize
      : 10;

  const phaseId = options?.phaseId ? String(options.phaseId).trim() || null : null;
  const lens: ContentQuestionLens =
    options?.lens === 'mais_faceis' ||
    options?.lens === 'gargalos' ||
    options?.lens === 'ordem_curso'
      ? options.lens
      : 'mais_dificeis';
  const type = options?.type ? String(options.type).trim() : 'todos';
  const search = (options?.search ?? '').trim();

  return {
    phasePage,
    phasePageSize,
    questionPage,
    questionPageSize,
    phaseId,
    lens,
    type,
    search,
  };
}

function paginateItems<T>(
  items: T[],
  page: number,
  pageSize: number
): { items: T[]; pagination: PaginationMeta } {
  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(page, totalPages);
  const start = (safePage - 1) * pageSize;
  return {
    items: items.slice(start, start + pageSize),
    pagination: {
      page: safePage,
      pageSize,
      totalItems,
      totalPages,
    },
  };
}

/**
 * Constrói o resumo analítico de conteúdo (fases e questões) a partir de agregados SQL,
 * omitindo `topErrors` e `studentBreakdown` para manter o payload leve.
 */
export function buildContentAnalyticsFromAggregates(
  totalStudents: number,
  phasesWithActiveQuestions: {
    id: string;
    title: string;
    order?: number;
    questions: {
      id: string;
      type: string;
      topic: string;
      enunciado: string;
      order?: number;
    }[];
  }[],
  aggregateRows: QuestionAggregateRow[],
  options?: ContentAnalyticsQueryOptions
): ContentAnalyticsOverviewData {
  const {
    phasePage,
    phasePageSize,
    questionPage,
    questionPageSize,
    phaseId,
    lens,
    type,
    search,
  } = normalizeContentOverviewOptions(options);

  const aggByQuestion = new Map<string, QuestionAggregateRow>();
  for (const row of aggregateRows) {
    aggByQuestion.set(row.questionId, row);
  }

  const allQuestionsAnalytics: QuestionAnalyticsItem[] = [];
  const phaseSummaries: PhaseAnalyticsSummaryItem[] = [];

  phasesWithActiveQuestions.forEach((phase, phaseIdx) => {
    const phaseOrder = typeof phase.order === 'number' ? phase.order : phaseIdx;
    const phaseQuestions: QuestionAnalyticsItem[] = [];
    let phaseStuckStudentsFromSql: number | null = null;

    phase.questions.forEach((q, qIdx) => {
      const questionOrder = typeof q.order === 'number' ? q.order : qIdx;
      const agg = aggByQuestion.get(q.id);

      if (agg && phaseStuckStudentsFromSql === null) {
        const rawStuck = agg.stuckStudentsCount ?? agg.stuck_students_count;
        if (rawStuck !== undefined && rawStuck !== null) {
          phaseStuckStudentsFromSql = Number(rawStuck);
        }
      }

      const attemptedCount = Number(agg?.attemptedCount ?? 0);
      const resolvedCount = Number(agg?.resolvedCount ?? 0);
      const firstTryCount = Number(agg?.firstTryCount ?? 0);
      const completedWithErrorsCount = Number(agg?.completedWithErrorsCount ?? 0);
      const stuckCount = Number(agg?.stuckCount ?? 0);
      const notStartedCount = Math.max(0, totalStudents - attemptedCount);
      const totalAttempts = Number(agg?.totalAttempts ?? 0);
      const totalErrors = Number(agg?.totalErrors ?? 0);
      const sumAttemptsToSuccess = Number(agg?.sumAttemptsToSuccess ?? 0);
      const rapidGuessCount = Number(agg?.rapidGuessCount ?? 0);

      const completionRate =
        totalStudents > 0 ? Number(((resolvedCount / totalStudents) * 100).toFixed(1)) : 0;
      const firstTryRate =
        attemptedCount > 0 ? Number(((firstTryCount / attemptedCount) * 100).toFixed(1)) : 0;
      const stuckRate =
        attemptedCount > 0 ? Number(((stuckCount / attemptedCount) * 100).toFixed(1)) : 0;
      const failureRate =
        totalAttempts > 0 ? Number(((totalErrors / totalAttempts) * 100).toFixed(1)) : 0;
      const avgAttemptsToSuccess =
        resolvedCount > 0 ? Number((sumAttemptsToSuccess / resolvedCount).toFixed(1)) : 0;

      const difficultyScore =
        attemptedCount > 0
          ? Math.round(0.4 * (100 - firstTryRate) + 0.4 * failureRate + 0.2 * stuckRate)
          : 0;
      const difficultyLevel =
        attemptedCount > 0
          ? classifyDifficultyLevel(difficultyScore, stuckRate, stuckCount)
          : 'facil';

      const qItem: QuestionAnalyticsItem = {
        questionId: q.id,
        phaseId: phase.id,
        phaseTitle: phase.title,
        phaseOrder,
        questionOrder,
        enunciado: q.enunciado,
        topico: q.topic,
        tipo: q.type.toLowerCase(),
        totalStudents,
        attemptedCount,
        resolvedCount,
        firstTryCount,
        completedWithErrorsCount,
        stuckCount,
        notStartedCount,
        completionRate,
        firstTryRate,
        failureRate,
        stuckRate,
        avgAttemptsToSuccess,
        totalAttempts,
        totalErrors,
        rapidGuessCount,
        difficultyScore,
        difficultyLevel,
      };

      phaseQuestions.push(qItem);
      allQuestionsAnalytics.push(qItem);
    });

    const totalQuestions = phaseQuestions.length;
    const attemptedQuestions = phaseQuestions.filter((q) => q.attemptedCount > 0);
    const attemptedQuestionsCount = attemptedQuestions.length;
    const resolvedQuestions = phaseQuestions.filter((q) => q.resolvedCount > 0);

    const phaseTotalAttempts = phaseQuestions.reduce((acc, q) => acc + q.totalAttempts, 0);
    const phaseTotalErrors = phaseQuestions.reduce((acc, q) => acc + q.totalErrors, 0);

    const phaseCompletionRate =
      totalQuestions > 0
        ? Number(
            (phaseQuestions.reduce((acc, q) => acc + q.completionRate, 0) / totalQuestions).toFixed(
              1
            )
          )
        : 0;

    const phaseFirstTryRate =
      attemptedQuestionsCount > 0
        ? Number(
            (
              attemptedQuestions.reduce((acc, q) => acc + q.firstTryRate, 0) /
              attemptedQuestionsCount
            ).toFixed(1)
          )
        : 0;

    const phaseFailureRate =
      phaseTotalAttempts > 0
        ? Number(((phaseTotalErrors / phaseTotalAttempts) * 100).toFixed(1))
        : 0;

    const phaseAvgAttempts =
      resolvedQuestions.length > 0
        ? Number(
            (
              resolvedQuestions.reduce((acc, q) => acc + q.avgAttemptsToSuccess, 0) /
              resolvedQuestions.length
            ).toFixed(1)
          )
        : 0;

    const phaseDifficultyScore =
      attemptedQuestionsCount > 0
        ? Math.round(
            attemptedQuestions.reduce((acc, q) => acc + q.difficultyScore, 0) /
              attemptedQuestionsCount
          )
        : 0;

    const totalSlots = totalQuestions * totalStudents;
    const sumFirstTry = phaseQuestions.reduce((acc, q) => acc + q.firstTryCount, 0);
    const sumWithErrors = phaseQuestions.reduce((acc, q) => acc + q.completedWithErrorsCount, 0);
    const sumStuck = phaseQuestions.reduce((acc, q) => acc + q.stuckCount, 0);

    const firstTryPct =
      totalSlots > 0 ? Number(((sumFirstTry / totalSlots) * 100).toFixed(1)) : 0;
    const completedWithErrorsPct =
      totalSlots > 0 ? Number(((sumWithErrors / totalSlots) * 100).toFixed(1)) : 0;
    const stuckPct =
      totalSlots > 0 ? Number(((sumStuck / totalSlots) * 100).toFixed(1)) : 0;
    const notStartedPct =
      totalSlots > 0
        ? Number(Math.max(0, 100 - firstTryPct - completedWithErrorsPct - stuckPct).toFixed(1))
        : 100;

    const stuckStudentsCount =
      phaseStuckStudentsFromSql !== null
        ? phaseStuckStudentsFromSql
        : Math.min(totalStudents, Math.max(0, ...phaseQuestions.map((q) => q.stuckCount)));

    const phaseDifficultyLevel =
      attemptedQuestionsCount > 0
        ? classifyDifficultyLevel(phaseDifficultyScore, stuckPct, stuckStudentsCount)
        : 'facil';

    phaseSummaries.push({
      phaseId: phase.id,
      titulo: phase.title,
      ordem: phaseOrder,
      totalQuestions,
      attemptedQuestionsCount,
      completionRate: phaseCompletionRate,
      firstTryRate: phaseFirstTryRate,
      failureRate: phaseFailureRate,
      totalErrors: phaseTotalErrors,
      totalAttempts: phaseTotalAttempts,
      stuckStudentsCount,
      avgAttemptsToSuccess: phaseAvgAttempts,
      difficultyScore: phaseDifficultyScore,
      difficultyLevel: phaseDifficultyLevel,
      distribution: {
        firstTryPct,
        completedWithErrorsPct,
        stuckPct,
        notStartedPct,
      },
    });
  });

  const attemptedPhases = phaseSummaries.filter((p) => p.totalAttempts > 0);
  const hardestPhase =
    attemptedPhases.length > 0
      ? [...attemptedPhases].sort(
          (a, b) =>
            b.difficultyScore - a.difficultyScore ||
            b.failureRate - a.failureRate ||
            b.totalErrors - a.totalErrors
        )[0]
      : null;

  const easiestPhase =
    attemptedPhases.length > 0
      ? [...attemptedPhases].sort(
          (a, b) =>
            a.difficultyScore - b.difficultyScore ||
            b.firstTryRate - a.firstTryRate ||
            b.completionRate - a.completionRate
        )[0]
      : null;

  const attemptedQuestionsAll = allQuestionsAnalytics.filter((q) => q.attemptedCount > 0);
  const criticalQuestion =
    attemptedQuestionsAll.length > 0
      ? [...attemptedQuestionsAll].sort(
          (a, b) =>
            b.difficultyScore - a.difficultyScore ||
            b.stuckCount - a.stuckCount ||
            b.totalErrors - a.totalErrors
        )[0]
      : null;

  const totalResolvedGlobal = allQuestionsAnalytics.reduce(
    (acc, q) => acc + q.resolvedCount,
    0
  );
  const totalFirstTryGlobal = allQuestionsAnalytics.reduce((acc, q) => acc + q.firstTryCount, 0);
  const globalFirstTryRate =
    totalResolvedGlobal > 0
      ? Number(((totalFirstTryGlobal / totalResolvedGlobal) * 100).toFixed(1))
      : 0;

  const searchLower = search.toLowerCase();
  const filteredQuestions = allQuestionsAnalytics.filter((q) => {
    if (phaseId && phaseId !== 'todas' && q.phaseId !== phaseId) {
      return false;
    }
    if (type && type !== 'todos' && q.tipo.toUpperCase() !== type.toUpperCase()) {
      return false;
    }
    if (lens === 'gargalos' && q.stuckCount === 0 && q.totalErrors === 0) {
      return false;
    }
    if (searchLower) {
      const match =
        q.enunciado.toLowerCase().includes(searchLower) ||
        q.topico.toLowerCase().includes(searchLower) ||
        q.phaseTitle.toLowerCase().includes(searchLower);
      if (!match) {
        return false;
      }
    }
    return true;
  });

  const sortedQuestions = [...filteredQuestions].sort((a, b) => {
    if (lens === 'mais_faceis') {
      return (
        a.difficultyScore - b.difficultyScore ||
        b.firstTryRate - a.firstTryRate ||
        b.completionRate - a.completionRate ||
        a.phaseOrder - b.phaseOrder ||
        a.questionOrder - b.questionOrder
      );
    }
    if (lens === 'gargalos') {
      return (
        b.stuckCount - a.stuckCount ||
        b.stuckRate - a.stuckRate ||
        b.difficultyScore - a.difficultyScore ||
        a.phaseOrder - b.phaseOrder ||
        a.questionOrder - b.questionOrder
      );
    }
    if (lens === 'ordem_curso') {
      return a.phaseOrder - b.phaseOrder || a.questionOrder - b.questionOrder;
    }
    return (
      b.difficultyScore - a.difficultyScore ||
      b.failureRate - a.failureRate ||
      b.totalErrors - a.totalErrors ||
      a.phaseOrder - b.phaseOrder ||
      a.questionOrder - b.questionOrder
    );
  });

  const pagedPhases = paginateItems(phaseSummaries, phasePage, phasePageSize);
  const pagedQuestions = paginateItems(sortedQuestions, questionPage, questionPageSize);

  return {
    globalFirstTryRate,
    totalQuestionsActive: allQuestionsAnalytics.length,
    hardestPhase,
    easiestPhase,
    criticalQuestion,
    phases: pagedPhases.items,
    questions: pagedQuestions.items,
    phasesPagination: pagedPhases.pagination,
    questionsPagination: pagedQuestions.pagination,
  };
}

/**
 * Busca métricas agregadas de conteúdo (fases e questões) via SQL com paginação (SPEC-009 / SPEC-010)
 */
export async function getContentAnalyticsOverview(
  options?: ContentAnalyticsQueryOptions
): Promise<ContentAnalyticsOverviewData> {
  const [rawPhases, totalStudents] = await Promise.all([
    prisma.phase.findMany({
      orderBy: { order: 'asc' },
      include: {
        questions: {
          orderBy: { order: 'asc' },
        },
      },
    }),
    prisma.user.count({ where: buildBaseStudentWhere() }),
  ]);

  const phasesWithActiveQuestions = filterActivePhasesWithQuestions(rawPhases);
  const activeQuestionIds = phasesWithActiveQuestions.flatMap((p) =>
    p.questions.map((q) => q.id)
  );

  let aggregateRows: QuestionAggregateRow[] = [];

  if (activeQuestionIds.length > 0 && totalStudents > 0) {
    const previewLikePattern = `%${PREVIEW_EMAIL_DOMAIN.toLowerCase()}`;
    aggregateRows = await prisma.$queryRaw<QuestionAggregateRow[]>(Prisma.sql`
      WITH ordered_subs AS (
        SELECT
          s."userId",
          s."questionId",
          s."isCorrect",
          s."createdAt",
          ROW_NUMBER() OVER (
            PARTITION BY s."userId", s."questionId"
            ORDER BY s."createdAt" ASC, s.id ASC
          )::int AS attempt_num,
          LAG(s."isCorrect") OVER (
            PARTITION BY s."userId", s."questionId"
            ORDER BY s."createdAt" ASC, s.id ASC
          ) AS prev_is_correct,
          LAG(s."createdAt") OVER (
            PARTITION BY s."userId", s."questionId"
            ORDER BY s."createdAt" ASC, s.id ASC
          ) AS prev_created_at
        FROM "Submission" s
        INNER JOIN "User" u ON u.id = s."userId"
        WHERE u.role = 'STUDENT'
          AND (u.email IS NULL OR LOWER(u.email) NOT LIKE ${previewLikePattern})
          AND s."questionId" IN (${Prisma.join(activeQuestionIds)})
      ),
      user_question AS (
        SELECT
          "userId",
          "questionId",
          COUNT(*)::int AS total_attempts,
          COUNT(*) FILTER (WHERE NOT "isCorrect")::int AS total_errors,
          MIN(attempt_num) FILTER (WHERE "isCorrect")::int AS first_correct_attempt,
          BOOL_OR("isCorrect") AS is_resolved,
          BOOL_OR(
            prev_is_correct = false
            AND prev_created_at IS NOT NULL
            AND EXTRACT(EPOCH FROM ("createdAt" - prev_created_at)) >= 0
            AND EXTRACT(EPOCH FROM ("createdAt" - prev_created_at)) < 5
          ) AS has_rapid_guess
        FROM ordered_subs
        GROUP BY "userId", "questionId"
      ),
      phase_stuck AS (
        SELECT
          q."phaseId" AS phase_id,
          COUNT(DISTINCT uq."userId") FILTER (WHERE NOT uq.is_resolved AND uq.total_errors > 0)::int AS stuck_students_count
        FROM user_question uq
        INNER JOIN "Question" q ON q.id = uq."questionId"
        GROUP BY q."phaseId"
      ),
      question_agg AS (
        SELECT
          uq."questionId",
          COUNT(*)::int AS "attemptedCount",
          COUNT(*) FILTER (WHERE uq.is_resolved)::int AS "resolvedCount",
          COUNT(*) FILTER (WHERE uq.is_resolved AND uq.total_errors = 0)::int AS "firstTryCount",
          COUNT(*) FILTER (WHERE uq.is_resolved AND uq.total_errors > 0)::int AS "completedWithErrorsCount",
          COUNT(*) FILTER (WHERE NOT uq.is_resolved AND uq.total_errors > 0)::int AS "stuckCount",
          COALESCE(SUM(uq.total_attempts), 0)::int AS "totalAttempts",
          COALESCE(SUM(uq.total_errors), 0)::int AS "totalErrors",
          COALESCE(SUM(uq.first_correct_attempt) FILTER (WHERE uq.is_resolved), 0)::int AS "sumAttemptsToSuccess",
          COUNT(*) FILTER (WHERE uq.has_rapid_guess)::int AS "rapidGuessCount"
        FROM user_question uq
        GROUP BY uq."questionId"
      )
      SELECT
        qa.*,
        COALESCE(ps.stuck_students_count, 0)::int AS "stuckStudentsCount"
      FROM question_agg qa
      INNER JOIN "Question" q ON q.id = qa."questionId"
      LEFT JOIN phase_stuck ps ON ps.phase_id = q."phaseId"
    `);
  }

  return buildContentAnalyticsFromAggregates(
    totalStudents,
    phasesWithActiveQuestions,
    aggregateRows,
    options
  );
}

/**
 * Busca detalhamento sob demanda de uma única questão (Top 5 erros e breakdown por aluno)
 */
export async function getQuestionDetailAnalytics(
  questionId: string
): Promise<QuestionDetailData> {
  const question = await prisma.question.findUnique({
    where: { id: questionId },
    include: {
      phase: {
        select: {
          id: true,
          title: true,
          order: true,
        },
      },
    },
  });

  if (!question) {
    throw new Error(`Questão não encontrada para o id: ${questionId}`);
  }

  const [rawStudents, qSubs] = await Promise.all([
    prisma.user.findMany({
      where: { role: 'STUDENT' },
      select: { id: true, name: true, email: true },
      orderBy: { name: 'asc' },
    }),
    prisma.submission.findMany({
      where: { questionId },
      orderBy: { createdAt: 'asc' },
    }),
  ]);

  const students = rawStudents.filter((s) => !isPreviewUserEmail(s.email));
  const totalStudents = students.length;

  let attemptedCount = 0;
  let resolvedCount = 0;
  let firstTryCount = 0;
  let completedWithErrorsCount = 0;
  let stuckCount = 0;
  let notStartedCount = 0;
  let sumAttemptsToSuccess = 0;
  let rapidGuessCount = 0;

  const subsByUser = new Map<string, typeof qSubs>();
  for (const sub of qSubs) {
    const list = subsByUser.get(sub.userId) || [];
    list.push(sub);
    subsByUser.set(sub.userId, list);
  }

  const studentBreakdown: QuestionStudentBreakdownItem[] = students.map((student) => {
    const studentQSubs = subsByUser.get(student.id) || [];
    const tentativasTotal = studentQSubs.length;
    const errosCount = studentQSubs.filter((s) => !s.isCorrect).length;
    const firstCorrectIdx = studentQSubs.findIndex((s) => s.isCorrect);
    const isResolved = firstCorrectIdx !== -1;
    const ultimaResposta =
      studentQSubs.length > 0 ? studentQSubs[studentQSubs.length - 1].answer : null;

    let status: QuestionStudentStatus = 'nao_iniciada';
    if (isResolved && errosCount === 0) {
      status = 'de_primeira';
      attemptedCount++;
      resolvedCount++;
      firstTryCount++;
      sumAttemptsToSuccess += firstCorrectIdx + 1;
    } else if (isResolved && errosCount > 0) {
      status = 'com_dificuldade';
      attemptedCount++;
      resolvedCount++;
      completedWithErrorsCount++;
      sumAttemptsToSuccess += firstCorrectIdx + 1;
    } else if (!isResolved && errosCount > 0) {
      status = 'pendente_com_erros';
      attemptedCount++;
      stuckCount++;
    } else {
      notStartedCount++;
    }

    let hasRapidGuess = false;
    for (let i = 1; i < studentQSubs.length; i++) {
      const prev = studentQSubs[i - 1];
      const curr = studentQSubs[i];
      if (!prev.isCorrect && prev.createdAt && curr.createdAt) {
        const prevTime = new Date(prev.createdAt).getTime();
        const currTime = new Date(curr.createdAt).getTime();
        const deltaMs = currTime - prevTime;
        if (!Number.isNaN(deltaMs) && deltaMs >= 0 && deltaMs < 5000) {
          hasRapidGuess = true;
          break;
        }
      }
    }
    if (hasRapidGuess) {
      rapidGuessCount++;
    }

    return {
      studentId: student.id,
      name: student.name || 'Estudante sem nome',
      email: student.email || '',
      status,
      errosCount,
      tentativasTotal,
      ultimaResposta,
      hasRapidGuess,
    };
  });

  studentBreakdown.sort(
    (a, b) =>
      STATUS_PRIORITY[a.status] - STATUS_PRIORITY[b.status] ||
      b.errosCount - a.errosCount ||
      a.name.localeCompare(b.name)
  );

  const studentIdsSet = new Set(students.map((s) => s.id));
  const studentSubs = qSubs.filter((s) => studentIdsSet.has(s.userId));
  const totalAttempts = studentSubs.length;
  const wrongSubs = studentSubs.filter((s) => !s.isCorrect);
  const totalErrors = wrongSubs.length;

  const completionRate =
    totalStudents > 0 ? Number(((resolvedCount / totalStudents) * 100).toFixed(1)) : 0;
  const firstTryRate =
    attemptedCount > 0 ? Number(((firstTryCount / attemptedCount) * 100).toFixed(1)) : 0;
  const stuckRate =
    attemptedCount > 0 ? Number(((stuckCount / attemptedCount) * 100).toFixed(1)) : 0;
  const failureRate =
    totalAttempts > 0 ? Number(((totalErrors / totalAttempts) * 100).toFixed(1)) : 0;
  const avgAttemptsToSuccess =
    resolvedCount > 0 ? Number((sumAttemptsToSuccess / resolvedCount).toFixed(1)) : 0;

  const difficultyScore =
    attemptedCount > 0
      ? Math.round(0.4 * (100 - firstTryRate) + 0.4 * failureRate + 0.2 * stuckRate)
      : 0;
  const difficultyLevel =
    attemptedCount > 0
      ? classifyDifficultyLevel(difficultyScore, stuckRate, stuckCount)
      : 'facil';

  const errorCountMap = new Map<string, { answer: unknown; count: number }>();
  for (const sub of wrongSubs) {
    const key = typeof sub.answer === 'string' ? sub.answer : JSON.stringify(sub.answer);
    const existing = errorCountMap.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      errorCountMap.set(key, { answer: sub.answer, count: 1 });
    }
  }

  const topErrors: CommonErrorItem[] =
    totalErrors > 0
      ? Array.from(errorCountMap.values())
          .map((item) => ({
            answer: item.answer,
            count: item.count,
            percentage: Number(((item.count / totalErrors) * 100).toFixed(1)),
          }))
          .sort((a, b) => b.count - a.count)
          .slice(0, 5)
      : [];

  const qItem: QuestionAnalyticsItem = {
    questionId: question.id,
    phaseId: question.phaseId,
    phaseTitle: question.phase?.title || '',
    phaseOrder: question.phase?.order ?? 0,
    questionOrder: question.order ?? 0,
    enunciado: question.enunciado,
    topico: question.topic,
    tipo: question.type.toLowerCase(),
    totalStudents,
    attemptedCount,
    resolvedCount,
    firstTryCount,
    completedWithErrorsCount,
    stuckCount,
    notStartedCount,
    completionRate,
    firstTryRate,
    failureRate,
    stuckRate,
    avgAttemptsToSuccess,
    totalAttempts,
    totalErrors,
    rapidGuessCount,
    difficultyScore,
    difficultyLevel,
    topErrors,
    studentBreakdown,
  };

  return {
    question: qItem,
    topErrors,
    studentBreakdown,
  };
}

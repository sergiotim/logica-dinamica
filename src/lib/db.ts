import { prisma } from '@/lib/prisma';
import { buildRealStudentUserWhere } from '@/lib/teacherAuth';
import type {
  Phase,
  Question,
  QuestionType,
  LucideIconName,
  PhaseMetadataPayload,
  PhaseDeletionImpact,
  ReorderPhasesResult,
  ImportPhasesResponse,
  CreateQuestionResult,
  QuestionDeletionImpact,
  ReorderQuestionsResult,
} from '@/types';
import { Prisma, QuestionType as PrismaQuestionType } from '@prisma/client';

/**
 * Erros de domínio para rotas granulares de fase.
 */
export class PhaseNotFoundError extends Error {
  constructor(message = 'Fase não encontrada.') {
    super(message);
    this.name = 'PhaseNotFoundError';
  }
}

export class LastPhaseDeletionError extends Error {
  constructor(message = 'Deve existir pelo menos 1 fase. Não é possível excluir a última fase.') {
    super(message);
    this.name = 'LastPhaseDeletionError';
  }
}

export class DuplicatePhaseError extends Error {
  constructor(message = 'Já existe uma fase com este identificador.') {
    super(message);
    this.name = 'DuplicatePhaseError';
  }
}

export class QuestionNotFoundError extends Error {
  constructor(message = 'Questão não encontrada.') {
    super(message);
    this.name = 'QuestionNotFoundError';
  }
}

export class DuplicateQuestionError extends Error {
  constructor(message = 'Já existe uma questão com este identificador.') {
    super(message);
    this.name = 'DuplicateQuestionError';
  }
}

/**
 * Converte o tipo do TypeScript (minúsculo) para o Enum do Prisma (MAIÚSCULO).
 */
function toPrismaQuestionType(tipo: string): PrismaQuestionType {
  const upper = tipo.toUpperCase();
  if (upper === 'DIAGRAMACAO') return PrismaQuestionType.DIAGRAMACAO;
  if (upper === 'TABELA_VERDADE') return PrismaQuestionType.TABELA_VERDADE;
  if (upper === 'MULTIPLA_ESCOLHA') return PrismaQuestionType.MULTIPLA_ESCOLHA;
  if (upper === 'FORMALIZACAO_ARGUMENTO') return PrismaQuestionType.FORMALIZACAO_ARGUMENTO;
  if (upper.includes('FORMALIZACAO')) return PrismaQuestionType.FORMALIZACAO;
  return PrismaQuestionType.DIAGRAMACAO;
}

/**
 * Converte o Enum do Prisma (MAIÚSCULO) para o tipo do TypeScript (minúsculo).
 */
function fromPrismaQuestionType(type: PrismaQuestionType): QuestionType {
  return type.toLowerCase() as QuestionType;
}

/**
 * Resolve o tipo TypeScript da questão combinando o enum do Prisma e metadados no content.
 * Possui heurística de compatibilidade para identificar formalizacao_argumento persistidas no banco.
 */
function resolveQuestionType(prismaType: PrismaQuestionType, content: Record<string, unknown>): QuestionType {
  if (content.originalTipo && typeof content.originalTipo === 'string') {
    return content.originalTipo as QuestionType;
  }
  if (content.tipo && typeof content.tipo === 'string') {
    return content.tipo as QuestionType;
  }
  // Heurística de retrocompatibilidade para argumentos salvos no banco
  if (
    content.resposta_esperada &&
    typeof content.resposta_esperada === 'object' &&
    'premissas' in (content.resposta_esperada as object)
  ) {
    return 'formalizacao_argumento';
  }
  return fromPrismaQuestionType(prismaType);
}

/**
 * Codifica o ícone e a flag de visibilidade (:oculta) para persistência Zero-DDL.
 */
function encodePhaseIcon(icone: LucideIconName, oculta?: boolean): string {
  return oculta ? `${icone}:oculta` : icone;
}

/**
 * Serializa uma questão para o formato de registro do Prisma.
 */
function serializeQuestionForDb(question: Question, phaseId: string, order: number) {
  const { id, tipo, topico, enunciado, ...content } = question as Question & Record<string, unknown>;

  const prismaType = toPrismaQuestionType(tipo);
  const isStandardPrismaType =
    tipo === 'diagramacao' ||
    tipo === 'tabela_verdade' ||
    tipo === 'formalizacao' ||
    tipo === 'multipla_escolha' ||
    tipo === 'formalizacao_argumento';
  const jsonContent = {
    ...(content || {}),
    ...(!isStandardPrismaType ? { originalTipo: tipo } : {}),
  } as Prisma.InputJsonObject;

  return {
    id,
    phaseId,
    type: prismaType,
    topic: topico,
    enunciado,
    order,
    content: jsonContent,
  };
}

/**
 * Busca todas as fases e questões do banco Neon, ordenadas por `order`.
 */
export async function getPhasesFromDb(): Promise<Phase[]> {
  const dbPhases = await prisma.phase.findMany({
    orderBy: { order: 'asc' },
    include: {
      questions: {
        orderBy: { order: 'asc' },
      },
    },
  });

  return dbPhases.map((p) => {
    const [rawIcon, flag] = (p.icon || 'Network').split(':');
    return {
      id: p.id,
      titulo: p.title,
      icone: (rawIcon || 'Network') as LucideIconName,
      ...(flag === 'oculta' ? { oculta: true } : {}),
      questoes: p.questions.map((q) => {
        const content =
          typeof q.content === 'object' && q.content !== null ? (q.content as Record<string, unknown>) : {};
        return {
          id: q.id,
          tipo: resolveQuestionType(q.type, content),
          topico: q.topic,
          enunciado: q.enunciado,
          ...content,
        } as Question;
      }),
    };
  });
}

/**
 * Cria uma única fase ao final da ordem existente sem reescrever fases ou questões.
 */
export async function createPhaseInDb(phase: PhaseMetadataPayload): Promise<{ id: string; order: number }> {
  try {
    return await prisma.$transaction(
      async (tx) => {
        const agg = await tx.phase.aggregate({ _max: { order: true } });
        const nextOrder = (agg._max.order ?? -1) + 1;

        await tx.phase.create({
          data: {
            id: phase.id,
            title: phase.titulo,
            icon: encodePhaseIcon(phase.icone, phase.oculta),
            order: nextOrder,
          },
        });

        return { id: phase.id, order: nextOrder };
      },
      {
        maxWait: 10000,
        timeout: 15000,
      }
    );
  } catch (error: unknown) {
    if ((error as { code?: string })?.code === 'P2002') {
      throw new DuplicatePhaseError();
    }
    throw error;
  }
}

/**
 * Atualiza apenas título, ícone e visibilidade de uma fase específica sem tocar em suas questões.
 */
export async function updatePhaseMetadataInDb(phase: PhaseMetadataPayload): Promise<void> {
  try {
    await prisma.phase.update({
      where: { id: phase.id },
      data: {
        title: phase.titulo,
        icon: encodePhaseIcon(phase.icone, phase.oculta),
      },
    });
  } catch (error: unknown) {
    if ((error as { code?: string })?.code === 'P2025') {
      throw new PhaseNotFoundError();
    }
    throw error;
  }
}

/**
 * Consulta o impacto (questões, submissões e alunos afetados) antes da exclusão explícita de uma fase.
 */
export async function getPhaseDeletionImpact(phaseId: string): Promise<PhaseDeletionImpact | null> {
  const phase = await prisma.phase.findUnique({
    where: { id: phaseId },
    select: {
      id: true,
      _count: { select: { questions: true } },
    },
  });

  if (!phase) {
    return null;
  }

  const studentSubmissionWhere = {
    question: { phaseId },
    user: buildRealStudentUserWhere(),
  };

  const [submissionsCount, groupedStudents] = await Promise.all([
    prisma.submission.count({
      where: studentSubmissionWhere,
    }),
    prisma.submission.groupBy({
      by: ['userId'],
      where: studentSubmissionWhere,
    }),
  ]);

  return {
    phaseId,
    questionsCount: phase._count.questions,
    submissionsCount,
    studentsAffectedCount: groupedStudents.length,
  };
}

/**
 * Exclui exclusivamente a fase alvo (impedindo exclusão da última fase) e compacta as ordens posteriores.
 */
export async function deletePhaseFromDb(
  phaseId: string
): Promise<{ deletedId: string; remainingCount: number }> {
  return prisma.$transaction(
    async (tx) => {
      const existing = await tx.phase.findUnique({
        where: { id: phaseId },
        select: { id: true, order: true },
      });

      if (!existing) {
        throw new PhaseNotFoundError();
      }

      const totalPhases = await tx.phase.count();
      if (totalPhases <= 1) {
        throw new LastPhaseDeletionError();
      }

      await tx.phase.delete({
        where: { id: phaseId },
      });

      await tx.phase.updateMany({
        where: { order: { gt: existing.order } },
        data: { order: { decrement: 1 } },
      });

      return {
        deletedId: phaseId,
        remainingCount: totalPhases - 1,
      };
    },
    {
      maxWait: 10000,
      timeout: 15000,
    }
  );
}

/**
 * Executa merge seguro de ordenação preservando registros criados concorrentemente
 * e filtrando apenas itens cuja ordem realmente mudou.
 */
function computeSafeOrderMerge(
  dbRows: Array<{ id: string; order: number }>,
  requestedIds: string[]
): {
  finalOrder: string[];
  hasExternalChanges: boolean;
  changedEntries: Array<{ id: string; newOrder: number }>;
} {
  const currentOrderMap = new Map(dbRows.map((row) => [row.id, row.order]));
  const dbIdSet = new Set(dbRows.map((row) => row.id));

  const uniqueRequested: string[] = [];
  const seenRequested = new Set<string>();
  for (const id of requestedIds) {
    if (!seenRequested.has(id)) {
      seenRequested.add(id);
      uniqueRequested.push(id);
    }
  }

  const validRequestedIds = uniqueRequested.filter((id) => dbIdSet.has(id));
  const validSet = new Set(validRequestedIds);
  const unseenDbIds = dbRows.map((row) => row.id).filter((id) => !validSet.has(id));

  const finalOrder = [...validRequestedIds, ...unseenDbIds];
  const hasExternalChanges =
    unseenDbIds.length > 0 || validRequestedIds.length !== uniqueRequested.length;

  const changedEntries = finalOrder
    .map((id, idx) => ({ id, newOrder: idx }))
    .filter(({ id, newOrder }) => currentOrderMap.get(id) !== newOrder);

  return { finalOrder, hasExternalChanges, changedEntries };
}

/**
 * Reordena fases fazendo merge seguro com o estado atual do banco para preservar fases concorrentes,
 * atualizando apenas a coluna `order` em um único UPDATE SQL parametrizado.
 */
export async function reorderPhasesInDb(orderedIds: string[]): Promise<ReorderPhasesResult> {
  return prisma.$transaction(
    async (tx) => {
      const dbPhases = await tx.phase.findMany({
        select: { id: true, order: true },
        orderBy: { order: 'asc' },
      });

      const { finalOrder, hasExternalChanges, changedEntries } = computeSafeOrderMerge(
        dbPhases,
        orderedIds
      );

      if (changedEntries.length > 0) {
        const valueTuples = changedEntries.map(
          ({ id, newOrder }) => Prisma.sql`(${id}::text, ${newOrder}::int)`
        );
        await tx.$executeRaw(
          Prisma.sql`UPDATE "Phase" AS p SET "order" = v.ord, "updatedAt" = NOW() FROM (VALUES ${Prisma.join(valueTuples)}) AS v(id, ord) WHERE p.id = v.id`
        );
      }

      return {
        orderedIds: finalOrder,
        hasExternalChanges,
      };
    },
    {
      maxWait: 10000,
      timeout: 15000,
    }
  );
}

/**
 * Importa um lote de fases novas e suas questões em batch (`createMany`) ao final da ordem atual.
 */
export async function importPhasesToDb(phases: Phase[]): Promise<ImportPhasesResponse> {
  if (phases.length === 0) {
    return {
      importedPhasesCount: 0,
      importedQuestionsCount: 0,
      phaseOrders: [],
    };
  }

  try {
    return await prisma.$transaction(
      async (tx) => {
        const agg = await tx.phase.aggregate({ _max: { order: true } });
        const baseOrder = (agg._max.order ?? -1) + 1;

        const phaseRows = phases.map((phase, idx) => ({
          id: phase.id,
          title: phase.titulo,
          icon: encodePhaseIcon(phase.icone, phase.oculta),
          order: baseOrder + idx,
        }));

        const questionRows = phases.flatMap((phase) =>
          phase.questoes.map((q, qIndex) => serializeQuestionForDb(q, phase.id, qIndex))
        );

        await tx.phase.createMany({ data: phaseRows });
        if (questionRows.length > 0) {
          await tx.question.createMany({ data: questionRows });
        }

        return {
          importedPhasesCount: phaseRows.length,
          importedQuestionsCount: questionRows.length,
          phaseOrders: phaseRows.map((p) => ({ id: p.id, order: p.order })),
        };
      },
      {
        maxWait: 10000,
        timeout: 30000,
      }
    );
  } catch (error: unknown) {
    if ((error as { code?: string })?.code === 'P2002') {
      throw new DuplicatePhaseError();
    }
    throw error;
  }
}

/**
 * Cria uma única questão ao final da fase alvo sem reescrever a fase ou as demais questões.
 */
export async function createQuestionInDb(
  phaseId: string,
  question: Question
): Promise<CreateQuestionResult> {
  try {
    return await prisma.$transaction(
      async (tx) => {
        const phase = await tx.phase.findUnique({
          where: { id: phaseId },
          select: { id: true },
        });

        if (!phase) {
          throw new PhaseNotFoundError();
        }

        const agg = await tx.question.aggregate({
          where: { phaseId },
          _max: { order: true },
        });
        const nextOrder = (agg._max.order ?? -1) + 1;
        const data = serializeQuestionForDb(question, phaseId, nextOrder);

        await tx.question.create({ data });

        return {
          questionId: question.id,
          phaseId,
          order: nextOrder,
        };
      },
      {
        maxWait: 10000,
        timeout: 15000,
      }
    );
  } catch (error: unknown) {
    if ((error as { code?: string })?.code === 'P2002') {
      throw new DuplicateQuestionError();
    }
    throw error;
  }
}

/**
 * Atualiza exclusivamente os campos e o content JSON de uma questão específica sem alterar order nem Phase.
 */
export async function updateQuestionInDb(question: Question): Promise<void> {
  const serialized = serializeQuestionForDb(question, '', 0);
  try {
    await prisma.question.update({
      where: { id: serialized.id },
      data: {
        type: serialized.type,
        topic: serialized.topic,
        enunciado: serialized.enunciado,
        content: serialized.content,
      },
    });
  } catch (error: unknown) {
    if ((error as { code?: string })?.code === 'P2025') {
      throw new QuestionNotFoundError();
    }
    throw error;
  }
}

/**
 * Consulta o impacto (submissões e alunos afetados) antes da exclusão explícita de uma questão.
 */
export async function getQuestionDeletionImpact(
  questionId: string
): Promise<QuestionDeletionImpact | null> {
  const question = await prisma.question.findUnique({
    where: { id: questionId },
    select: { id: true },
  });

  if (!question) {
    return null;
  }

  const studentSubmissionWhere = {
    questionId,
    user: buildRealStudentUserWhere(),
  };

  const [submissionsCount, groupedStudents] = await Promise.all([
    prisma.submission.count({
      where: studentSubmissionWhere,
    }),
    prisma.submission.groupBy({
      by: ['userId'],
      where: studentSubmissionWhere,
    }),
  ]);

  return {
    questionId,
    submissionsCount,
    studentsAffectedCount: groupedStudents.length,
  };
}

/**
 * Exclui exclusivamente a questão alvo e compacta as ordens posteriores na mesma fase.
 */
export async function deleteQuestionFromDb(
  questionId: string
): Promise<{ deletedId: string; phaseId: string }> {
  return prisma.$transaction(
    async (tx) => {
      const existing = await tx.question.findUnique({
        where: { id: questionId },
        select: { id: true, phaseId: true, order: true },
      });

      if (!existing) {
        throw new QuestionNotFoundError();
      }

      await tx.question.delete({
        where: { id: questionId },
      });

      await tx.question.updateMany({
        where: { phaseId: existing.phaseId, order: { gt: existing.order } },
        data: { order: { decrement: 1 } },
      });

      return {
        deletedId: questionId,
        phaseId: existing.phaseId,
      };
    },
    {
      maxWait: 10000,
      timeout: 15000,
    }
  );
}

/**
 * Reordena questões de uma fase com merge seguro preservando questões concorrentes
 * e atualizando apenas `order` em um único UPDATE SQL parametrizado.
 */
export async function reorderQuestionsInDb(
  phaseId: string,
  orderedIds: string[]
): Promise<ReorderQuestionsResult> {
  return prisma.$transaction(
    async (tx) => {
      const phase = await tx.phase.findUnique({
        where: { id: phaseId },
        select: { id: true },
      });

      if (!phase) {
        throw new PhaseNotFoundError();
      }

      const dbQuestions = await tx.question.findMany({
        where: { phaseId },
        select: { id: true, order: true },
        orderBy: { order: 'asc' },
      });

      const { finalOrder, hasExternalChanges, changedEntries } = computeSafeOrderMerge(
        dbQuestions,
        orderedIds
      );

      if (changedEntries.length > 0) {
        const valueTuples = changedEntries.map(
          ({ id, newOrder }) => Prisma.sql`(${id}::text, ${newOrder}::int)`
        );
        await tx.$executeRaw(
          Prisma.sql`UPDATE "Question" AS q SET "order" = v.ord, "updatedAt" = NOW() FROM (VALUES ${Prisma.join(valueTuples)}) AS v(id, ord) WHERE q.id = v.id`
        );
      }

      return {
        orderedIds: finalOrder,
        hasExternalChanges,
      };
    },
    {
      maxWait: 10000,
      timeout: 15000,
    }
  );
}

/**
 * Busca todas as submissões de um usuário específico no banco Neon.
 */
export async function getUserSubmissions(
  userId: string
): Promise<{ questionId: string; isCorrect: boolean; answer: unknown }[]> {
  const submissions = await prisma.submission.findMany({
    where: { userId },
    select: {
      questionId: true,
      isCorrect: true,
      answer: true,
    },
  });
  return submissions;
}

/**
 * Registra a tentativa de resolução de uma questão por um aluno (gravação de histórico atômica).
 */
export async function saveUserSubmission(data: {
  userId: string;
  questionId: string;
  isCorrect: boolean;
  answer: unknown;
}): Promise<void> {
  const { userId, questionId, isCorrect, answer } = data;
  await prisma.submission.create({
    data: {
      userId,
      questionId,
      isCorrect,
      answer: (answer ?? null) as Prisma.InputJsonValue,
    },
  });
}

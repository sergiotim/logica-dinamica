/**
 * @file contentAnalytics.test.ts
 * @description Testes unitários do motor de analytics de conteúdo e dificuldade (TDD - Fase Vermelha)
 * SPEC: content-analytics-spec.md — [SPEC-009] & Issue #15
 */

import {
  getContentAnalyticsOverview,
  getQuestionDetailAnalytics,
} from '@/lib/analytics';
import { prisma } from '@/lib/prisma';

// Mock do Prisma Neon PostgreSQL
jest.mock('@/lib/prisma', () => ({
  prisma: {
    user: {
      findMany: jest.fn(),
      count: jest.fn(),
    },
    phase: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
    },
    question: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
    },
    submission: {
      findMany: jest.fn(),
    },
    $queryRaw: jest.fn(),
  },
}));

describe('contentAnalytics (SPEC-009 / Issue #15 - TDD Fase Vermelha)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('getContentAnalyticsOverview()', () => {
    it('deve calcular métricas de fases e questões usando agregados SQL ($queryRaw) sem chamar prisma.submission.findMany', async () => {
      (prisma.user.count as jest.Mock).mockResolvedValue(3);

      (prisma.phase.findMany as jest.Mock).mockResolvedValue([
        {
          id: 'fase-1',
          title: 'Dedução',
          icon: 'Network',
          order: 0,
          questions: [
            {
              id: 'q1',
              phaseId: 'fase-1',
              type: 'FORMALIZACAO',
              topic: 'Condicional',
              enunciado: 'Se chove, molha',
              order: 0,
            },
          ],
        },
      ]);

      // 3 estudantes:
      // u1: acertou de 1ª (1 tentativa)
      // u2: errou 1 vez e acertou depois (2 tentativas)
      // u3: errou 2 vezes com intervalo < 5s e não acertou (travado + chute rápido)
      (prisma.$queryRaw as jest.Mock).mockResolvedValue([
        {
          questionId: 'q1',
          attemptedCount: 3,
          resolvedCount: 2,
          firstTryCount: 1,
          completedWithErrorsCount: 1,
          stuckCount: 1,
          totalAttempts: 5,
          totalErrors: 3,
          sumAttemptsToSuccess: 3,
          rapidGuessCount: 1,
        },
      ]);

      const result = await getContentAnalyticsOverview();

      expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
      expect(prisma.submission.findMany).not.toHaveBeenCalled();

      expect(result.totalQuestionsActive).toBe(1);
      expect(result.globalFirstTryRate).toBe(50);
      expect(result.phases).toHaveLength(1);
      expect(result.questions).toHaveLength(1);

      const q1 = result.questions[0];
      expect(q1.questionId).toBe('q1');
      expect(q1.totalStudents).toBe(3);
      expect(q1.attemptedCount).toBe(3);
      expect(q1.firstTryCount).toBe(1);
      expect(q1.completedWithErrorsCount).toBe(1);
      expect(q1.stuckCount).toBe(1);
      expect(q1.resolvedCount).toBe(2);
      expect(q1.firstTryRate).toBe(33.3);
      expect(q1.stuckRate).toBe(33.3);
      expect(q1.avgAttemptsToSuccess).toBe(1.5);
      expect(q1.rapidGuessCount).toBe(1);

      // Contrato leve: topErrors e studentBreakdown devem ser omitidos no overview
      expect(q1.topErrors).toBeUndefined();
      expect(q1.studentBreakdown).toBeUndefined();
      expect(result.criticalQuestion?.topErrors).toBeUndefined();
      expect(result.criticalQuestion?.studentBreakdown).toBeUndefined();
    });

    it('deve identificar corretamente hardestPhase, easiestPhase, criticalQuestion e omitir detalhes pesados', async () => {
      (prisma.user.count as jest.Mock).mockResolvedValue(2);

      (prisma.phase.findMany as jest.Mock).mockResolvedValue([
        {
          id: 'fase-facil',
          title: 'Fase Fácil',
          icon: 'Network',
          order: 0,
          questions: [
            {
              id: 'q1',
              phaseId: 'fase-facil',
              type: 'FORMALIZACAO',
              topic: 'Facil',
              enunciado: 'E1',
              order: 0,
            },
          ],
        },
        {
          id: 'fase-dificil',
          title: 'Fase Difícil',
          icon: 'Table2',
          order: 1,
          questions: [
            {
              id: 'q2',
              phaseId: 'fase-dificil',
              type: 'TABELA_VERDADE',
              topic: 'Dificil',
              enunciado: 'E2',
              order: 0,
            },
          ],
        },
      ]);

      (prisma.$queryRaw as jest.Mock).mockResolvedValue([
        {
          questionId: 'q1',
          attemptedCount: 2,
          resolvedCount: 2,
          firstTryCount: 2,
          completedWithErrorsCount: 0,
          stuckCount: 0,
          totalAttempts: 2,
          totalErrors: 0,
          sumAttemptsToSuccess: 2,
          rapidGuessCount: 0,
        },
        {
          questionId: 'q2',
          attemptedCount: 2,
          resolvedCount: 0,
          firstTryCount: 0,
          completedWithErrorsCount: 0,
          stuckCount: 2,
          totalAttempts: 6,
          totalErrors: 6,
          sumAttemptsToSuccess: 0,
          rapidGuessCount: 1,
        },
      ]);

      const result = await getContentAnalyticsOverview();

      expect(prisma.submission.findMany).not.toHaveBeenCalled();
      expect(result.hardestPhase?.phaseId).toBe('fase-dificil');
      expect(result.easiestPhase?.phaseId).toBe('fase-facil');
      expect(result.criticalQuestion?.questionId).toBe('q2');
      expect(result.criticalQuestion?.difficultyLevel).toBe('critica');
      expect(result.globalFirstTryRate).toBe(100);

      for (const q of result.questions) {
        expect(q.topErrors).toBeUndefined();
        expect(q.studentBreakdown).toBeUndefined();
      }
      expect(result.criticalQuestion?.topErrors).toBeUndefined();
      expect(result.criticalQuestion?.studentBreakdown).toBeUndefined();
    });

    it('deve paginar fases e questões corretamente e retornar phasesPagination e questionsPagination', async () => {
      (prisma.user.count as jest.Mock).mockResolvedValue(10);

      // 8 fases, com 2 questões cada (16 questões no total)
      const mockPhases = Array.from({ length: 8 }, (_, pIdx) => ({
        id: `fase-${pIdx + 1}`,
        title: `Fase ${pIdx + 1}`,
        icon: 'Network',
        order: pIdx,
        questions: [
          {
            id: `q-${pIdx + 1}-1`,
            phaseId: `fase-${pIdx + 1}`,
            type: 'FORMALIZACAO',
            topic: `Tópico ${pIdx + 1}`,
            enunciado: `Enunciado ${pIdx + 1}.1`,
            order: 0,
          },
          {
            id: `q-${pIdx + 1}-2`,
            phaseId: `fase-${pIdx + 1}`,
            type: 'TABELA_VERDADE',
            topic: `Tópico ${pIdx + 1}`,
            enunciado: `Enunciado ${pIdx + 1}.2`,
            order: 1,
          },
        ],
      }));

      (prisma.phase.findMany as jest.Mock).mockResolvedValue(mockPhases);
      (prisma.$queryRaw as jest.Mock).mockResolvedValue([]);

      const result = await getContentAnalyticsOverview({
        phasePage: 2,
        phasePageSize: 6,
        questionPage: 2,
        questionPageSize: 10,
      });

      expect(prisma.submission.findMany).not.toHaveBeenCalled();

      // Fases: página 2 de 6 por página em 8 fases -> 2 itens
      expect(result.phases).toHaveLength(2);
      expect(result.phasesPagination).toEqual({
        page: 2,
        pageSize: 6,
        totalItems: 8,
        totalPages: 2,
      });

      // Questões: página 2 de 10 por página em 16 questões -> 6 itens
      expect(result.questions).toHaveLength(6);
      expect(result.questionsPagination).toEqual({
        page: 2,
        pageSize: 10,
        totalItems: 16,
        totalPages: 2,
      });
    });

    it('deve aplicar filtros (phaseId, lens, type, search) na listagem paginada de questões', async () => {
      (prisma.user.count as jest.Mock).mockResolvedValue(2);

      (prisma.phase.findMany as jest.Mock).mockResolvedValue([
        {
          id: 'fase-1',
          title: 'Proposições',
          icon: 'Network',
          order: 0,
          questions: [
            {
              id: 'q1',
              phaseId: 'fase-1',
              type: 'FORMALIZACAO',
              topic: 'Conectivos',
              enunciado: 'Formalize conjunção',
              order: 0,
            },
            {
              id: 'q2',
              phaseId: 'fase-1',
              type: 'TABELA_VERDADE',
              topic: 'Tabelas',
              enunciado: 'Monte a tabela da conjunção',
              order: 1,
            },
          ],
        },
        {
          id: 'fase-2',
          title: 'Predicados',
          icon: 'Brain',
          order: 1,
          questions: [
            {
              id: 'q3',
              phaseId: 'fase-2',
              type: 'FORMALIZACAO',
              topic: 'Quantificadores',
              enunciado: 'Formalize todo aluno',
              order: 0,
            },
          ],
        },
      ]);

      (prisma.$queryRaw as jest.Mock).mockResolvedValue([
        {
          questionId: 'q1',
          attemptedCount: 2,
          resolvedCount: 1,
          firstTryCount: 0,
          completedWithErrorsCount: 1,
          stuckCount: 1,
          totalAttempts: 4,
          totalErrors: 3,
          sumAttemptsToSuccess: 2,
          rapidGuessCount: 0,
        },
      ]);

      const result = await getContentAnalyticsOverview({
        phasePage: 1,
        phasePageSize: 6,
        questionPage: 1,
        questionPageSize: 10,
        phaseId: 'fase-1',
        lens: 'gargalos',
        type: 'FORMALIZACAO',
        search: 'conjunção',
      });

      expect(result.questions).toHaveLength(1);
      expect(result.questions[0].questionId).toBe('q1');
      expect(result.questionsPagination).toEqual({
        page: 1,
        pageSize: 10,
        totalItems: 1,
        totalPages: 1,
      });
    });
  });

  describe('getQuestionDetailAnalytics(questionId)', () => {
    it('deve lançar erro "Questão não encontrada" quando o ID não existir', async () => {
      (prisma.question.findUnique as jest.Mock).mockResolvedValue(null);

      await expect(getQuestionDetailAnalytics('inexistente')).rejects.toThrow(
        'Questão não encontrada'
      );
      expect(prisma.question.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'inexistente' },
        })
      );
      expect(prisma.submission.findMany).not.toHaveBeenCalled();
    });

    it('deve buscar apenas submissões da questão, calcular topErrors (Top 5) e ordenar studentBreakdown por prioridade com hasRapidGuess', async () => {
      (prisma.question.findUnique as jest.Mock).mockResolvedValue({
        id: 'q1',
        phaseId: 'fase-1',
        type: 'TABELA_VERDADE',
        topic: 'Conectivos',
        enunciado: 'Resolva P ∧ Q',
        order: 0,
        phase: {
          id: 'fase-1',
          title: 'Tabela-Verdade',
          order: 0,
        },
      });

      // 4 estudantes para cobrir os 4 status de prioridade
      (prisma.user.findMany as jest.Mock).mockResolvedValue([
        { id: 'u-de-primeira', name: 'Ana', email: 'ana@test.com', role: 'STUDENT', image: null },
        { id: 'u-nao-iniciada', name: 'Bruno', email: 'bruno@test.com', role: 'STUDENT', image: null },
        { id: 'u-com-dificuldade', name: 'Carla', email: 'carla@test.com', role: 'STUDENT', image: null },
        { id: 'u-pendente', name: 'Daniel', email: 'daniel@test.com', role: 'STUDENT', image: null },
      ]);

      // Submissões apenas da questão q1:
      // - Daniel (pendente_com_erros): 2 erros com intervalo de 2s (hasRapidGuess: true)
      // - Carla (com_dificuldade): 4 erros distintos + 1 acerto (intervalo >= 15s, hasRapidGuess: false)
      // - Ana (de_primeira): 1 acerto
      // - Bruno (nao_iniciada): sem submissões
      // Total de 6 erros distintos (ou agrupados) para testar Top 5 e formatação de array/objeto
      (prisma.submission.findMany as jest.Mock).mockResolvedValue([
        // Daniel: 2 erros iguais (array) em 2s
        {
          id: 's1',
          userId: 'u-pendente',
          questionId: 'q1',
          isCorrect: false,
          answer: ['V', 'V', 'F'],
          createdAt: new Date('2026-10-18T10:00:00.000Z'),
        },
        {
          id: 's2',
          userId: 'u-pendente',
          questionId: 'q1',
          isCorrect: false,
          answer: ['V', 'V', 'F'],
          createdAt: new Date('2026-10-18T10:00:02.000Z'),
        },
        // Carla: 5 erros diferentes (incluindo objeto) + 1 acerto
        {
          id: 's3',
          userId: 'u-com-dificuldade',
          questionId: 'q1',
          isCorrect: false,
          answer: { p1: 'P', c: 'Q' },
          createdAt: new Date('2026-10-18T10:01:00.000Z'),
        },
        {
          id: 's4',
          userId: 'u-com-dificuldade',
          questionId: 'q1',
          isCorrect: false,
          answer: ['F', 'F', 'F'],
          createdAt: new Date('2026-10-18T10:01:20.000Z'),
        },
        {
          id: 's5',
          userId: 'u-com-dificuldade',
          questionId: 'q1',
          isCorrect: false,
          answer: ['F', 'V', 'F'],
          createdAt: new Date('2026-10-18T10:01:40.000Z'),
        },
        {
          id: 's6',
          userId: 'u-com-dificuldade',
          questionId: 'q1',
          isCorrect: false,
          answer: ['V', 'F', 'V'],
          createdAt: new Date('2026-10-18T10:02:00.000Z'),
        },
        {
          id: 's7',
          userId: 'u-com-dificuldade',
          questionId: 'q1',
          isCorrect: false,
          answer: 'ERRO_5',
          createdAt: new Date('2026-10-18T10:02:20.000Z'),
        },
        {
          id: 's8',
          userId: 'u-com-dificuldade',
          questionId: 'q1',
          isCorrect: true,
          answer: ['V', 'F', 'F'],
          createdAt: new Date('2026-10-18T10:02:40.000Z'),
        },
        // Ana: acerto de primeira
        {
          id: 's9',
          userId: 'u-de-primeira',
          questionId: 'q1',
          isCorrect: true,
          answer: ['V', 'F', 'F'],
          createdAt: new Date('2026-10-18T10:03:00.000Z'),
        },
      ]);

      const detail = await getQuestionDetailAnalytics('q1');

      expect(prisma.question.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'q1' },
        })
      );
      expect(prisma.user.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { role: 'STUDENT' },
        })
      );
      expect(prisma.submission.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { questionId: 'q1' },
        })
      );

      // Top 5 erros (havia 6 respostas incorretas distintas)
      expect(detail.topErrors).toHaveLength(5);
      expect(detail.topErrors[0].count).toBe(2);
      // 2 de 7 erros totais = 28.6%
      expect(detail.topErrors[0].percentage).toBe(28.6);
      expect(detail.topErrors[0].answer).toEqual(['V', 'V', 'F']);

      // Priorização de status: pendente_com_erros -> com_dificuldade -> de_primeira -> nao_iniciada
      expect(detail.studentBreakdown.map((s) => s.status)).toEqual([
        'pendente_com_erros',
        'com_dificuldade',
        'de_primeira',
        'nao_iniciada',
      ]);

      const daniel = detail.studentBreakdown.find((s) => s.studentId === 'u-pendente');
      const carla = detail.studentBreakdown.find((s) => s.studentId === 'u-com-dificuldade');
      expect(daniel?.hasRapidGuess).toBe(true);
      expect(carla?.hasRapidGuess).toBe(false);

      expect(detail.question.questionId).toBe('q1');
      expect(detail.question.rapidGuessCount).toBe(1);
    });

    it('deve retornar answerContext com frases na ordem da questão para DIAGRAMACAO mantendo respostas brutas', async () => {
      const frases = [
        { id: 's1', texto: 'Chove' },
        { id: 'f_abc123', texto: 'Molha' },
      ];
      (prisma.question.findUnique as jest.Mock).mockResolvedValue({
        id: 'q-diag',
        phaseId: 'fase-1',
        type: 'DIAGRAMACAO',
        topic: 'Diagramação',
        enunciado: 'Classifique as frases',
        order: 0,
        content: { frases },
        phase: { id: 'fase-1', title: 'Fase 1', order: 0 },
      });
      (prisma.user.findMany as jest.Mock).mockResolvedValue([
        { id: 'u1', name: 'Ana', email: 'ana@test.com', role: 'STUDENT', image: null },
      ]);
      (prisma.submission.findMany as jest.Mock).mockResolvedValue([
        { id: 'sub-1', userId: 'u1', questionId: 'q-diag', isCorrect: false, answer: { s1: 'C', f_abc123: 'P' }, createdAt: new Date('2026-10-18T10:00:00.000Z') },
      ]);

      const detail = await getQuestionDetailAnalytics('q-diag');

      expect(detail.question.answerContext).toEqual({ frases });
      expect(detail.studentBreakdown[0].ultimaResposta).toEqual({ s1: 'C', f_abc123: 'P' });
      expect(detail.topErrors[0].answer).toEqual({ s1: 'C', f_abc123: 'P' });
    });

    it('deve retornar answerContext com opcoes para MULTIPLA_ESCOLHA e undefined para TABELA_VERDADE/FORMALIZACAO', async () => {
      const opcoes = [
        { id: 'opt_1', texto: 'Tautologia' },
        { id: 'opt_2', texto: 'Contradição' },
      ];
      (prisma.user.findMany as jest.Mock).mockResolvedValue([]);
      (prisma.submission.findMany as jest.Mock).mockResolvedValue([]);

      (prisma.question.findUnique as jest.Mock).mockResolvedValueOnce({
        id: 'q-me',
        phaseId: 'fase-1',
        type: 'MULTIPLA_ESCOLHA',
        topic: 'Classificação',
        enunciado: 'Qual a classificação?',
        order: 0,
        content: { opcoes },
        phase: { id: 'fase-1', title: 'Fase 1', order: 0 },
      });
      expect((await getQuestionDetailAnalytics('q-me')).question.answerContext).toEqual({ opcoes });

      (prisma.question.findUnique as jest.Mock).mockResolvedValueOnce({
        id: 'q-tv',
        phaseId: 'fase-1',
        type: 'TABELA_VERDADE',
        topic: 'Tabela',
        enunciado: 'Resolva P ∧ Q',
        order: 1,
        content: { expressao: 'P ∧ Q' },
        phase: { id: 'fase-1', title: 'Fase 1', order: 0 },
      });
      expect((await getQuestionDetailAnalytics('q-tv')).question.answerContext).toBeUndefined();

      (prisma.question.findUnique as jest.Mock).mockResolvedValueOnce({
        id: 'q-form',
        phaseId: 'fase-1',
        type: 'FORMALIZACAO',
        topic: 'Formalização',
        enunciado: 'Formalize',
        order: 2,
        content: {},
        phase: { id: 'fase-1', title: 'Fase 1', order: 0 },
      });
      expect((await getQuestionDetailAnalytics('q-form')).question.answerContext).toBeUndefined();
    });
  });
});

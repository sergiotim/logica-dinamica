import {
  createQuestionInDb,
  updateQuestionInDb,
  getQuestionDeletionImpact,
  deleteQuestionFromDb,
  reorderQuestionsInDb,
  PhaseNotFoundError,
  QuestionNotFoundError,
  DuplicateQuestionError,
} from '@/lib/db';
import { prisma } from '@/lib/prisma';
import type { DiagramacaoQuestion, MultiplaEscolhaQuestion } from '@/types';

jest.mock('@/lib/prisma', () => ({
  prisma: {
    question: {
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    submission: {
      count: jest.fn(),
      groupBy: jest.fn(),
    },
    $transaction: jest.fn(),
  },
}));

describe('db.ts — Operações Granulares de Questões (ADR-003 / Issue #6)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('createQuestionInDb()', () => {
    const sampleQuestion: DiagramacaoQuestion = {
      id: 'q-nova',
      tipo: 'diagramacao',
      topico: 'Argumentos',
      enunciado: 'Classifique as frases.',
      oculta: true,
      frases: [
        { id: 'f1', texto: 'Premissa' },
        { id: 'f2', texto: 'Conclusão' },
      ],
      resposta_esperada: { f1: 'P', f2: 'C' },
    };

    it('lança PhaseNotFoundError quando a fase alvo não existe no banco', async () => {
      const mockTx = {
        phase: {
          findUnique: jest.fn().mockResolvedValue(null),
        },
        question: {
          aggregate: jest.fn(),
          create: jest.fn(),
        },
      };

      (prisma.$transaction as jest.Mock).mockImplementation(async (callback) => callback(mockTx));

      await expect(createQuestionInDb('fase-ausente', sampleQuestion)).rejects.toThrow(
        PhaseNotFoundError
      );
      expect(mockTx.question.create).not.toHaveBeenCalled();
    });

    it('cria a primeira questão da fase com order 0 quando a fase está vazia', async () => {
      const mockTx = {
        phase: {
          findUnique: jest.fn().mockResolvedValue({ id: 'fase-1' }),
          upsert: jest.fn(),
        },
        question: {
          aggregate: jest.fn().mockResolvedValue({ _max: { order: null } }),
          create: jest.fn().mockResolvedValue({ id: 'q-nova', order: 0 }),
          deleteMany: jest.fn(),
        },
      };

      (prisma.$transaction as jest.Mock).mockImplementation(async (callback) => callback(mockTx));

      const result = await createQuestionInDb('fase-1', sampleQuestion);

      expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), {
        maxWait: 10000,
        timeout: 15000,
      });
      expect(mockTx.question.aggregate).toHaveBeenCalledWith({
        where: { phaseId: 'fase-1' },
        _max: { order: true },
      });
      expect(mockTx.question.create).toHaveBeenCalledWith({
        data: {
          id: 'q-nova',
          phaseId: 'fase-1',
          type: 'DIAGRAMACAO',
          topic: 'Argumentos',
          enunciado: 'Classifique as frases.',
          order: 0,
          content: {
            oculta: true,
            frases: [
              { id: 'f1', texto: 'Premissa' },
              { id: 'f2', texto: 'Conclusão' },
            ],
            resposta_esperada: { f1: 'P', f2: 'C' },
          },
        },
      });
      expect(mockTx.phase.upsert).not.toHaveBeenCalled();
      expect(mockTx.question.deleteMany).not.toHaveBeenCalled();
      expect(result).toEqual({
        questionId: 'q-nova',
        phaseId: 'fase-1',
        order: 0,
      });
    });

    it('calcula nextOrder como _max.order + 1 quando já existem questões na fase', async () => {
      const mcQuestion: MultiplaEscolhaQuestion = {
        id: 'q-mc-6',
        tipo: 'multipla_escolha',
        topico: 'Tautologias',
        enunciado: 'Assinale a tautologia.',
        opcoes: [
          { id: 'a', texto: 'P ∨ ~P' },
          { id: 'b', texto: 'P ∧ ~P' },
        ],
        resposta_esperada: 'a',
      };

      const mockTx = {
        phase: {
          findUnique: jest.fn().mockResolvedValue({ id: 'fase-1' }),
        },
        question: {
          aggregate: jest.fn().mockResolvedValue({ _max: { order: 4 } }),
          create: jest.fn().mockResolvedValue({ id: 'q-mc-6', order: 5 }),
        },
      };

      (prisma.$transaction as jest.Mock).mockImplementation(async (callback) => callback(mockTx));

      const result = await createQuestionInDb('fase-1', mcQuestion);

      expect(mockTx.question.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          id: 'q-mc-6',
          phaseId: 'fase-1',
          type: 'MULTIPLA_ESCOLHA',
          order: 5,
        }),
      });
      expect(result).toEqual({
        questionId: 'q-mc-6',
        phaseId: 'fase-1',
        order: 5,
      });
    });

    it('lança DuplicateQuestionError quando Prisma retorna erro P2002', async () => {
      const mockTx = {
        phase: {
          findUnique: jest.fn().mockResolvedValue({ id: 'fase-1' }),
        },
        question: {
          aggregate: jest.fn().mockResolvedValue({ _max: { order: 1 } }),
          create: jest.fn().mockRejectedValue({ code: 'P2002' }),
        },
      };

      (prisma.$transaction as jest.Mock).mockImplementation(async (callback) => callback(mockTx));

      await expect(createQuestionInDb('fase-1', sampleQuestion)).rejects.toThrow(
        DuplicateQuestionError
      );
    });
  });

  describe('updateQuestionInDb()', () => {
    it('atualiza apenas type, topic, enunciado e content da questão alvo sem tocar em order ou Phase', async () => {
      (prisma.question.update as jest.Mock).mockResolvedValue({ id: 'q-1' });

      const updated: DiagramacaoQuestion = {
        id: 'q-1',
        tipo: 'diagramacao',
        topico: 'Novo Tópico',
        enunciado: 'Novo Enunciado',
        oculta: true,
        frases: [{ id: 'f1', texto: 'A' }],
        resposta_esperada: { f1: 'P' },
      };

      await updateQuestionInDb(updated);

      expect(prisma.question.update).toHaveBeenCalledWith({
        where: { id: 'q-1' },
        data: {
          type: 'DIAGRAMACAO',
          topic: 'Novo Tópico',
          enunciado: 'Novo Enunciado',
          content: {
            oculta: true,
            frases: [{ id: 'f1', texto: 'A' }],
            resposta_esperada: { f1: 'P' },
          },
        },
      });
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('lança QuestionNotFoundError quando Prisma retorna P2025', async () => {
      (prisma.question.update as jest.Mock).mockRejectedValue({ code: 'P2025' });

      await expect(
        updateQuestionInDb({
          id: 'q-inexistente',
          tipo: 'diagramacao',
          topico: 'T',
          enunciado: 'E',
          frases: [],
          resposta_esperada: {},
        })
      ).rejects.toThrow(QuestionNotFoundError);
    });
  });

  describe('getQuestionDeletionImpact()', () => {
    const originalTeacherEmails = process.env.TEACHER_EMAILS;

    beforeEach(() => {
      delete process.env.TEACHER_EMAILS;
    });

    afterAll(() => {
      if (originalTeacherEmails === undefined) {
        delete process.env.TEACHER_EMAILS;
      } else {
        process.env.TEACHER_EMAILS = originalTeacherEmails;
      }
    });

    it('retorna contagem de submissões e alunos distintos afetados filtrando apenas alunos reais', async () => {
      (prisma.question.findUnique as jest.Mock).mockResolvedValue({ id: 'q-1' });
      (prisma.submission.count as jest.Mock).mockResolvedValue(9);
      (prisma.submission.groupBy as jest.Mock).mockResolvedValue([
        { userId: 'u1' },
        { userId: 'u2' },
      ]);

      const impact = await getQuestionDeletionImpact('q-1');

      const expectedUserFilter = {
        role: 'STUDENT',
        OR: [
          { email: null },
          { NOT: { email: { endsWith: '@logica-dinamica.local', mode: 'insensitive' } } },
        ],
      };

      expect(prisma.question.findUnique).toHaveBeenCalledWith({
        where: { id: 'q-1' },
        select: { id: true },
      });
      expect(prisma.submission.count).toHaveBeenCalledWith({
        where: { questionId: 'q-1', user: expectedUserFilter },
      });
      expect(prisma.submission.groupBy).toHaveBeenCalledWith({
        by: ['userId'],
        where: { questionId: 'q-1', user: expectedUserFilter },
      });
      expect(impact).toEqual({
        questionId: 'q-1',
        submissionsCount: 9,
        studentsAffectedCount: 2,
      });
    });

    it('exclui também contas de TEACHER_EMAILS ao calcular impacto de exclusão de questão', async () => {
      process.env.TEACHER_EMAILS = 'prof@ulbra.br';
      (prisma.question.findUnique as jest.Mock).mockResolvedValue({ id: 'q-1' });
      (prisma.submission.count as jest.Mock).mockResolvedValue(0);
      (prisma.submission.groupBy as jest.Mock).mockResolvedValue([]);

      await getQuestionDeletionImpact('q-1');

      const expectedUserFilter = {
        role: 'STUDENT',
        OR: [
          { email: null },
          {
            AND: [
              { NOT: { email: { endsWith: '@logica-dinamica.local', mode: 'insensitive' } } },
              { NOT: { email: { in: ['prof@ulbra.br'], mode: 'insensitive' } } },
            ],
          },
        ],
      };

      expect(prisma.submission.count).toHaveBeenCalledWith({
        where: { questionId: 'q-1', user: expectedUserFilter },
      });
      expect(prisma.submission.groupBy).toHaveBeenCalledWith({
        by: ['userId'],
        where: { questionId: 'q-1', user: expectedUserFilter },
      });
    });

    it('retorna null quando a questão não existe no banco', async () => {
      (prisma.question.findUnique as jest.Mock).mockResolvedValue(null);

      const impact = await getQuestionDeletionImpact('q-ausente');
      expect(impact).toBeNull();
      expect(prisma.submission.count).not.toHaveBeenCalled();
    });
  });

  describe('deleteQuestionFromDb()', () => {
    it('lança QuestionNotFoundError quando a questão não existe', async () => {
      const mockTx = {
        question: {
          findUnique: jest.fn().mockResolvedValue(null),
          delete: jest.fn(),
          updateMany: jest.fn(),
        },
      };

      (prisma.$transaction as jest.Mock).mockImplementation(async (callback) => callback(mockTx));

      await expect(deleteQuestionFromDb('q-ausente')).rejects.toThrow(QuestionNotFoundError);
      expect(mockTx.question.delete).not.toHaveBeenCalled();
    });

    it('exclui apenas a questão alvo e compacta a ordem das irmãs posteriores na mesma fase', async () => {
      const mockTx = {
        question: {
          findUnique: jest.fn().mockResolvedValue({ id: 'q-2', phaseId: 'fase-1', order: 1 }),
          delete: jest.fn().mockResolvedValue({ id: 'q-2' }),
          updateMany: jest.fn().mockResolvedValue({ count: 3 }),
        },
      };

      (prisma.$transaction as jest.Mock).mockImplementation(async (callback) => callback(mockTx));

      const result = await deleteQuestionFromDb('q-2');

      expect(mockTx.question.delete).toHaveBeenCalledWith({ where: { id: 'q-2' } });
      expect(mockTx.question.updateMany).toHaveBeenCalledWith({
        where: { phaseId: 'fase-1', order: { gt: 1 } },
        data: { order: { decrement: 1 } },
      });
      expect(result).toEqual({ deletedId: 'q-2', phaseId: 'fase-1' });
    });
  });

  describe('reorderQuestionsInDb()', () => {
    it('lança PhaseNotFoundError quando a fase informada não existe', async () => {
      const mockTx = {
        phase: {
          findUnique: jest.fn().mockResolvedValue(null),
        },
        question: {
          findMany: jest.fn(),
        },
        $executeRaw: jest.fn(),
      };

      (prisma.$transaction as jest.Mock).mockImplementation(async (callback) => callback(mockTx));

      await expect(reorderQuestionsInDb('fase-ausente', ['q-1', 'q-2'])).rejects.toThrow(
        PhaseNotFoundError
      );
      expect(mockTx.$executeRaw).not.toHaveBeenCalled();
    });

    it('executa merge seguro preservando questão criada externamente e atualiza apenas order em 1 $executeRaw', async () => {
      const mockTx = {
        phase: {
          findUnique: jest.fn().mockResolvedValue({ id: 'fase-1' }),
        },
        question: {
          findMany: jest.fn().mockResolvedValue([
            { id: 'q1', order: 0 },
            { id: 'q2', order: 1 },
            { id: 'q3', order: 2 }, // criada concorrentemente por outro professor
          ]),
          deleteMany: jest.fn(),
        },
        $executeRaw: jest.fn().mockResolvedValue(2),
      };

      (prisma.$transaction as jest.Mock).mockImplementation(async (callback) => callback(mockTx));

      const result = await reorderQuestionsInDb('fase-1', ['q2', 'q1']);

      expect(result).toEqual({
        orderedIds: ['q2', 'q1', 'q3'],
        hasExternalChanges: true,
      });
      expect(mockTx.question.deleteMany).not.toHaveBeenCalled();
      expect(mockTx.$executeRaw).toHaveBeenCalledTimes(1);
      const rawArg = mockTx.$executeRaw.mock.calls[0][0];
      expect(rawArg.values).toEqual(['q2', 0, 'q1', 1]);
      expect(rawArg.strings.join('?')).toMatch(/UPDATE "Question".*::text.*::int/);
    });

    it('ignora IDs removidos externamente, deduplica entrada e sinaliza hasExternalChanges', async () => {
      const mockTx = {
        phase: {
          findUnique: jest.fn().mockResolvedValue({ id: 'fase-1' }),
        },
        question: {
          findMany: jest.fn().mockResolvedValue([
            { id: 'q1', order: 0 },
            { id: 'q3', order: 1 },
            { id: 'q4', order: 2 },
          ]),
        },
        $executeRaw: jest.fn().mockResolvedValue(2),
      };

      (prisma.$transaction as jest.Mock).mockImplementation(async (callback) => callback(mockTx));

      const result = await reorderQuestionsInDb('fase-1', ['q3', 'q3', 'q-removida', 'q1']);

      expect(result).toEqual({
        orderedIds: ['q3', 'q1', 'q4'],
        hasExternalChanges: true,
      });
      expect(mockTx.$executeRaw).toHaveBeenCalledTimes(1);
      const rawArg = mockTx.$executeRaw.mock.calls[0][0];
      expect(rawArg.values).toEqual(['q3', 0, 'q1', 1]);
    });

    it('não executa $executeRaw quando nenhuma ordem foi alterada', async () => {
      const mockTx = {
        phase: {
          findUnique: jest.fn().mockResolvedValue({ id: 'fase-1' }),
        },
        question: {
          findMany: jest.fn().mockResolvedValue([
            { id: 'q1', order: 0 },
            { id: 'q2', order: 1 },
          ]),
        },
        $executeRaw: jest.fn(),
      };

      (prisma.$transaction as jest.Mock).mockImplementation(async (callback) => callback(mockTx));

      const result = await reorderQuestionsInDb('fase-1', ['q1', 'q2']);

      expect(result).toEqual({
        orderedIds: ['q1', 'q2'],
        hasExternalChanges: false,
      });
      expect(mockTx.$executeRaw).not.toHaveBeenCalled();
    });
  });
});

import {
  getStudentAnalyticsOverview,
  getContentAnalyticsOverview,
  getQuestionDetailAnalytics,
} from '@/lib/analytics';
import { prisma } from '@/lib/prisma';

jest.mock('@/lib/prisma', () => ({
  prisma: {
    user: {
      findMany: jest.fn(),
      count: jest.fn(),
    },
    phase: {
      findMany: jest.fn(),
    },
    question: {
      findUnique: jest.fn(),
    },
    submission: {
      findMany: jest.fn(),
      groupBy: jest.fn(),
    },
    $queryRaw: jest.fn(),
  },
}));

describe('Analytics — Exclusão de contas TEACHER_EMAILS mesmo com role STUDENT no banco (Issue #36)', () => {
  const originalTeacherEmails = process.env.TEACHER_EMAILS;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.TEACHER_EMAILS = 'prof@ulbra.br';
  });

  afterAll(() => {
    if (originalTeacherEmails === undefined) {
      delete process.env.TEACHER_EMAILS;
    } else {
      process.env.TEACHER_EMAILS = originalTeacherEmails;
    }
  });

  it('getStudentAnalyticsOverview exclui TEACHER_EMAILS no Prisma where e na query SQL de KPIs', async () => {
    (prisma.phase.findMany as jest.Mock).mockResolvedValue([
      { id: 'fase-1', icon: 'Network', questions: [{ id: 'q-1', content: { oculta: false } }] },
    ]);
    (prisma.user.findMany as jest.Mock).mockResolvedValue([
      { id: 'aluno-1', name: 'Aluno 1', email: 'aluno1@ulbra.br', image: null },
    ]);
    (prisma.user.count as jest.Mock).mockResolvedValue(1);
    (prisma.submission.groupBy as jest.Mock).mockResolvedValue([]);
    (prisma.$queryRaw as jest.Mock).mockResolvedValue([
      {
        total_students: 1,
        media_conclusao_turma: 0,
        concluidos_total: 0,
        nao_iniciados_total: 1,
      },
    ]);

    await getStudentAnalyticsOverview();

    const expectedWhere = {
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

    expect(prisma.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expectedWhere })
    );
    expect(prisma.user.count).toHaveBeenCalledWith({ where: expectedWhere });

    const sqlArg = (prisma.$queryRaw as jest.Mock).mock.calls[0][0] as {
      strings: string[];
      values: unknown[];
    };
    const joinedSql = sqlArg.strings.join(' ');
    expect(joinedSql).toContain('LOWER(u.email) NOT IN');
    expect(sqlArg.values).toContain('prof@ulbra.br');
  });

  it('getContentAnalyticsOverview exclui TEACHER_EMAILS no Prisma count e na query SQL agregada', async () => {
    (prisma.phase.findMany as jest.Mock).mockResolvedValue([
      {
        id: 'fase-1',
        title: 'Fase 1',
        order: 0,
        icon: 'Network',
        questions: [
          {
            id: 'q-1',
            order: 0,
            type: 'MULTIPLA_ESCOLHA',
            topic: 'Lógica',
            content: { oculta: false, enunciado: 'Questão 1' },
          },
        ],
      },
    ]);
    (prisma.user.count as jest.Mock).mockResolvedValue(2);
    (prisma.$queryRaw as jest.Mock).mockResolvedValue([]);

    await getContentAnalyticsOverview();

    expect(prisma.user.count).toHaveBeenCalledWith({
      where: {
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
      },
    });

    const sqlArg = (prisma.$queryRaw as jest.Mock).mock.calls[0][0] as {
      strings: string[];
      values: unknown[];
    };
    const joinedSql = sqlArg.strings.join(' ');
    expect(joinedSql).toContain('LOWER(u.email) NOT IN');
    expect(sqlArg.values).toContain('prof@ulbra.br');
  });

  it('getQuestionDetailAnalytics exclui preview e contas de TEACHER_EMAILS mesmo com role STUDENT no banco', async () => {
    (prisma.question.findUnique as jest.Mock).mockResolvedValue({
      id: 'q-1',
      phaseId: 'fase-1',
      order: 0,
      enunciado: 'Enunciado',
      type: 'MULTIPLA_ESCOLHA',
      topic: 'Lógica',
      content: { enunciado: 'Enunciado', oculta: false },
      phase: { id: 'fase-1', title: 'Fase 1', order: 0 },
    });
    (prisma.user.findMany as jest.Mock).mockResolvedValue([
      { id: 'aluno-1', name: 'Aluno Real', email: 'aluno@ulbra.br' },
      { id: 'prof-legacy', name: 'Prof Legado', email: 'prof@ulbra.br' },
      { id: 'prev-student', name: 'Aluno (Preview)', email: 'preview-student@logica-dinamica.local' },
    ]);
    (prisma.submission.findMany as jest.Mock).mockResolvedValue([
      {
        id: 's1',
        userId: 'aluno-1',
        questionId: 'q-1',
        isCorrect: true,
        answer: 'op-1',
        createdAt: new Date('2026-10-01T10:00:00Z'),
      },
      {
        id: 's2',
        userId: 'prof-legacy',
        questionId: 'q-1',
        isCorrect: false,
        answer: 'op-2',
        createdAt: new Date('2026-10-01T10:05:00Z'),
      },
    ]);

    const detail = await getQuestionDetailAnalytics('q-1');

    expect(detail.question.totalStudents).toBe(1);
    expect(detail.question.totalAttempts).toBe(1);
    expect(detail.question.totalErrors).toBe(0);
    expect(detail.studentBreakdown).toHaveLength(1);
    expect(detail.studentBreakdown[0].studentId).toBe('aluno-1');
  });
});

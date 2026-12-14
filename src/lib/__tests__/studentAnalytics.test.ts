/**
 * @file studentAnalytics.test.ts
 * @description Testes unitários do motor de analytics centrado no estudante (TDD - Fase Vermelha - Issue #15)
 * SPEC: analytics-spec.md & analytics-pagination-spec.md — [SPEC-007 / SPEC-010]
 */

import {
  getStudentAnalyticsOverview,
  getStudentDetailAnalytics,
  buildStudentMetricFromGroups,
} from '@/lib/analytics';
import { prisma } from '@/lib/prisma';

// Mock do Prisma Neon PostgreSQL
jest.mock('@/lib/prisma', () => ({
  prisma: {
    user: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      count: jest.fn(),
    },
    phase: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
    },
    question: {
      findMany: jest.fn(),
      count: jest.fn(),
    },
    submission: {
      findMany: jest.fn(),
      groupBy: jest.fn(),
    },
    $queryRaw: jest.fn(),
  },
}));

describe('studentAnalytics.ts (SPEC-007 / SPEC-010 - Issue #15 - TDD Fase Vermelha)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('buildStudentMetricFromGroups()', () => {
    const baseStudent = {
      id: 'aluno-1',
      name: 'Carlos Lima',
      email: 'carlos@faculdade.edu',
      image: null,
    };

    it('deve calcular % concluído, % restante, total de erros, acertos de 1ª e última atividade a partir dos grupos', () => {
      // 4 questões ativas:
      // q1: acertou de primeira (apenas isCorrect: true)
      // q2: errou 2 vezes antes de acertar (isCorrect: false com _min 10:00, isCorrect: true com _min 10:05)
      // q3: errou 1 vez e ainda não acertou
      // q4: nunca tentou
      const groups = [
        {
          userId: 'aluno-1',
          questionId: 'q1',
          isCorrect: true,
          _count: { _all: 1 },
          _min: { createdAt: new Date('2026-09-20T09:00:00Z') },
          _max: { createdAt: new Date('2026-09-20T09:00:00Z') },
        },
        {
          userId: 'aluno-1',
          questionId: 'q2',
          isCorrect: false,
          _count: { _all: 2 },
          _min: { createdAt: new Date('2026-09-20T10:00:00Z') },
          _max: { createdAt: new Date('2026-09-20T10:02:00Z') },
        },
        {
          userId: 'aluno-1',
          questionId: 'q2',
          isCorrect: true,
          _count: { _all: 1 },
          _min: { createdAt: new Date('2026-09-20T10:05:00Z') },
          _max: { createdAt: new Date('2026-09-20T10:05:00Z') },
        },
        {
          userId: 'aluno-1',
          questionId: 'q3',
          isCorrect: false,
          _count: { _all: 1 },
          _min: { createdAt: new Date('2026-09-20T11:15:00Z') },
          _max: { createdAt: new Date('2026-09-20T11:15:00Z') },
        },
      ];

      const metric = buildStudentMetricFromGroups(baseStudent, groups, 4);
      const rawMetric = metric as unknown as Record<string, unknown>;

      expect(metric.id).toBe('aluno-1');
      expect(metric.questoesConcluidas).toBe(2);
      expect(metric.totalQuestoesAtivas).toBe(4);
      expect(metric.porcentagemConcluida).toBe(50);
      expect(metric.porcentagemRestante).toBe(50);
      expect(metric.totalErros).toBe(3);
      expect(metric.acertosDePrimeira).toBe(1);
      expect(metric.ultimaAtividade).toBe('2026-09-20T11:15:00.000Z');

      // Não deve incluir fases nem nota/grade/score
      expect(metric.fases).toBeUndefined();
      expect(rawMetric.nota).toBeUndefined();
      expect(rawMetric.grade).toBeUndefined();
      expect(rawMetric.score).toBeUndefined();
    });

    it('deve tratar adequadamente aluno não iniciado (sem grupos)', () => {
      const metric = buildStudentMetricFromGroups(baseStudent, [], 5);
      const rawMetric = metric as unknown as Record<string, unknown>;

      expect(metric.questoesConcluidas).toBe(0);
      expect(metric.totalQuestoesAtivas).toBe(5);
      expect(metric.porcentagemConcluida).toBe(0);
      expect(metric.porcentagemRestante).toBe(100);
      expect(metric.totalErros).toBe(0);
      expect(metric.acertosDePrimeira).toBe(0);
      expect(metric.ultimaAtividade).toBeNull();
      expect(metric.fases).toBeUndefined();
      expect(rawMetric.nota).toBeUndefined();
      expect(rawMetric.grade).toBeUndefined();
      expect(rawMetric.score).toBeUndefined();
    });
  });

  describe('getStudentAnalyticsOverview()', () => {
    it('deve listar apenas usuários com role STUDENT, sem retornar fases/contentAnalytics e sem chamar submission.findMany', async () => {
      (prisma.user.count as jest.Mock).mockResolvedValue(2);
      (prisma.user.findMany as jest.Mock).mockResolvedValue([
        { id: 'aluno-1', name: 'Ana Silva', email: 'ana@faculdade.edu', image: null },
        { id: 'aluno-2', name: 'Bruno Souza', email: 'bruno@faculdade.edu', image: null },
      ]);
      (prisma.phase.findMany as jest.Mock).mockResolvedValue([]);
      (prisma.submission.groupBy as jest.Mock).mockResolvedValue([]);
      (prisma.$queryRaw as jest.Mock).mockResolvedValue([
        {
          total_students: 2,
          media_conclusao_turma: 0,
          concluidos_total: 0,
          nao_iniciados_total: 2,
        },
      ]);

      const result = await getStudentAnalyticsOverview();

      expect(prisma.user.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ role: 'STUDENT' }),
        })
      );
      expect(prisma.submission.findMany).not.toHaveBeenCalled();
      expect(result.contentAnalytics).toBeUndefined();
      expect(result.totalStudents).toBe(2);
      expect(result.students).toHaveLength(2);
      expect(result.students.map((s) => s.id)).toEqual(['aluno-1', 'aluno-2']);
      for (const aluno of result.students) {
        expect(aluno.fases).toBeUndefined();
      }
    });

    it('deve calcular porcentagem concluída (% Concluído) e porcentagem restante (% Restante) via groupBy sem fases e sem submission.findMany', async () => {
      (prisma.user.count as jest.Mock).mockResolvedValue(1);
      (prisma.user.findMany as jest.Mock).mockResolvedValue([
        { id: 'aluno-1', name: 'Carlos Lima', email: 'carlos@faculdade.edu', image: null },
      ]);
      (prisma.phase.findMany as jest.Mock).mockResolvedValue([
        {
          id: 'fase-1',
          icon: 'Network',
          questions: [
            { id: 'q1', content: {} },
            { id: 'q2', content: {} },
          ],
        },
        {
          id: 'fase-2',
          icon: 'Table2',
          questions: [
            { id: 'q3', content: {} },
            { id: 'q4', content: {} },
          ],
        },
      ]);
      // Aluno completou 3 de 4 questões (75% concluído, 25% restante)
      (prisma.submission.groupBy as jest.Mock).mockResolvedValue([
        {
          userId: 'aluno-1',
          questionId: 'q1',
          isCorrect: true,
          _count: { _all: 1 },
          _min: { createdAt: new Date('2026-09-20T10:00:00Z') },
          _max: { createdAt: new Date('2026-09-20T10:00:00Z') },
        },
        {
          userId: 'aluno-1',
          questionId: 'q2',
          isCorrect: true,
          _count: { _all: 1 },
          _min: { createdAt: new Date('2026-09-20T10:05:00Z') },
          _max: { createdAt: new Date('2026-09-20T10:05:00Z') },
        },
        {
          userId: 'aluno-1',
          questionId: 'q3',
          isCorrect: true,
          _count: { _all: 1 },
          _min: { createdAt: new Date('2026-09-20T10:10:00Z') },
          _max: { createdAt: new Date('2026-09-20T10:10:00Z') },
        },
      ]);
      (prisma.$queryRaw as jest.Mock).mockResolvedValue([
        {
          total_students: 1,
          media_conclusao_turma: 75,
          concluidos_total: 0,
          nao_iniciados_total: 0,
        },
      ]);

      const result = await getStudentAnalyticsOverview();
      const aluno = result.students[0];

      expect(prisma.submission.findMany).not.toHaveBeenCalled();
      expect(result.contentAnalytics).toBeUndefined();
      expect(aluno.fases).toBeUndefined();
      expect(aluno.totalQuestoesAtivas).toBe(4);
      expect(aluno.questoesConcluidas).toBe(3);
      expect(aluno.porcentagemConcluida).toBe(75);
      expect(aluno.porcentagemRestante).toBe(25);
    });

    it('deve contabilizar todas as repetições e erros cometidos pelo aluno via groupBy', async () => {
      (prisma.user.count as jest.Mock).mockResolvedValue(1);
      (prisma.user.findMany as jest.Mock).mockResolvedValue([
        { id: 'aluno-1', name: 'Diana Prince', email: 'diana@faculdade.edu', image: null },
      ]);
      (prisma.phase.findMany as jest.Mock).mockResolvedValue([
        {
          id: 'fase-1',
          icon: 'Network',
          questions: [{ id: 'q1', content: {} }],
        },
      ]);
      // Aluno errou q1 3 vezes antes de acertar na 4ª tentativa
      (prisma.submission.groupBy as jest.Mock).mockResolvedValue([
        {
          userId: 'aluno-1',
          questionId: 'q1',
          isCorrect: false,
          _count: { _all: 3 },
          _min: { createdAt: new Date('2026-09-20T10:00:00Z') },
          _max: { createdAt: new Date('2026-09-20T10:02:00Z') },
        },
        {
          userId: 'aluno-1',
          questionId: 'q1',
          isCorrect: true,
          _count: { _all: 1 },
          _min: { createdAt: new Date('2026-09-20T10:03:00Z') },
          _max: { createdAt: new Date('2026-09-20T10:03:00Z') },
        },
      ]);
      (prisma.$queryRaw as jest.Mock).mockResolvedValue([
        {
          total_students: 1,
          media_conclusao_turma: 100,
          concluidos_total: 1,
          nao_iniciados_total: 0,
        },
      ]);

      const result = await getStudentAnalyticsOverview();
      const aluno = result.students[0];

      expect(prisma.submission.findMany).not.toHaveBeenCalled();
      expect(aluno.fases).toBeUndefined();
      expect(aluno.totalErros).toBe(3);
      expect(aluno.acertosDePrimeira).toBe(0);
    });

    it('deve computar acertos de primeira quando a questão não possui erros prévios', async () => {
      (prisma.user.count as jest.Mock).mockResolvedValue(1);
      (prisma.user.findMany as jest.Mock).mockResolvedValue([
        { id: 'aluno-1', name: 'Eduardo M.', email: 'edu@faculdade.edu', image: null },
      ]);
      (prisma.phase.findMany as jest.Mock).mockResolvedValue([
        {
          id: 'fase-1',
          icon: 'Network',
          questions: [
            { id: 'q1', content: {} },
            { id: 'q2', content: {} },
          ],
        },
      ]);
      (prisma.submission.groupBy as jest.Mock).mockResolvedValue([
        {
          userId: 'aluno-1',
          questionId: 'q1',
          isCorrect: true,
          _count: { _all: 1 },
          _min: { createdAt: new Date('2026-09-20T10:00:00Z') },
          _max: { createdAt: new Date('2026-09-20T10:00:00Z') },
        },
        {
          userId: 'aluno-1',
          questionId: 'q2',
          isCorrect: false,
          _count: { _all: 1 },
          _min: { createdAt: new Date('2026-09-20T10:05:00Z') },
          _max: { createdAt: new Date('2026-09-20T10:05:00Z') },
        },
        {
          userId: 'aluno-1',
          questionId: 'q2',
          isCorrect: true,
          _count: { _all: 1 },
          _min: { createdAt: new Date('2026-09-20T10:06:00Z') },
          _max: { createdAt: new Date('2026-09-20T10:06:00Z') },
        },
      ]);
      (prisma.$queryRaw as jest.Mock).mockResolvedValue([
        {
          total_students: 1,
          media_conclusao_turma: 100,
          concluidos_total: 1,
          nao_iniciados_total: 0,
        },
      ]);

      const result = await getStudentAnalyticsOverview();
      const aluno = result.students[0];

      expect(aluno.questoesConcluidas).toBe(2);
      expect(aluno.acertosDePrimeira).toBe(1);
      expect(aluno.totalErros).toBe(1);
    });

    it('deve tratar adequadamente aluno sem submissões (não iniciado)', async () => {
      (prisma.user.count as jest.Mock).mockResolvedValue(1);
      (prisma.user.findMany as jest.Mock).mockResolvedValue([
        { id: 'aluno-inativo', name: 'Fernando Inativo', email: 'fernando@faculdade.edu', image: null },
      ]);
      (prisma.phase.findMany as jest.Mock).mockResolvedValue([
        {
          id: 'fase-1',
          icon: 'Network',
          questions: [{ id: 'q1', content: {} }],
        },
      ]);
      (prisma.submission.groupBy as jest.Mock).mockResolvedValue([]);
      (prisma.$queryRaw as jest.Mock).mockResolvedValue([
        {
          total_students: 1,
          media_conclusao_turma: 0,
          concluidos_total: 0,
          nao_iniciados_total: 1,
        },
      ]);

      const result = await getStudentAnalyticsOverview();
      const aluno = result.students[0];

      expect(aluno.fases).toBeUndefined();
      expect(aluno.questoesConcluidas).toBe(0);
      expect(aluno.porcentagemConcluida).toBe(0);
      expect(aluno.porcentagemRestante).toBe(100);
      expect(aluno.totalErros).toBe(0);
      expect(aluno.ultimaAtividade).toBeNull();
    });

    it('critério de não-cálculo de nota: o objeto retornado NÃO deve possuir nota/grade calculada nem fases', async () => {
      (prisma.user.count as jest.Mock).mockResolvedValue(1);
      (prisma.user.findMany as jest.Mock).mockResolvedValue([
        { id: 'aluno-1', name: 'Helena Costa', email: 'helena@faculdade.edu', image: null },
      ]);
      (prisma.phase.findMany as jest.Mock).mockResolvedValue([]);
      (prisma.submission.groupBy as jest.Mock).mockResolvedValue([]);
      (prisma.$queryRaw as jest.Mock).mockResolvedValue([
        {
          total_students: 1,
          media_conclusao_turma: 0,
          concluidos_total: 0,
          nao_iniciados_total: 1,
        },
      ]);

      const result = await getStudentAnalyticsOverview();
      const aluno = result.students[0] as unknown as Record<string, unknown>;

      expect(result.contentAnalytics).toBeUndefined();
      expect(aluno.fases).toBeUndefined();
      expect(aluno.nota).toBeUndefined();
      expect(aluno.grade).toBeUndefined();
      expect(aluno.score).toBeUndefined();
    });

    it('deve paginar server-side com page: 1, pageSize: 10 e total de 25 alunos (skip: 0, take: 10)', async () => {
      const page1Students = Array.from({ length: 10 }, (_, idx) => ({
        id: `aluno-${idx + 1}`,
        name: `Aluno ${String(idx + 1).padStart(2, '0')}`,
        email: `aluno${idx + 1}@faculdade.edu`,
        image: null,
      }));

      (prisma.user.count as jest.Mock).mockResolvedValue(25);
      (prisma.user.findMany as jest.Mock).mockResolvedValue(page1Students);
      (prisma.phase.findMany as jest.Mock).mockResolvedValue([
        { id: 'fase-1', icon: 'Network', questions: [{ id: 'q1', content: {} }] },
      ]);
      (prisma.submission.groupBy as jest.Mock).mockResolvedValue([]);
      (prisma.$queryRaw as jest.Mock).mockResolvedValue([
        {
          total_students: 25,
          media_conclusao_turma: 20,
          concluidos_total: 5,
          nao_iniciados_total: 10,
        },
      ]);

      const result = await getStudentAnalyticsOverview({ page: 1, pageSize: 10 });

      expect(prisma.user.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          skip: 0,
          take: 10,
        })
      );
      expect(prisma.submission.groupBy).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            userId: { in: page1Students.map((s) => s.id) },
          }),
        })
      );
      expect(prisma.submission.findMany).not.toHaveBeenCalled();
      expect(result.students).toHaveLength(10);
      expect(result.pagination).toEqual({
        page: 1,
        pageSize: 10,
        totalItems: 25,
        totalPages: 3,
      });
      expect(result.contentAnalytics).toBeUndefined();
      for (const aluno of result.students) {
        expect(aluno.fases).toBeUndefined();
      }
    });

    it('deve paginar page: 2, pageSize: 10 (skip: 10, take: 10) e não chamar $queryRaw quando includeKpis: false', async () => {
      const page2Students = Array.from({ length: 10 }, (_, idx) => ({
        id: `aluno-${idx + 11}`,
        name: `Aluno ${idx + 11}`,
        email: `aluno${idx + 11}@faculdade.edu`,
        image: null,
      }));

      (prisma.user.count as jest.Mock).mockResolvedValue(25);
      (prisma.user.findMany as jest.Mock).mockResolvedValue(page2Students);
      (prisma.phase.findMany as jest.Mock).mockResolvedValue([
        { id: 'fase-1', icon: 'Network', questions: [{ id: 'q1', content: {} }] },
      ]);
      (prisma.submission.groupBy as jest.Mock).mockResolvedValue([]);

      const result = await getStudentAnalyticsOverview({
        page: 2,
        pageSize: 10,
        status: 'todos',
        sortField: 'name',
        includeKpis: false,
      });

      expect(prisma.user.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          skip: 10,
          take: 10,
        })
      );
      expect(prisma.$queryRaw).not.toHaveBeenCalled();
      expect(prisma.submission.findMany).not.toHaveBeenCalled();
      expect(result.students).toHaveLength(10);
      expect(result.pagination).toEqual({
        page: 2,
        pageSize: 10,
        totalItems: 25,
        totalPages: 3,
      });
    });

    it('deve aplicar busca textual (search) server-side na listagem paginada', async () => {
      (prisma.user.count as jest.Mock).mockResolvedValue(1);
      (prisma.user.findMany as jest.Mock).mockResolvedValue([
        { id: 'aluno-ana', name: 'Ana Beatriz', email: 'ana.b@faculdade.edu', image: null },
      ]);
      (prisma.phase.findMany as jest.Mock).mockResolvedValue([
        { id: 'fase-1', icon: 'Network', questions: [{ id: 'q1', content: {} }] },
      ]);
      (prisma.submission.groupBy as jest.Mock).mockResolvedValue([]);
      (prisma.$queryRaw as jest.Mock).mockResolvedValue([
        {
          total_students: 10,
          media_conclusao_turma: 50,
          concluidos_total: 2,
          nao_iniciados_total: 3,
        },
      ]);

      const result = await getStudentAnalyticsOverview({
        search: 'Ana',
        page: 1,
        pageSize: 10,
      });

      expect(prisma.user.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            role: 'STUDENT',
            OR: expect.any(Array),
          }),
          skip: 0,
          take: 10,
        })
      );
      expect(prisma.submission.findMany).not.toHaveBeenCalled();
      expect(result.students).toHaveLength(1);
      expect(result.students[0].name).toBe('Ana Beatriz');
      expect(result.pagination).toEqual({
        page: 1,
        pageSize: 10,
        totalItems: 1,
        totalPages: 1,
      });
    });

    it.each(['em_andamento', 'concluidos', 'nao_iniciados'] as const)(
      'deve filtrar por status "%s" via $queryRaw paginada no banco',
      async (status) => {
        (prisma.phase.findMany as jest.Mock).mockResolvedValue([
          { id: 'fase-1', icon: 'Network', questions: [{ id: 'q1', content: {} }] },
        ]);
        // Primeira chamada $queryRaw: KPIs ou contagem/IDs paginados; retornamos linhas compatíveis
        (prisma.$queryRaw as jest.Mock).mockResolvedValue([
          {
            id: 'aluno-1',
            name: 'Aluno Filtrado',
            email: 'filtrado@faculdade.edu',
            image: null,
            total_count: 1,
            total_students: 10,
            media_conclusao_turma: 50,
            concluidos_total: 2,
            nao_iniciados_total: 3,
          },
        ]);
        (prisma.user.findMany as jest.Mock).mockResolvedValue([
          { id: 'aluno-1', name: 'Aluno Filtrado', email: 'filtrado@faculdade.edu', image: null },
        ]);
        (prisma.submission.groupBy as jest.Mock).mockResolvedValue([]);

        const result = await getStudentAnalyticsOverview({
          status,
          page: 1,
          pageSize: 10,
        });

        expect(prisma.$queryRaw).toHaveBeenCalled();
        expect(prisma.submission.findMany).not.toHaveBeenCalled();
        expect(result.contentAnalytics).toBeUndefined();
        expect(result.pagination?.page).toBe(1);
        expect(result.pagination?.pageSize).toBe(10);
      }
    );

    it.each([
      'porcentagemConcluida',
      'totalErros',
      'acertosDePrimeira',
      'ultimaAtividade',
    ] as const)(
      'deve ordenar por "%s" via $queryRaw paginada no banco',
      async (sortField) => {
        (prisma.phase.findMany as jest.Mock).mockResolvedValue([
          { id: 'fase-1', icon: 'Network', questions: [{ id: 'q1', content: {} }] },
        ]);
        (prisma.$queryRaw as jest.Mock).mockResolvedValue([
          {
            id: 'aluno-1',
            name: 'Aluno Ordenado',
            email: 'ordenado@faculdade.edu',
            image: null,
            total_count: 1,
            total_students: 5,
            media_conclusao_turma: 60,
            concluidos_total: 1,
            nao_iniciados_total: 1,
          },
        ]);
        (prisma.user.findMany as jest.Mock).mockResolvedValue([
          { id: 'aluno-1', name: 'Aluno Ordenado', email: 'ordenado@faculdade.edu', image: null },
        ]);
        (prisma.submission.groupBy as jest.Mock).mockResolvedValue([]);

        const result = await getStudentAnalyticsOverview({
          sortField,
          sortDirection: 'desc',
          page: 1,
          pageSize: 10,
        });

        expect(prisma.$queryRaw).toHaveBeenCalled();
        expect(prisma.submission.findMany).not.toHaveBeenCalled();
        expect(result.contentAnalytics).toBeUndefined();
        expect(result.pagination?.page).toBe(1);
        expect(result.pagination?.pageSize).toBe(10);
      }
    );

    it('deve ignorar erros e última atividade de fases ocultas (:oculta) e contabilizar aluno em naoIniciadosTotal (Issue #10 - Cenário 1)', async () => {
      (prisma.user.count as jest.Mock).mockResolvedValue(1);
      (prisma.user.findMany as jest.Mock).mockResolvedValue([
        { id: 'aluno-1', name: 'Ana Silva', email: 'ana@faculdade.edu', image: null },
      ]);
      (prisma.phase.findMany as jest.Mock).mockResolvedValue([
        {
          id: 'fase-oculta',
          icon: 'Network:oculta',
          questions: [{ id: 'q-oculta-1', content: {} }],
        },
        {
          id: 'fase-ativa',
          icon: 'Table2',
          questions: [{ id: 'q-ativa-1', content: {} }],
        },
      ]);
      // groupBy deve ser filtrado apenas por questões ativas (q-ativa-1), logo retorna []
      (prisma.submission.groupBy as jest.Mock).mockResolvedValue([]);
      (prisma.$queryRaw as jest.Mock).mockResolvedValue([
        {
          total_students: 1,
          media_conclusao_turma: 0,
          concluidos_total: 0,
          nao_iniciados_total: 1,
        },
      ]);

      const result = await getStudentAnalyticsOverview();
      const aluno = result.students[0];

      expect(prisma.submission.groupBy).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            questionId: { in: ['q-ativa-1'] },
          }),
        })
      );
      expect(prisma.submission.findMany).not.toHaveBeenCalled();
      expect(aluno.fases).toBeUndefined();
      expect(aluno.questoesConcluidas).toBe(0);
      expect(aluno.porcentagemConcluida).toBe(0);
      expect(aluno.totalErros).toBe(0);
      expect(aluno.ultimaAtividade).toBeNull();
      expect(result.naoIniciadosTotal).toBe(1);
    });

    it('deve desconsiderar erros e datas de questões ocultas (content.oculta) mantendo apenas métricas das questões ativas (Issue #10)', async () => {
      (prisma.user.count as jest.Mock).mockResolvedValue(1);
      (prisma.user.findMany as jest.Mock).mockResolvedValue([
        { id: 'aluno-1', name: 'Bruno Souza', email: 'bruno@faculdade.edu', image: null },
      ]);
      (prisma.phase.findMany as jest.Mock).mockResolvedValue([
        {
          id: 'fase-1',
          icon: 'Network',
          questions: [
            { id: 'q-visivel', content: {} },
            { id: 'q-oculta', content: { oculta: true } },
          ],
        },
      ]);
      // groupBy filtrado por ['q-visivel'] retorna apenas grupos da questão visível
      (prisma.submission.groupBy as jest.Mock).mockResolvedValue([
        {
          userId: 'aluno-1',
          questionId: 'q-visivel',
          isCorrect: false,
          _count: { _all: 1 },
          _min: { createdAt: new Date('2026-10-01T09:00:00Z') },
          _max: { createdAt: new Date('2026-10-01T09:00:00Z') },
        },
        {
          userId: 'aluno-1',
          questionId: 'q-visivel',
          isCorrect: true,
          _count: { _all: 1 },
          _min: { createdAt: new Date('2026-10-01T09:05:00Z') },
          _max: { createdAt: new Date('2026-10-01T09:05:00Z') },
        },
      ]);
      (prisma.$queryRaw as jest.Mock).mockResolvedValue([
        {
          total_students: 1,
          media_conclusao_turma: 100,
          concluidos_total: 1,
          nao_iniciados_total: 0,
        },
      ]);

      const result = await getStudentAnalyticsOverview();
      const aluno = result.students[0];

      expect(prisma.submission.groupBy).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            questionId: { in: ['q-visivel'] },
          }),
        })
      );
      expect(prisma.submission.findMany).not.toHaveBeenCalled();
      expect(aluno.fases).toBeUndefined();
      expect(aluno.questoesConcluidas).toBe(1);
      expect(aluno.totalQuestoesAtivas).toBe(1);
      expect(aluno.totalErros).toBe(1);
      expect(aluno.ultimaAtividade).toBe('2026-10-01T09:05:00.000Z');
      expect(result.naoIniciadosTotal).toBe(0);
    });
  });

  describe('getStudentDetailAnalytics()', () => {
    it('deve montar a estrutura hierárquica do Raio-X detalhando fases, status das questões e última resposta', async () => {
      (prisma.user.findUnique as jest.Mock).mockResolvedValue({
        id: 'aluno-1',
        name: 'Gabriela Ramos',
        email: 'gabi@faculdade.edu',
        role: 'STUDENT',
        image: null,
      });
      (prisma.phase.findMany as jest.Mock).mockResolvedValue([
        {
          id: 'fase-1',
          title: 'Dedução Básica',
          icon: 'Network',
          order: 0,
          questions: [
            { id: 'q-primeira', type: 'FORMALIZACAO', topic: 'Formalização', enunciado: 'Questão Fácil', order: 0, content: {} },
            { id: 'q-dificil', type: 'TABELA_VERDADE', topic: 'Tabela', enunciado: 'Questão Difícil', order: 1, content: {} },
            { id: 'q-pendente', type: 'DIAGRAMACAO', topic: 'Diagrama', enunciado: 'Questão Pendente', order: 2, content: {} },
            { id: 'q-virgem', type: 'FORMALIZACAO', topic: 'Formalização', enunciado: 'Questão Nunca Vista', order: 3, content: {} },
          ],
        },
      ]);
      (prisma.submission.findMany as jest.Mock).mockResolvedValue([
        // q-primeira: acerto direto
        { id: 's1', userId: 'aluno-1', questionId: 'q-primeira', isCorrect: true, answer: 'A ^ B', createdAt: new Date('2026-09-20T10:00:00Z') },
        // q-dificil: 2 erros e 1 acerto
        { id: 's2', userId: 'aluno-1', questionId: 'q-dificil', isCorrect: false, answer: ['V', 'F'], createdAt: new Date('2026-09-20T10:01:00Z') },
        { id: 's3', userId: 'aluno-1', questionId: 'q-dificil', isCorrect: false, answer: ['F', 'V'], createdAt: new Date('2026-09-20T10:02:00Z') },
        { id: 's4', userId: 'aluno-1', questionId: 'q-dificil', isCorrect: true, answer: ['V', 'V'], createdAt: new Date('2026-09-20T10:03:00Z') },
        // q-pendente: 1 erro e não concluiu
        { id: 's5', userId: 'aluno-1', questionId: 'q-pendente', isCorrect: false, answer: { f1: 'C' }, createdAt: new Date('2026-09-20T10:04:00Z') },
        // q-virgem: sem submissões
      ]);

      const detail = await getStudentDetailAnalytics('aluno-1');

      expect(prisma.submission.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            userId: 'aluno-1',
            questionId: { in: ['q-primeira', 'q-dificil', 'q-pendente', 'q-virgem'] },
          }),
        })
      );

      const fase = detail.fases[0];

      expect(fase.phaseId).toBe('fase-1');
      expect(fase.questoesConcluidas).toBe(2);
      expect(fase.totalQuestoes).toBe(4);

      const qPrimeira = fase.questoes.find((q) => q.questionId === 'q-primeira');
      const qDificil = fase.questoes.find((q) => q.questionId === 'q-dificil');
      const qPendente = fase.questoes.find((q) => q.questionId === 'q-pendente');
      const qVirgem = fase.questoes.find((q) => q.questionId === 'q-virgem');

      // Status esperados da SPEC-007
      expect(qPrimeira?.status).toBe('de_primeira');
      expect(qPrimeira?.errosCount).toBe(0);
      expect(qPrimeira?.ultimaResposta).toBe('A ^ B');

      expect(qDificil?.status).toBe('com_dificuldade');
      expect(qDificil?.errosCount).toBe(2);
      expect(qDificil?.ultimaResposta).toEqual(['V', 'V']);

      expect(qPendente?.status).toBe('pendente_com_erros');
      expect(qPendente?.errosCount).toBe(1);
      expect(qPendente?.ultimaResposta).toEqual({ f1: 'C' });

      expect(qVirgem?.status).toBe('nao_iniciada');
      expect(qVirgem?.errosCount).toBe(0);
    });

    it('deve ignorar erros e última atividade de questão oculta no cabeçalho do Raio-X mantendo coerência com as fases listadas (Issue #10 - Cenário 2)', async () => {
      (prisma.user.findUnique as jest.Mock).mockResolvedValue({
        id: 'aluno-1',
        name: 'Carlos Lima',
        email: 'carlos@faculdade.edu',
        role: 'STUDENT',
        image: null,
      });
      (prisma.phase.findMany as jest.Mock).mockResolvedValue([
        {
          id: 'fase-1',
          title: 'Fase 1',
          icon: 'Network',
          order: 0,
          questions: [
            { id: 'q1', type: 'FORMALIZACAO', topic: 'T1', enunciado: 'Q1 visível', order: 0, content: {} },
            { id: 'q2', type: 'FORMALIZACAO', topic: 'T2', enunciado: 'Q2 oculta', order: 1, content: { oculta: true } },
          ],
        },
      ]);
      (prisma.submission.findMany as jest.Mock).mockResolvedValue([
        { id: 's1', userId: 'aluno-1', questionId: 'q2', isCorrect: false, answer: 'A', createdAt: new Date('2026-10-02T12:00:00Z') },
        { id: 's2', userId: 'aluno-1', questionId: 'q2', isCorrect: false, answer: 'B', createdAt: new Date('2026-10-02T12:01:00Z') },
        { id: 's3', userId: 'aluno-1', questionId: 'q2', isCorrect: false, answer: 'C', createdAt: new Date('2026-10-02T12:02:00Z') },
      ]);

      const detail = await getStudentDetailAnalytics('aluno-1');
      const totalErrosNasFases = detail.fases
        .flatMap((f) => f.questoes)
        .reduce((acc, q) => acc + q.errosCount, 0);

      expect(detail.fases[0].questoes).toHaveLength(1);
      expect(detail.fases[0].questoes[0].status).toBe('nao_iniciada');
      expect(totalErrosNasFases).toBe(0);
      expect(detail.student.totalErros).toBe(0);
      expect(detail.student.ultimaAtividade).toBeNull();
    });

    it('deve ignorar erros e última atividade de fase oculta no Raio-X quando há atividade anterior em fase visível (Issue #10)', async () => {
      (prisma.user.findUnique as jest.Mock).mockResolvedValue({
        id: 'aluno-2',
        name: 'Diana Prince',
        email: 'diana@faculdade.edu',
        role: 'STUDENT',
        image: null,
      });
      (prisma.phase.findMany as jest.Mock).mockResolvedValue([
        {
          id: 'fase-visivel',
          title: 'Fase Visível',
          icon: 'Network',
          order: 0,
          questions: [
            { id: 'q-visivel', type: 'DIAGRAMACAO', topic: 'T1', enunciado: 'Visível', order: 0, content: {} },
          ],
        },
        {
          id: 'fase-oculta',
          title: 'Fase Oculta',
          icon: 'Table2:oculta',
          order: 1,
          questions: [
            { id: 'q-oculta', type: 'TABELA_VERDADE', topic: 'T2', enunciado: 'Oculta', order: 0, content: {} },
          ],
        },
      ]);
      (prisma.submission.findMany as jest.Mock).mockResolvedValue([
        { id: 's1', userId: 'aluno-2', questionId: 'q-visivel', isCorrect: false, answer: { f1: 'P' }, createdAt: new Date('2026-10-01T08:00:00Z') },
        { id: 's2', userId: 'aluno-2', questionId: 'q-visivel', isCorrect: true, answer: { f1: 'C' }, createdAt: new Date('2026-10-01T08:10:00Z') },
        { id: 's3', userId: 'aluno-2', questionId: 'q-oculta', isCorrect: false, answer: ['V'], createdAt: new Date('2026-10-10T18:00:00Z') },
        { id: 's4', userId: 'aluno-2', questionId: 'q-oculta', isCorrect: false, answer: ['F'], createdAt: new Date('2026-10-10T18:05:00Z') },
      ]);

      const detail = await getStudentDetailAnalytics('aluno-2');
      const totalErrosNasFases = detail.fases
        .flatMap((f) => f.questoes)
        .reduce((acc, q) => acc + q.errosCount, 0);

      expect(detail.fases).toHaveLength(1);
      expect(totalErrosNasFases).toBe(1);
      expect(detail.student.totalErros).toBe(1);
      expect(detail.student.ultimaAtividade).toBe('2026-10-01T08:10:00.000Z');
    });

    it('deve retornar answerContext para DIAGRAMACAO e MULTIPLA_ESCOLHA e undefined para FORMALIZACAO e TABELA_VERDADE mantendo ultimaResposta bruto', async () => {
      const frases = [{ id: 's1', texto: 'Chove' }, { id: 'f_abc123', texto: 'Molha' }];
      const opcoes = [{ id: 'opt_1', texto: 'Tautologia' }, { id: 'opt_2', texto: 'Contradição' }];

      (prisma.user.findUnique as jest.Mock).mockResolvedValue({
        id: 'aluno-1',
        name: 'Ana Silva',
        email: 'ana@faculdade.edu',
        role: 'STUDENT',
        image: null,
      });
      (prisma.phase.findMany as jest.Mock).mockResolvedValue([
        {
          id: 'fase-1',
          title: 'Fase 1',
          icon: 'Network',
          order: 0,
          questions: [
            { id: 'q-diag', type: 'DIAGRAMACAO', topic: 'T1', enunciado: 'Diag', order: 0, content: { frases } },
            { id: 'q-me', type: 'MULTIPLA_ESCOLHA', topic: 'T2', enunciado: 'ME', order: 1, content: { opcoes } },
            { id: 'q-form', type: 'FORMALIZACAO', topic: 'T3', enunciado: 'Form', order: 2, content: {} },
            { id: 'q-tv', type: 'TABELA_VERDADE', topic: 'T4', enunciado: 'TV', order: 3, content: { expressao: 'P ∧ Q' } },
          ],
        },
      ]);
      (prisma.submission.findMany as jest.Mock).mockResolvedValue([
        { id: 's1', userId: 'aluno-1', questionId: 'q-diag', isCorrect: false, answer: { s1: 'P', f_abc123: 'C' }, createdAt: new Date('2026-10-01T10:00:00Z') },
        { id: 's2', userId: 'aluno-1', questionId: 'q-me', isCorrect: true, answer: 'opt_1', createdAt: new Date('2026-10-01T10:01:00Z') },
        { id: 's3', userId: 'aluno-1', questionId: 'q-form', isCorrect: true, answer: 'P ∧ Q', createdAt: new Date('2026-10-01T10:02:00Z') },
        { id: 's4', userId: 'aluno-1', questionId: 'q-tv', isCorrect: true, answer: ['V', 'F', 'F', 'F'], createdAt: new Date('2026-10-01T10:03:00Z') },
      ]);

      const detail = await getStudentDetailAnalytics('aluno-1');
      const questoes = detail.fases[0].questoes;

      expect(questoes.find((q) => q.questionId === 'q-diag')?.answerContext).toEqual({ frases });
      expect(questoes.find((q) => q.questionId === 'q-diag')?.ultimaResposta).toEqual({ s1: 'P', f_abc123: 'C' });
      expect(questoes.find((q) => q.questionId === 'q-me')?.answerContext).toEqual({ opcoes });
      expect(questoes.find((q) => q.questionId === 'q-me')?.ultimaResposta).toBe('opt_1');
      expect(questoes.find((q) => q.questionId === 'q-form')?.answerContext).toBeUndefined();
      expect(questoes.find((q) => q.questionId === 'q-tv')?.answerContext).toBeUndefined();
    });
  });
});

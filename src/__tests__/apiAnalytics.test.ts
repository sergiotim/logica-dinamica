jest.mock('next-auth', () => ({
  getServerSession: jest.fn(),
}));

jest.mock('@/lib/auth', () => ({
  authOptions: {},
}));

jest.mock('@/lib/analytics', () => ({
  getStudentAnalyticsOverview: jest.fn(),
  getContentAnalyticsOverview: jest.fn(),
  getQuestionDetailAnalytics: jest.fn(),
}));

jest.mock('next/server', () => ({
  NextResponse: {
    json: jest.fn((data, init) => ({
      status: init?.status || 200,
      json: async () => data,
    })),
  },
}));

import { GET as GET_STUDENTS } from '@/app/api/analytics/students/route';
import { GET as GET_CONTENT } from '@/app/api/analytics/content/route';
import { GET as GET_QUESTION } from '@/app/api/analytics/questions/[id]/route';
import {
  getStudentAnalyticsOverview,
  getContentAnalyticsOverview,
  getQuestionDetailAnalytics,
} from '@/lib/analytics';
import { getServerSession } from 'next-auth';
import type {
  StudentAnalyticsOverviewData,
  ContentAnalyticsOverviewData,
  QuestionDetailData,
} from '@/types';

describe('Analytics Route Handlers (Issue #15 / SPEC-010)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.TEACHER_EMAILS = 'professor@faculdade.edu';
  });

  describe('GET /api/analytics/students', () => {
    it('deve retornar 401 Unauthorized se o usuário não estiver autenticado', async () => {
      (getServerSession as jest.Mock).mockResolvedValue(null);

      const mockReq = {
        url: 'http://localhost/api/analytics/students?page=1&pageSize=10',
      } as Request;
      const res = await GET_STUDENTS(mockReq);

      expect(res.status).toBe(401);
      const data = await res.json();
      expect(data.error).toMatch(/Não autenticado/i);
    });

    it('deve retornar 403 Forbidden se role !== TEACHER e email não estiver em TEACHER_EMAILS', async () => {
      (getServerSession as jest.Mock).mockResolvedValue({
        user: { email: 'aluno@faculdade.edu', role: 'STUDENT' },
      });

      const mockReq = {
        url: 'http://localhost/api/analytics/students?page=1&pageSize=10',
      } as Request;
      const res = await GET_STUDENTS(mockReq);

      expect(res.status).toBe(403);
      const data = await res.json();
      expect(data.error).toMatch(/Acesso restrito a professores/i);
    });

    it('deve retornar 200 OK e repassar query params sanitizados para getStudentAnalyticsOverview', async () => {
      (getServerSession as jest.Mock).mockResolvedValue({
        user: { email: 'professor@faculdade.edu', role: 'TEACHER' },
      });

      const mockOverview: StudentAnalyticsOverviewData = {
        totalStudents: 1,
        mediaConclusaoTurma: 100,
        concluidosTotal: 1,
        naoIniciadosTotal: 0,
        students: [
          {
            id: 'student-1',
            name: 'Alice',
            email: 'alice@faculdade.edu',
            questoesConcluidas: 2,
            totalQuestoesAtivas: 2,
            porcentagemConcluida: 100,
            porcentagemRestante: 0,
            totalErros: 0,
            acertosDePrimeira: 2,
            ultimaAtividade: '2026-10-18T10:00:00.000Z',
          },
        ],
        pagination: {
          page: 2,
          pageSize: 25,
          totalItems: 30,
          totalPages: 2,
        },
      };

      (getStudentAnalyticsOverview as jest.Mock).mockResolvedValue(mockOverview);

      const mockReq = {
        url: 'http://localhost/api/analytics/students?page=2&pageSize=25&search=%20alice%20&status=concluidos&sortField=porcentagemConcluida&sortDirection=asc&includeKpis=false',
      } as Request;
      const res = await GET_STUDENTS(mockReq);

      expect(res.status).toBe(200);
      expect(getStudentAnalyticsOverview).toHaveBeenCalledWith({
        page: 2,
        pageSize: 25,
        search: 'alice',
        status: 'concluidos',
        sortField: 'porcentagemConcluida',
        sortDirection: 'asc',
        includeKpis: false,
      });

      const data = await res.json();
      expect(data.students).toHaveLength(1);
      expect(data.pagination?.page).toBe(2);
    });

    it('deve sanitizar query params inválidos com valores seguros ao chamar getStudentAnalyticsOverview', async () => {
      (getServerSession as jest.Mock).mockResolvedValue({
        user: { email: 'professor@faculdade.edu', role: 'TEACHER' },
      });

      (getStudentAnalyticsOverview as jest.Mock).mockResolvedValue({
        totalStudents: 0,
        mediaConclusaoTurma: 0,
        concluidosTotal: 0,
        naoIniciadosTotal: 0,
        students: [],
      });

      const mockReq = {
        url: 'http://localhost/api/analytics/students?page=-5&pageSize=9999&status=invalido&sortField=hack&sortDirection=sideways&includeKpis=true',
      } as Request;
      const res = await GET_STUDENTS(mockReq);

      expect(res.status).toBe(200);
      const calledArgs = (getStudentAnalyticsOverview as jest.Mock).mock.calls[0][0];
      expect(calledArgs.page).toBeGreaterThanOrEqual(1);
      expect(calledArgs.pageSize).toBeLessThanOrEqual(100);
      expect(calledArgs.status).toBe('todos');
      expect(calledArgs.sortField).toBe('name');
      expect(calledArgs.sortDirection).toBe('asc');
      expect(calledArgs.includeKpis).toBe(true);
    });

    it('deve retornar 500 em erro interno', async () => {
      (getServerSession as jest.Mock).mockResolvedValue({
        user: { email: 'professor@faculdade.edu', role: 'TEACHER' },
      });

      (getStudentAnalyticsOverview as jest.Mock).mockRejectedValue(
        new Error('Falha de conexão com o banco')
      );

      const mockReq = {
        url: 'http://localhost/api/analytics/students',
      } as Request;
      const res = await GET_STUDENTS(mockReq);

      expect(res.status).toBe(500);
      const data = await res.json();
      expect(data.error).toMatch(/Falha de conexão/i);
    });
  });

  describe('GET /api/analytics/content', () => {
    it('deve retornar 401 Unauthorized se o usuário não estiver autenticado', async () => {
      (getServerSession as jest.Mock).mockResolvedValue(null);

      const mockReq = {
        url: 'http://localhost/api/analytics/content',
      } as Request;
      const res = await GET_CONTENT(mockReq);

      expect(res.status).toBe(401);
      const data = await res.json();
      expect(data.error).toMatch(/Não autenticado/i);
    });

    it('deve retornar 403 Forbidden se o usuário autenticado não for professor', async () => {
      (getServerSession as jest.Mock).mockResolvedValue({
        user: { email: 'aluno@faculdade.edu', role: 'STUDENT' },
      });

      const mockReq = {
        url: 'http://localhost/api/analytics/content',
      } as Request;
      const res = await GET_CONTENT(mockReq);

      expect(res.status).toBe(403);
      const data = await res.json();
      expect(data.error).toMatch(/Acesso restrito a professores/i);
    });

    it('deve retornar 200 OK e repassar query params sanitizados para getContentAnalyticsOverview', async () => {
      (getServerSession as jest.Mock).mockResolvedValue({
        user: { email: 'professor@faculdade.edu', role: 'TEACHER' },
      });

      const mockContent: ContentAnalyticsOverviewData = {
        globalFirstTryRate: 75,
        totalQuestionsActive: 12,
        hardestPhase: null,
        easiestPhase: null,
        criticalQuestion: null,
        phases: [],
        questions: [],
        phasesPagination: {
          page: 1,
          pageSize: 6,
          totalItems: 10,
          totalPages: 2,
        },
        questionsPagination: {
          page: 2,
          pageSize: 25,
          totalItems: 25,
          totalPages: 2,
        },
      };

      (getContentAnalyticsOverview as jest.Mock).mockResolvedValue(mockContent);

      const mockReq = {
        url: 'http://localhost/api/analytics/content?phasePage=1&phasePageSize=6&questionPage=2&questionPageSize=25&phaseId=phase-1&lens=gargalos&type=formalizacao&search=%20predicado%20',
      } as Request;
      const res = await GET_CONTENT(mockReq);

      expect(res.status).toBe(200);
      expect(getContentAnalyticsOverview).toHaveBeenCalledWith({
        phasePage: 1,
        phasePageSize: 6,
        questionPage: 2,
        questionPageSize: 25,
        phaseId: 'phase-1',
        lens: 'gargalos',
        type: 'formalizacao',
        search: 'predicado',
      });

      const data = await res.json();
      expect(data.globalFirstTryRate).toBe(75);
      expect(data.questionsPagination?.page).toBe(2);
    });

    it('deve sanitizar query params inválidos ao chamar getContentAnalyticsOverview', async () => {
      (getServerSession as jest.Mock).mockResolvedValue({
        user: { email: 'professor@faculdade.edu', role: 'TEACHER' },
      });

      (getContentAnalyticsOverview as jest.Mock).mockResolvedValue({
        globalFirstTryRate: 0,
        totalQuestionsActive: 0,
        hardestPhase: null,
        easiestPhase: null,
        criticalQuestion: null,
        phases: [],
        questions: [],
      });

      const mockReq = {
        url: 'http://localhost/api/analytics/content?phasePage=0&phasePageSize=500&questionPage=-1&questionPageSize=0&lens=desconhecida',
      } as Request;
      const res = await GET_CONTENT(mockReq);

      expect(res.status).toBe(200);
      const calledArgs = (getContentAnalyticsOverview as jest.Mock).mock.calls[0][0];
      expect(calledArgs.phasePage).toBeGreaterThanOrEqual(1);
      expect(calledArgs.phasePageSize).toBeLessThanOrEqual(100);
      expect(calledArgs.questionPage).toBeGreaterThanOrEqual(1);
      expect(calledArgs.questionPageSize).toBeGreaterThanOrEqual(1);
      expect(calledArgs.lens).not.toBe('desconhecida');
    });

    it('deve retornar 500 em erro interno', async () => {
      (getServerSession as jest.Mock).mockResolvedValue({
        user: { email: 'professor@faculdade.edu', role: 'TEACHER' },
      });

      (getContentAnalyticsOverview as jest.Mock).mockRejectedValue(
        new Error('Erro inesperado ao agregar conteúdo')
      );

      const mockReq = {
        url: 'http://localhost/api/analytics/content',
      } as Request;
      const res = await GET_CONTENT(mockReq);

      expect(res.status).toBe(500);
      const data = await res.json();
      expect(data.error).toMatch(/Erro inesperado/i);
    });
  });

  describe('GET /api/analytics/questions/[id]', () => {
    it('deve retornar 401 Unauthorized se o usuário não estiver autenticado', async () => {
      (getServerSession as jest.Mock).mockResolvedValue(null);

      const mockReq = {} as Request;
      const res = await GET_QUESTION(mockReq, { params: Promise.resolve({ id: 'q-1' }) });

      expect(res.status).toBe(401);
      const data = await res.json();
      expect(data.error).toMatch(/Não autenticado/i);
    });

    it('deve retornar 403 Forbidden se o usuário autenticado não for professor', async () => {
      (getServerSession as jest.Mock).mockResolvedValue({
        user: { email: 'aluno@faculdade.edu', role: 'STUDENT' },
      });

      const mockReq = {} as Request;
      const res = await GET_QUESTION(mockReq, { params: Promise.resolve({ id: 'q-1' }) });

      expect(res.status).toBe(403);
      const data = await res.json();
      expect(data.error).toMatch(/Acesso restrito a professores/i);
    });

    it('deve retornar 200 OK com QuestionDetailData chamando getQuestionDetailAnalytics("q-1")', async () => {
      (getServerSession as jest.Mock).mockResolvedValue({
        user: { email: 'professor@faculdade.edu', role: 'TEACHER' },
      });

      const mockQuestionDetail: QuestionDetailData = {
        question: {
          questionId: 'q-1',
          phaseId: 'phase-1',
          phaseTitle: 'Fase 1',
          phaseOrder: 1,
          questionOrder: 1,
          enunciado: 'Formalize: Se chove, a rua molha',
          topico: 'Condicional',
          tipo: 'formalizacao',
          totalStudents: 10,
          attemptedCount: 8,
          resolvedCount: 7,
          firstTryCount: 5,
          completedWithErrorsCount: 2,
          stuckCount: 1,
          notStartedCount: 2,
          completionRate: 70,
          firstTryRate: 50,
          failureRate: 30,
          stuckRate: 10,
          avgAttemptsToSuccess: 1.4,
          totalAttempts: 12,
          totalErrors: 5,
          rapidGuessCount: 0,
          difficultyScore: 35,
          difficultyLevel: 'moderada',
        },
        topErrors: [
          {
            answer: 'P ∧ Q',
            count: 3,
            percentage: 60,
          },
        ],
        studentBreakdown: [
          {
            studentId: 'student-1',
            name: 'Alice',
            email: 'alice@faculdade.edu',
            status: 'de_primeira',
            errosCount: 0,
            tentativasTotal: 1,
            ultimaResposta: 'P → Q',
            hasRapidGuess: false,
          },
        ],
      };

      (getQuestionDetailAnalytics as jest.Mock).mockResolvedValue(mockQuestionDetail);

      const mockReq = {} as Request;
      const res = await GET_QUESTION(mockReq, { params: Promise.resolve({ id: 'q-1' }) });

      expect(res.status).toBe(200);
      expect(getQuestionDetailAnalytics).toHaveBeenCalledWith('q-1');
      const data = await res.json();
      expect(data.question.questionId).toBe('q-1');
      expect(data.topErrors).toHaveLength(1);
      expect(data.studentBreakdown).toHaveLength(1);
    });

    it('deve retornar 404 quando erro incluir "não encontrada"', async () => {
      (getServerSession as jest.Mock).mockResolvedValue({
        user: { email: 'professor@faculdade.edu', role: 'TEACHER' },
      });

      (getQuestionDetailAnalytics as jest.Mock).mockRejectedValue(
        new Error('Questão não encontrada para o id: q-999')
      );

      const mockReq = {} as Request;
      const res = await GET_QUESTION(mockReq, { params: Promise.resolve({ id: 'q-999' }) });

      expect(res.status).toBe(404);
      const data = await res.json();
      expect(data.error).toMatch(/não encontrada/i);
    });

    it('deve retornar 500 em erro interno', async () => {
      (getServerSession as jest.Mock).mockResolvedValue({
        user: { email: 'professor@faculdade.edu', role: 'TEACHER' },
      });

      (getQuestionDetailAnalytics as jest.Mock).mockRejectedValue(
        new Error('Falha interna ao buscar detalhes da questão')
      );

      const mockReq = {} as Request;
      const res = await GET_QUESTION(mockReq, { params: Promise.resolve({ id: 'q-1' }) });

      expect(res.status).toBe(500);
      const data = await res.json();
      expect(data.error).toMatch(/Falha interna/i);
    });
  });
});

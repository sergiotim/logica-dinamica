jest.mock('next-auth', () => ({
  getServerSession: jest.fn(),
}));

jest.mock('@/lib/auth', () => ({
  authOptions: {},
}));

jest.mock('@/lib/analytics', () => ({
  getStudentAnalyticsOverview: jest.fn(),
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
import { getStudentAnalyticsOverview } from '@/lib/analytics';
import { getServerSession } from 'next-auth';
import type { StudentAnalyticsOverviewData } from '@/types';

describe('Student Analytics Route Handler (Issue #15 / SPEC-010)', () => {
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
});

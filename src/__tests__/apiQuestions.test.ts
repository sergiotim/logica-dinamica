jest.mock('next-auth', () => ({
  getServerSession: jest.fn(),
}));

jest.mock('@/lib/auth', () => ({
  authOptions: {},
}));

jest.mock('@/lib/db', () => {
  class PhaseNotFoundError extends Error {
    constructor(message = 'Fase não encontrada.') {
      super(message);
      this.name = 'PhaseNotFoundError';
    }
  }
  class QuestionNotFoundError extends Error {
    constructor(message = 'Questão não encontrada.') {
      super(message);
      this.name = 'QuestionNotFoundError';
    }
  }
  class DuplicateQuestionError extends Error {
    constructor(message = 'Já existe uma questão com este identificador.') {
      super(message);
      this.name = 'DuplicateQuestionError';
    }
  }
  return {
    createQuestionInDb: jest.fn(),
    updateQuestionInDb: jest.fn(),
    getQuestionDeletionImpact: jest.fn(),
    deleteQuestionFromDb: jest.fn(),
    reorderQuestionsInDb: jest.fn(),
    PhaseNotFoundError,
    QuestionNotFoundError,
    DuplicateQuestionError,
  };
});

jest.mock('next/server', () => ({
  NextResponse: {
    json: jest.fn((data, init) => ({
      status: init?.status || 200,
      json: async () => data,
    })),
  },
}));

import { POST as postQuestion } from '@/app/api/phases/[id]/questions/route';
import { PATCH as patchReorderQuestions } from '@/app/api/phases/[id]/questions/reorder/route';
import { PATCH as patchQuestion, DELETE as deleteQuestion } from '@/app/api/questions/[id]/route';
import { GET as getQuestionImpact } from '@/app/api/questions/[id]/impact/route';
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
import { getServerSession } from 'next-auth';

describe('Rotas Granulares de Questões (ADR-003 / Issue #6)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.TEACHER_EMAILS = 'prof@teste.com';
  });

  const validQuestion = {
    id: 'q-1',
    tipo: 'diagramacao',
    topico: 'Argumentos',
    enunciado: 'Classifique as frases.',
    frases: [
      { id: 'f1', texto: 'Premissa' },
      { id: 'f2', texto: 'Conclusão' },
    ],
    resposta_esperada: { f1: 'P', f2: 'C' },
  };

  describe('POST /api/phases/[id]/questions', () => {
    it('retorna 403 se o usuário não for professor', async () => {
      (getServerSession as jest.Mock).mockResolvedValue({
        user: { email: 'aluno@teste.com', role: 'STUDENT' },
      });

      const mockReq = { json: async () => ({ question: validQuestion }) } as unknown as Request;
      const res = await postQuestion(mockReq, { params: Promise.resolve({ id: 'fase-1' }) });
      expect(res.status).toBe(403);
      expect(createQuestionInDb).not.toHaveBeenCalled();
    });

    it('retorna 400 se o payload da questão estiver ausente ou inválido', async () => {
      (getServerSession as jest.Mock).mockResolvedValue({
        user: { email: 'prof@teste.com', role: 'TEACHER' },
      });

      const invalidBodies = [
        {},
        { question: null },
        { question: { id: '', tipo: 'diagramacao', topico: 'T', enunciado: 'E' } },
        { question: { id: 'q-1', tipo: '', topico: 'T', enunciado: 'E' } },
        { question: { id: 'q-1', tipo: 'diagramacao', topico: 123, enunciado: 'E' } },
        { question: { id: 'q-1', tipo: 'diagramacao', topico: 'T', enunciado: '   ' } },
      ];

      for (const body of invalidBodies) {
        const mockReq = { json: async () => body } as unknown as Request;
        const res = await postQuestion(mockReq, { params: Promise.resolve({ id: 'fase-1' }) });
        expect(res.status).toBe(400);
      }

      expect(createQuestionInDb).not.toHaveBeenCalled();
    });

    it('cria 1 questão na fase alvo e retorna 201', async () => {
      (getServerSession as jest.Mock).mockResolvedValue({
        user: { email: 'prof@teste.com', role: 'TEACHER' },
      });
      (createQuestionInDb as jest.Mock).mockResolvedValue({
        questionId: 'q-1',
        phaseId: 'fase-1',
        order: 3,
      });

      const mockReq = { json: async () => ({ question: validQuestion }) } as unknown as Request;
      const res = await postQuestion(mockReq, { params: Promise.resolve({ id: 'fase-1' }) });
      expect(res.status).toBe(201);
      const json = await res.json();
      expect(json).toEqual({
        success: true,
        questionId: 'q-1',
        phaseId: 'fase-1',
        order: 3,
      });
      expect(createQuestionInDb).toHaveBeenCalledWith('fase-1', validQuestion);
    });

    it('retorna 404 quando PhaseNotFoundError é lançado', async () => {
      (getServerSession as jest.Mock).mockResolvedValue({
        user: { email: 'prof@teste.com', role: 'TEACHER' },
      });
      (createQuestionInDb as jest.Mock).mockRejectedValue(new PhaseNotFoundError());

      const mockReq = { json: async () => ({ question: validQuestion }) } as unknown as Request;
      const res = await postQuestion(mockReq, { params: Promise.resolve({ id: 'fase-404' }) });
      expect(res.status).toBe(404);
    });

    it('retorna 409 quando DuplicateQuestionError é lançado', async () => {
      (getServerSession as jest.Mock).mockResolvedValue({
        user: { email: 'prof@teste.com', role: 'TEACHER' },
      });
      (createQuestionInDb as jest.Mock).mockRejectedValue(new DuplicateQuestionError());

      const mockReq = { json: async () => ({ question: validQuestion }) } as unknown as Request;
      const res = await postQuestion(mockReq, { params: Promise.resolve({ id: 'fase-1' }) });
      expect(res.status).toBe(409);
    });

    it('retorna 500 em falha inesperada', async () => {
      (getServerSession as jest.Mock).mockResolvedValue({
        user: { email: 'prof@teste.com', role: 'TEACHER' },
      });
      (createQuestionInDb as jest.Mock).mockRejectedValue(new Error('Erro Neon'));

      const mockReq = { json: async () => ({ question: validQuestion }) } as unknown as Request;
      const res = await postQuestion(mockReq, { params: Promise.resolve({ id: 'fase-1' }) });
      expect(res.status).toBe(500);
    });
  });

  describe('PATCH /api/questions/[id]', () => {
    it('retorna 403 se o usuário não for professor', async () => {
      (getServerSession as jest.Mock).mockResolvedValue({
        user: { email: 'aluno@teste.com', role: 'STUDENT' },
      });

      const mockReq = { json: async () => ({ question: validQuestion }) } as unknown as Request;
      const res = await patchQuestion(mockReq, { params: Promise.resolve({ id: 'q-1' }) });
      expect(res.status).toBe(403);
      expect(updateQuestionInDb).not.toHaveBeenCalled();
    });

    it('retorna 400 se question estiver inválida ou id da rota divergir do payload', async () => {
      (getServerSession as jest.Mock).mockResolvedValue({
        user: { email: 'prof@teste.com', role: 'TEACHER' },
      });

      const invalidCases = [
        { id: 'q-1', body: {} },
        { id: 'q-1', body: { question: { ...validQuestion, id: 'q-2' } } },
        { id: 'q-1', body: { question: { ...validQuestion, enunciado: '   ' } } },
        { id: 'q-1', body: { question: { ...validQuestion, tipo: '' } } },
      ];

      for (const item of invalidCases) {
        const mockReq = { json: async () => item.body } as unknown as Request;
        const res = await patchQuestion(mockReq, { params: Promise.resolve({ id: item.id }) });
        expect(res.status).toBe(400);
      }

      expect(updateQuestionInDb).not.toHaveBeenCalled();
    });

    it('atualiza apenas a questão alvo e retorna 200', async () => {
      (getServerSession as jest.Mock).mockResolvedValue({
        user: { email: 'prof@teste.com', role: 'TEACHER' },
      });
      (updateQuestionInDb as jest.Mock).mockResolvedValue(undefined);

      const edited = { ...validQuestion, enunciado: 'Editada', oculta: true };
      const mockReq = { json: async () => ({ question: edited }) } as unknown as Request;
      const res = await patchQuestion(mockReq, { params: Promise.resolve({ id: 'q-1' }) });
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json).toEqual({ success: true, questionId: 'q-1' });
      expect(updateQuestionInDb).toHaveBeenCalledWith(edited);
    });

    it('retorna 404 quando QuestionNotFoundError é lançado', async () => {
      (getServerSession as jest.Mock).mockResolvedValue({
        user: { email: 'prof@teste.com', role: 'TEACHER' },
      });
      (updateQuestionInDb as jest.Mock).mockRejectedValue(new QuestionNotFoundError());

      const mockReq = { json: async () => ({ question: validQuestion }) } as unknown as Request;
      const res = await patchQuestion(mockReq, { params: Promise.resolve({ id: 'q-1' }) });
      expect(res.status).toBe(404);
    });

    it('retorna 500 em erro inesperado', async () => {
      (getServerSession as jest.Mock).mockResolvedValue({
        user: { email: 'prof@teste.com', role: 'TEACHER' },
      });
      (updateQuestionInDb as jest.Mock).mockRejectedValue(new Error('Falha DB'));

      const mockReq = { json: async () => ({ question: validQuestion }) } as unknown as Request;
      const res = await patchQuestion(mockReq, { params: Promise.resolve({ id: 'q-1' }) });
      expect(res.status).toBe(500);
    });
  });

  describe('GET /api/questions/[id]/impact', () => {
    it('retorna 403 se o usuário não for professor', async () => {
      (getServerSession as jest.Mock).mockResolvedValue({
        user: { email: 'aluno@teste.com', role: 'STUDENT' },
      });

      const res = await getQuestionImpact({} as Request, { params: Promise.resolve({ id: 'q-1' }) });
      expect(res.status).toBe(403);
      expect(getQuestionDeletionImpact).not.toHaveBeenCalled();
    });

    it('retorna 404 se a questão não existir no banco', async () => {
      (getServerSession as jest.Mock).mockResolvedValue({
        user: { email: 'prof@teste.com', role: 'TEACHER' },
      });
      (getQuestionDeletionImpact as jest.Mock).mockResolvedValue(null);

      const res = await getQuestionImpact({} as Request, { params: Promise.resolve({ id: 'q-404' }) });
      expect(res.status).toBe(404);
    });

    it('retorna 200 com a contagem de submissões e alunos afetados', async () => {
      (getServerSession as jest.Mock).mockResolvedValue({
        user: { email: 'prof@teste.com', role: 'TEACHER' },
      });
      (getQuestionDeletionImpact as jest.Mock).mockResolvedValue({
        questionId: 'q-1',
        submissionsCount: 7,
        studentsAffectedCount: 3,
      });

      const res = await getQuestionImpact({} as Request, { params: Promise.resolve({ id: 'q-1' }) });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({
        questionId: 'q-1',
        submissionsCount: 7,
        studentsAffectedCount: 3,
      });
    });

    it('retorna 500 em erro inesperado', async () => {
      (getServerSession as jest.Mock).mockResolvedValue({
        user: { email: 'prof@teste.com', role: 'TEACHER' },
      });
      (getQuestionDeletionImpact as jest.Mock).mockRejectedValue(new Error('Erro Neon'));

      const res = await getQuestionImpact({} as Request, { params: Promise.resolve({ id: 'q-1' }) });
      expect(res.status).toBe(500);
    });
  });

  describe('DELETE /api/questions/[id]', () => {
    it('retorna 403 se o usuário não for professor', async () => {
      (getServerSession as jest.Mock).mockResolvedValue({
        user: { email: 'aluno@teste.com', role: 'STUDENT' },
      });

      const res = await deleteQuestion({} as Request, { params: Promise.resolve({ id: 'q-1' }) });
      expect(res.status).toBe(403);
      expect(deleteQuestionFromDb).not.toHaveBeenCalled();
    });

    it('retorna 400 se o identificador da questão estiver vazio', async () => {
      (getServerSession as jest.Mock).mockResolvedValue({
        user: { email: 'prof@teste.com', role: 'TEACHER' },
      });

      const res = await deleteQuestion({} as Request, { params: Promise.resolve({ id: '   ' }) });
      expect(res.status).toBe(400);
      expect(deleteQuestionFromDb).not.toHaveBeenCalled();
    });

    it('exclui a questão via deleteQuestionFromDb e retorna 200', async () => {
      (getServerSession as jest.Mock).mockResolvedValue({
        user: { email: 'prof@teste.com', role: 'TEACHER' },
      });
      (deleteQuestionFromDb as jest.Mock).mockResolvedValue({
        deletedId: 'q-1',
        phaseId: 'fase-1',
      });

      const res = await deleteQuestion({} as Request, { params: Promise.resolve({ id: 'q-1' }) });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({
        success: true,
        deletedId: 'q-1',
        phaseId: 'fase-1',
      });
      expect(deleteQuestionFromDb).toHaveBeenCalledWith('q-1');
    });

    it('retorna 404 quando QuestionNotFoundError é lançado', async () => {
      (getServerSession as jest.Mock).mockResolvedValue({
        user: { email: 'prof@teste.com', role: 'TEACHER' },
      });
      (deleteQuestionFromDb as jest.Mock).mockRejectedValue(new QuestionNotFoundError());

      const res = await deleteQuestion({} as Request, { params: Promise.resolve({ id: 'q-404' }) });
      expect(res.status).toBe(404);
    });

    it('retorna 500 em erro inesperado', async () => {
      (getServerSession as jest.Mock).mockResolvedValue({
        user: { email: 'prof@teste.com', role: 'TEACHER' },
      });
      (deleteQuestionFromDb as jest.Mock).mockRejectedValue(new Error('Falha DB'));

      const res = await deleteQuestion({} as Request, { params: Promise.resolve({ id: 'q-1' }) });
      expect(res.status).toBe(500);
    });
  });

  describe('PATCH /api/phases/[id]/questions/reorder', () => {
    it('retorna 403 se o usuário não for professor', async () => {
      (getServerSession as jest.Mock).mockResolvedValue({
        user: { email: 'aluno@teste.com', role: 'STUDENT' },
      });

      const mockReq = { json: async () => ({ orderedIds: ['q-2', 'q-1'] }) } as unknown as Request;
      const res = await patchReorderQuestions(mockReq, {
        params: Promise.resolve({ id: 'fase-1' }),
      });
      expect(res.status).toBe(403);
      expect(reorderQuestionsInDb).not.toHaveBeenCalled();
    });

    it('retorna 400 para orderedIds ausente, vazio ou com itens inválidos', async () => {
      (getServerSession as jest.Mock).mockResolvedValue({
        user: { email: 'prof@teste.com', role: 'TEACHER' },
      });

      const invalidBodies = [{}, { orderedIds: [] }, { orderedIds: ['q-1', ''] }, { orderedIds: [123] }];
      for (const body of invalidBodies) {
        const mockReq = { json: async () => body } as unknown as Request;
        const res = await patchReorderQuestions(mockReq, {
          params: Promise.resolve({ id: 'fase-1' }),
        });
        expect(res.status).toBe(400);
      }

      expect(reorderQuestionsInDb).not.toHaveBeenCalled();
    });

    it('retorna 404 quando a fase não existe (PhaseNotFoundError)', async () => {
      (getServerSession as jest.Mock).mockResolvedValue({
        user: { email: 'prof@teste.com', role: 'TEACHER' },
      });
      (reorderQuestionsInDb as jest.Mock).mockRejectedValue(new PhaseNotFoundError());

      const mockReq = { json: async () => ({ orderedIds: ['q-1', 'q-2'] }) } as unknown as Request;
      const res = await patchReorderQuestions(mockReq, {
        params: Promise.resolve({ id: 'fase-404' }),
      });
      expect(res.status).toBe(404);
    });

    it('executa reorderQuestionsInDb e retorna 200 com orderedIds e hasExternalChanges', async () => {
      (getServerSession as jest.Mock).mockResolvedValue({
        user: { email: 'prof@teste.com', role: 'TEACHER' },
      });
      (reorderQuestionsInDb as jest.Mock).mockResolvedValue({
        orderedIds: ['q-2', 'q-1', 'q-3'],
        hasExternalChanges: true,
      });

      const mockReq = { json: async () => ({ orderedIds: ['q-2', 'q-1'] }) } as unknown as Request;
      const res = await patchReorderQuestions(mockReq, {
        params: Promise.resolve({ id: 'fase-1' }),
      });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({
        success: true,
        orderedIds: ['q-2', 'q-1', 'q-3'],
        hasExternalChanges: true,
      });
      expect(reorderQuestionsInDb).toHaveBeenCalledWith('fase-1', ['q-2', 'q-1']);
    });

    it('retorna 500 se reorderQuestionsInDb falhar', async () => {
      (getServerSession as jest.Mock).mockResolvedValue({
        user: { email: 'prof@teste.com', role: 'TEACHER' },
      });
      (reorderQuestionsInDb as jest.Mock).mockRejectedValue(new Error('Erro Neon'));

      const mockReq = { json: async () => ({ orderedIds: ['q-1', 'q-2'] }) } as unknown as Request;
      const res = await patchReorderQuestions(mockReq, {
        params: Promise.resolve({ id: 'fase-1' }),
      });
      expect(res.status).toBe(500);
    });
  });
});

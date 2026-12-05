/**
 * @file EditorQuestionSync.test.tsx
 * @description Testes de integração (TDD) para resolução completa da Issue #6 (ADR-003 — Solução 2):
 * - Endpoints granulares REST para criação, edição, visibilidade, impacto, exclusão e reordenação de questões
 * - Simulador relacional completo (Phase -> Question -> Submission com onDelete: Cascade)
 * - Bloqueio de QuestionList durante hidratação inicial, preservação de questões concorrentes de outro professor,
 *   aviso de impacto de submissões antes de excluir questão, rollback em falha de API, re-sync em 404
 *   e serialização de criações pendentes (fase/questão) sem corrida 404.
 */

import React from 'react';
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

let capturedQuestionOnDragEnd: ((event: { active: { id: string }; over: { id: string } | null }) => void) | null = null;

jest.mock('@dnd-kit/core', () => {
  const actual = jest.requireActual('@dnd-kit/core');
  return {
    ...actual,
    DndContext: (props: Record<string, unknown>) => {
      const children = props.children as { props?: { items?: unknown[] } } | undefined;
      const items = children?.props?.items;
      if (Array.isArray(items) && items.some((id) => typeof id === 'string' && !id.startsWith('phase-'))) {
        capturedQuestionOnDragEnd = props.onDragEnd as typeof capturedQuestionOnDragEnd;
      }
      return React.createElement(actual.DndContext, props);
    },
  };
});

// --- Simulador Relacional em Memória (Phase -> Question -> Submission com onDelete: Cascade) ---

interface DbPhaseRow {
  id: string;
  title: string;
  icon: string;
  order: number;
}

interface DbQuestionRow {
  id: string;
  phaseId: string;
  type: string;
  topic: string;
  enunciado: string;
  order: number;
  content: unknown;
}

interface DbSubmissionRow {
  id: string;
  userId: string;
  questionId: string;
  isCorrect: boolean;
  answer: unknown;
}

interface QueryLog {
  model: 'phase' | 'question' | 'submission';
  action: 'deleteMany' | 'upsert' | 'create' | 'update' | 'delete' | 'updateMany' | '$executeRaw';
  detail?: string;
}

const dbState = {
  phases: new Map<string, DbPhaseRow>(),
  questions: new Map<string, DbQuestionRow>(),
  submissions: new Map<string, DbSubmissionRow>(),
  queryLog: [] as QueryLog[],
};

function resetDb() {
  dbState.phases.clear();
  dbState.questions.clear();
  dbState.submissions.clear();
  dbState.queryLog = [];
}

function deleteQuestionWithCascade(questionId: string) {
  dbState.questions.delete(questionId);
  for (const [sId, s] of dbState.submissions.entries()) {
    if (s.questionId === questionId) {
      dbState.submissions.delete(sId);
    }
  }
}

jest.mock('@/lib/prisma', () => {
  const prismaCore = {
    phase: {
      findMany: jest.fn(async () => {
        const sorted = Array.from(dbState.phases.values()).sort((a, b) => a.order - b.order);
        return sorted.map((p) => ({
          ...p,
          questions: Array.from(dbState.questions.values())
            .filter((q) => q.phaseId === p.id)
            .sort((a, b) => a.order - b.order),
        }));
      }),
      findUnique: jest.fn(async (args: { where: { id: string } }) => {
        const found = dbState.phases.get(args.where.id);
        return found ? { id: found.id, order: found.order } : null;
      }),
      aggregate: jest.fn(async () => {
        const orders = Array.from(dbState.phases.values()).map((p) => p.order);
        return { _max: { order: orders.length > 0 ? Math.max(...orders) : null } };
      }),
      create: jest.fn(async (args: { data: DbPhaseRow }) => {
        dbState.queryLog.push({ model: 'phase', action: 'create', detail: args.data.id });
        if (dbState.phases.has(args.data.id)) {
          throw Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });
        }
        dbState.phases.set(args.data.id, { ...args.data });
        return dbState.phases.get(args.data.id);
      }),
      upsert: jest.fn(async () => {
        dbState.queryLog.push({ model: 'phase', action: 'upsert' });
        return {};
      }),
    },
    question: {
      findMany: jest.fn(async (args?: { where?: { phaseId?: string } }) => {
        return Array.from(dbState.questions.values())
          .filter((q) => !args?.where?.phaseId || q.phaseId === args.where.phaseId)
          .sort((a, b) => a.order - b.order)
          .map((q) => ({ id: q.id, order: q.order }));
      }),
      findUnique: jest.fn(async (args: { where: { id: string } }) => {
        const found = dbState.questions.get(args.where.id);
        return found ? { id: found.id, phaseId: found.phaseId, order: found.order } : null;
      }),
      aggregate: jest.fn(async (args?: { where?: { phaseId?: string } }) => {
        const phaseId = args?.where?.phaseId;
        const orders = Array.from(dbState.questions.values())
          .filter((q) => !phaseId || q.phaseId === phaseId)
          .map((q) => q.order);
        return { _max: { order: orders.length > 0 ? Math.max(...orders) : null } };
      }),
      create: jest.fn(async (args: { data: DbQuestionRow }) => {
        dbState.queryLog.push({ model: 'question', action: 'create', detail: args.data.id });
        if (dbState.questions.has(args.data.id)) {
          throw Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });
        }
        dbState.questions.set(args.data.id, { ...args.data });
        return dbState.questions.get(args.data.id);
      }),
      update: jest.fn(async (args: { where: { id: string }; data: Partial<DbQuestionRow> }) => {
        dbState.queryLog.push({ model: 'question', action: 'update', detail: args.where.id });
        const existing = dbState.questions.get(args.where.id);
        if (!existing) {
          throw Object.assign(new Error('Record to update not found'), { code: 'P2025' });
        }
        const next = { ...existing, ...args.data };
        dbState.questions.set(args.where.id, next);
        return next;
      }),
      delete: jest.fn(async (args: { where: { id: string } }) => {
        dbState.queryLog.push({ model: 'question', action: 'delete', detail: args.where.id });
        const existing = dbState.questions.get(args.where.id);
        if (!existing) {
          throw Object.assign(new Error('Record to delete not found'), { code: 'P2025' });
        }
        deleteQuestionWithCascade(args.where.id);
        return existing;
      }),
      updateMany: jest.fn(
        async (args: { where?: { phaseId?: string; order?: { gt?: number } }; data?: { order?: { decrement?: number } } }) => {
          dbState.queryLog.push({ model: 'question', action: 'updateMany' });
          const phaseId = args?.where?.phaseId;
          const gt = args?.where?.order?.gt;
          const dec = args?.data?.order?.decrement ?? 0;
          let count = 0;
          for (const q of dbState.questions.values()) {
            if ((!phaseId || q.phaseId === phaseId) && (gt === undefined || q.order > gt)) {
              q.order -= dec;
              count++;
            }
          }
          return { count };
        }
      ),
      deleteMany: jest.fn(async () => {
        dbState.queryLog.push({ model: 'question', action: 'deleteMany' });
        return { count: 0 };
      }),
      upsert: jest.fn(async () => {
        dbState.queryLog.push({ model: 'question', action: 'upsert' });
        return {};
      }),
    },
    submission: {
      count: jest.fn(async (args?: { where?: { questionId?: string } }) => {
        const qId = args?.where?.questionId;
        if (!qId) return dbState.submissions.size;
        let count = 0;
        for (const s of dbState.submissions.values()) {
          if (s.questionId === qId) count++;
        }
        return count;
      }),
      groupBy: jest.fn(async (args: { where?: { questionId?: string } }) => {
        const qId = args?.where?.questionId;
        const distinctUsers = new Set<string>();
        for (const s of dbState.submissions.values()) {
          if (!qId || s.questionId === qId) {
            distinctUsers.add(s.userId);
          }
        }
        return Array.from(distinctUsers).map((userId) => ({ userId }));
      }),
    },
    $executeRaw: jest.fn(async (sqlQuery: { values?: unknown[] }) => {
      dbState.queryLog.push({ model: 'question', action: '$executeRaw' });
      const vals = sqlQuery?.values || [];
      for (let i = 0; i < vals.length; i += 2) {
        const id = String(vals[i]);
        const order = Number(vals[i + 1]);
        const existing = dbState.questions.get(id);
        if (existing) {
          existing.order = order;
        }
      }
      return vals.length / 2;
    }),
  };

  return {
    prisma: {
      ...prismaCore,
      $transaction: jest.fn(async (callback: (tx: typeof prismaCore) => Promise<unknown>) =>
        callback(prismaCore)
      ),
    },
  };
});

jest.mock('next-auth', () => ({
  getServerSession: jest.fn(async () => ({
    user: { email: 'prof@instituicao.edu.br', role: 'TEACHER' },
  })),
}));

jest.mock('@/lib/auth', () => ({
  authOptions: {},
}));

jest.mock('next/server', () => ({
  NextResponse: {
    json: jest.fn((data: unknown, init?: { status?: number }) => {
      const status = init?.status || 200;
      return {
        status,
        ok: status >= 200 && status < 300,
        json: async () => data,
      };
    }),
  },
}));

jest.mock('@/lib/storage', () => {
  const actual = jest.requireActual('@/lib/storage');
  return {
    ...actual,
    loadEditorState: jest.fn(),
    saveEditorState: jest.fn(),
  };
});

import EditorPage from '@/app/editor/page';
import { GET as getPhasesRoute, POST as postPhasesRoute } from '@/app/api/phases/route';
import { POST as postQuestionRoute } from '@/app/api/phases/[id]/questions/route';
import { PATCH as patchReorderQuestionsRoute } from '@/app/api/phases/[id]/questions/reorder/route';
import { PATCH as patchQuestionRoute, DELETE as deleteQuestionRoute } from '@/app/api/questions/[id]/route';
import { GET as getQuestionImpactRoute } from '@/app/api/questions/[id]/impact/route';
import { loadEditorState, saveEditorState } from '@/lib/storage';
import type { EditorState, Phase, Question } from '@/types';

function makeTabelaQuestion(id: string, index: number): Question {
  return {
    id,
    tipo: 'tabela_verdade',
    topico: 'Tabela-Verdade',
    enunciado: `Questão TV ${index}: Valide a fórmula.`,
    expressao: '(P ∨ Q) ∧ (~R)',
    variaveis: ['P', 'Q', 'R', '~R', 'P ∨ Q', '(P ∨ Q) ∧ (~R)'],
    linhas: Array.from({ length: 8 }, (_, rIdx) => ({
      id: `row-${id}-${rIdx}`,
      valores: [rIdx < 4 ? 'V' : 'F', rIdx % 4 < 2 ? 'V' : 'F', rIdx % 2 === 0 ? 'V' : 'F'],
    })),
    resposta_esperada: ['F', 'V', 'F', 'V', 'F', 'V', 'F', 'F'],
    celulas_reveladas: { '0_P': true },
  };
}

function makeDiagramacaoQuestion(id: string, index: number): Question {
  return {
    id,
    tipo: 'diagramacao',
    topico: 'Argumentos',
    enunciado: `Questão ${index}: Classifique as frases.`,
    frases: [
      { id: 'f1', texto: 'Premissa A' },
      { id: 'f2', texto: 'Conclusão B' },
    ],
    resposta_esperada: { f1: 'P', f2: 'C' },
  };
}

function seedDbWithPhases(phases: Phase[]) {
  resetDb();
  phases.forEach((p, pIndex) => {
    dbState.phases.set(p.id, {
      id: p.id,
      title: p.titulo,
      icon: p.oculta ? `${p.icone}:oculta` : p.icone,
      order: pIndex,
    });
    p.questoes.forEach((q, qIndex) => {
      const { id, tipo, topico, enunciado, ...content } = q as Question & Record<string, unknown>;
      dbState.questions.set(id, {
        id,
        phaseId: p.id,
        type: tipo.toUpperCase(),
        topic: topico,
        enunciado,
        order: qIndex,
        content,
      });
    });
  });
}

interface CapturedRequest {
  url: string;
  method: string;
  bodyBytes: number;
  bodyJson: Record<string, unknown> | null;
}

let capturedRequests: CapturedRequest[] = [];
let getPhasesGate: Promise<void> | null = null;
let postPhaseGate: Promise<void> | null = null;
let postQuestionGate: Promise<void> | null = null;
let getQuestionImpactGate: Promise<void> | null = null;
let forceNextQuestionMutationError: number | null = null;

function setupFetchBridge() {
  capturedRequests = [];
  getPhasesGate = null;
  postPhaseGate = null;
  postQuestionGate = null;
  getQuestionImpactGate = null;
  forceNextQuestionMutationError = null;

  global.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString();
    const method = (init?.method || 'GET').toUpperCase();
    const bodyStr = typeof init?.body === 'string' ? init.body : '';
    const bodyBytes = Buffer.byteLength(bodyStr, 'utf8');
    const bodyJson = bodyStr ? (JSON.parse(bodyStr) as Record<string, unknown>) : null;

    capturedRequests.push({ url, method, bodyBytes, bodyJson });

    if (url === '/api/phases' && method === 'GET') {
      if (getPhasesGate) await getPhasesGate;
      return (await getPhasesRoute()) as unknown as Response;
    }

    if (url === '/api/phases' && method === 'POST') {
      if (postPhaseGate) await postPhaseGate;
      return (await postPhasesRoute({ json: async () => bodyJson } as unknown as Request)) as unknown as Response;
    }

    const createQuestionMatch = url.match(/^\/api\/phases\/([^/]+)\/questions$/);
    if (createQuestionMatch && method === 'POST') {
      if (postQuestionGate) await postQuestionGate;
      if (forceNextQuestionMutationError) {
        const status = forceNextQuestionMutationError;
        forceNextQuestionMutationError = null;
        return {
          status,
          ok: false,
          json: async () => ({ error: 'Falha simulada ao criar questão' }),
        } as unknown as Response;
      }
      const req = { json: async () => bodyJson } as unknown as Request;
      return (await postQuestionRoute(req, {
        params: Promise.resolve({ id: createQuestionMatch[1] }),
      })) as unknown as Response;
    }

    const reorderQuestionsMatch = url.match(/^\/api\/phases\/([^/]+)\/questions\/reorder$/);
    if (reorderQuestionsMatch && method === 'PATCH') {
      if (forceNextQuestionMutationError) {
        const status = forceNextQuestionMutationError;
        forceNextQuestionMutationError = null;
        return {
          status,
          ok: false,
          json: async () => ({ error: 'Falha simulada ao reordenar questões' }),
        } as unknown as Response;
      }
      const req = { json: async () => bodyJson } as unknown as Request;
      return (await patchReorderQuestionsRoute(req, {
        params: Promise.resolve({ id: reorderQuestionsMatch[1] }),
      })) as unknown as Response;
    }

    const questionImpactMatch = url.match(/^\/api\/questions\/([^/]+)\/impact$/);
    if (questionImpactMatch && method === 'GET') {
      if (getQuestionImpactGate) await getQuestionImpactGate;
      return (await getQuestionImpactRoute({} as Request, {
        params: Promise.resolve({ id: questionImpactMatch[1] }),
      })) as unknown as Response;
    }

    const questionIdMatch = url.match(/^\/api\/questions\/([^/]+)$/);
    if (questionIdMatch) {
      if (forceNextQuestionMutationError) {
        const status = forceNextQuestionMutationError;
        forceNextQuestionMutationError = null;
        return {
          status,
          ok: false,
          json: async () => ({ error: 'Falha simulada na questão' }),
        } as unknown as Response;
      }
      const req = { json: async () => bodyJson } as unknown as Request;
      const ctx = { params: Promise.resolve({ id: questionIdMatch[1] }) };
      if (method === 'PATCH') return (await patchQuestionRoute(req, ctx)) as unknown as Response;
      if (method === 'DELETE') return (await deleteQuestionRoute({} as Request, ctx)) as unknown as Response;
    }

    throw new Error(`Rota não tratada no bridge: ${method} ${url}`);
  }) as unknown as typeof fetch;
}

describe('[Issue #6 — ADR-003 Solução 2] Sincronização Granular de Questões no Modo Editor', () => {
  const realFetch = global.fetch;

  beforeEach(() => {
    jest.clearAllMocks();
    capturedQuestionOnDragEnd = null;
    resetDb();
    setupFetchBridge();
    process.env.TEACHER_EMAILS = 'prof@instituicao.edu.br';
  });

  afterEach(() => {
    jest.restoreAllMocks();
    global.fetch = realFetch;
  });

  it('Test 1 (Hydration Lock na QuestionList): bloqueia criação, edição, visibilidade e exclusão de questões até o GET inicial concluir', async () => {
    const phases: Phase[] = [
      {
        id: 'phase-1',
        titulo: 'Fase 1',
        icone: 'Network',
        questoes: [makeDiagramacaoQuestion('p1-q1', 1)],
      },
    ];
    seedDbWithPhases(phases);
    (loadEditorState as jest.Mock).mockReturnValue({
      version: 1,
      updatedAt: '2026-12-01T12:00:00.000Z',
      phases: JSON.parse(JSON.stringify(phases)),
    } satisfies EditorState);

    let releaseGate!: () => void;
    getPhasesGate = new Promise<void>((resolve) => {
      releaseGate = resolve;
    });

    render(<EditorPage />);

    expect(screen.getByText(/Sincronizando\.\.\./i)).toBeInTheDocument();
    const mainArea = screen.getByRole('main');
    expect(within(mainArea).getByRole('button', { name: /Nova Questão/i })).toBeDisabled();
    expect(within(mainArea).getByRole('button', { name: /Editar/i })).toBeDisabled();
    expect(within(mainArea).getByRole('button', { name: /Alternar visibilidade/i })).toBeDisabled();
    expect(within(mainArea).getByRole('button', { name: /^Excluir$/i })).toBeDisabled();

    await act(async () => {
      releaseGate();
    });

    await waitFor(() => {
      expect(screen.getByText(/^Sincronizado$/i)).toBeInTheDocument();
    });

    expect(within(mainArea).getByRole('button', { name: /Nova Questão/i })).toBeEnabled();
    expect(within(mainArea).getByRole('button', { name: /Editar/i })).toBeEnabled();
    expect(within(mainArea).getByRole('button', { name: /Alternar visibilidade/i })).toBeEnabled();
    expect(within(mainArea).getByRole('button', { name: /^Excluir$/i })).toBeEnabled();
  });

  it('Test 2 (Cenário 1A — Create Granular): criar 1 questão em fase com 20 questões envia apenas 1 questão via POST sem reescrever as demais', async () => {
    const phases: Phase[] = [
      {
        id: 'phase-1',
        titulo: 'Fase 20 Questões',
        icone: 'Table2',
        questoes: Array.from({ length: 20 }, (_, i) => makeTabelaQuestion(`p1-q${i + 1}`, i + 1)),
      },
    ];
    seedDbWithPhases(phases);
    (loadEditorState as jest.Mock).mockReturnValue({
      version: 1,
      updatedAt: '2026-12-01T12:00:00.000Z',
      phases: JSON.parse(JSON.stringify(phases)),
    } satisfies EditorState);

    const user = userEvent.setup();
    render(<EditorPage />);
    await waitFor(() => expect(screen.getByText(/^Sincronizado$/i)).toBeInTheDocument());

    dbState.queryLog = [];
    capturedRequests = [];

    await user.click(screen.getByRole('button', { name: /Nova Questão/i }));
    await user.click(screen.getByTestId('type-btn-diagramacao'));
    await user.type(screen.getByPlaceholderText(/Instrução do exercício de diagramação/i), 'Nova questão granular');
    await user.type(screen.getByPlaceholderText(/Ex: Estrutura de um Argumento/i), 'Tópico Novo');
    await user.click(screen.getByRole('button', { name: /^Salvar$/i }));

    await waitFor(() => {
      expect(
        capturedRequests.some((r) => r.method === 'POST' && r.url === '/api/phases/phase-1/questions')
      ).toBe(true);
    });

    const postReq = capturedRequests.find(
      (r) => r.method === 'POST' && r.url === '/api/phases/phase-1/questions'
    )!;
    expect(postReq.bodyBytes).toBeLessThan(2048);
    expect(postReq.bodyJson).toHaveProperty('question');
    expect(capturedRequests.some((r) => r.method === 'PUT')).toBe(false);
    expect(dbState.queryLog.filter((q) => q.model === 'question' && q.action === 'create')).toHaveLength(1);
    expect(dbState.queryLog.filter((q) => q.model === 'question' && q.action === 'upsert')).toHaveLength(0);
    expect(dbState.queryLog.filter((q) => q.action === 'deleteMany')).toHaveLength(0);
    expect(dbState.queryLog.filter((q) => q.model === 'phase' && q.action === 'upsert')).toHaveLength(0);
    expect(dbState.questions.size).toBe(21);
  });

  it('Test 3 (Cenário 1B — Edit Granular): editar enunciado de 1 questão em fase com 20 questões envia apenas PATCH /api/questions/[id]', async () => {
    const phases: Phase[] = [
      {
        id: 'phase-1',
        titulo: 'Fase 20 Questões',
        icone: 'Table2',
        questoes: Array.from({ length: 20 }, (_, i) => makeTabelaQuestion(`p1-q${i + 1}`, i + 1)),
      },
    ];
    seedDbWithPhases(phases);
    (loadEditorState as jest.Mock).mockReturnValue({
      version: 1,
      updatedAt: '2026-12-01T12:00:00.000Z',
      phases: JSON.parse(JSON.stringify(phases)),
    } satisfies EditorState);

    const user = userEvent.setup();
    render(<EditorPage />);
    await waitFor(() => expect(screen.getByText(/^Sincronizado$/i)).toBeInTheDocument());

    dbState.queryLog = [];
    capturedRequests = [];

    const editButtons = screen.getAllByRole('button', { name: /Editar/i });
    await user.click(editButtons[0]);
    const enunciadoInput = screen.getByDisplayValue('Questão TV 1: Valide a fórmula.');
    await user.clear(enunciadoInput);
    await user.type(enunciadoInput, 'Questão TV 1 editada');
    await user.click(screen.getByRole('button', { name: /^Salvar$/i }));

    await waitFor(() => {
      expect(
        capturedRequests.some((r) => r.method === 'PATCH' && r.url === '/api/questions/p1-q1')
      ).toBe(true);
    });

    const patchReq = capturedRequests.find(
      (r) => r.method === 'PATCH' && r.url === '/api/questions/p1-q1'
    )!;
    expect(patchReq.bodyBytes).toBeLessThan(2048);
    expect(capturedRequests.some((r) => r.method === 'PUT')).toBe(false);
    expect(dbState.queryLog.filter((q) => q.model === 'question' && q.action === 'update')).toHaveLength(1);
    expect(dbState.queryLog.filter((q) => q.model === 'question' && q.action === 'upsert')).toHaveLength(0);
    expect(dbState.queryLog.filter((q) => q.action === 'deleteMany')).toHaveLength(0);
    expect(dbState.questions.get('p1-q1')?.enunciado).toBe('Questão TV 1 editada');
  });

  it('Test 4 (Cenário 1C — Toggle rápido de visibilidade): alternar olho na Questão 2 envia PATCH /api/questions/p1-q2 sem tocar nas demais', async () => {
    const phases: Phase[] = [
      {
        id: 'phase-1',
        titulo: 'Fase 20 Questões',
        icone: 'Table2',
        questoes: Array.from({ length: 20 }, (_, i) => makeTabelaQuestion(`p1-q${i + 1}`, i + 1)),
      },
    ];
    seedDbWithPhases(phases);
    (loadEditorState as jest.Mock).mockReturnValue({
      version: 1,
      updatedAt: '2026-12-01T12:00:00.000Z',
      phases: JSON.parse(JSON.stringify(phases)),
    } satisfies EditorState);

    render(<EditorPage />);
    await waitFor(() => expect(screen.getByText(/^Sincronizado$/i)).toBeInTheDocument());

    dbState.queryLog = [];
    capturedRequests = [];

    const visButtons = within(screen.getByRole('main')).getAllByRole('button', {
      name: /Alternar visibilidade/i,
    });
    fireEvent.click(visButtons[1]);

    await waitFor(() => {
      expect(
        capturedRequests.some((r) => r.method === 'PATCH' && r.url === '/api/questions/p1-q2')
      ).toBe(true);
    });

    expect(capturedRequests.some((r) => r.method === 'PUT')).toBe(false);
    expect(dbState.queryLog.filter((q) => q.model === 'question' && q.action === 'update')).toHaveLength(1);
    expect(dbState.queryLog.filter((q) => q.action === 'upsert' || q.action === 'deleteMany')).toHaveLength(0);
    expect((dbState.questions.get('p1-q2')?.content as { oculta?: boolean })?.oculta).toBe(true);
  });

  it('Test 5 (Cenário 1D — Reorder Granular): reordenar questões via DnD envia apenas orderedIds e executa 1 $executeRaw', async () => {
    const phases: Phase[] = [
      {
        id: 'phase-1',
        titulo: 'Fase 20 Questões',
        icone: 'Table2',
        questoes: Array.from({ length: 20 }, (_, i) => makeTabelaQuestion(`p1-q${i + 1}`, i + 1)),
      },
    ];
    seedDbWithPhases(phases);
    (loadEditorState as jest.Mock).mockReturnValue({
      version: 1,
      updatedAt: '2026-12-01T12:00:00.000Z',
      phases: JSON.parse(JSON.stringify(phases)),
    } satisfies EditorState);

    render(<EditorPage />);
    await waitFor(() => expect(screen.getByText(/^Sincronizado$/i)).toBeInTheDocument());

    dbState.queryLog = [];
    capturedRequests = [];

    expect(capturedQuestionOnDragEnd).not.toBeNull();
    await act(async () => {
      capturedQuestionOnDragEnd!({ active: { id: 'p1-q1' }, over: { id: 'p1-q2' } });
    });

    await waitFor(() => {
      expect(
        capturedRequests.some(
          (r) => r.method === 'PATCH' && r.url === '/api/phases/phase-1/questions/reorder'
        )
      ).toBe(true);
    });

    const reorderReq = capturedRequests.find(
      (r) => r.method === 'PATCH' && r.url === '/api/phases/phase-1/questions/reorder'
    )!;
    expect(reorderReq.bodyBytes).toBeLessThan(1024);
    expect((reorderReq.bodyJson?.orderedIds as string[]).slice(0, 2)).toEqual(['p1-q2', 'p1-q1']);
    expect(dbState.queryLog.filter((q) => q.action === '$executeRaw')).toHaveLength(1);
    expect(dbState.queryLog.filter((q) => q.action === 'upsert' || q.action === 'deleteMany')).toHaveLength(0);
    expect(dbState.questions.get('p1-q2')?.order).toBe(0);
    expect(dbState.questions.get('p1-q1')?.order).toBe(1);
  });

  it('Test 6 (Cenário 2A — Multi-professor em edição): Professor B edita Q1 sem recarregar e preserva Q6 criada por Professor A e suas submissões', async () => {
    const phases: Phase[] = [
      {
        id: 'phase-1',
        titulo: 'Fase Compartilhada',
        icone: 'Network',
        questoes: Array.from({ length: 5 }, (_, i) => makeDiagramacaoQuestion(`p1-q${i + 1}`, i + 1)),
      },
    ];
    seedDbWithPhases(phases);
    dbState.submissions.set('sub-1', {
      id: 'sub-1',
      userId: 'aluno-1',
      questionId: 'p1-q1',
      isCorrect: true,
      answer: { f1: 'P', f2: 'C' },
    });

    (loadEditorState as jest.Mock).mockReturnValue({
      version: 1,
      updatedAt: '2026-12-01T12:00:00.000Z',
      phases: JSON.parse(JSON.stringify(phases)),
    } satisfies EditorState);

    const user = userEvent.setup();
    render(<EditorPage />);
    await waitFor(() => expect(screen.getByText(/^Sincronizado$/i)).toBeInTheDocument());

    // Professor A cria Q6 diretamente no banco e alunos submetem respostas nela
    dbState.questions.set('p1-q6', {
      id: 'p1-q6',
      phaseId: 'phase-1',
      type: 'DIAGRAMACAO',
      topic: 'Argumentos',
      enunciado: 'Questão 6 (Prof A)',
      order: 5,
      content: { frases: [{ id: 'f1', texto: 'A' }, { id: 'f2', texto: 'B' }], resposta_esperada: { f1: 'P', f2: 'C' } },
    });
    dbState.submissions.set('sub-q6-1', {
      id: 'sub-q6-1',
      userId: 'aluno-1',
      questionId: 'p1-q6',
      isCorrect: false,
      answer: { f1: 'C', f2: 'P' },
    });
    dbState.submissions.set('sub-q6-2', {
      id: 'sub-q6-2',
      userId: 'aluno-2',
      questionId: 'p1-q6',
      isCorrect: true,
      answer: { f1: 'P', f2: 'C' },
    });

    // Professor B (sem recarregar) edita Q1 e salva
    const editButtons = screen.getAllByRole('button', { name: /Editar/i });
    await user.click(editButtons[0]);
    const enunciadoInput = screen.getByDisplayValue('Questão 1: Classifique as frases.');
    await user.clear(enunciadoInput);
    await user.type(enunciadoInput, 'Questão 1 editada pelo Prof B');
    await user.click(screen.getByRole('button', { name: /^Salvar$/i }));

    await waitFor(() => {
      expect(dbState.questions.get('p1-q1')?.enunciado).toBe('Questão 1 editada pelo Prof B');
    });

    // Q6 e todas as submissões vinculadas permanecem intactas
    expect(dbState.questions.has('p1-q6')).toBe(true);
    expect(dbState.submissions.has('sub-q6-1')).toBe(true);
    expect(dbState.submissions.has('sub-q6-2')).toBe(true);
    expect(dbState.submissions.size).toBe(3);
  });

  it('Test 7 (Cenário 2B — Multi-professor em reordenação): merge seguro preserva Q6 externa e re-sincroniza UI com hasExternalChanges', async () => {
    const phases: Phase[] = [
      {
        id: 'phase-1',
        titulo: 'Fase Compartilhada',
        icone: 'Network',
        questoes: [
          makeDiagramacaoQuestion('p1-q1', 1),
          makeDiagramacaoQuestion('p1-q2', 2),
        ],
      },
    ];
    seedDbWithPhases(phases);
    (loadEditorState as jest.Mock).mockReturnValue({
      version: 1,
      updatedAt: '2026-12-01T12:00:00.000Z',
      phases: JSON.parse(JSON.stringify(phases)),
    } satisfies EditorState);

    render(<EditorPage />);
    await waitFor(() => expect(screen.getByText(/^Sincronizado$/i)).toBeInTheDocument());

    // Professor A cria Q3 concorrentemente no banco com submissão
    dbState.questions.set('p1-q3', {
      id: 'p1-q3',
      phaseId: 'phase-1',
      type: 'DIAGRAMACAO',
      topic: 'Argumentos',
      enunciado: 'Questão 3 Externa',
      order: 2,
      content: { frases: [], resposta_esperada: {} },
    });
    dbState.submissions.set('sub-q3', {
      id: 'sub-q3',
      userId: 'aluno-1',
      questionId: 'p1-q3',
      isCorrect: true,
      answer: {},
    });

    capturedRequests = [];
    await act(async () => {
      capturedQuestionOnDragEnd!({ active: { id: 'p1-q1' }, over: { id: 'p1-q2' } });
    });

    await waitFor(() => {
      expect(screen.getByText('Questão 3 Externa')).toBeInTheDocument();
    });

    expect(dbState.questions.has('p1-q3')).toBe(true);
    expect(dbState.submissions.has('sub-q3')).toBe(true);
    expect(dbState.questions.get('p1-q2')?.order).toBe(0);
    expect(dbState.questions.get('p1-q1')?.order).toBe(1);
    expect(dbState.questions.get('p1-q3')?.order).toBe(2);
    expect(
      capturedRequests.some((r) => r.method === 'GET' && r.url === '/api/phases')
    ).toBe(true);
  });

  it('Test 8 (Impact Warning + DELETE granular de questão): aguarda /impact antes de abrir modal, exclui apenas a questão alvo e compacta ordens', async () => {
    const phases: Phase[] = [
      {
        id: 'phase-1',
        titulo: 'Fase 1',
        icone: 'Network',
        questoes: [
          makeDiagramacaoQuestion('p1-q1', 1),
          makeDiagramacaoQuestion('p1-q2', 2),
          makeDiagramacaoQuestion('p1-q3', 3),
        ],
      },
    ];
    seedDbWithPhases(phases);
    dbState.submissions.set('s1', { id: 's1', userId: 'aluno-1', questionId: 'p1-q1', isCorrect: true, answer: {} });
    dbState.submissions.set('s2', { id: 's2', userId: 'aluno-1', questionId: 'p1-q1', isCorrect: false, answer: {} });
    dbState.submissions.set('s3', { id: 's3', userId: 'aluno-2', questionId: 'p1-q1', isCorrect: true, answer: {} });
    dbState.submissions.set('s4', { id: 's4', userId: 'aluno-2', questionId: 'p1-q2', isCorrect: true, answer: {} });

    (loadEditorState as jest.Mock).mockReturnValue({
      version: 1,
      updatedAt: '2026-12-01T12:00:00.000Z',
      phases: JSON.parse(JSON.stringify(phases)),
    } satisfies EditorState);

    render(<EditorPage />);
    await waitFor(() => expect(screen.getByText(/^Sincronizado$/i)).toBeInTheDocument());

    let releaseImpact!: () => void;
    getQuestionImpactGate = new Promise<void>((resolve) => {
      releaseImpact = resolve;
    });

    dbState.queryLog = [];
    capturedRequests = [];

    const deleteButtons = screen.getAllByRole('button', { name: /^Excluir$/i });
    fireEvent.click(deleteButtons[0]);

    // Enquanto /impact não responde, o modal NÃO abre
    expect(screen.queryByText(/Tem certeza que deseja excluir esta questão/i)).not.toBeInTheDocument();

    await act(async () => {
      releaseImpact();
    });

    const warning = await screen.findByTestId('question-deletion-impact-warning');
    expect(warning).toHaveTextContent(/3 submissão\(ões\) de 2 aluno\(s\)/i);

    const modal = screen.getByText(/Tem certeza que deseja excluir esta questão/i).closest('div')!;
    fireEvent.click(within(modal).getByRole('button', { name: /^Excluir$/i }));

    await waitFor(() => {
      expect(
        capturedRequests.some((r) => r.method === 'DELETE' && r.url === '/api/questions/p1-q1')
      ).toBe(true);
    });

    expect(dbState.questions.has('p1-q1')).toBe(false);
    expect(dbState.questions.has('p1-q2')).toBe(true);
    expect(dbState.questions.has('p1-q3')).toBe(true);
    expect(dbState.questions.get('p1-q2')?.order).toBe(0);
    expect(dbState.questions.get('p1-q3')?.order).toBe(1);
    expect(dbState.submissions.has('s4')).toBe(true);
    expect(dbState.submissions.size).toBe(1);
    expect(dbState.queryLog.filter((q) => q.action === 'deleteMany')).toHaveLength(0);
  });

  it('Test 9 (Resiliência: Rollback em erro 500 e Re-sync em 404): reverte estado local em erro e atualiza lista se questão sumiu no servidor', async () => {
    const phases: Phase[] = [
      {
        id: 'phase-1',
        titulo: 'Fase 1',
        icone: 'Network',
        questoes: [
          makeDiagramacaoQuestion('p1-q1', 1),
          makeDiagramacaoQuestion('p1-q2', 2),
        ],
      },
    ];
    seedDbWithPhases(phases);
    (loadEditorState as jest.Mock).mockReturnValue({
      version: 1,
      updatedAt: '2026-12-01T12:00:00.000Z',
      phases: JSON.parse(JSON.stringify(phases)),
    } satisfies EditorState);

    render(<EditorPage />);
    await waitFor(() => expect(screen.getByText(/^Sincronizado$/i)).toBeInTheDocument());

    // 9A: Erro 500 ao alternar visibilidade reverte o estado local
    forceNextQuestionMutationError = 500;
    const visButtons = within(screen.getByRole('main')).getAllByRole('button', {
      name: /Alternar visibilidade/i,
    });
    fireEvent.click(visButtons[0]);

    await waitFor(() => {
      expect(screen.getByText(/Falha simulada na questão/i)).toBeInTheDocument();
    });
    const lastSavedState = (saveEditorState as jest.Mock).mock.calls.at(-1)?.[0] as EditorState;
    expect(lastSavedState.phases[0].questoes[0].oculta).toBeFalsy();

    // 9B: Questão removida por outro professor no servidor -> PATCH retorna 404 e dispara re-sync
    deleteQuestionWithCascade('p1-q2');
    capturedRequests = [];
    fireEvent.click(
      within(screen.getByRole('main')).getAllByRole('button', { name: /Alternar visibilidade/i })[1]
    );

    await waitFor(() => {
      expect(
        capturedRequests.some((r) => r.method === 'GET' && r.url === '/api/phases')
      ).toBe(true);
    });
    expect(screen.queryByText('Questão 2: Classifique as frases.')).not.toBeInTheDocument();
  });

  it('Test 10 (Corrida criação otimista): serializa criação de fase -> criação de questão -> toggle de visibilidade sem gerar 404', async () => {
    const phases: Phase[] = [
      {
        id: 'phase-1',
        titulo: 'Fase 1',
        icone: 'Network',
        questoes: [],
      },
    ];
    seedDbWithPhases(phases);
    (loadEditorState as jest.Mock).mockReturnValue({
      version: 1,
      updatedAt: '2026-12-01T12:00:00.000Z',
      phases: JSON.parse(JSON.stringify(phases)),
    } satisfies EditorState);

    const user = userEvent.setup();
    render(<EditorPage />);
    await waitFor(() => expect(screen.getByText(/^Sincronizado$/i)).toBeInTheDocument());

    let releasePostPhase!: () => void;
    postPhaseGate = new Promise<void>((resolve) => {
      releasePostPhase = resolve;
    });
    let releasePostQuestion!: () => void;
    postQuestionGate = new Promise<void>((resolve) => {
      releasePostQuestion = resolve;
    });

    capturedRequests = [];

    // 1. Cria nova fase (POST /api/phases pendente)
    await user.click(screen.getByRole('button', { name: /Nova Fase/i }));
    await user.type(await screen.findByPlaceholderText(/Nome da fase/i), 'Fase Corrida Q');
    await user.click(screen.getByRole('button', { name: /^Criar$/i }));

    // 2. Antes do POST /api/phases concluir, cria nova questão dentro dela
    await user.click(screen.getByRole('button', { name: /Nova Questão/i }));
    await user.click(screen.getByTestId('type-btn-diagramacao'));
    await user.type(screen.getByPlaceholderText(/Instrução do exercício de diagramação/i), 'Questão Corrida');
    await user.click(screen.getByRole('button', { name: /^Salvar$/i }));

    // POST da questão NÃO pode disparar antes do POST da fase concluir
    expect(capturedRequests.filter((r) => r.url.endsWith('/questions'))).toHaveLength(0);

    // 3. Enquanto POST da questão também ficará retido, clica em alternar visibilidade da questão otimista
    fireEvent.click(
      within(screen.getByRole('main')).getByRole('button', { name: /Alternar visibilidade/i })
    );
    expect(capturedRequests.filter((r) => r.method === 'PATCH')).toHaveLength(0);

    // Libera POST da fase, depois POST da questão
    await act(async () => {
      releasePostPhase();
    });
    await waitFor(() => {
      expect(capturedRequests.filter((r) => r.method === 'POST' && r.url.endsWith('/questions'))).toHaveLength(1);
    });
    expect(capturedRequests.filter((r) => r.method === 'PATCH')).toHaveLength(0);

    await act(async () => {
      releasePostQuestion();
    });

    await waitFor(() => {
      expect(capturedRequests.filter((r) => r.method === 'PATCH')).toHaveLength(1);
    });

    // Tudo persistido no banco sem nenhum 404
    const createdDbQuestion = Array.from(dbState.questions.values()).find(
      (q) => q.enunciado === 'Questão Corrida'
    );
    expect(createdDbQuestion).toBeDefined();
    expect((createdDbQuestion?.content as { oculta?: boolean })?.oculta).toBe(true);
  });
});

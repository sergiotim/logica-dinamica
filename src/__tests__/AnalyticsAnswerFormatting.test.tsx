import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QuestionDetailModal } from '@/components/editor/analytics/QuestionDetailModal';
import { StudentDetailModal } from '@/components/editor/analytics/StudentDetailModal';
import type { QuestionAnalyticsItem, StudentMetricItem } from '@/types';

const FRASES = [
  { id: 's1', texto: 'Todo humano é mortal.' },
  { id: 's2', texto: 'Sócrates é humano.' },
  { id: 's3', texto: 'Logo, Sócrates é mortal.' },
  { id: 'f_mx9o7kv', texto: 'Frase adicionada manualmente.' },
];
const DIAG_ANS = { f_mx9o7kv: 'P', s3: 'C', s1: 'P', s2: 'P' };
const LONG_OPT =
  'Esta é uma alternativa propositalmente muito longa que ultrapassa sessenta caracteres para validar truncamento.';
const SHORT_OPT = 'Apenas P implica Q';

const makeQ = (o: Partial<QuestionAnalyticsItem>): QuestionAnalyticsItem => ({
  questionId: 'q-1', phaseId: 'p-1', phaseTitle: 'Fase 1', phaseOrder: 1, questionOrder: 1,
  enunciado: 'Enunciado', topico: 'Lógica', tipo: 'diagramacao', totalStudents: 2,
  attemptedCount: 2, resolvedCount: 1, firstTryCount: 1, completedWithErrorsCount: 0,
  stuckCount: 1, notStartedCount: 0, completionRate: 50, firstTryRate: 50, failureRate: 50,
  stuckRate: 50, avgAttemptsToSuccess: 1, totalAttempts: 3, totalErrors: 2, rapidGuessCount: 0,
  difficultyScore: 50, difficultyLevel: 'moderada', ...o,
});

const makeStudent = (fases: StudentMetricItem['fases']): StudentMetricItem => ({
  id: 'stu-1', name: 'Ana Silva', email: 'ana@edu.br', image: null, questoesConcluidas: 2,
  totalQuestoesAtivas: 4, porcentagemConcluida: 50, porcentagemRestante: 50, totalErros: 2,
  acertosDePrimeira: 2, ultimaAtividade: '2026-09-20T12:00:00.000Z', fases,
});

const studentRow = (ultimaResposta: unknown) => ({
  studentId: 'stu-1', name: 'Ana Silva', email: 'ana@edu.br',
  status: 'pendente_com_erros' as const, errosCount: 2, tentativasTotal: 2,
  ultimaResposta, hasRapidGuess: false,
});

function assertDiagramacaoRendered() {
  const expected = 'F1: P • F2: P • F3: C • F4: P';
  const spans = screen.getAllByText(
    (_, el) => el?.tagName === 'SPAN' && el.textContent === expected
  );
  expect(spans.length).toBeGreaterThanOrEqual(2);
  expect(
    screen.getAllByText(
      (_, el) => el?.tagName === 'DIV' && (el.textContent || '').includes(`Última: ${expected}`)
    ).length
  ).toBeGreaterThanOrEqual(1);
  expect(screen.queryByText(/f_mx9o7kv|\bs1\b/)).not.toBeInTheDocument();
  const titled = Array.from(document.querySelectorAll('[title]')).filter((el) =>
    (el.getAttribute('title') || '').includes('Frase adicionada manualmente.')
  );
  expect(titled.length).toBeGreaterThanOrEqual(2);
}

describe('Formatação de respostas nos modais de Analytics', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('QuestionDetailModal formata Diagramação inline sem expor IDs e com title completo', () => {
    const q = makeQ({
      questionId: 'q-diag-inline',
      answerContext: { frases: FRASES },
      topErrors: [{ answer: DIAG_ANS, count: 2, percentage: 100 }],
      studentBreakdown: [studentRow(DIAG_ANS)],
    });
    render(<QuestionDetailModal question={q} isOpen onClose={jest.fn()} />);
    assertDiagramacaoRendered();
  });

  it('QuestionDetailModal formata Diagramação após lazy fetch de /api/analytics/questions/[id]', async () => {
    const baseQ = makeQ({ questionId: 'q-diag-lazy' });
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        question: makeQ({ ...baseQ, answerContext: { frases: FRASES } }),
        topErrors: [{ answer: DIAG_ANS, count: 1, percentage: 50 }],
        studentBreakdown: [studentRow(DIAG_ANS)],
      }),
    }) as typeof fetch;

    render(<QuestionDetailModal question={baseQ} isOpen onClose={jest.fn()} />);
    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith('/api/analytics/questions/q-diag-lazy');
      assertDiagramacaoRendered();
    });
  });

  it('QuestionDetailModal formata Múltipla Escolha com truncamento >60 chars e title completo', () => {
    const q = makeQ({
      questionId: 'q-mc',
      tipo: 'multipla_escolha',
      answerContext: {
        opcoes: [
          { id: 'opt_curta', texto: SHORT_OPT },
          { id: 'opt_longa', texto: LONG_OPT },
        ],
      },
      topErrors: [
        { answer: 'opt_longa', count: 3, percentage: 75 },
        { answer: 'opt_curta', count: 1, percentage: 25 },
      ],
      studentBreakdown: [studentRow('opt_longa')],
    });

    render(<QuestionDetailModal question={q} isOpen onClose={jest.fn()} />);
    expect(screen.getByText(SHORT_OPT)).toBeInTheDocument();
    expect(screen.getAllByText(/Esta é uma alternativa propositalmente muito longa.*…/).length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByText(/opt_curta|opt_longa/)).not.toBeInTheDocument();
    expect(document.querySelectorAll(`[title="${LONG_OPT}"]`).length).toBeGreaterThanOrEqual(2);
  });

  it('StudentDetailModal formata Diagramação e Múltipla Escolha e preserva Formalização e Tabela-Verdade', () => {
    const student = makeStudent([{
      phaseId: 'phase-1', titulo: 'Fase Mista', totalQuestoes: 4, questoesConcluidas: 2,
      questoes: [
        {
          questionId: 'qd', enunciado: 'Diagramação', topico: 'Argumentos', tipo: 'diagramacao',
          status: 'pendente_com_erros', errosCount: 1, tentativasTotal: 1,
          ultimaResposta: { f_mx9o7kv: 'C', s1: 'P' },
          answerContext: { frases: [{ id: 's1', texto: 'Premissa inicial.' }, { id: 'f_mx9o7kv', texto: 'Conclusão manual.' }] },
        },
        {
          questionId: 'qm', enunciado: 'Escolha', topico: 'Conectivos', tipo: 'multipla_escolha',
          status: 'de_primeira', errosCount: 0, tentativasTotal: 1, ultimaResposta: 'opt_xyz',
          answerContext: { opcoes: [{ id: 'opt_xyz', texto: 'Conjunção verdadeira apenas quando ambas são V' }] },
        },
        {
          questionId: 'qf', enunciado: 'Formalização', topico: 'Condicional', tipo: 'formalizacao',
          status: 'de_primeira', errosCount: 0, tentativasTotal: 1, ultimaResposta: 'P → Q',
        },
        {
          questionId: 'qt', enunciado: 'Tabela', topico: 'Conjunção', tipo: 'tabela_verdade',
          status: 'com_dificuldade', errosCount: 1, tentativasTotal: 2, ultimaResposta: ['V', 'F', 'F', 'F'],
        },
      ],
    }]);

    render(<StudentDetailModal student={student} isOpen onClose={jest.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Fase Mista/i }));

    expect(
      screen.getByText((_, el) => el?.tagName === 'SPAN' && el.textContent === 'F1: P • F2: C')
    ).toBeInTheDocument();
    expect(screen.getByText('Conjunção verdadeira apenas quando ambas são V')).toBeInTheDocument();
    expect(screen.getByText('P → Q')).toBeInTheDocument();
    expect(screen.getByText('V | F | F | F')).toBeInTheDocument();
    expect(screen.queryByText(/f_mx9o7kv|opt_xyz/)).not.toBeInTheDocument();
    expect(document.querySelector('[title*="Premissa inicial."][title*="Conclusão manual."]')).toBeInTheDocument();
    expect(document.querySelector('[title="Conjunção verdadeira apenas quando ambas são V"]')).toBeInTheDocument();
  });
});

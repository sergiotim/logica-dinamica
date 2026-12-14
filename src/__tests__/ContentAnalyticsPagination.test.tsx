/**
 * @file ContentAnalyticsPagination.test.tsx
 * @description Testes de integração da Paginação e Lazy Loading no Analytics de Conteúdo (TDD - Fase Vermelha)
 * Issue #15 / SPEC-010
 */

import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { ContentAnalyticsView } from '@/components/editor/analytics/ContentAnalyticsView';
import { QuestionDetailModal } from '@/components/editor/analytics/QuestionDetailModal';
import type {
  ContentAnalyticsOverviewData,
  ContentAnalyticsQueryOptions,
  PhaseAnalyticsSummaryItem,
  QuestionAnalyticsItem,
} from '@/types';

function createMockPhases(count = 15): PhaseAnalyticsSummaryItem[] {
  return Array.from({ length: count }, (_, i) => {
    const num = String(i + 1).padStart(2, '0');
    return {
      phaseId: `phase-${num}`,
      titulo: `Fase Título ${num}`,
      ordem: i,
      totalQuestions: 2,
      attemptedQuestionsCount: 2,
      completionRate: 70,
      firstTryRate: 50,
      failureRate: 30,
      totalErrors: i,
      totalAttempts: 10,
      stuckStudentsCount: 1,
      avgAttemptsToSuccess: 1.5,
      difficultyScore: 40 + i,
      difficultyLevel: 'moderada',
      distribution: {
        firstTryPct: 50,
        completedWithErrorsPct: 30,
        stuckPct: 20,
        notStartedPct: 0,
      },
    };
  });
}

function createMockQuestions(count = 25, phasesCount = 15): QuestionAnalyticsItem[] {
  return Array.from({ length: count }, (_, i) => {
    const num = String(i + 1).padStart(2, '0');
    const phaseIdx = i % phasesCount;
    const phaseNum = String(phaseIdx + 1).padStart(2, '0');
    return {
      questionId: `q-${num}`,
      phaseId: `phase-${phaseNum}`,
      phaseTitle: `Fase Título ${phaseNum}`,
      phaseOrder: phaseIdx,
      questionOrder: i,
      enunciado: `Enunciado Questão ${num}`,
      topico: `Tópico ${num}`,
      tipo: i % 2 === 0 ? 'formalizacao' : 'diagramacao',
      totalStudents: 10,
      attemptedCount: 10,
      resolvedCount: 8,
      firstTryCount: 5,
      completedWithErrorsCount: 3,
      stuckCount: 2,
      notStartedCount: 0,
      completionRate: 80,
      firstTryRate: 50,
      failureRate: 30,
      stuckRate: 20,
      avgAttemptsToSuccess: 1.5,
      totalAttempts: 15,
      totalErrors: 5,
      rapidGuessCount: 0,
      // Valores decrescentes para garantir ordem previsível na lente padrão ("mais_dificeis")
      difficultyScore: 95 - i,
      difficultyLevel: i < 5 ? 'critica' : 'moderada',
      topErrors: [],
      studentBreakdown: [],
    };
  });
}

function createMockContentData(phasesCount = 15, questionsCount = 25): ContentAnalyticsOverviewData {
  const phases = createMockPhases(phasesCount);
  const questions = createMockQuestions(questionsCount, phasesCount);
  return {
    globalFirstTryRate: 50,
    totalQuestionsActive: questionsCount,
    hardestPhase: phases[phases.length - 1] ?? null,
    easiestPhase: phases[0] ?? null,
    criticalQuestion: questions[0] ?? null,
    phases,
    questions,
  };
}

describe('ContentAnalyticsView - Paginação Local e Server-Side (Issue #15)', () => {
  it('em modo local fallback (15 fases e 25 questões), exibe 6 fases e 10 questões na página 1 com contadores', () => {
    const data = createMockContentData(15, 25);
    render(<ContentAnalyticsView data={data} />);

    // Contadores
    expect(screen.getByText(/mostrando\s+1[–\-]6\s+de\s+15\s+fases/i)).toBeInTheDocument();
    expect(screen.getByText(/mostrando\s+1[–\-]10\s+de\s+25\s+quest[oõ]es/i)).toBeInTheDocument();

    // Apenas fases 1..6 visíveis
    expect(screen.getByText('Fase Título 01')).toBeInTheDocument();
    expect(screen.getByText('Fase Título 06')).toBeInTheDocument();
    expect(screen.queryByText('Fase Título 07')).not.toBeInTheDocument();

    // Apenas questões 1..10 visíveis na tabela
    const table = screen.getByRole('table', { name: /tabela de quest[oõ]es/i });
    expect(within(table).getByText('Enunciado Questão 01')).toBeInTheDocument();
    expect(within(table).getByText('Enunciado Questão 10')).toBeInTheDocument();
    expect(within(table).queryByText('Enunciado Questão 11')).not.toBeInTheDocument();
  });

  it('ao navegar para página 2 de fases ("Próximo (fases)"), exibe fases 7 a 12 com rótulos "Fase 7".."Fase 12"', () => {
    const data = createMockContentData(15, 25);
    render(<ContentAnalyticsView data={data} />);

    const nextPhasesBtn = screen.getByRole('button', { name: 'Próximo (fases)' });
    fireEvent.click(nextPhasesBtn);

    expect(screen.getByText(/mostrando\s+7[–\-]12\s+de\s+15\s+fases/i)).toBeInTheDocument();
    expect(screen.getByText('Fase Título 07')).toBeInTheDocument();
    expect(screen.getByText('Fase Título 12')).toBeInTheDocument();
    expect(screen.queryByText('Fase Título 06')).not.toBeInTheDocument();
    expect(screen.queryByText('Fase Título 13')).not.toBeInTheDocument();

    // Rótulos baseados em phase.ordem + 1
    expect(screen.getByText(/Fase 7\s+•/i)).toBeInTheDocument();
    expect(screen.getByText(/Fase 12\s+•/i)).toBeInTheDocument();
  });

  it('permite alterar limite de fases ("Itens por página (fases)") para 12 e limite de questões ("Itens por página (questões)") para 25', () => {
    const data = createMockContentData(15, 25);
    render(<ContentAnalyticsView data={data} />);

    const phasesLimitSelect = screen.getByRole('combobox', { name: 'Itens por página (fases)' });
    fireEvent.change(phasesLimitSelect, { target: { value: '12' } });

    expect(screen.getByText(/mostrando\s+1[–\-]12\s+de\s+15\s+fases/i)).toBeInTheDocument();
    expect(screen.getByText('Fase Título 12')).toBeInTheDocument();
    expect(screen.queryByText('Fase Título 13')).not.toBeInTheDocument();

    const questionsLimitSelect = screen.getByRole('combobox', {
      name: 'Itens por página (questões)',
    });
    fireEvent.change(questionsLimitSelect, { target: { value: '25' } });

    expect(screen.getByText(/mostrando\s+1[–\-]25\s+de\s+25\s+quest[oõ]es/i)).toBeInTheDocument();
    const table = screen.getByRole('table', { name: /tabela de quest[oõ]es/i });
    expect(within(table).getByText('Enunciado Questão 25')).toBeInTheDocument();
  });

  it('selecionar uma fase na página 1 e navegar para página 2 de fases preserva o chip "Filtrando por: <título>"', () => {
    const data = createMockContentData(15, 25);
    render(<ContentAnalyticsView data={data} />);

    // Seleciona Fase Título 01 na página 1
    const phaseCard1 = screen.getByRole('button', { name: /Fase Título 01/i });
    fireEvent.click(phaseCard1);

    expect(screen.getByText('Filtrando por: Fase Título 01')).toBeInTheDocument();

    // Navega para página 2 de fases
    const nextPhasesBtn = screen.getByRole('button', { name: 'Próximo (fases)' });
    fireEvent.click(nextPhasesBtn);

    // O chip deve continuar visível mesmo com a fase 1 fora da página atual de fases
    expect(screen.getByText('Filtrando por: Fase Título 01')).toBeInTheDocument();
  });

  it('alterar lente, tipo, busca ou filtro de fase reseta a página de questões para 1', () => {
    const data = createMockContentData(15, 25);
    render(<ContentAnalyticsView data={data} />);

    const nextQuestionsBtn = screen.getByRole('button', { name: 'Próximo (questões)' });

    // Avança para página 2 de questões e altera lente -> volta para página 1
    fireEvent.click(nextQuestionsBtn);
    expect(screen.getByText(/mostrando\s+11[–\-]20\s+de\s+25\s+quest[oõ]es/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /mais f[aá]ceis/i }));
    expect(screen.getByText(/mostrando\s+1[–\-]10\s+de\s+25\s+quest[oõ]es/i)).toBeInTheDocument();

    // Avança para página 2 e altera tipo -> volta para página 1
    fireEvent.click(screen.getByRole('button', { name: 'Próximo (questões)' }));
    expect(screen.getByText(/mostrando\s+11[–\-]20\s+de\s+25\s+quest[oõ]es/i)).toBeInTheDocument();
    const typeSelect = screen.getByRole('combobox', { name: /filtrar por tipo de quest[aã]o/i });
    fireEvent.change(typeSelect, { target: { value: 'formalizacao' } });
    expect(screen.getByText(/mostrando\s+1[–\-]10\s+de\s+13\s+quest[oõ]es/i)).toBeInTheDocument();

    // Reseta tipo para todos, avança para página 2 e digita na busca -> volta para página 1
    fireEvent.change(typeSelect, { target: { value: 'todos' } });
    fireEvent.click(screen.getByRole('button', { name: 'Próximo (questões)' }));
    expect(screen.getByText(/mostrando\s+11[–\-]20\s+de\s+25\s+quest[oõ]es/i)).toBeInTheDocument();
    const searchInput = screen.getByPlaceholderText(/buscar quest[aã]o por enunciado ou t[oó]pico/i);
    fireEvent.change(searchInput, { target: { value: 'Enunciado Questão' } });
    expect(screen.getByText(/mostrando\s+1[–\-]10\s+de\s+25\s+quest[oõ]es/i)).toBeInTheDocument();

    // Limpa busca, avança para página 2 e clica em uma fase -> volta para página 1
    fireEvent.change(searchInput, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Próximo (questões)' }));
    expect(screen.getByText(/mostrando\s+11[–\-]20\s+de\s+25\s+quest[oõ]es/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Fase Título 01/i }));
    expect(screen.getByText(/mostrando\s+1[–\-]2\s+de\s+2\s+quest[oõ]es/i)).toBeInTheDocument();
  });

  it('em modo server-paginated, trocar página de fases, página de questões, lente, tipo, fase ou busca aciona onQueryChange com os parâmetros corretos', () => {
    const serverData: ContentAnalyticsOverviewData = {
      globalFirstTryRate: 50,
      totalQuestionsActive: 25,
      hardestPhase: null,
      easiestPhase: null,
      criticalQuestion: null,
      phases: createMockPhases(6),
      questions: createMockQuestions(10, 6),
      phasesPagination: {
        page: 1,
        pageSize: 6,
        totalItems: 15,
        totalPages: 3,
      },
      questionsPagination: {
        page: 1,
        pageSize: 10,
        totalItems: 25,
        totalPages: 3,
      },
    };

    const onQueryChange = jest.fn<void, [ContentAnalyticsQueryOptions]>();

    const ContentViewWithQuery = ContentAnalyticsView as React.ComponentType<{
      data: ContentAnalyticsOverviewData;
      onQueryChange?: (query: ContentAnalyticsQueryOptions) => void;
    }>;

    render(<ContentViewWithQuery data={serverData} onQueryChange={onQueryChange} />);

    // 1. Página de fases
    fireEvent.click(screen.getByRole('button', { name: 'Próximo (fases)' }));
    expect(onQueryChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ phasePage: 2 })
    );

    // 2. Página de questões
    fireEvent.click(screen.getByRole('button', { name: 'Próximo (questões)' }));
    expect(onQueryChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ questionPage: 2 })
    );

    // 3. Lente
    fireEvent.click(screen.getByRole('button', { name: /mais f[aá]ceis/i }));
    expect(onQueryChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ lens: 'mais_faceis', questionPage: 1 })
    );

    // 4. Tipo
    const typeSelect = screen.getByRole('combobox', { name: /filtrar por tipo de quest[aã]o/i });
    fireEvent.change(typeSelect, { target: { value: 'diagramacao' } });
    expect(onQueryChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ type: 'diagramacao', questionPage: 1 })
    );

    // 5. Fase
    fireEvent.click(screen.getByRole('button', { name: /Fase Título 01/i }));
    expect(onQueryChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ phaseId: 'phase-01', questionPage: 1 })
    );

    // 6. Busca
    const searchInput = screen.getByPlaceholderText(/buscar quest[aã]o por enunciado ou t[oó]pico/i);
    fireEvent.change(searchInput, { target: { value: 'Modus' } });
    expect(onQueryChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ search: 'Modus', questionPage: 1 })
    );
  });
});

describe('QuestionDetailModal - Lazy Loading e Cache (Issue #15)', () => {
  const lazyQuestion: QuestionAnalyticsItem = {
    questionId: 'q-lazy-1',
    phaseId: 'phase-01',
    phaseTitle: 'Dedução Natural',
    phaseOrder: 0,
    questionOrder: 0,
    enunciado: 'Formalize: Todo A é B',
    topico: 'Quantificadores',
    tipo: 'formalizacao',
    totalStudents: 5,
    attemptedCount: 5,
    resolvedCount: 3,
    firstTryCount: 1,
    completedWithErrorsCount: 2,
    stuckCount: 2,
    notStartedCount: 0,
    completionRate: 60,
    firstTryRate: 20,
    failureRate: 50,
    stuckRate: 40,
    avgAttemptsToSuccess: 2.0,
    totalAttempts: 10,
    totalErrors: 5,
    rapidGuessCount: 1,
    difficultyScore: 80,
    difficultyLevel: 'critica',
    // topErrors e studentBreakdown omitidos (undefined) para lazy loading
  };

  const mockDetailResponse = {
    question: lazyQuestion,
    topErrors: [{ answer: '∃x (A(x) ∧ B(x))', count: 3, percentage: 60 }],
    studentBreakdown: [
      {
        studentId: 'st-1',
        name: 'Maria Clara',
        email: 'maria@faculdade.edu',
        status: 'pendente_com_erros' as const,
        errosCount: 3,
        tentativasTotal: 3,
        ultimaResposta: '∃x (A(x) ∧ B(x))',
        hasRapidGuess: true,
      },
    ],
  };

  beforeEach(() => {
    jest.restoreAllMocks();
  });

  it('quando topErrors e studentBreakdown são undefined, exibe cabeçalho + KPIs imediatamente, mostra loading, busca /api/analytics/questions/<id> e usa cache ao reabrir', async () => {
    let resolveFetch!: (value: unknown) => void;
    const fetchPromise = new Promise((resolve) => {
      resolveFetch = resolve;
    });

    const fetchMock = jest.fn().mockImplementation(() => fetchPromise);
    global.fetch = fetchMock as unknown as typeof fetch;

    const onClose = jest.fn();
    const { rerender } = render(
      <QuestionDetailModal question={lazyQuestion} isOpen={true} onClose={onClose} />
    );

    // Cabeçalho e KPIs imediatos
    expect(screen.getByText('Formalize: Todo A é B')).toBeInTheDocument();
    expect(screen.getByText('20%')).toBeInTheDocument();

    // Estado de loading e chamada à API
    expect(screen.getByText(/carregando/i)).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith('/api/analytics/questions/q-lazy-1');

    // Resolve o fetch
    resolveFetch({
      ok: true,
      json: async () => mockDetailResponse,
    });

    await waitFor(() => {
      expect(screen.getByText('Maria Clara')).toBeInTheDocument();
    });
    expect(screen.getAllByText('∃x (A(x) ∧ B(x))').length).toBeGreaterThanOrEqual(1);

    // Fecha e reabre a mesma questão -> deve usar cache sem novo fetch
    rerender(<QuestionDetailModal question={lazyQuestion} isOpen={false} onClose={onClose} />);
    rerender(<QuestionDetailModal question={lazyQuestion} isOpen={true} onClose={onClose} />);

    await waitFor(() => {
      expect(screen.getByText('Maria Clara')).toBeInTheDocument();
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('em caso de erro HTTP no QuestionDetailModal, exibe mensagem amigável e botão "Tentar novamente"', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 500,
        json: async () => ({ error: 'Internal Server Error' }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => mockDetailResponse,
      });

    global.fetch = fetchMock as unknown as typeof fetch;

    render(
      <QuestionDetailModal
        question={{ ...lazyQuestion, questionId: 'q-lazy-error' }}
        isOpen={true}
        onClose={jest.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /tentar novamente/i })).toBeInTheDocument();
    });
    expect(screen.getByText(/n[aã]o foi poss[ií]vel carregar|falha/i)).toBeInTheDocument();

    // Clicar em "Tentar novamente" dispara novo fetch e renderiza os dados
    fireEvent.click(screen.getByRole('button', { name: /tentar novamente/i }));

    await waitFor(() => {
      expect(screen.getByText('Maria Clara')).toBeInTheDocument();
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

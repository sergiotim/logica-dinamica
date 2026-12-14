/**
 * @file StudentAnalyticsPagination.test.tsx
 * @description Testes de integração da Paginação e Lazy Loading no Analytics de Estudantes (TDD - Fase Vermelha)
 * SPEC: docs/specs/analytics-pagination-spec.md — [SPEC-009 v2.10.0]
 */

import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { StudentAnalyticsDashboard } from '@/components/editor/analytics/StudentAnalyticsDashboard';
import { StudentDetailModal } from '@/components/editor/analytics/StudentDetailModal';
import type {
  StudentAnalyticsOverviewData,
  StudentMetricItem,
  ContentAnalyticsOverviewData,
} from '@/types';

// Gerador de mock com 25 estudantes para teste de paginação
function createMockStudents(count = 25): StudentMetricItem[] {
  return Array.from({ length: count }, (_, i) => {
    const num = String(i + 1).padStart(2, '0');
    return {
      id: `student-${num}`,
      name: `Estudante ${num}`,
      email: `estudante${num}@faculdade.edu`,
      image: null,
      questoesConcluidas: i % 5 === 0 ? 4 : 2,
      totalQuestoesAtivas: 4,
      porcentagemConcluida: i % 5 === 0 ? 100 : 50,
      porcentagemRestante: i % 5 === 0 ? 0 : 50,
      totalErros: i % 3,
      acertosDePrimeira: i % 2,
      ultimaAtividade: '2026-10-18T14:00:00.000Z',
      // No modelo otimizado da SPEC-009, 'fases' é omitido ou undefined na carga inicial
    };
  });
}

const MOCK_PAGINATION_DATA: StudentAnalyticsOverviewData = {
  totalStudents: 25,
  mediaConclusaoTurma: 60,
  concluidosTotal: 5,
  naoIniciadosTotal: 0,
  students: createMockStudents(25),
};

describe('StudentAnalytics Dashboard - Paginação e Performance (SPEC-009 v2.10.0)', () => {
  it('deve exibir por padrão apenas 10 estudantes na página 1 e ocultar os demais', () => {
    render(<StudentAnalyticsDashboard initialData={MOCK_PAGINATION_DATA} />);

    // Estudantes 01 a 10 devem estar visíveis
    expect(screen.getByText('Estudante 01')).toBeInTheDocument();
    expect(screen.getByText('Estudante 10')).toBeInTheDocument();

    // Estudante 11 em diante NÃO deve estar na página 1
    expect(screen.queryByText('Estudante 11')).not.toBeInTheDocument();
    expect(screen.queryByText('Estudante 25')).not.toBeInTheDocument();
  });

  it('deve renderizar a barra de navegação com contador "Mostrando 1–10 de 25 estudantes", botão Anterior desabilitado e Próximo habilitado', () => {
    render(<StudentAnalyticsDashboard initialData={MOCK_PAGINATION_DATA} />);

    // Contador de registros
    expect(screen.getByText(/mostrando\s+1[–\-]10\s+de\s+25\s+estudantes/i)).toBeInTheDocument();

    // Botão Anterior desabilitado na primeira página
    const prevButton = screen.getByRole('button', { name: /anterior/i });
    expect(prevButton).toBeDisabled();

    // Botão Próximo habilitado
    const nextButton = screen.getByRole('button', { name: /pr[oó]ximo/i });
    expect(nextButton).not.toBeDisabled();
  });

  it('deve avançar para a página 2 ao clicar em "Próximo" ou na pílula numérica "2"', () => {
    render(<StudentAnalyticsDashboard initialData={MOCK_PAGINATION_DATA} />);

    const nextButton = screen.getByRole('button', { name: /pr[oó]ximo/i });
    fireEvent.click(nextButton);

    // Estudantes da página 2 (11 a 20) devem aparecer
    expect(screen.getByText('Estudante 11')).toBeInTheDocument();
    expect(screen.getByText('Estudante 20')).toBeInTheDocument();

    // Estudantes da página 1 não devem estar visíveis
    expect(screen.queryByText('Estudante 01')).not.toBeInTheDocument();
    expect(screen.queryByText('Estudante 10')).not.toBeInTheDocument();

    // Contador atualizado
    expect(screen.getByText(/mostrando\s+11[–\-]20\s+de\s+25\s+estudantes/i)).toBeInTheDocument();

    // Botão Anterior agora está habilitado
    const prevButton = screen.getByRole('button', { name: /anterior/i });
    expect(prevButton).not.toBeDisabled();
  });

  it('deve permitir alterar a quantidade de itens por página usando o seletor (ex: 25 por página)', () => {
    render(<StudentAnalyticsDashboard initialData={MOCK_PAGINATION_DATA} />);

    const pageSizeSelect = screen.getByRole('combobox', { name: /itens por p[aá]gina|por p[aá]gina/i });
    expect(pageSizeSelect).toBeInTheDocument();

    // Alterar para 25 por página
    fireEvent.change(pageSizeSelect, { target: { value: '25' } });

    // Todos os 25 estudantes devem estar visíveis simultaneamente
    expect(screen.getByText('Estudante 01')).toBeInTheDocument();
    expect(screen.getByText('Estudante 25')).toBeInTheDocument();

    // Contador atualizado
    expect(screen.getByText(/mostrando\s+1[–\-]25\s+de\s+25\s+estudantes/i)).toBeInTheDocument();

    // Próximo e Anterior devem estar desabilitados pois só há 1 página agora
    expect(screen.getByRole('button', { name: /pr[oó]ximo/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /anterior/i })).toBeDisabled();
  });

  it('deve resetar automaticamente para a página 1 ao buscar por texto ou alterar filtro de status', () => {
    render(<StudentAnalyticsDashboard initialData={MOCK_PAGINATION_DATA} />);

    // Navega para a página 2
    const nextButton = screen.getByRole('button', { name: /pr[oó]ximo/i });
    fireEvent.click(nextButton);
    expect(screen.getByText('Estudante 11')).toBeInTheDocument();

    // Digita no campo de busca
    const searchInput = screen.getByPlaceholderText(/buscar por nome ou e-mail/i);
    fireEvent.change(searchInput, { target: { value: 'Estudante 0' } });

    // Deve resetar para a página 1 exibindo os resultados a partir do Estudante 01
    expect(screen.getByText('Estudante 01')).toBeInTheDocument();
  });

  it('deve manter os 4 cartões de KPIs calculados sobre toda a turma (25 alunos) mesmo paginando', () => {
    render(<StudentAnalyticsDashboard initialData={MOCK_PAGINATION_DATA} />);

    // Total de estudantes (25)
    expect(screen.getAllByText('25')[0]).toBeInTheDocument();

    // Média de conclusão (60%)
    expect(screen.getByText(/60%/i)).toBeInTheDocument();

    // Concluíram tudo (5)
    expect(screen.getByText('5')).toBeInTheDocument();
  });
});

describe('StudentDetailModal - Lazy Loading do Raio-X (SPEC-009 v2.10.0)', () => {
  const studentWithoutPhases: StudentMetricItem = {
    id: 'student-lazy-1',
    name: 'Diogo Defante',
    email: 'diogo@faculdade.edu',
    image: null,
    questoesConcluidas: 2,
    totalQuestoesAtivas: 2,
    porcentagemConcluida: 100,
    porcentagemRestante: 0,
    totalErros: 0,
    acertosDePrimeira: 2,
    ultimaAtividade: '2026-10-18T10:00:00.000Z',
    // fases NÃO estão inclusas inicialmente
  };

  const mockDetailApiResponse = {
    student: studentWithoutPhases,
    fases: [
      {
        phaseId: 'phase-lazy-1',
        titulo: 'Fase de Predicados',
        totalQuestoes: 1,
        questoesConcluidas: 1,
        questoes: [
          {
            questionId: 'q-lazy-1',
            enunciado: 'Formalize: Todo homem é mortal',
            topico: 'Quantificadores',
            tipo: 'formalizacao',
            status: 'de_primeira',
            errosCount: 0,
            tentativasTotal: 1,
            ultimaResposta: '∀x (H(x) → M(x))',
          },
        ],
      },
    ],
  };

  beforeEach(() => {
    jest.restoreAllMocks();
  });

  it('deve buscar os detalhes da API sob demanda e exibir indicador de carregamento quando fases não estão pré-carregadas', async () => {
    // Mock do fetch global
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => mockDetailApiResponse,
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    render(
      <StudentDetailModal
        student={studentWithoutPhases}
        isOpen={true}
        onClose={jest.fn()}
      />
    );

    // Deve exibir o nome do aluno no cabeçalho do modal imediatamente
    expect(screen.getByText('Diogo Defante')).toBeInTheDocument();

    // Deve ter chamado o endpoint da API para aquele estudante específico
    expect(fetchMock).toHaveBeenCalledWith('/api/analytics/students/student-lazy-1');

    // Aguarda carregar e renderizar os dados da fase
    await waitFor(() => {
      expect(screen.getByText('Fase de Predicados')).toBeInTheDocument();
    });
  });
});

describe('Paginação Server-Side e Lazy Loading Real (Issue #15)', () => {
  const page1Students = createMockStudents(10);
  const page2Students: StudentMetricItem[] = Array.from({ length: 10 }, (_, i) => {
    const num = String(i + 11).padStart(2, '0');
    return {
      id: `student-${num}`,
      name: `Estudante ${num}`,
      email: `estudante${num}@faculdade.edu`,
      image: null,
      questoesConcluidas: 2,
      totalQuestoesAtivas: 4,
      porcentagemConcluida: 50,
      porcentagemRestante: 50,
      totalErros: 1,
      acertosDePrimeira: 1,
      ultimaAtividade: '2026-10-18T14:00:00.000Z',
    };
  });

  const SERVER_INITIAL_DATA: StudentAnalyticsOverviewData = {
    totalStudents: 25,
    mediaConclusaoTurma: 60,
    concluidosTotal: 5,
    naoIniciadosTotal: 0,
    students: page1Students,
    pagination: {
      page: 1,
      pageSize: 10,
      totalItems: 25,
      totalPages: 3,
    },
  };

  const MOCK_CONTENT_API_RESPONSE: ContentAnalyticsOverviewData = {
    globalFirstTryRate: 72,
    totalQuestionsActive: 6,
    hardestPhase: null,
    easiestPhase: null,
    criticalQuestion: null,
    phases: [
      {
        phaseId: 'phase-api-1',
        titulo: 'Lógica Proposicional (API)',
        ordem: 0,
        totalQuestions: 6,
        attemptedQuestionsCount: 6,
        completionRate: 80,
        firstTryRate: 72,
        failureRate: 20,
        totalErrors: 4,
        totalAttempts: 20,
        stuckStudentsCount: 1,
        avgAttemptsToSuccess: 1.4,
        difficultyScore: 35,
        difficultyLevel: 'moderada',
        distribution: {
          firstTryPct: 72,
          completedWithErrorsPct: 18,
          stuckPct: 10,
          notStartedPct: 0,
        },
      },
    ],
    questions: [],
    phasesPagination: {
      page: 1,
      pageSize: 6,
      totalItems: 1,
      totalPages: 1,
    },
    questionsPagination: {
      page: 1,
      pageSize: 10,
      totalItems: 0,
      totalPages: 1,
    },
  };

  beforeEach(() => {
    jest.restoreAllMocks();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('na montagem inicial com pagination server-side, NÃO dispara fetch e exibe "Todos (25)" no filtro', () => {
    const fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof fetch;

    render(<StudentAnalyticsDashboard initialData={SERVER_INITIAL_DATA} />);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /todos \(25\)/i })).toBeInTheDocument();
    expect(screen.getByText('Estudante 01')).toBeInTheDocument();
    expect(screen.getByText(/mostrando\s+1[–\-]10\s+de\s+25\s+estudantes/i)).toBeInTheDocument();
  });

  it('ao clicar em "Próximo", dispara fetch com page=2, pageSize=10 e includeKpis=false e renderiza página 2', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        ...SERVER_INITIAL_DATA,
        students: page2Students,
        pagination: {
          page: 2,
          pageSize: 10,
          totalItems: 25,
          totalPages: 3,
        },
      }),
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    render(<StudentAnalyticsDashboard initialData={SERVER_INITIAL_DATA} />);

    const nextButton = screen.getByRole('button', { name: /pr[oó]ximo/i });
    fireEvent.click(nextButton);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    const calledUrl = String(fetchMock.mock.calls[0][0]);
    expect(calledUrl).toContain('/api/analytics/students?');
    expect(calledUrl).toContain('page=2');
    expect(calledUrl).toContain('pageSize=10');
    expect(calledUrl).toContain('includeKpis=false');

    await waitFor(() => {
      expect(screen.getByText('Estudante 11')).toBeInTheDocument();
      expect(screen.getByText('Estudante 20')).toBeInTheDocument();
    });
    expect(screen.getByText(/mostrando\s+11[–\-]20\s+de\s+25\s+estudantes/i)).toBeInTheDocument();
  });

  it('ao mudar o seletor de itens por página para 25, dispara fetch com page=1 e pageSize=25', async () => {
    const all25Students = createMockStudents(25);
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        ...SERVER_INITIAL_DATA,
        students: all25Students,
        pagination: {
          page: 1,
          pageSize: 25,
          totalItems: 25,
          totalPages: 1,
        },
      }),
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    render(<StudentAnalyticsDashboard initialData={SERVER_INITIAL_DATA} />);

    const pageSizeSelect = screen.getByRole('combobox', { name: /itens por p[aá]gina|por p[aá]gina/i });
    fireEvent.change(pageSizeSelect, { target: { value: '25' } });

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    const calledUrl = String(fetchMock.mock.calls[0][0]);
    expect(calledUrl).toContain('/api/analytics/students?');
    expect(calledUrl).toContain('page=1');
    expect(calledUrl).toContain('pageSize=25');
  });

  it('ao alterar filtro de status, ordenar coluna ou digitar na busca, dispara fetch com page=1 e parâmetros correspondentes', async () => {
    jest.useFakeTimers();

    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        ...SERVER_INITIAL_DATA,
        students: page1Students.slice(0, 2),
        pagination: {
          page: 1,
          pageSize: 10,
          totalItems: 2,
          totalPages: 1,
        },
      }),
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    render(<StudentAnalyticsDashboard initialData={SERVER_INITIAL_DATA} />);

    // 1. Alterar filtro de status para "100% Concluído"
    const concluidoBtn = screen.getByRole('button', { name: /100% conclu[ií]do/i });
    fireEvent.click(concluidoBtn);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
    const statusUrl = String(fetchMock.mock.calls[0][0]);
    expect(statusUrl).toContain('page=1');
    expect(statusUrl).toContain('status=concluidos');

    // 2. Ordenar por coluna "Erros / Repetições"
    const errosHeader = screen.getByText(/erros \/ repeti[cç][oõ]es/i);
    fireEvent.click(errosHeader);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
    const sortUrl = String(fetchMock.mock.calls[1][0]);
    expect(sortUrl).toContain('page=1');
    expect(sortUrl).toContain('sortField=totalErros');

    // 3. Digitar na busca (com debounce)
    const searchInput = screen.getByPlaceholderText(/buscar por nome ou e-mail/i);
    fireEvent.change(searchInput, { target: { value: 'Alice' } });

    act(() => {
      jest.advanceTimersByTime(500);
    });

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(3);
    });
    const searchUrl = String(fetchMock.mock.calls[2][0]);
    expect(searchUrl).toContain('page=1');
    expect(searchUrl).toContain('search=Alice');
  });

  it('ao reabrir o StudentDetailModal para o mesmo estudante sem fases, dispara fetch apenas 1 vez (cache em memória)', async () => {
    const studentLazy: StudentMetricItem = {
      id: 'student-cache-1',
      name: 'Aluno Cacheado',
      email: 'cache@faculdade.edu',
      image: null,
      questoesConcluidas: 1,
      totalQuestoesAtivas: 2,
      porcentagemConcluida: 50,
      porcentagemRestante: 50,
      totalErros: 1,
      acertosDePrimeira: 1,
      ultimaAtividade: '2026-10-18T10:00:00.000Z',
    };

    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        student: studentLazy,
        fases: [
          {
            phaseId: 'phase-cache-1',
            titulo: 'Fase Cacheada',
            totalQuestoes: 1,
            questoesConcluidas: 1,
            questoes: [],
          },
        ],
      }),
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    const onClose = jest.fn();
    const { rerender } = render(
      <StudentDetailModal student={studentLazy} isOpen={true} onClose={onClose} />
    );

    await waitFor(() => {
      expect(screen.getByText('Fase Cacheada')).toBeInTheDocument();
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith('/api/analytics/students/student-cache-1');

    // Fecha e reabre o modal para o mesmo estudante
    rerender(<StudentDetailModal student={studentLazy} isOpen={false} onClose={onClose} />);
    rerender(<StudentDetailModal student={studentLazy} isOpen={true} onClose={onClose} />);

    await waitFor(() => {
      expect(screen.getByText('Fase Cacheada')).toBeInTheDocument();
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('ao alternar para "Conteúdo & Dificuldade" sem contentAnalytics, dispara fetch sob demanda com loading e reaproveita cache ao voltar', async () => {
    let resolveContentFetch!: (value: unknown) => void;
    const contentFetchPromise = new Promise((resolve) => {
      resolveContentFetch = resolve;
    });

    const fetchMock = jest.fn().mockImplementation(() => contentFetchPromise);
    global.fetch = fetchMock as unknown as typeof fetch;

    render(<StudentAnalyticsDashboard initialData={SERVER_INITIAL_DATA} />);

    const tabConteudo = screen.getByRole('button', { name: /conte[uú]do.*dificuldade/i });
    fireEvent.click(tabConteudo);

    // Deve disparar fetch para /api/analytics/content?... e exibir indicador de carregamento
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const calledUrl = String(fetchMock.mock.calls[0][0]);
    expect(calledUrl).toContain('/api/analytics/content');
    expect(screen.getByText(/carregando/i)).toBeInTheDocument();

    // Resolve o fetch
    resolveContentFetch({
      ok: true,
      json: async () => MOCK_CONTENT_API_RESPONSE,
    });

    await waitFor(() => {
      expect(screen.getByText('Lógica Proposicional (API)')).toBeInTheDocument();
    });

    // Alterna para "Estudantes" e volta para "Conteúdo & Dificuldade"
    const tabEstudantes = screen.getByRole('button', { name: /^estudantes$/i });
    fireEvent.click(tabEstudantes);
    fireEvent.click(tabConteudo);

    // Deve reaproveitar cache sem novo fetch
    expect(screen.getByText('Lógica Proposicional (API)')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});


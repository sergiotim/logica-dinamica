'use client';

import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Users,
  CheckCircle2,
  AlertCircle,
  Clock,
  Search,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  User,
  Eye,
  GraduationCap,
  Layers,
  Loader2,
} from 'lucide-react';
import type {
  StudentAnalyticsOverviewData,
  StudentMetricItem,
  ContentAnalyticsOverviewData,
  ContentAnalyticsQueryOptions,
  PaginationMeta,
} from '@/types';
import {
  fetchStudentAnalyticsPageApi,
  fetchContentAnalyticsApi,
} from '@/lib/api';
import { StudentDetailModal } from './StudentDetailModal';
import { PaginationBar } from './PaginationBar';
import {
  ContentAnalyticsView,
  deriveFallbackContentAnalytics,
} from './ContentAnalyticsView';

const ContentViewWithQuery = ContentAnalyticsView as React.ComponentType<{
  data: ContentAnalyticsOverviewData;
  onQueryChange?: (query: ContentAnalyticsQueryOptions) => void;
  isLoading?: boolean;
}>;

export interface StudentAnalyticsDashboardProps {
  initialData: StudentAnalyticsOverviewData;
}

type AnalyticsPerspective = 'estudantes' | 'conteudo';
type FilterStatus = 'todos' | 'em_andamento' | 'concluidos' | 'nao_iniciados';
type SortField = 'name' | 'porcentagemConcluida' | 'totalErros' | 'acertosDePrimeira' | 'ultimaAtividade';
type SortDirection = 'asc' | 'desc';

function formatDate(dateStr: string | null): string {
  if (!dateStr) return 'Sem atividade';
  try {
    const d = new Date(dateStr);
    return d.toLocaleDateString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return dateStr;
  }
}

export const StudentAnalyticsDashboard: React.FC<StudentAnalyticsDashboardProps> = ({
  initialData,
}) => {
  const isServerPaginated = Boolean(initialData.pagination);

  const [activePerspective, setActivePerspective] =
    useState<AnalyticsPerspective>('estudantes');
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearchTerm, setDebouncedSearchTerm] = useState('');
  const [filterStatus, setFilterStatus] = useState<FilterStatus>('todos');
  const [sortField, setSortField] = useState<SortField>('name');
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc');
  const [selectedStudent, setSelectedStudent] = useState<StudentMetricItem | null>(null);

  // Estados de Paginação (SPEC-009 / SPEC-010)
  const [pageSize, setPageSize] = useState<number>(initialData.pagination?.pageSize ?? 10);
  const [currentPage, setCurrentPage] = useState<number>(initialData.pagination?.page ?? 1);

  // Estados Server-Side de Estudantes (Issue #15)
  const [studentsData, setStudentsData] = useState<StudentMetricItem[]>(
    () => initialData.students || []
  );
  const [paginationMeta, setPaginationMeta] = useState<PaginationMeta | null>(
    () => initialData.pagination ?? null
  );
  const [isLoadingStudents, setIsLoadingStudents] = useState<boolean>(false);
  const [studentsError, setStudentsError] = useState<string | null>(null);
  const [studentsRetryCount, setStudentsRetryCount] = useState<number>(0);

  // Estados Lazy Loading de Conteúdo & Dificuldade (Issue #15)
  const [contentData, setContentData] = useState<ContentAnalyticsOverviewData | null>(
    () => initialData.contentAnalytics ?? null
  );
  const [isLoadingContent, setIsLoadingContent] = useState<boolean>(false);
  const [contentError, setContentError] = useState<string | null>(null);
  const [contentQuery, setContentQuery] = useState<ContentAnalyticsQueryOptions>({
    phasePage: 1,
    phasePageSize: 6,
    questionPage: 1,
    questionPageSize: 10,
    lens: 'mais_dificeis',
    type: 'todos',
  });
  const contentAbortControllerRef = useRef<AbortController | null>(null);

  const students = useMemo(() => initialData.students || [], [initialData.students]);

  const initialQueryKey = useMemo(() => {
    const p = initialData.pagination;
    return JSON.stringify({
      page: p?.page ?? 1,
      pageSize: p?.pageSize ?? 10,
      search: '',
      status: 'todos',
      sortField: 'name',
      sortDirection: 'asc',
      retry: 0,
    });
  }, [initialData.pagination]);

  const lastStudentsQueryKeyRef = useRef<string>(initialQueryKey);

  // Debounce de 250ms para busca no modo server-paginated
  useEffect(() => {
    if (!isServerPaginated) return;
    if (searchTerm === debouncedSearchTerm) return;

    const timer = setTimeout(() => {
      setDebouncedSearchTerm(searchTerm);
      setCurrentPage(1);
    }, 250);

    return () => clearTimeout(timer);
  }, [isServerPaginated, searchTerm, debouncedSearchTerm]);

  // Busca paginada no servidor quando filtros, ordenação, página ou busca debounced mudarem
  useEffect(() => {
    if (!isServerPaginated) return;

    const currentQueryKey = JSON.stringify({
      page: currentPage,
      pageSize,
      search: debouncedSearchTerm,
      status: filterStatus,
      sortField,
      sortDirection,
      retry: studentsRetryCount,
    });

    if (currentQueryKey === lastStudentsQueryKeyRef.current) {
      return;
    }

    lastStudentsQueryKeyRef.current = currentQueryKey;
    const controller = new AbortController();
    setIsLoadingStudents(true);
    setStudentsError(null);

    fetchStudentAnalyticsPageApi(
      {
        page: currentPage,
        pageSize,
        search: debouncedSearchTerm.trim() || undefined,
        status: filterStatus,
        sortField,
        sortDirection,
        includeKpis: false,
      },
      controller.signal
    )
      .then((data) => {
        if (controller.signal.aborted) return;
        setStudentsData(data.students || []);
        if (data.pagination) {
          setPaginationMeta(data.pagination);
        }
        setIsLoadingStudents(false);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (err instanceof Error && err.name === 'AbortError') return;
        const message =
          err instanceof Error
            ? err.message
            : 'Não foi possível carregar a lista de estudantes.';
        setStudentsError(message);
        setIsLoadingStudents(false);
      });

    return () => {
      controller.abort();
    };
  }, [
    isServerPaginated,
    currentPage,
    pageSize,
    debouncedSearchTerm,
    filterStatus,
    sortField,
    sortDirection,
    studentsRetryCount,
  ]);

  useEffect(() => {
    return () => {
      contentAbortControllerRef.current?.abort();
    };
  }, []);

  const loadContentAnalytics = useCallback(async (query: ContentAnalyticsQueryOptions) => {
    if (contentAbortControllerRef.current) {
      contentAbortControllerRef.current.abort();
    }
    const controller = new AbortController();
    contentAbortControllerRef.current = controller;

    setIsLoadingContent(true);
    setContentError(null);

    try {
      const data = await fetchContentAnalyticsApi(query, controller.signal);
      if (controller.signal.aborted) return;
      setContentData(data);
      setIsLoadingContent(false);
    } catch (err: unknown) {
      if (controller.signal.aborted) return;
      if (err instanceof Error && err.name === 'AbortError') return;
      const message =
        err instanceof Error
          ? err.message
          : 'Não foi possível carregar as análises de conteúdo.';
      setContentError(message);
      setIsLoadingContent(false);
    }
  }, []);

  const handleSelectContentPerspective = () => {
    setActivePerspective('conteudo');
    if (contentData !== null || isLoadingContent) {
      return;
    }

    if (!isServerPaginated && initialData.students.some((s) => (s.fases?.length ?? 0) > 0)) {
      setContentData(deriveFallbackContentAnalytics(initialData.students));
      return;
    }

    void loadContentAnalytics(contentQuery);
  };

  const handleContentQueryChange = useCallback(
    (nextQuery: ContentAnalyticsQueryOptions) => {
      setContentQuery(nextQuery);
      void loadContentAnalytics(nextQuery);
    },
    [loadContentAnalytics]
  );

  // Filtragem e Busca
  const filteredStudents = useMemo(() => {
    return students.filter((s) => {
      // Filtro de status
      if (filterStatus === 'em_andamento') {
        if (!(s.porcentagemConcluida > 0 && s.porcentagemConcluida < 100)) return false;
      } else if (filterStatus === 'concluidos') {
        if (s.porcentagemConcluida !== 100) return false;
      } else if (filterStatus === 'nao_iniciados') {
        if (s.porcentagemConcluida !== 0) return false;
      }

      // Busca textual
      if (searchTerm.trim()) {
        const query = searchTerm.toLowerCase();
        const matchesName = s.name.toLowerCase().includes(query);
        const matchesEmail = s.email.toLowerCase().includes(query);
        return matchesName || matchesEmail;
      }

      return true;
    });
  }, [students, filterStatus, searchTerm]);

  // Ordenação
  const sortedStudents = useMemo(() => {
    return [...filteredStudents].sort((a, b) => {
      let comparison = 0;
      if (sortField === 'name') {
        comparison = a.name.localeCompare(b.name);
      } else if (sortField === 'porcentagemConcluida') {
        comparison = a.porcentagemConcluida - b.porcentagemConcluida;
      } else if (sortField === 'totalErros') {
        comparison = a.totalErros - b.totalErros;
      } else if (sortField === 'acertosDePrimeira') {
        comparison = a.acertosDePrimeira - b.acertosDePrimeira;
      } else if (sortField === 'ultimaAtividade') {
        const dateA = a.ultimaAtividade ? new Date(a.ultimaAtividade).getTime() : 0;
        const dateB = b.ultimaAtividade ? new Date(b.ultimaAtividade).getTime() : 0;
        comparison = dateA - dateB;
      }

      return sortDirection === 'asc' ? comparison : -comparison;
    });
  }, [filteredStudents, sortField, sortDirection]);

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDirection('asc');
    }
    setCurrentPage(1);
  };

  const handleSearchChange = (value: string) => {
    setSearchTerm(value);
    if (!isServerPaginated) {
      setCurrentPage(1);
    }
  };

  const handleFilterChange = (status: FilterStatus) => {
    setFilterStatus(status);
    setCurrentPage(1);
  };

  const handlePageSizeChange = (newSize: number) => {
    setPageSize(newSize);
    setCurrentPage(1);
  };

  // Pipeline de Paginação (SPEC-009 / SPEC-010)
  const localTotalFilteredCount = sortedStudents.length;
  const localTotalPages = Math.max(1, Math.ceil(localTotalFilteredCount / pageSize));
  const safeCurrentPage = Math.min(currentPage, localTotalPages);

  const localPaginatedStudents = useMemo(() => {
    const startIndex = (safeCurrentPage - 1) * pageSize;
    return sortedStudents.slice(startIndex, startIndex + pageSize);
  }, [sortedStudents, safeCurrentPage, pageSize]);

  const displayedStudents = isServerPaginated ? studentsData : localPaginatedStudents;
  const effectiveCurrentPage = isServerPaginated
    ? (paginationMeta?.page ?? currentPage)
    : safeCurrentPage;
  const effectiveTotalPages = isServerPaginated
    ? (paginationMeta?.totalPages ?? 1)
    : localTotalPages;
  const effectivePageSize = isServerPaginated
    ? (paginationMeta?.pageSize ?? pageSize)
    : pageSize;
  const effectiveTotalItems = isServerPaginated
    ? (paginationMeta?.totalItems ?? studentsData.length)
    : localTotalFilteredCount;

  const renderSortIcon = (field: SortField) => {
    if (sortField !== field) {
      return <ArrowUpDown size={12} className="text-text-muted/60" />;
    }
    return sortDirection === 'asc' ? (
      <ArrowUp size={12} className="text-primary" />
    ) : (
      <ArrowDown size={12} className="text-primary" />
    );
  };

  return (
    <div className="min-h-screen flex flex-col bg-base text-text-main font-sans">
      {/* Top Header */}
      <header className="min-h-16 py-2 bg-surface/80 backdrop-blur-md border-b border-border-subtle px-4 md:px-8 flex flex-wrap items-center justify-between gap-3 shrink-0 sticky top-0 z-40">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-primary/10 text-primary rounded-lg">
            <GraduationCap size={20} />
          </div>
          <div>
            <h1 className="font-bold text-lg text-white leading-tight">
              Analytics dos Estudantes
            </h1>
            <span className="text-xs text-text-muted hidden sm:inline">
              Acompanhe o progresso individual, dificuldade das fases e diagnóstico pedagógico
            </span>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {/* Seletor Segmentado de Perspectiva (SPEC-009) */}
          <div
            role="tablist"
            aria-label="Perspectiva do Analytics"
            className="flex items-center gap-1 bg-base p-1 rounded-xl border border-border-subtle"
          >
            <button
              type="button"
              onClick={() => setActivePerspective('estudantes')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                activePerspective === 'estudantes'
                  ? 'bg-primary text-white shadow-sm'
                  : 'text-text-muted hover:text-white'
              }`}
            >
              <Users size={14} />
              <span>Estudantes</span>
            </button>

            <button
              type="button"
              onClick={handleSelectContentPerspective}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                activePerspective === 'conteudo'
                  ? 'bg-primary text-white shadow-sm'
                  : 'text-text-muted hover:text-white'
              }`}
            >
              <Layers size={14} />
              <span>Conteúdo &amp; Dificuldade</span>
            </button>
          </div>

          <Link
            href="/editor"
            className="text-sm font-medium text-text-muted hover:text-white flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-surface transition-colors border border-border-subtle"
          >
            <ArrowLeft size={16} /> <span className="hidden sm:inline">Voltar ao Editor</span>
          </Link>
        </div>
      </header>

      {/* Main Container */}
      <main className="flex-1 overflow-y-auto p-4 md:p-8 max-w-7xl mx-auto w-full space-y-6">
        {activePerspective === 'conteudo' ? (
          isLoadingContent && !contentData ? (
            <div className="bg-surface border border-border-subtle rounded-xl p-12 flex flex-col items-center justify-center gap-3 text-text-muted">
              <Loader2 size={28} className="animate-spin text-primary" />
              <p className="text-sm font-medium text-white">
                Carregando análises de conteúdo...
              </p>
            </div>
          ) : contentError && !contentData ? (
            <div className="bg-surface border border-error/30 rounded-xl p-8 flex flex-col items-center justify-center gap-4 text-center">
              <div className="p-3 bg-error/10 text-error rounded-full">
                <AlertCircle size={24} />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-semibold text-white">
                  Erro ao carregar análises de conteúdo
                </p>
                <p className="text-xs text-text-muted">{contentError}</p>
              </div>
              <button
                type="button"
                onClick={() => void loadContentAnalytics(contentQuery)}
                className="px-4 py-2 rounded-lg text-xs font-medium bg-primary text-white hover:bg-primary/90 transition-colors"
              >
                Tentar novamente
              </button>
            </div>
          ) : contentData ? (
            <div className="space-y-4">
              {contentError && (
                <div className="bg-error/10 border border-error/30 rounded-xl px-4 py-3 flex items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-2 text-error">
                    <AlertCircle size={16} />
                    <span>{contentError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void loadContentAnalytics(contentQuery)}
                    className="px-3 py-1.5 rounded-lg bg-error text-white font-medium hover:bg-error/90 transition-colors shrink-0"
                  >
                    Tentar novamente
                  </button>
                </div>
              )}
              <ContentViewWithQuery
                data={contentData}
                onQueryChange={handleContentQueryChange}
                isLoading={isLoadingContent}
              />
            </div>
          ) : null
        ) : (
          <>
            {/* KPI Cards da Turma */}
            <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-surface border border-border-subtle rounded-xl p-5 shadow-sm flex items-center justify-between">
            <div className="space-y-1">
              <span className="text-xs font-medium text-text-muted uppercase tracking-wider">
                Total de Estudantes
              </span>
              <div className="text-3xl font-extrabold text-white">
                {initialData.totalStudents}
              </div>
              <p className="text-xs text-text-muted">matriculados na plataforma</p>
            </div>
            <div className="p-3 bg-primary/10 text-primary rounded-xl">
              <Users size={22} />
            </div>
          </div>

          <div className="bg-surface border border-border-subtle rounded-xl p-5 shadow-sm flex items-center justify-between">
            <div className="space-y-1">
              <span className="text-xs font-medium text-text-muted uppercase tracking-wider">
                Média de Conclusão da Turma
              </span>
              <div className="text-3xl font-extrabold text-primary">
                {initialData.mediaConclusaoTurma}%
              </div>
              <p className="text-xs text-text-muted">progresso médio geral</p>
            </div>
            <div className="p-3 bg-primary/10 text-primary rounded-xl">
              <GraduationCap size={22} />
            </div>
          </div>

          <div className="bg-surface border border-border-subtle rounded-xl p-5 shadow-sm flex items-center justify-between">
            <div className="space-y-1">
              <span className="text-xs font-medium text-text-muted uppercase tracking-wider">
                Concluíram Tudo (100%)
              </span>
              <div className="text-3xl font-extrabold text-success">
                {initialData.concluidosTotal}
              </div>
              <p className="text-xs text-text-muted">finalizaram todo o conteúdo</p>
            </div>
            <div className="p-3 bg-success/10 text-success rounded-xl">
              <CheckCircle2 size={22} />
            </div>
          </div>

          <div className="bg-surface border border-border-subtle rounded-xl p-5 shadow-sm flex items-center justify-between">
            <div className="space-y-1">
              <span className="text-xs font-medium text-text-muted uppercase tracking-wider">
                Não Iniciados (0%)
              </span>
              <div className="text-3xl font-extrabold text-text-muted">
                {initialData.naoIniciadosTotal}
              </div>
              <p className="text-xs text-text-muted">sem atividades no sistema</p>
            </div>
            <div className="p-3 bg-neutral-800 text-text-muted rounded-xl">
              <Clock size={22} />
            </div>
          </div>
        </section>

        {/* Toolbar: Busca + Filtros */}
        <section className="flex flex-col md:flex-row gap-4 justify-between items-stretch md:items-center bg-surface border border-border-subtle p-4 rounded-xl shadow-sm">
          {/* Campo de Busca */}
          <div className="relative flex-1 max-w-md">
            <Search
              size={16}
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-text-muted"
            />
            <input
              type="text"
              placeholder="Buscar por nome ou e-mail..."
              value={searchTerm}
              onChange={(e) => handleSearchChange(e.target.value)}
              className="w-full pl-10 pr-4 py-2 bg-base border border-border-subtle rounded-lg text-sm text-white placeholder:text-text-muted focus:outline-none focus:border-primary transition-colors"
            />
          </div>

          {/* Filtro por Status (Abas / Pills) */}
          <div className="flex items-center gap-1 bg-base p-1 rounded-lg border border-border-subtle overflow-x-auto">
            <button
              type="button"
              onClick={() => handleFilterChange('todos')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                filterStatus === 'todos'
                  ? 'bg-primary text-white shadow-sm'
                  : 'text-text-muted hover:text-white'
              }`}
            >
              Todos ({initialData.totalStudents})
            </button>

            <button
              type="button"
              onClick={() => handleFilterChange('em_andamento')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                filterStatus === 'em_andamento'
                  ? 'bg-primary text-white shadow-sm'
                  : 'text-text-muted hover:text-white'
              }`}
            >
              Em Andamento
            </button>

            <button
              type="button"
              onClick={() => handleFilterChange('concluidos')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                filterStatus === 'concluidos'
                  ? 'bg-primary text-white shadow-sm'
                  : 'text-text-muted hover:text-white'
              }`}
            >
              100% Concluído
            </button>

            <button
              type="button"
              onClick={() => handleFilterChange('nao_iniciados')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                filterStatus === 'nao_iniciados'
                  ? 'bg-primary text-white shadow-sm'
                  : 'text-text-muted hover:text-white'
              }`}
            >
              Não Iniciados
            </button>
          </div>
        </section>

        {/* Tabela de Estudantes */}
        <section className="bg-surface border border-border-subtle rounded-xl shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table
              role="table"
              aria-label="Tabela de estudantes"
              className="w-full text-left text-sm"
            >
              <thead className="bg-base/60 text-xs text-text-muted uppercase font-mono border-b border-border-subtle">
                <tr>
                  <th
                    scope="col"
                    className="p-4 cursor-pointer hover:text-white transition-colors select-none"
                    onClick={() => handleSort('name')}
                  >
                    <div className="flex items-center gap-1.5">
                      <span>Estudante</span>
                      {renderSortIcon('name')}
                    </div>
                  </th>

                  <th
                    scope="col"
                    className="p-4 min-w-[210px] cursor-pointer hover:text-white transition-colors select-none"
                    onClick={() => handleSort('porcentagemConcluida')}
                  >
                    <div className="flex items-center gap-1.5">
                      <span>Progresso</span>
                      {renderSortIcon('porcentagemConcluida')}
                    </div>
                  </th>

                  <th scope="col" className="p-4">
                    Questões
                  </th>

                  <th
                    scope="col"
                    className="p-4 cursor-pointer hover:text-white transition-colors select-none"
                    onClick={() => handleSort('totalErros')}
                  >
                    <div className="flex items-center gap-1.5">
                      <span>Erros / Repetições</span>
                      {renderSortIcon('totalErros')}
                    </div>
                  </th>

                  <th
                    scope="col"
                    className="p-4 cursor-pointer hover:text-white transition-colors select-none"
                    onClick={() => handleSort('acertosDePrimeira')}
                  >
                    <div className="flex items-center gap-1.5">
                      <span>Acertos de 1ª</span>
                      {renderSortIcon('acertosDePrimeira')}
                    </div>
                  </th>

                  <th
                    scope="col"
                    className="p-4 cursor-pointer hover:text-white transition-colors select-none"
                    onClick={() => handleSort('ultimaAtividade')}
                  >
                    <div className="flex items-center gap-1.5">
                      <span>Última Atividade</span>
                      {renderSortIcon('ultimaAtividade')}
                    </div>
                  </th>

                  <th scope="col" className="p-4 text-right">
                    Ações
                  </th>
                </tr>
              </thead>

              <tbody className="divide-y divide-border-subtle/50 text-text-main">
                {studentsError ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center">
                      <div className="flex flex-col items-center justify-center gap-3">
                        <div className="p-2.5 bg-error/10 text-error rounded-full">
                          <AlertCircle size={20} />
                        </div>
                        <div className="space-y-1">
                          <p className="text-sm font-semibold text-white">
                            Não foi possível carregar os estudantes
                          </p>
                          <p className="text-xs text-text-muted">{studentsError}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setStudentsRetryCount((c) => c + 1)}
                          className="px-4 py-2 rounded-lg text-xs font-medium bg-primary text-white hover:bg-primary/90 transition-colors"
                        >
                          Tentar novamente
                        </button>
                      </div>
                    </td>
                  </tr>
                ) : isLoadingStudents && displayedStudents.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-text-muted text-sm">
                      <div className="inline-flex items-center gap-2">
                        <Loader2 size={16} className="animate-spin text-primary" />
                        <span>Carregando estudantes...</span>
                      </div>
                    </td>
                  </tr>
                ) : displayedStudents.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-text-muted text-sm">
                      Nenhum estudante encontrado para os filtros selecionados.
                    </td>
                  </tr>
                ) : (
                  displayedStudents.map((student) => {
                    return (
                      <tr
                        key={student.id}
                        className="hover:bg-base/40 transition-colors group cursor-pointer"
                        onClick={() => setSelectedStudent(student)}
                      >
                        {/* Estudante */}
                        <td className="p-4">
                          <div className="flex items-center gap-3">
                            <div className="w-9 h-9 rounded-full bg-primary/10 border border-border-subtle flex items-center justify-center text-primary font-bold text-xs shrink-0">
                              {student.image ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                  src={student.image}
                                  alt={student.name}
                                  className="w-full h-full rounded-full object-cover"
                                />
                              ) : (
                                <User size={16} />
                              )}
                            </div>
                            <div className="min-w-0">
                              <div className="font-semibold text-white truncate max-w-[180px] sm:max-w-xs">
                                {student.name}
                              </div>
                              <div className="text-xs text-text-muted truncate max-w-[180px] sm:max-w-xs">
                                {student.email}
                              </div>
                            </div>
                          </div>
                        </td>

                        {/* Progresso (% Concluído e % Restante) */}
                        <td className="p-4 min-w-[210px]">
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="font-mono font-bold text-white shrink-0">
                                {student.porcentagemConcluida}% concluído
                              </span>
                              <span className="text-[11px] text-text-muted font-mono shrink-0">
                                {student.porcentagemRestante}% restante
                              </span>
                            </div>
                            <div className="w-full h-2 bg-base rounded-full overflow-hidden border border-border-subtle">
                              <div
                                className={`h-full rounded-full transition-all duration-300 ${
                                  student.porcentagemConcluida === 100
                                    ? 'bg-success'
                                    : student.porcentagemConcluida > 0
                                    ? 'bg-primary'
                                    : 'bg-transparent'
                                }`}
                                style={{ width: `${student.porcentagemConcluida}%` }}
                              />
                            </div>
                          </div>
                        </td>

                        {/* Questões Concluídas */}
                        <td className="p-4 font-mono text-xs text-text-muted whitespace-nowrap">
                          <span className="text-white font-bold">{student.questoesConcluidas}</span>
                          {' / '}
                          {student.totalQuestoesAtivas}
                        </td>

                        {/* Total de Erros / Repetições */}
                        <td className="p-4 whitespace-nowrap">
                          {student.totalErros > 0 ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-mono font-semibold bg-error/10 text-error border border-error/20">
                              <AlertCircle size={12} />
                              {student.totalErros} {student.totalErros === 1 ? 'erro' : 'erros'}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-mono text-text-muted bg-base border border-border-subtle">
                              0 erros
                            </span>
                          )}
                        </td>

                        {/* Acertos de Primeira */}
                        <td className="p-4 font-mono text-xs text-text-muted whitespace-nowrap">
                          <span className="text-primary font-bold">{student.acertosDePrimeira}</span>
                          {' de '}
                          {student.questoesConcluidas}
                        </td>

                        {/* Última Atividade */}
                        <td className="p-4 text-xs text-text-muted whitespace-nowrap">
                          {formatDate(student.ultimaAtividade)}
                        </td>

                        {/* Ações */}
                        <td className="p-4 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={() => setSelectedStudent(student)}
                            aria-label="Ver Raio-X"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-base hover:bg-primary hover:text-white text-text-muted border border-border-subtle hover:border-primary transition-colors"
                          >
                            <Eye size={13} />
                            <span>Ver Raio-X</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Barra de Paginação (SPEC-009 / SPEC-010) */}
          <PaginationBar
            currentPage={effectiveCurrentPage}
            totalPages={effectiveTotalPages}
            pageSize={effectivePageSize}
            pageSizeOptions={[10, 25, 50]}
            totalItems={effectiveTotalItems}
            itemLabel="estudantes"
            isLoading={isLoadingStudents}
            onPageChange={(newPage) => setCurrentPage(newPage)}
            onPageSizeChange={handlePageSizeChange}
          />
        </section>
          </>
        )}
      </main>

      {/* Modal de Raio-X do Aluno */}
      <StudentDetailModal
        student={selectedStudent}
        isOpen={Boolean(selectedStudent)}
        onClose={() => setSelectedStudent(null)}
      />
    </div>
  );
};


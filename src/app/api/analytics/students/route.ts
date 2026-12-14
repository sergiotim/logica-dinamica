import { NextResponse } from 'next/server';
import { checkTeacherAuth } from '@/lib/apiAuth';
import { getStudentAnalyticsOverview } from '@/lib/analytics';
import type {
  AnalyticsSortDirection,
  StudentFilterStatus,
  StudentSortField,
} from '@/types';

const ALLOWED_PAGE_SIZES = new Set([10, 25, 50]);
const ALLOWED_STATUSES = new Set<StudentFilterStatus>([
  'todos',
  'em_andamento',
  'concluidos',
  'nao_iniciados',
]);
const ALLOWED_SORT_FIELDS = new Set<StudentSortField>([
  'name',
  'porcentagemConcluida',
  'totalErros',
  'acertosDePrimeira',
  'ultimaAtividade',
]);
const ALLOWED_SORT_DIRECTIONS = new Set<AnalyticsSortDirection>(['asc', 'desc']);

function parsePositiveInt(value: string | null, fallback: number): number {
  if (!value) return fallback;
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed < 1) return fallback;
  return parsed;
}

export async function GET(req: Request) {
  try {
    const auth = await checkTeacherAuth();
    if (!auth.authorized) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const { searchParams } = new URL(req.url);

    const page = parsePositiveInt(searchParams.get('page'), 1);
    const rawPageSize = parsePositiveInt(searchParams.get('pageSize'), 10);
    const pageSize = ALLOWED_PAGE_SIZES.has(rawPageSize) ? rawPageSize : 10;

    const rawSearch = searchParams.get('search')?.trim();
    const search = rawSearch ? rawSearch : undefined;

    const rawStatus = searchParams.get('status') as StudentFilterStatus | null;
    const status: StudentFilterStatus =
      rawStatus && ALLOWED_STATUSES.has(rawStatus) ? rawStatus : 'todos';

    const rawSortField = searchParams.get('sortField') as StudentSortField | null;
    const sortField: StudentSortField =
      rawSortField && ALLOWED_SORT_FIELDS.has(rawSortField)
        ? rawSortField
        : 'name';

    const rawSortDirection = searchParams.get(
      'sortDirection'
    ) as AnalyticsSortDirection | null;
    const sortDirection: AnalyticsSortDirection =
      rawSortDirection && ALLOWED_SORT_DIRECTIONS.has(rawSortDirection)
        ? rawSortDirection
        : 'asc';

    const includeKpis = searchParams.get('includeKpis') !== 'false';

    const data = await getStudentAnalyticsOverview({
      page,
      pageSize,
      search,
      status,
      sortField,
      sortDirection,
      includeKpis,
    });

    return NextResponse.json(data);
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : 'Erro interno do servidor';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

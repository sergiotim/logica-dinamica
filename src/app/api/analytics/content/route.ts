import { NextResponse } from 'next/server';
import { checkTeacherAuth } from '@/lib/apiAuth';
import { getContentAnalyticsOverview } from '@/lib/analytics';
import type { ContentQuestionLens } from '@/types';

const ALLOWED_PHASE_PAGE_SIZES = new Set([6, 12, 24]);
const ALLOWED_QUESTION_PAGE_SIZES = new Set([10, 25, 50]);
const ALLOWED_LENSES = new Set<ContentQuestionLens>([
  'mais_dificeis',
  'mais_faceis',
  'gargalos',
  'ordem_curso',
]);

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

    const phasePage = parsePositiveInt(searchParams.get('phasePage'), 1);
    const rawPhasePageSize = parsePositiveInt(
      searchParams.get('phasePageSize'),
      6
    );
    const phasePageSize = ALLOWED_PHASE_PAGE_SIZES.has(rawPhasePageSize)
      ? rawPhasePageSize
      : 6;

    const questionPage = parsePositiveInt(searchParams.get('questionPage'), 1);
    const rawQuestionPageSize = parsePositiveInt(
      searchParams.get('questionPageSize'),
      10
    );
    const questionPageSize = ALLOWED_QUESTION_PAGE_SIZES.has(
      rawQuestionPageSize
    )
      ? rawQuestionPageSize
      : 10;

    const rawPhaseId = searchParams.get('phaseId')?.trim();
    const phaseId = rawPhaseId ? rawPhaseId : undefined;

    const rawLens = searchParams.get('lens') as ContentQuestionLens | null;
    const lens: ContentQuestionLens =
      rawLens && ALLOWED_LENSES.has(rawLens) ? rawLens : 'mais_dificeis';

    const rawType = searchParams.get('type')?.trim();
    const type = rawType ? rawType : undefined;

    const rawSearch = searchParams.get('search')?.trim();
    const search = rawSearch ? rawSearch : undefined;

    const data = await getContentAnalyticsOverview({
      phasePage,
      phasePageSize,
      questionPage,
      questionPageSize,
      phaseId,
      lens,
      type,
      search,
    });

    return NextResponse.json(data);
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : 'Erro interno do servidor';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

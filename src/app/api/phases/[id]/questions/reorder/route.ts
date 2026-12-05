import { NextResponse } from 'next/server';
import { isTeacherRequest } from '@/lib/apiAuth';
import { isValidOrderedIds } from '@/lib/apiValidation';
import { reorderQuestionsInDb, PhaseNotFoundError } from '@/lib/db';

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    if (!(await isTeacherRequest())) {
      return NextResponse.json(
        { error: 'Não autorizado. Apenas professores podem reordenar questões.' },
        { status: 403 }
      );
    }

    const { id: phaseId } = await params;
    const body = (await req.json()) as { orderedIds?: unknown };
    const orderedIds = body?.orderedIds;

    if (!phaseId || !phaseId.trim() || !isValidOrderedIds(orderedIds)) {
      return NextResponse.json(
        { error: 'Lista orderedIds inválida ou vazia.' },
        { status: 400 }
      );
    }

    const result = await reorderQuestionsInDb(phaseId, orderedIds);
    return NextResponse.json({ success: true, ...result });
  } catch (error: unknown) {
    if (error instanceof PhaseNotFoundError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    console.error('Erro ao reordenar questões no banco:', error);
    const message =
      error instanceof Error ? error.message : 'Erro ao reordenar questões no banco';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

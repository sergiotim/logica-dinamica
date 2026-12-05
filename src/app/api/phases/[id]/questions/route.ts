import { NextResponse } from 'next/server';
import { isTeacherRequest } from '@/lib/apiAuth';
import { isValidQuestionPayload } from '@/lib/apiValidation';
import {
  createQuestionInDb,
  PhaseNotFoundError,
  DuplicateQuestionError,
} from '@/lib/db';

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    if (!(await isTeacherRequest())) {
      return NextResponse.json(
        { error: 'Não autorizado. Apenas professores podem criar questões.' },
        { status: 403 }
      );
    }

    const { id: phaseId } = await params;
    const body = (await req.json()) as { question?: unknown };
    const question = body?.question;

    if (!phaseId || !phaseId.trim() || !isValidQuestionPayload(question)) {
      return NextResponse.json(
        { error: 'Dados da questão inválidos ou ausentes.' },
        { status: 400 }
      );
    }

    const result = await createQuestionInDb(phaseId, question);
    return NextResponse.json({ success: true, ...result }, { status: 201 });
  } catch (error: unknown) {
    if (error instanceof PhaseNotFoundError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    if (error instanceof DuplicateQuestionError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    console.error('Erro ao criar questão no banco:', error);
    const message = error instanceof Error ? error.message : 'Erro ao criar questão no banco';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

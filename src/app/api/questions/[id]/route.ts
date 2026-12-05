import { NextResponse } from 'next/server';
import { isTeacherRequest } from '@/lib/apiAuth';
import { isValidQuestionPayload } from '@/lib/apiValidation';
import {
  updateQuestionInDb,
  deleteQuestionFromDb,
  QuestionNotFoundError,
} from '@/lib/db';

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    if (!(await isTeacherRequest())) {
      return NextResponse.json(
        { error: 'Não autorizado. Apenas professores podem editar questões.' },
        { status: 403 }
      );
    }

    const { id } = await params;
    const body = (await req.json()) as { question?: unknown };
    const question = body?.question;

    if (!id || !id.trim() || !isValidQuestionPayload(question) || question.id !== id) {
      return NextResponse.json(
        { error: 'Dados da questão inválidos ou identificador divergente.' },
        { status: 400 }
      );
    }

    await updateQuestionInDb(question);
    return NextResponse.json({ success: true, questionId: id });
  } catch (error: unknown) {
    if (error instanceof QuestionNotFoundError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    console.error('Erro ao atualizar questão no banco:', error);
    const message =
      error instanceof Error ? error.message : 'Erro ao atualizar questão no banco';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    if (!(await isTeacherRequest())) {
      return NextResponse.json(
        { error: 'Não autorizado. Apenas professores podem excluir questões.' },
        { status: 403 }
      );
    }

    const { id } = await params;
    if (!id || !id.trim()) {
      return NextResponse.json(
        { error: 'Identificador da questão não informado.' },
        { status: 400 }
      );
    }

    const result = await deleteQuestionFromDb(id);
    return NextResponse.json({ success: true, ...result });
  } catch (error: unknown) {
    if (error instanceof QuestionNotFoundError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    console.error('Erro ao excluir questão no banco:', error);
    const message =
      error instanceof Error ? error.message : 'Erro ao excluir questão no banco';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

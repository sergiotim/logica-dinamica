import { NextResponse } from 'next/server';
import { checkTeacherAuth } from '@/lib/apiAuth';
import { getQuestionDetailAnalytics } from '@/lib/analytics';

export async function GET(
  _req: Request,
  props: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await checkTeacherAuth();
    if (!auth.authorized) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const { id } = await props.params;
    if (!id) {
      return NextResponse.json(
        { error: 'Identificador da questão não informado' },
        { status: 400 }
      );
    }

    const data = await getQuestionDetailAnalytics(id);
    return NextResponse.json(data);
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : 'Erro interno do servidor';
    const status = message.includes('não encontrada') ? 404 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}

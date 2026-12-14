import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { isTeacherSessionUser } from '@/lib/teacherAuth';

export async function checkTeacherAuth(): Promise<
  { authorized: true } | { authorized: false; status: 401 | 403; error: string }
> {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) {
    return {
      authorized: false,
      status: 401,
      error: 'Não autenticado',
    };
  }

  if (!isTeacherSessionUser(session.user)) {
    return {
      authorized: false,
      status: 403,
      error: 'Não autorizado. Acesso restrito a professores.',
    };
  }

  return { authorized: true };
}

/**
 * Verifica se a requisição atual pertence a um usuário autenticado com papel TEACHER
 * (via sessão ou lista TEACHER_EMAILS).
 */
export async function isTeacherRequest(): Promise<boolean> {
  const result = await checkTeacherAuth();
  return result.authorized;
}

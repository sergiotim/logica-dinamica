import type { Prisma } from '@prisma/client';
import { PREVIEW_EMAIL_DOMAIN } from '@/lib/previewAuth';

/**
 * Retorna a lista normalizada (trim + lowercase) de e-mails docentes configurados em TEACHER_EMAILS.
 */
export function getTeacherEmails(): string[] {
  return (process.env.TEACHER_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Verifica se o e-mail informado consta na lista TEACHER_EMAILS.
 */
export function isTeacherEmail(email?: string | null): boolean {
  if (!email) {
    return false;
  }
  const normalized = email.trim().toLowerCase();
  return getTeacherEmails().includes(normalized);
}

/**
 * Verifica se o usuário de sessão possui papel TEACHER ou e-mail listado em TEACHER_EMAILS.
 */
export function isTeacherSessionUser(
  user?: { role?: string | null; email?: string | null } | null
): boolean {
  if (!user) {
    return false;
  }
  if (user.role === 'TEACHER') {
    return true;
  }
  return isTeacherEmail(user.email);
}

/**
 * Constrói o filtro Prisma para identificar apenas alunos reais (role STUDENT,
 * excluindo contas de preview e e-mails listados em TEACHER_EMAILS).
 */
export function buildRealStudentUserWhere(): Prisma.UserWhereInput {
  const teacherEmails = getTeacherEmails();
  const previewExclusion: Prisma.UserWhereInput = {
    NOT: { email: { endsWith: PREVIEW_EMAIL_DOMAIN, mode: 'insensitive' } },
  };

  if (teacherEmails.length === 0) {
    return {
      role: 'STUDENT',
      OR: [{ email: null }, previewExclusion],
    };
  }

  return {
    role: 'STUDENT',
    OR: [
      { email: null },
      {
        AND: [
          previewExclusion,
          { NOT: { email: { in: teacherEmails, mode: 'insensitive' } } },
        ],
      },
    ],
  };
}

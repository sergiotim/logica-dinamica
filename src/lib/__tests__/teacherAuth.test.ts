import {
  getTeacherEmails,
  isTeacherEmail,
  isTeacherSessionUser,
  buildRealStudentUserWhere,
} from '@/lib/teacherAuth';

describe('teacherAuth (helper centralizado de TEACHER_EMAILS e filtro de alunos reais)', () => {
  const originalTeacherEmails = process.env.TEACHER_EMAILS;

  beforeEach(() => {
    delete process.env.TEACHER_EMAILS;
  });

  afterAll(() => {
    if (originalTeacherEmails === undefined) {
      delete process.env.TEACHER_EMAILS;
    } else {
      process.env.TEACHER_EMAILS = originalTeacherEmails;
    }
  });

  describe('getTeacherEmails()', () => {
    it('retorna [] quando TEACHER_EMAILS não está definido ou é vazio', () => {
      expect(getTeacherEmails()).toEqual([]);

      process.env.TEACHER_EMAILS = '   ,  , ';
      expect(getTeacherEmails()).toEqual([]);
    });

    it('normaliza espaços, caixa alta e ignora itens vazios', () => {
      process.env.TEACHER_EMAILS = ' Prof@ULBRA.br , , docente@ulbra.br ';
      expect(getTeacherEmails()).toEqual(['prof@ulbra.br', 'docente@ulbra.br']);
    });
  });

  describe('isTeacherEmail()', () => {
    it('reconhece e-mails da lista ignorando espaços e maiúsculas', () => {
      process.env.TEACHER_EMAILS = 'prof@ulbra.br, docente@ulbra.br';
      expect(isTeacherEmail(' PROF@ULBRA.BR ')).toBe(true);
      expect(isTeacherEmail('docente@ulbra.br')).toBe(true);
    });

    it('retorna false para null, undefined ou e-mail fora da lista', () => {
      process.env.TEACHER_EMAILS = 'prof@ulbra.br';
      expect(isTeacherEmail(null)).toBe(false);
      expect(isTeacherEmail(undefined)).toBe(false);
      expect(isTeacherEmail('aluno@ulbra.br')).toBe(false);
    });
  });

  describe('isTeacherSessionUser()', () => {
    it('retorna true para role TEACHER ou e-mail presente em TEACHER_EMAILS', () => {
      process.env.TEACHER_EMAILS = 'prof@ulbra.br';
      expect(isTeacherSessionUser({ role: 'TEACHER', email: 'qualquer@ulbra.br' })).toBe(true);
      expect(isTeacherSessionUser({ role: 'STUDENT', email: 'prof@ulbra.br' })).toBe(true);
    });

    it('retorna false para STUDENT fora da lista, null ou undefined', () => {
      process.env.TEACHER_EMAILS = 'prof@ulbra.br';
      expect(isTeacherSessionUser({ role: 'STUDENT', email: 'aluno@ulbra.br' })).toBe(false);
      expect(isTeacherSessionUser(null)).toBe(false);
      expect(isTeacherSessionUser(undefined)).toBe(false);
    });
  });

  describe('buildRealStudentUserWhere()', () => {
    it('retorna filtro de STUDENT excluindo preview quando TEACHER_EMAILS está vazio', () => {
      expect(buildRealStudentUserWhere()).toEqual({
        role: 'STUDENT',
        OR: [
          { email: null },
          { NOT: { email: { endsWith: '@logica-dinamica.local', mode: 'insensitive' } } },
        ],
      });
    });

    it('exclui também TEACHER_EMAILS quando configurado', () => {
      process.env.TEACHER_EMAILS = 'prof@ulbra.br, docente@ulbra.br';
      expect(buildRealStudentUserWhere()).toEqual({
        role: 'STUDENT',
        OR: [
          { email: null },
          {
            AND: [
              { NOT: { email: { endsWith: '@logica-dinamica.local', mode: 'insensitive' } } },
              { NOT: { email: { in: ['prof@ulbra.br', 'docente@ulbra.br'], mode: 'insensitive' } } },
            ],
          },
        ],
      });
    });
  });
});

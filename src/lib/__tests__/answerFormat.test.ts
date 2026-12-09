import {
  extractQuestionAnswerContext,
  formatAnalyticsAnswer,
  formatSubmittedAnswer,
} from '@/lib/answerFormat';

describe('answerFormat', () => {
  describe('extractQuestionAnswerContext', () => {
    it('extrai frases para DIAGRAMACAO e diagramacao', () => {
      const frases = [
        { id: 's1', texto: 'Premissa 1' },
        { id: 'f_mx9o7kv', texto: 'Conclusão' },
      ];
      expect(extractQuestionAnswerContext('DIAGRAMACAO', { frases })).toEqual({ frases });
      expect(extractQuestionAnswerContext('diagramacao', { frases })).toEqual({ frases });
    });

    it('extrai opcoes para MULTIPLA_ESCOLHA e multipla_escolha', () => {
      const opcoes = [{ id: 'opt_1', texto: 'Opção A' }];
      expect(extractQuestionAnswerContext('MULTIPLA_ESCOLHA', { opcoes })).toEqual({ opcoes });
      expect(extractQuestionAnswerContext('multipla_escolha', { opcoes })).toEqual({ opcoes });
    });

    it('retorna undefined para outros tipos, content nulo/vazio ou arrays vazios', () => {
      expect(extractQuestionAnswerContext('FORMALIZACAO', { dicas: ['d1'] })).toBeUndefined();
      expect(extractQuestionAnswerContext('TABELA_VERDADE', { expressao: 'P ∧ Q' })).toBeUndefined();
      expect(extractQuestionAnswerContext('FORMALIZACAO_ARGUMENTO', { dicas: [] })).toBeUndefined();
      expect(extractQuestionAnswerContext('DIAGRAMACAO', null)).toBeUndefined();
      expect(extractQuestionAnswerContext('DIAGRAMACAO', {})).toBeUndefined();
      expect(extractQuestionAnswerContext('DIAGRAMACAO', { frases: [] })).toBeUndefined();
      expect(extractQuestionAnswerContext('MULTIPLA_ESCOLHA', { opcoes: [] })).toBeUndefined();
    });
  });

  describe('formatAnalyticsAnswer - diagramacao', () => {
    it('ordena pelo answerContext, gera parts e tooltip sem vazar IDs internos', () => {
      const answer = { f_mx9o7kv: 'P', s3: 'C', s1: 'P', s2: 'P' };
      const ctx = {
        frases: [
          { id: 's1', texto: 'Todo humano é mortal.' },
          { id: 's2', texto: 'Sócrates é humano.' },
          { id: 's3', texto: 'Logo, Sócrates é mortal.' },
          { id: 'f_mx9o7kv', texto: 'Premissa extra.' },
        ],
      };

      const res = formatAnalyticsAnswer(answer, 'diagramacao', ctx);
      expect(res.text).toBe('F1: P • F2: P • F3: C • F4: P');
      expect(res.parts).toEqual([
        { label: 'F1', value: 'P', tooltip: 'F1 (P): Todo humano é mortal.' },
        { label: 'F2', value: 'P', tooltip: 'F2 (P): Sócrates é humano.' },
        { label: 'F3', value: 'C', tooltip: 'F3 (C): Logo, Sócrates é mortal.' },
        { label: 'F4', value: 'P', tooltip: 'F4 (P): Premissa extra.' },
      ]);
      expect(res.tooltip).toContain('Todo humano é mortal.');
      expect(res.tooltip).toContain('Premissa extra.');
      expect(res.text).not.toContain('f_mx9o7kv');
      expect(res.text).not.toContain('s1');
      expect(res.tooltip).not.toContain('f_mx9o7kv');
      expect(res.tooltip).not.toContain('s1');
    });

    it('suporta mais de 6 frases sem cair em JSON.stringify', () => {
      const frases = Array.from({ length: 7 }, (_, i) => ({
        id: `f_${i + 1}`,
        texto: `Frase ${i + 1}`,
      }));
      const answer = Object.fromEntries(frases.map((f, i) => [f.id, i === 6 ? 'C' : 'P']));

      const res = formatAnalyticsAnswer(answer, 'diagramacao', { frases });
      expect(res.text).toBe('F1: P • F2: P • F3: P • F4: P • F5: P • F6: P • F7: C');
      expect(res.text).not.toContain('{');
      expect(res.parts).toHaveLength(7);
    });

    it('trata chave órfã com índice sequencial e tooltip de frase removida sem expor ID', () => {
      const res = formatAnalyticsAnswer(
        { s1: 'P', s2: 'C', f_orfao99: 'P' },
        'diagramacao',
        { frases: [{ id: 's1', texto: 'Frase 1' }, { id: 's2', texto: 'Frase 2' }] }
      );
      expect(res.text).toBe('F1: P • F2: C • F3: P');
      expect(res.parts?.[2]).toEqual({
        label: 'F3',
        value: 'P',
        tooltip: expect.stringMatching(/removida/i),
      });
      expect(res.text).not.toContain('f_orfao99');
      expect(res.tooltip).not.toContain('f_orfao99');
    });

    it('sem answerContext mapeia chaves sequencialmente sem expor IDs', () => {
      const res = formatAnalyticsAnswer({ f_mx9o7kv: 'P', f_abc123: 'C' }, 'diagramacao');
      expect(res.text).toBe('F1: P • F2: C');
      expect(res.text).not.toContain('f_mx9o7kv');
      expect(res.text).not.toContain('f_abc123');
    });

    it('retorna text vazio para objeto vazio', () => {
      expect(formatAnalyticsAnswer({}, 'diagramacao')).toEqual({ text: '' });
    });
  });

  describe('formatAnalyticsAnswer - multipla_escolha', () => {
    it('mapeia ID para texto limpando markdown básico e preservando símbolos lógicos', () => {
      const res = formatAnalyticsAnswer('opt_mx9o7kv', 'multipla_escolha', {
        opcoes: [{ id: 'opt_mx9o7kv', texto: 'É uma **tautologia**: ~(P ∧ Q) ↔ (~P ∨ ~Q) e ∀x(P → Q)' }],
      });
      expect(res.text).toBe('É uma tautologia: ~(P ∧ Q) ↔ (~P ∨ ~Q) e ∀x(P → Q)');
    });

    it('resume texto longo (> 60 chars) com reticências mantendo completo no tooltip', () => {
      const texto = 'Esta alternativa explica detalhadamente por que o argumento dedutivo é válido.';
      const res = formatAnalyticsAnswer('opt_longa', 'multipla_escolha', {
        opcoes: [{ id: 'opt_longa', texto }],
      });
      expect(res.text.length).toBeLessThanOrEqual(61);
      expect(res.text.endsWith('…')).toBe(true);
      expect(res.tooltip).toBe(texto);
    });

    it('faz fallback para Opção N quando texto da opção está vazio', () => {
      const res = formatAnalyticsAnswer('opt_2', 'multipla_escolha', {
        opcoes: [
          { id: 'opt_1', texto: 'Primeira' },
          { id: 'opt_2', texto: '   ' },
        ],
      });
      expect(res.text).toBe('Opção 2');
    });

    it('retorna Alternativa removida com tooltip quando ID não existe no answerContext', () => {
      const res = formatAnalyticsAnswer('opt_inexistente', 'multipla_escolha', {
        opcoes: [{ id: 'opt_1', texto: 'Opção A' }],
      });
      expect(res.text).toBe('Alternativa removida');
      expect(res.tooltip).toBeTruthy();
      expect(res.text).not.toContain('opt_inexistente');
    });

    it('sem answerContext oculta ID interno opt_* retornando Alternativa selecionada', () => {
      const res = formatAnalyticsAnswer('opt_abc123', 'multipla_escolha');
      expect(res.text).toBe('Alternativa selecionada');
      expect(res.text).not.toContain('opt_abc123');
    });
  });

  describe('formatAnalyticsAnswer e formatSubmittedAnswer - demais tipos', () => {
    it('mantém string intacta e formata arrays, objetos curtos e nulos', () => {
      expect(formatAnalyticsAnswer('P → Q', 'formalizacao').text).toBe('P → Q');
      expect(formatSubmittedAnswer('P → Q', 'formalizacao')).toBe('P → Q');

      expect(formatAnalyticsAnswer(['V', 'F', 'F', 'F'], 'tabela_verdade').text).toBe('V | F | F | F');
      expect(formatSubmittedAnswer(['V', 'F', 'F', 'F'], 'tabela_verdade')).toBe('V | F | F | F');

      expect(
        formatAnalyticsAnswer({ premissas: ['P'], conclusao: 'Q' }, 'formalizacao_argumento').text
      ).toBe('premissas: P • conclusao: Q');
      expect(
        formatSubmittedAnswer({ premissas: ['P'], conclusao: 'Q' }, 'formalizacao_argumento')
      ).toBe('premissas: P • conclusao: Q');

      expect(formatAnalyticsAnswer(null, 'formalizacao').text).toBe('');
      expect(formatSubmittedAnswer(undefined, 'formalizacao')).toBe('');
    });
  });
});

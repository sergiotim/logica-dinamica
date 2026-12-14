import type { QuestionAnswerContext, QuestionAnswerOptionRef } from '@/types';

export interface FormattedAnswerPart {
  label: string;
  value?: string;
  tooltip?: string;
}

export interface FormattedAnswerResult {
  text: string;
  tooltip?: string;
  parts?: FormattedAnswerPart[];
}

export const MAX_OPTION_PREVIEW_LENGTH = 60;

/** Remove apenas markdown inline seguro, preservando operadores e símbolos lógicos. */
export function cleanMarkdownText(raw: string): string {
  return raw
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

export function summarizeText(
  text: string,
  maxLength = MAX_OPTION_PREVIEW_LENGTH
): string {
  if (text.length <= maxLength) {
    return text;
  }
  return text.slice(0, maxLength - 1).trimEnd() + '…';
}

function extractOptionRefs(rawList: unknown): QuestionAnswerOptionRef[] {
  if (!Array.isArray(rawList)) {
    return [];
  }
  const refs: QuestionAnswerOptionRef[] = [];
  for (const item of rawList) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      continue;
    }
    const record = item as Record<string, unknown>;
    if (typeof record.id === 'string' && record.id.trim() !== '') {
      refs.push({
        id: record.id,
        texto: typeof record.texto === 'string' ? record.texto : '',
      });
    }
  }
  return refs;
}

export function extractQuestionAnswerContext(
  tipo: string | undefined | null,
  content: unknown
): QuestionAnswerContext | undefined {
  if (!content || typeof content !== 'object' || Array.isArray(content)) {
    return undefined;
  }
  const record = content as Record<string, unknown>;
  const normalizedType = tipo?.toLowerCase();

  if (normalizedType === 'diagramacao') {
    const frases = extractOptionRefs(record.frases);
    return frases.length > 0 ? { frases } : undefined;
  }
  if (normalizedType === 'multipla_escolha') {
    const opcoes = extractOptionRefs(record.opcoes);
    return opcoes.length > 0 ? { opcoes } : undefined;
  }
  return undefined;
}

function formatDiagramacaoAnswer(
  record: Record<string, unknown>,
  answerContext?: QuestionAnswerContext
): FormattedAnswerResult {
  const entries = Object.entries(record);
  if (entries.length === 0) {
    return { text: '' };
  }

  const formatVal = (v: unknown) =>
    Array.isArray(v) ? v.join(', ') : String(v);
  const parts: FormattedAnswerPart[] = [];

  if (answerContext?.frases?.length) {
    const seenKeys = new Set<string>();
    answerContext.frases.forEach((frase, idx) => {
      if (!Object.prototype.hasOwnProperty.call(record, frase.id)) {
        return;
      }
      const val = formatVal(record[frase.id]);
      const cleanText = cleanMarkdownText(frase.texto);
      const label = `F${idx + 1}`;
      parts.push({
        label,
        value: val,
        tooltip: cleanText ? `${label} (${val}): ${cleanText}` : undefined,
      });
      seenKeys.add(frase.id);
    });

    let orphanOffset = 1;
    for (const [k, v] of entries) {
      if (seenKeys.has(k)) {
        continue;
      }
      const nextIdx = answerContext.frases.length + orphanOffset;
      orphanOffset += 1;
      const val = formatVal(v);
      const label = `F${nextIdx}`;
      parts.push({
        label,
        value: val,
        tooltip: `${label} (${val}): Frase removida da questão`,
      });
    }
  } else {
    entries.forEach(([, v], idx) => {
      parts.push({ label: `F${idx + 1}`, value: formatVal(v) });
    });
  }

  const text = parts.map((p) => `${p.label}: ${p.value}`).join(' • ');
  const tooltipLines = parts
    .map((p) => p.tooltip)
    .filter((t): t is string => Boolean(t));

  return {
    text,
    ...(tooltipLines.length > 0 ? { tooltip: tooltipLines.join('\n') } : {}),
    parts,
  };
}

function formatMultipleChoiceAnswer(
  answer: string,
  answerContext?: QuestionAnswerContext
): FormattedAnswerResult {
  if (answer.trim() === '') {
    return { text: '' };
  }

  if (answerContext?.opcoes?.length) {
    const idx = answerContext.opcoes.findIndex((opt) => opt.id === answer);
    if (idx !== -1) {
      const cleaned = cleanMarkdownText(answerContext.opcoes[idx].texto);
      if (!cleaned) {
        return { text: `Opção ${idx + 1}` };
      }
      return { text: summarizeText(cleaned), tooltip: cleaned };
    }
    return {
      text: 'Alternativa removida',
      tooltip: 'Esta alternativa não existe mais na questão',
    };
  }

  if (/^(opt|f)_[a-z0-9]+$/i.test(answer.trim())) {
    return { text: 'Alternativa selecionada' };
  }

  const cleaned = cleanMarkdownText(answer);
  return {
    text: summarizeText(cleaned),
    ...(cleaned.length > MAX_OPTION_PREVIEW_LENGTH
      ? { tooltip: cleaned }
      : {}),
  };
}

export function formatAnalyticsAnswer(
  answer: unknown,
  tipo?: string,
  answerContext?: QuestionAnswerContext
): FormattedAnswerResult {
  if (answer === null || answer === undefined) {
    return { text: '' };
  }

  const normalizedType = (tipo || '').toLowerCase();

  if (
    normalizedType === 'diagramacao' &&
    typeof answer === 'object' &&
    !Array.isArray(answer)
  ) {
    return formatDiagramacaoAnswer(
      answer as Record<string, unknown>,
      answerContext
    );
  }

  if (normalizedType === 'multipla_escolha' && typeof answer === 'string') {
    return formatMultipleChoiceAnswer(answer, answerContext);
  }

  if (typeof answer === 'string') {
    return { text: answer };
  }
  if (Array.isArray(answer)) {
    return { text: answer.join(' | ') };
  }
  if (typeof answer === 'object') {
    const entries = Object.entries(answer as Record<string, unknown>);
    if (entries.length === 0) {
      return { text: '' };
    }
    if (entries.length <= 6) {
      return {
        text: entries
          .map(
            ([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : String(v)}`
          )
          .join(' • '),
      };
    }
    return { text: JSON.stringify(answer) };
  }

  return { text: String(answer) };
}

export function formatSubmittedAnswer(
  answer: unknown,
  tipo?: string,
  answerContext?: QuestionAnswerContext
): string {
  return formatAnalyticsAnswer(answer, tipo, answerContext).text;
}

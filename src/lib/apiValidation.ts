import type { Question } from '@/types';

/**
 * Valida se o payload recebido possui os campos base obrigatórios de uma questão.
 */
export function isValidQuestionPayload(item: unknown): item is Question {
  if (!item || typeof item !== 'object') return false;
  const q = item as Partial<Question>;
  return (
    typeof q.id === 'string' &&
    q.id.trim().length > 0 &&
    typeof q.tipo === 'string' &&
    q.tipo.trim().length > 0 &&
    typeof q.topico === 'string' &&
    typeof q.enunciado === 'string' &&
    q.enunciado.trim().length > 0
  );
}

/**
 * Valida se a lista de IDs para reordenação é um array não vazio de strings válidas.
 */
export function isValidOrderedIds(orderedIds: unknown): orderedIds is string[] {
  return (
    Array.isArray(orderedIds) &&
    orderedIds.length > 0 &&
    orderedIds.every((item): item is string => typeof item === 'string' && item.trim().length > 0)
  );
}

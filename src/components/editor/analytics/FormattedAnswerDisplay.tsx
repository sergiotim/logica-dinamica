import React from 'react';
import type { FormattedAnswerResult } from '@/lib/answerFormat';

export interface FormattedAnswerDisplayProps {
  formatted: FormattedAnswerResult;
  className?: string;
}

/**
 * Renderiza uma resposta formatada para os modais de Raio-X com suporte a partes e tooltips.
 */
export const FormattedAnswerDisplay: React.FC<FormattedAnswerDisplayProps> = ({
  formatted,
  className,
}) => {
  if (!formatted.text) return null;

  if (formatted.parts && formatted.parts.length > 0) {
    return (
      <span title={formatted.tooltip} className={className}>
        {formatted.parts.map((part, idx) => (
          <React.Fragment key={`${part.label}-${idx}`}>
            {idx > 0 && <span aria-hidden="true"> • </span>}
            <span title={part.tooltip}>
              {part.value !== undefined ? `${part.label}: ${part.value}` : part.label}
            </span>
          </React.Fragment>
        ))}
      </span>
    );
  }

  return (
    <span title={formatted.tooltip} className={className}>
      {formatted.text}
    </span>
  );
};

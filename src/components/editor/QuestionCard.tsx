import React from 'react';
import { Question } from '@/types';
import { Button } from '@/components/ui/Button';
import { Pencil, Trash2, GripVertical, Eye, EyeOff, Loader2 } from 'lucide-react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';

interface QuestionCardProps {
  question: Question;
  index: number;
  onEdit: (question: Question) => void;
  onToggleVisibility?: () => void;
  onDelete: (questionId: string) => void;
  isStructuralDisabled?: boolean;
  isDeletingImpactLoading?: boolean;
}

export const QuestionCard: React.FC<QuestionCardProps> = ({
  question,
  index,
  onEdit,
  onToggleVisibility,
  onDelete,
  isStructuralDisabled = false,
  isDeletingImpactLoading = false,
}) => {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: question.id, disabled: isStructuralDisabled });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 50 : 1,
  };

  const getBadgeLabel = () => {
    switch (question.tipo) {
      case 'diagramacao':
        return 'Diagramação';
      case 'tabela_verdade':
        return 'Tabela-Verdade';
      case 'formalizacao':
        return 'Formalização';
      default:
        return 'Questão';
    }
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`bg-surface border border-border-subtle rounded-xl p-4 flex flex-col md:flex-row items-start md:items-center justify-between gap-4 transition-colors ${
        question.oculta ? 'opacity-50' : ''
      } ${
        isDragging
          ? 'opacity-90 scale-[1.01] shadow-2xl border-primary'
          : 'hover:border-border-subtle/80'
      }`}
    >
      <div className="flex items-start gap-3 flex-1 min-w-0">
        {/* Handle de Drag and Drop */}
        <div
          {...attributes}
          {...listeners}
          className={`touch-none p-1 text-text-muted/60 rounded transition-colors shrink-0 pt-1 ${
            isStructuralDisabled
              ? 'opacity-40 cursor-not-allowed'
              : 'cursor-grab active:cursor-grabbing hover:text-white'
          }`}
          title="Arraste para reordenar a questão"
          aria-label={`Reordenar questão ${index + 1}`}
        >
          <GripVertical size={18} />
        </div>

        <span className="text-text-muted font-mono font-bold text-sm shrink-0 pt-0.5">
          Q{index + 1}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 mb-1">
            <span className="text-xs font-mono font-semibold text-primary bg-primary/10 px-2 py-0.5 rounded border border-primary/20">
              {getBadgeLabel()}
            </span>
            {question.topico && (
              <span className="text-xs font-mono text-text-muted truncate">
                {question.topico}
              </span>
            )}
          </div>
          <p className="text-text-main font-medium text-sm line-clamp-2">
            {question.enunciado || <span className="italic text-text-muted">Sem enunciado</span>}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2 self-end md:self-center shrink-0">
        {onToggleVisibility && (
          <Button
            type="button"
            variant="outline"
            onClick={onToggleVisibility}
            disabled={isStructuralDisabled || isDeletingImpactLoading}
            className="text-xs px-3 py-1.5 flex items-center gap-1.5 border-border-subtle text-text-muted hover:text-white disabled:opacity-40 disabled:cursor-not-allowed"
            title={question.oculta ? 'Mostrar questão' : 'Ocultar questão'}
            aria-label="Alternar visibilidade"
          >
            {question.oculta ? <EyeOff size={14} /> : <Eye size={14} />}
          </Button>
        )}
        <Button
          type="button"
          variant="outline"
          onClick={() => onEdit(question)}
          disabled={isStructuralDisabled || isDeletingImpactLoading}
          className="text-xs px-3 py-1.5 flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <Pencil size={14} /> Editar
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={() => onDelete(question.id)}
          disabled={isStructuralDisabled || isDeletingImpactLoading}
          className="text-xs px-3 py-1.5 border-border-subtle hover:border-error hover:text-error text-text-muted transition-colors flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
        >
          {isDeletingImpactLoading ? (
            <>
              <Loader2 size={14} className="animate-spin" /> Verificando...
            </>
          ) : (
            <>
              <Trash2 size={14} /> Excluir
            </>
          )}
        </Button>
      </div>
    </div>
  );
};

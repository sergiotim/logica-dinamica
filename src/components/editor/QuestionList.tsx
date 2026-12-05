import React, { useState, useRef, useEffect } from 'react';
import { Question, QuestionDeletionImpact } from '@/types';
import { QuestionCard } from './QuestionCard';
import { Button } from '@/components/ui/Button';
import { Plus } from 'lucide-react';

import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { restrictToParentElement, restrictToVerticalAxis } from '@dnd-kit/modifiers';

interface QuestionListProps {
  questoes: Question[];
  onAddQuestion: () => void;
  onEditQuestion: (question: Question) => void;
  onToggleQuestionVisibility?: (question: Question) => void;
  onDeleteQuestion: (questionId: string) => void;
  onRequestQuestionImpact?: (questionId: string) => Promise<QuestionDeletionImpact | null>;
  onReorderQuestions: (oldIndex: number, newIndex: number) => void;
  isStructuralDisabled?: boolean;
  onModalVisibilityChange?: (isOpen: boolean) => void;
}

export const QuestionList: React.FC<QuestionListProps> = ({
  questoes,
  onAddQuestion,
  onEditQuestion,
  onToggleQuestionVisibility,
  onDeleteQuestion,
  onRequestQuestionImpact,
  onReorderQuestions,
  isStructuralDisabled = false,
  onModalVisibilityChange,
}) => {
  const [deletingQuestionId, setDeletingQuestionId] = useState<string | null>(null);
  const [loadingImpactQuestionId, setLoadingImpactQuestionId] = useState<string | null>(null);
  const [impactStatus, setImpactStatus] = useState<'idle' | 'loading' | 'loaded' | 'error'>('idle');
  const [deletionImpact, setDeletionImpact] = useState<QuestionDeletionImpact | null>(null);
  const impactRequestIdRef = useRef(0);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    onModalVisibilityChange?.(Boolean(deletingQuestionId));
  }, [deletingQuestionId, onModalVisibilityChange]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const handleDragEnd = (event: DragEndEvent) => {
    if (isStructuralDisabled) return;
    const { active, over } = event;
    if (over && active.id !== over.id) {
      const oldIndex = questoes.findIndex((q) => q.id === active.id);
      const newIndex = questoes.findIndex((q) => q.id === over.id);
      if (oldIndex !== -1 && newIndex !== -1) {
        onReorderQuestions(oldIndex, newIndex);
      }
    }
  };

  const questionToDelete = questoes.find((q) => q.id === deletingQuestionId);

  const handleClickDelete = (questionId: string) => {
    if (isStructuralDisabled || impactStatus === 'loading') return;

    setDeletionImpact(null);

    if (onRequestQuestionImpact) {
      const reqId = ++impactRequestIdRef.current;
      setLoadingImpactQuestionId(questionId);
      setImpactStatus('loading');

      onRequestQuestionImpact(questionId)
        .then((impact) => {
          if (!isMountedRef.current || impactRequestIdRef.current !== reqId) {
            return;
          }
          setLoadingImpactQuestionId(null);
          if (impact) {
            setDeletionImpact(impact);
            setImpactStatus('loaded');
          } else {
            setImpactStatus('error');
          }
          setDeletingQuestionId(questionId);
        })
        .catch(() => {
          if (!isMountedRef.current || impactRequestIdRef.current !== reqId) {
            return;
          }
          setLoadingImpactQuestionId(null);
          setImpactStatus('error');
          setDeletingQuestionId(questionId);
        });
    } else {
      setImpactStatus('idle');
      setDeletingQuestionId(questionId);
    }
  };

  const confirmDelete = () => {
    if (deletingQuestionId) {
      onDeleteQuestion(deletingQuestionId);
      setDeletingQuestionId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <h3 className="text-lg font-bold text-white">
          Questões da Fase ({questoes.length})
        </h3>
        {questoes.length > 0 && (
          <Button
            type="button"
            variant="outline"
            onClick={onAddQuestion}
            disabled={isStructuralDisabled}
            className="text-xs px-3 py-1.5 flex items-center gap-1.5 text-primary border-primary/40 hover:bg-primary/10 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Plus size={16} /> Nova Questão
          </Button>
        )}
      </div>

      {questoes.length === 0 ? (
        <div className="bg-surface border border-dashed border-border-subtle rounded-xl p-8 text-center">
          <p className="text-text-muted text-sm mb-4">Esta fase ainda não possui questões.</p>
          <Button
            type="button"
            variant="primary"
            onClick={onAddQuestion}
            disabled={isStructuralDisabled}
            className="disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Plus size={16} className="mr-1.5 inline" /> Nova Questão
          </Button>
        </div>
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={handleDragEnd}
          modifiers={[restrictToParentElement, restrictToVerticalAxis]}
        >
          <SortableContext
            items={questoes.map((q) => q.id)}
            strategy={verticalListSortingStrategy}
          >
            <div className="space-y-3">
              {questoes.map((q, idx) => (
                <QuestionCard
                  key={q.id}
                  question={q}
                  index={idx}
                  onEdit={onEditQuestion}
                  onToggleVisibility={
                    onToggleQuestionVisibility
                      ? () => onToggleQuestionVisibility(q)
                      : undefined
                  }
                  onDelete={handleClickDelete}
                  isStructuralDisabled={isStructuralDisabled}
                  isDeletingImpactLoading={loadingImpactQuestionId === q.id}
                />
              ))}
            </div>
          </SortableContext>
        </DndContext>
      )}

      {/* Modal de confirmação de exclusão */}
      {deletingQuestionId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in duration-200">
          <div className="bg-surface border border-border-subtle p-6 rounded-xl shadow-2xl max-w-sm w-full animate-in zoom-in-95">
            <h3 className="text-lg font-bold text-white mb-2">Excluir questão</h3>
            <p className="text-text-muted text-sm mb-4">
              Tem certeza que deseja excluir esta questão?
              {questionToDelete?.enunciado && (
                <span className="block mt-2 font-mono text-xs text-text-main bg-base p-2 rounded border border-border-subtle truncate">
                  &ldquo;{questionToDelete.enunciado}&rdquo;
                </span>
              )}
            </p>

            {impactStatus === 'loaded' &&
              deletionImpact &&
              deletionImpact.submissionsCount > 0 && (
                <div
                  data-testid="question-deletion-impact-warning"
                  className="mb-4 rounded-lg border border-error/30 bg-error/10 px-3 py-2 text-xs text-error"
                >
                  Atenção: esta questão possui {deletionImpact.submissionsCount} submissão(ões) de{' '}
                  {deletionImpact.studentsAffectedCount} aluno(s) que serão excluídas permanentemente do
                  progresso e do Analytics.
                </div>
              )}

            {impactStatus === 'loaded' &&
              deletionImpact &&
              deletionImpact.submissionsCount === 0 && (
                <div
                  data-testid="question-deletion-impact-safe"
                  className="mb-4 rounded-lg border border-border-subtle bg-base px-3 py-2 text-xs text-text-muted"
                >
                  Nenhuma submissão de aluno será afetada.
                </div>
              )}

            {impactStatus === 'error' && (
              <div
                data-testid="question-deletion-impact-error"
                className="mb-4 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-warning"
              >
                Não foi possível verificar o histórico de submissões no banco.
              </div>
            )}

            <div className="flex justify-end gap-3 mt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setDeletingQuestionId(null)}
              >
                Cancelar
              </Button>
              <Button
                type="button"
                variant="primary"
                onClick={confirmDelete}
                className="bg-error hover:bg-error/90 text-white"
              >
                Excluir
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

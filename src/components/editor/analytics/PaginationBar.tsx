'use client';

import React, { useMemo } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

export interface PaginationBarProps {
  currentPage: number;
  totalPages: number;
  pageSize: number;
  pageSizeOptions: number[];
  totalItems: number;
  itemLabel: string;
  scopeLabel?: string;
  isLoading?: boolean;
  onPageChange: (page: number) => void;
  onPageSizeChange: (pageSize: number) => void;
}

function getVisiblePages(currentPage: number, totalPages: number): (number | 'ellipsis-left' | 'ellipsis-right')[] {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }

  const pages: (number | 'ellipsis-left' | 'ellipsis-right')[] = [1];
  const left = Math.max(2, currentPage - 1);
  const right = Math.min(totalPages - 1, currentPage + 1);

  if (left > 2) {
    pages.push('ellipsis-left');
  }

  for (let p = left; p <= right; p++) {
    pages.push(p);
  }

  if (right < totalPages - 1) {
    pages.push('ellipsis-right');
  }

  pages.push(totalPages);
  return pages;
}

export const PaginationBar: React.FC<PaginationBarProps> = ({
  currentPage,
  totalPages,
  pageSize,
  pageSizeOptions,
  totalItems,
  itemLabel,
  scopeLabel,
  isLoading = false,
  onPageChange,
  onPageSizeChange,
}) => {
  const safeTotalPages = Math.max(1, totalPages);
  const safeCurrentPage = Math.min(Math.max(1, currentPage), safeTotalPages);
  const startRecord = totalItems === 0 ? 0 : (safeCurrentPage - 1) * pageSize + 1;
  const endRecord = Math.min(safeCurrentPage * pageSize, totalItems);

  const visiblePages = useMemo(
    () => getVisiblePages(safeCurrentPage, safeTotalPages),
    [safeCurrentPage, safeTotalPages]
  );

  const selectAriaLabel = scopeLabel ? `Itens por página (${scopeLabel})` : 'Itens por página';
  const prevAriaLabel = scopeLabel ? `Anterior (${scopeLabel})` : 'Anterior';
  const nextAriaLabel = scopeLabel ? `Próximo (${scopeLabel})` : 'Próximo';
  const pageAriaLabel = (pageNum: number) =>
    scopeLabel ? `Página ${pageNum} (${scopeLabel})` : `Página ${pageNum}`;

  return (
    <div className="p-4 border-t border-border-subtle bg-base/40 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs">
      <div className="flex items-center gap-3 text-text-muted flex-wrap">
        <div className="flex items-center gap-1.5">
          <span>Exibir:</span>
          <select
            aria-label={selectAriaLabel}
            value={pageSize}
            disabled={isLoading}
            onChange={(e) => onPageSizeChange(Number(e.target.value))}
            className="bg-base border border-border-subtle text-white text-xs rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-primary transition-colors cursor-pointer disabled:opacity-50"
          >
            {pageSizeOptions.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
          <span>por página</span>
        </div>
        <span className="text-border-subtle">|</span>
        <span>
          Mostrando {startRecord}–{endRecord} de {totalItems} {itemLabel}
        </span>
      </div>

      {/* Controles de Navegação */}
      <div className="flex items-center gap-1.5 flex-wrap justify-center">
        <button
          type="button"
          onClick={() => onPageChange(Math.max(1, safeCurrentPage - 1))}
          disabled={isLoading || safeCurrentPage === 1}
          aria-label={prevAriaLabel}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-border-subtle bg-base text-text-muted hover:text-white hover:border-primary disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:border-border-subtle disabled:hover:text-text-muted transition-colors"
        >
          <ChevronLeft size={14} />
          <span>Anterior</span>
        </button>

        <div className="flex items-center gap-1">
          {visiblePages.map((entry) => {
            if (typeof entry !== 'number') {
              return (
                <span
                  key={entry}
                  className="px-1.5 text-text-muted select-none font-mono"
                  aria-hidden="true"
                >
                  ...
                </span>
              );
            }
            return (
              <button
                key={entry}
                type="button"
                disabled={isLoading}
                onClick={() => onPageChange(entry)}
                aria-current={entry === safeCurrentPage ? 'page' : undefined}
                aria-label={pageAriaLabel(entry)}
                className={`w-8 h-8 rounded-lg text-xs font-mono font-medium transition-colors disabled:opacity-50 ${
                  entry === safeCurrentPage
                    ? 'bg-primary text-white shadow-sm font-bold'
                    : 'bg-base text-text-muted hover:text-white border border-border-subtle'
                }`}
              >
                {entry}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => onPageChange(Math.min(safeTotalPages, safeCurrentPage + 1))}
          disabled={isLoading || safeCurrentPage >= safeTotalPages}
          aria-label={nextAriaLabel}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-border-subtle bg-base text-text-muted hover:text-white hover:border-primary disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:border-border-subtle disabled:hover:text-text-muted transition-colors"
        >
          <span>Próximo</span>
          <ChevronRight size={14} />
        </button>
      </div>
    </div>
  );
};

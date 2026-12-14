import React from 'react';
import Link from 'next/link';
import { ArrowLeft, GraduationCap } from 'lucide-react';

export default function AnalyticsLoading() {
  return (
    <div
      role="status"
      aria-label="Carregando analytics dos estudantes"
      className="min-h-screen flex flex-col bg-base text-text-main font-sans"
    >
      {/* Top Header */}
      <header className="min-h-16 py-2 bg-surface/80 backdrop-blur-md border-b border-border-subtle px-4 md:px-8 flex flex-wrap items-center justify-between gap-3 shrink-0 sticky top-0 z-40">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-primary/10 text-primary rounded-lg">
            <GraduationCap size={20} />
          </div>
          <div>
            <h1 className="font-bold text-lg text-white leading-tight">
              Analytics dos Estudantes
            </h1>
            <span className="text-xs text-text-muted hidden sm:inline">
              Acompanhe o progresso individual, dificuldade das fases e diagnóstico pedagógico
            </span>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="h-9 w-56 rounded-xl bg-surface border border-border-subtle animate-pulse" />
          <Link
            href="/editor"
            className="text-sm font-medium text-text-muted hover:text-white flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-surface transition-colors border border-border-subtle"
          >
            <ArrowLeft size={16} /> <span className="hidden sm:inline">Voltar ao Editor</span>
          </Link>
        </div>
      </header>

      {/* Main Container Skeleton */}
      <main className="flex-1 overflow-y-auto p-4 md:p-8 max-w-7xl mx-auto w-full space-y-6">
        {/* KPI Cards Skeleton */}
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div
              key={idx}
              className="bg-surface border border-border-subtle rounded-xl p-5 shadow-sm flex items-center justify-between animate-pulse"
            >
              <div className="space-y-2.5 flex-1">
                <div className="h-3 w-28 bg-base rounded" />
                <div className="h-8 w-16 bg-base rounded" />
                <div className="h-3 w-36 bg-base rounded" />
              </div>
              <div className="w-11 h-11 rounded-xl bg-base shrink-0" />
            </div>
          ))}
        </section>

        {/* Toolbar Skeleton */}
        <section className="flex flex-col md:flex-row gap-4 justify-between items-stretch md:items-center bg-surface border border-border-subtle p-4 rounded-xl shadow-sm animate-pulse">
          <div className="h-9 w-full max-w-md bg-base rounded-lg" />
          <div className="flex items-center gap-2">
            <div className="h-8 w-20 bg-base rounded-md" />
            <div className="h-8 w-28 bg-base rounded-md" />
            <div className="h-8 w-28 bg-base rounded-md" />
            <div className="h-8 w-24 bg-base rounded-md" />
          </div>
        </section>

        {/* Tabela Skeleton */}
        <section className="bg-surface border border-border-subtle rounded-xl shadow-sm overflow-hidden animate-pulse">
          <div className="h-11 bg-base/60 border-b border-border-subtle" />
          <div className="divide-y divide-border-subtle/50">
            {Array.from({ length: 5 }).map((_, idx) => (
              <div key={idx} className="p-4 flex items-center justify-between gap-4">
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div className="w-9 h-9 rounded-full bg-base shrink-0" />
                  <div className="space-y-1.5 flex-1 max-w-xs">
                    <div className="h-3.5 w-36 bg-base rounded" />
                    <div className="h-3 w-48 bg-base rounded" />
                  </div>
                </div>
                <div className="h-3 w-36 bg-base rounded hidden sm:block" />
                <div className="h-6 w-20 bg-base rounded-full hidden md:block" />
                <div className="h-8 w-24 bg-base rounded-lg shrink-0" />
              </div>
            ))}
          </div>
          <div className="h-14 border-t border-border-subtle bg-base/40" />
        </section>
      </main>
    </div>
  );
}

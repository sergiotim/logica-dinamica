import React from 'react';
import { render, screen } from '@testing-library/react';
import AnalyticsLoading from '@/app/editor/analytics/loading';

describe('AnalyticsLoading (loading.tsx)', () => {
  it('deve renderizar o skeleton de carregamento com status acessível e link de retorno ao editor', () => {
    render(<AnalyticsLoading />);

    expect(
      screen.getByRole('status', { name: /carregando analytics dos estudantes/i })
    ).toBeInTheDocument();
    expect(screen.getByText(/analytics dos estudantes/i)).toBeInTheDocument();

    const backLink = screen.getByRole('link', { name: /voltar ao editor/i });
    expect(backLink).toHaveAttribute('href', '/editor');
  });
});

import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const MOCK_PHASES = [
  {
    id: 'fase-mc',
    titulo: 'Fase Múltipla Escolha',
    icone: 'Network' as const,
    questoes: [
      {
        id: 'q-1',
        tipo: 'multipla_escolha' as const,
        topico: 'Lógica Proposicional',
        enunciado: 'Escolha a opção correta 1',
        opcoes: [
          { id: 'op-c1', texto: 'Opção Correta 1' },
          { id: 'op-e1', texto: 'Opção Errada 1' },
        ],
        resposta_esperada: 'op-c1',
      },
      {
        id: 'q-2',
        tipo: 'multipla_escolha' as const,
        topico: 'Lógica Proposicional',
        enunciado: 'Escolha a opção correta 2',
        opcoes: [
          { id: 'op-c2', texto: 'Opção Correta 2' },
          { id: 'op-e2', texto: 'Opção Errada 2' },
        ],
        resposta_esperada: 'op-c2',
      },
    ],
  },
];

jest.mock('@/lib/api', () => ({
  fetchPhasesApi: jest.fn().mockImplementation(() => Promise.resolve(MOCK_PHASES)),
  fetchUserSubmissionsApi: jest.fn().mockResolvedValue([]),
  saveUserSubmissionApi: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('@/lib/storage', () => ({
  loadEditorState: jest.fn(() => ({
    version: 1,
    updatedAt: '2026-09-20T00:00:00.000Z',
    phases: MOCK_PHASES,
  })),
}));

jest.mock('next-auth/react', () => ({
  useSession: jest.fn(),
  signOut: jest.fn(),
}));

import Home from '@/app/page';
import { fetchUserSubmissionsApi, saveUserSubmissionApi } from '@/lib/api';
import { useSession } from 'next-auth/react';

describe('Modo Estudo como Professor (Issue #36 - PR #2)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (useSession as jest.Mock).mockReturnValue({
      data: {
        user: {
          id: 'prof-1',
          email: 'prof@ulbra.br',
          role: 'TEACHER',
        },
      },
      status: 'authenticated',
    });
  });

  it('não chama fetchUserSubmissionsApi no carregamento quando usuário é professor (role TEACHER)', async () => {
    render(<Home />);

    await screen.findByText(/Fase Múltipla Escolha/i);
    expect(fetchUserSubmissionsApi).not.toHaveBeenCalled();
  });

  it('não chama fetchUserSubmissionsApi enquanto a sessão ainda está carregando', async () => {
    (useSession as jest.Mock).mockReturnValue({
      data: null,
      status: 'loading',
    });

    render(<Home />);

    await waitFor(() => {
      expect(fetchUserSubmissionsApi).not.toHaveBeenCalled();
    });
  });

  it('permite ao professor errar, acertar e navegar até concluir a fase sem chamar saveUserSubmissionApi', async () => {
    render(<Home />);

    const startBtn = await screen.findByRole('button', { name: /^iniciar$/i });
    fireEvent.click(startBtn);

    // Erro na questão 1
    fireEvent.click(await screen.findByText('Opção Errada 1'));
    fireEvent.click(screen.getByRole('button', { name: /validar resposta/i }));
    expect(await screen.findByText(/resposta incorreta\. tente novamente\./i)).toBeInTheDocument();
    expect(saveUserSubmissionApi).not.toHaveBeenCalled();

    // Acerto na questão 1
    fireEvent.click(screen.getByText('Opção Correta 1'));
    fireEvent.click(screen.getByRole('button', { name: /validar resposta/i }));
    expect(await screen.findByText(/correto! muito bem\./i)).toBeInTheDocument();
    expect(saveUserSubmissionApi).not.toHaveBeenCalled();

    // Avança para questão 2 e acerta
    fireEvent.click(screen.getByRole('button', { name: /próxima questão/i }));
    fireEvent.click(await screen.findByText('Opção Correta 2'));
    fireEvent.click(screen.getByRole('button', { name: /validar resposta/i }));
    expect(await screen.findByText(/correto! muito bem\./i)).toBeInTheDocument();

    // Conclui fase e volta ao Lobby
    fireEvent.click(screen.getByRole('button', { name: /próxima questão/i }));
    expect(await screen.findByText(/fase concluída!/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /voltar ao lobby/i }));
    expect(await screen.findByText(/Fase Múltipla Escolha/i)).toBeInTheDocument();
    expect(saveUserSubmissionApi).not.toHaveBeenCalled();
  });

  it('mantém fluxo completo para Professor (Preview) sem chamar GET/POST /api/submissions', async () => {
    (useSession as jest.Mock).mockReturnValue({
      data: {
        user: {
          id: 'prev-teacher-1',
          email: 'preview-teacher@logica-dinamica.local',
          role: 'TEACHER',
        },
      },
      status: 'authenticated',
    });

    render(<Home />);

    const startBtn = await screen.findByRole('button', { name: /^iniciar$/i });
    fireEvent.click(startBtn);

    fireEvent.click(await screen.findByText('Opção Correta 1'));
    fireEvent.click(screen.getByRole('button', { name: /validar resposta/i }));

    expect(await screen.findByText(/correto! muito bem\./i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /próxima questão/i })).toBeInTheDocument();
    expect(fetchUserSubmissionsApi).not.toHaveBeenCalled();
    expect(saveUserSubmissionApi).not.toHaveBeenCalled();
  });
});

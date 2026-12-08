import React from 'react';
import { render, screen } from '@testing-library/react';
import AnalyticsPage from '@/app/editor/analytics/page';
import { getStudentAnalyticsOverview } from '@/lib/analytics';
import { StudentAnalyticsDashboard } from '@/components/editor/analytics/StudentAnalyticsDashboard';
import type { StudentAnalyticsOverviewData } from '@/types';

jest.mock('@/lib/analytics', () => ({
  getStudentAnalyticsOverview: jest.fn(),
}));

jest.mock('@/components/editor/analytics/StudentAnalyticsDashboard', () => ({
  StudentAnalyticsDashboard: jest.fn(({ initialData }: { initialData: StudentAnalyticsOverviewData }) => (
    <div data-testid="student-analytics-dashboard">
      {initialData.totalStudents} estudantes
    </div>
  )),
}));

describe('AnalyticsPage RSC (/editor/analytics)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('deve chamar getStudentAnalyticsOverview({ page: 1, pageSize: 10 }) e retornar StudentAnalyticsDashboard com initialData', async () => {
    const mockInitialData: StudentAnalyticsOverviewData = {
      totalStudents: 24,
      mediaConclusaoTurma: 72.5,
      concluidosTotal: 8,
      naoIniciadosTotal: 3,
      students: [],
      pagination: {
        page: 1,
        pageSize: 10,
        totalItems: 24,
        totalPages: 3,
      },
    };

    (getStudentAnalyticsOverview as jest.Mock).mockResolvedValue(mockInitialData);

    const element = await AnalyticsPage();

    expect(getStudentAnalyticsOverview).toHaveBeenCalledTimes(1);
    expect(getStudentAnalyticsOverview).toHaveBeenCalledWith({ page: 1, pageSize: 10 });

    render(element);

    expect(StudentAnalyticsDashboard).toHaveBeenCalledWith(
      expect.objectContaining({ initialData: mockInitialData }),
      undefined
    );
    expect(screen.getByTestId('student-analytics-dashboard')).toHaveTextContent('24 estudantes');
  });
});

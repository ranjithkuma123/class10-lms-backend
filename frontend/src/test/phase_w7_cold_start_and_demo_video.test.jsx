import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { SplashPage } from '../pages/SplashPage.jsx';
import { LessonDetailsScreen } from '../components/offline/LessonDetailsScreen.jsx';
import { apiRequest } from '../services/apiClient.js';

describe('Phase W7 — Cold Start Resilience & Free-Demo Video Banner', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders cold-start retry UI cleanly on SplashPage when connection fails', () => {
    const onRetry = vi.fn();
    const onGoToLogin = vi.fn();

    render(
      <SplashPage
        errorMessage="Server wake-up timed out. Tap retry."
        onRetry={onRetry}
        onGoToLogin={onGoToLogin}
      />
    );

    expect(screen.getByRole('alert')).toHaveTextContent('Server wake-up timed out');
    fireEvent.click(screen.getByRole('button', { name: 'Retry Connection' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Sign In Again' }));
    expect(onGoToLogin).toHaveBeenCalledTimes(1);
  });

  it('renders clear disabled notice on LessonDetailsScreen when offlineDownloadsEnabled is false', () => {
    render(
      <LessonDetailsScreen
        studentId="student-1"
        isOnline
        lessonDetails={{
          lesson: {
            id: 'lesson-1',
            title: 'Real Numbers Intro',
            subjectTitle: 'Mathematics',
            chapterTitle: 'Real Numbers',
            durationSeconds: 300,
            isPremium: false,
            locked: false,
          },
          progress: { lastPositionSeconds: 0, completionPercent: 0, isCompleted: false },
          playbackCapabilities: {
            hasDownloadableAsset: false,
            hasOnlinePlayback: false,
            offlineDownloadsEnabled: false,
            offlineDisabledReason: 'Offline downloads disabled in free demo.',
          },
          offlineAsset: null,
        }}
      />
    );

    expect(screen.getByTestId('download-disabled-demo-notice')).toHaveTextContent(
      'Offline Video Downloads Disabled in Free Demo'
    );
    expect(screen.getByTestId('download-disabled-demo-notice')).toHaveTextContent(
      'Offline downloads disabled in free demo.'
    );
  });

  it('retries transient 503 wake-up responses on GET requests in apiRequest', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('{}', { status: 503 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: true, data: { status: 'ok' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      );

    const data = await apiRequest('/health', { auth: false });
    expect(data).toEqual({ status: 'ok' });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });
});

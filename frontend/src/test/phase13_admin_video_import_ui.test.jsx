import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const mockAdminApi = vi.hoisted(() => ({
  listSubjects: vi.fn(),
  listChapters: vi.fn(),
  listLessons: vi.fn(),
  listVideoImports: vi.fn(),
  listLessonOfflineAssets: vi.fn(),
  createVideoImport: vi.fn(),
  getVideoImport: vi.fn(),
  retryVideoImport: vi.fn(),
  cancelVideoImport: vi.fn(),
}));

vi.mock('../../../admin-portal/src/services/adminApi.js', () => ({
  adminApi: mockAdminApi,
}));

vi.mock('../../../admin-portal/src/context/AdminAuthContext.jsx', () => ({
  useAdminAuth: () => ({
    admin: { id: 'adm-1', fullName: 'Super Admin', roleCode: 'super_admin', email: 'admin@class10lms.in' },
    logout: vi.fn(),
    can: () => true,
  }),
}));

import { VideoImportPage, validateImportUrlInput } from '../../../admin-portal/src/pages/VideoImportPage.jsx';

describe('Phase 13 — Admin Portal Import Video from URL UI', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAdminApi.listSubjects.mockResolvedValue({
      items: [{ id: 'sub-1', title: 'Physical Science' }],
    });
    mockAdminApi.listChapters.mockResolvedValue({
      items: [{ id: 'ch-1', subject_id: 'sub-1', chapter_number: 1, title: 'Refraction of Light' }],
    });
    mockAdminApi.listLessons.mockResolvedValue({
      items: [{ id: 'les-1', subject_id: 'sub-1', chapter_id: 'ch-1', title: 'Total Internal Reflection' }],
    });
    mockAdminApi.listVideoImports.mockResolvedValue({ items: [] });
    mockAdminApi.listLessonOfflineAssets.mockResolvedValue({ items: [] });
  });

  it('validates Facebook URLs properly and rejects unauthorized or malformed URLs', () => {
    expect(validateImportUrlInput('https://fb.watch/LaaiZTzoVs/', 'facebook').valid).toBe(true);
    expect(validateImportUrlInput('https://www.facebook.com/reel/123456', 'facebook').valid).toBe(true);
    expect(validateImportUrlInput('https://evil.com/video.mp4', 'facebook').valid).toBe(false);
    expect(validateImportUrlInput('ftp://fb.watch/LaaiZTzoVs/', 'facebook').valid).toBe(false);
    expect(validateImportUrlInput('', 'facebook').valid).toBe(false);
  });

  it('renders Import Video from URL, submits Facebook URL, tracks progress to Ready, and supports failure/retry and cancellation', async () => {
    render(
      <MemoryRouter initialEntries={['/video-import']}>
        <VideoImportPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByDisplayValue('Physical Science')).toBeInTheDocument();
      expect(screen.getByDisplayValue('Total Internal Reflection')).toBeInTheDocument();
    });

    // Reject disallowed domain via form submit
    const urlInput = screen.getByLabelText(/Facebook Video URL/i);
    fireEvent.change(urlInput, { target: { value: 'https://evil.example.com/clip.mp4' } });
    fireEvent.click(screen.getByRole('button', { name: /Import Video/i }));
    await waitFor(() => {
      expect(screen.getByTestId('import-error')).toHaveTextContent(/valid Facebook video URL/i);
    });
    expect(mockAdminApi.createVideoImport).not.toHaveBeenCalled();

    // Submit valid Facebook URL -> failed -> Retry -> Ready -> refresh lesson assets
    mockAdminApi.createVideoImport.mockResolvedValueOnce({
      duplicatePrevented: false,
      alreadyRegistered: false,
      job: {
        id: 'job-1',
        lessonId: 'les-1',
        sourceType: 'facebook',
        sourceUrl: 'https://fb.watch/LaaiZTzoVs/',
        qualityLabel: 'best',
        status: 'failed',
        progressPercent: 40,
        processingStage: 'Failed',
        errorMessage: 'Transient worker timeout',
      },
    });

    fireEvent.change(urlInput, { target: { value: 'https://fb.watch/LaaiZTzoVs/' } });
    fireEvent.click(screen.getByRole('button', { name: /Import Video/i }));

    await waitFor(() => {
      expect(mockAdminApi.createVideoImport).toHaveBeenCalledWith({
        lessonId: 'les-1',
        sourceType: 'facebook',
        sourceUrl: 'https://fb.watch/LaaiZTzoVs/',
        qualityLabel: 'best',
        replaceExisting: false,
      });
    });
    expect(screen.getByRole('button', { name: /Retry Import/i })).toBeInTheDocument();

    mockAdminApi.retryVideoImport.mockResolvedValueOnce({
      duplicatePrevented: false,
      alreadyRegistered: false,
      job: {
        id: 'job-1',
        lessonId: 'les-1',
        sourceType: 'facebook',
        sourceUrl: 'https://fb.watch/LaaiZTzoVs/',
        qualityLabel: '1920p',
        status: 'ready',
        progressPercent: 100,
        processingStage: 'Completed',
        fileSizeBytes: 2382750,
        durationSeconds: 7.198,
        resolution: '1080x1920',
        sha256: '33cf906dde79c1c9d64a39d6dd3a83607729dcff2238d080798071ec8965995f',
        videoAssetId: 'asset-1',
      },
    });
    mockAdminApi.listLessonOfflineAssets.mockResolvedValue({
      items: [{ id: 'asset-1', qualityLabel: '1920p', fileSizeBytes: 2382750, sha256Checksum: '33cf906dde79c1c9d64a39d6dd3a83607729dcff2238d080798071ec8965995f' }],
    });

    fireEvent.click(screen.getByRole('button', { name: /Retry Import/i }));
    await waitFor(() => {
      expect(screen.getByText(/Registered Private Offline Asset/i)).toBeInTheDocument();
      expect(screen.getAllByText(/1080x1920/i).length).toBeGreaterThanOrEqual(1);
    });

    // Cancellation flow while job is active
    mockAdminApi.createVideoImport.mockResolvedValueOnce({
      duplicatePrevented: false,
      alreadyRegistered: false,
      job: {
        id: 'job-2',
        lessonId: 'les-1',
        sourceType: 'facebook',
        sourceUrl: 'https://www.facebook.com/watch/?v=999',
        qualityLabel: 'best',
        status: 'downloading',
        progressPercent: 55,
        processingStage: 'Downloading video',
      },
    });
    mockAdminApi.cancelVideoImport.mockResolvedValueOnce({
      cancelled: true,
      job: {
        id: 'job-2',
        lessonId: 'les-1',
        sourceType: 'facebook',
        sourceUrl: 'https://www.facebook.com/watch/?v=999',
        qualityLabel: 'best',
        status: 'cancelled',
        progressPercent: 55,
        processingStage: 'Cancelled',
      },
    });

    fireEvent.change(urlInput, { target: { value: 'https://www.facebook.com/watch/?v=999' } });
    fireEvent.click(screen.getByRole('button', { name: /Import Video/i }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Cancel Import/i })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Cancel Import/i }));
    await waitFor(() => {
      expect(mockAdminApi.cancelVideoImport).toHaveBeenCalledWith('job-2');
    });
  });
});

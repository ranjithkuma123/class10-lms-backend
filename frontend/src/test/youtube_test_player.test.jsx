import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { LmsYouTubePlayer } from '../components/video/LmsYouTubePlayer.jsx';
import { resetYouTubeLoaderForTests } from '../components/video/youtubeApiLoader.js';
import * as nativeBridge from '../services/nativeBridge.js';

describe('youtube test LmsYouTubePlayer integration for Mobile APK', () => {
  let mockPlayerInstance;
  let capturedOptions;
  let mockIframe;

  beforeEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
    resetYouTubeLoaderForTests();
    capturedOptions = null;

    mockIframe = document.createElement('iframe');
    mockPlayerInstance = {
      playVideo: vi.fn(),
      pauseVideo: vi.fn(),
      mute: vi.fn(),
      unMute: vi.fn(),
      setVolume: vi.fn(),
      seekTo: vi.fn(),
      setPlaybackRate: vi.fn(),
      getCurrentTime: vi.fn(() => 65),
      getDuration: vi.fn(() => 600),
      getIframe: vi.fn(() => mockIframe),
      destroy: vi.fn(),
    };

    window.YT = {
      PlayerState: { ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3 },
      Player: vi.fn((_el, options) => {
        capturedOptions = options;
        return mockPlayerInstance;
      }),
    };

    vi.spyOn(nativeBridge, 'setNativeFullscreen').mockResolvedValue({ fullscreen: true });
    vi.spyOn(nativeBridge, 'getScreenProtectionStatus').mockResolvedValue({
      platform: 'android',
      isCaptureActive: false,
      isScreenRecording: false,
    });
    vi.spyOn(nativeBridge, 'addScreenProtectionListeners').mockReturnValue(() => {});
  });

  afterEach(() => {
    delete window.YT;
    vi.restoreAllMocks();
  });

  it('mounts official YT.Player with overlay pills, Knowledge drawer, Audio & Speed popover, Fullscreen drawer, and progress sync', async () => {
    const onProgressSave = vi.fn();

    render(
      <LmsYouTubePlayer
        videoId="u-nWzeitptE"
        overlayEnabled={true}
        placementMode="overlay"
        showCalibration={false}
        resumeSeconds={42}
        lessonData={{
          title: 'Trigonometry Ratios',
          subjectTitle: 'Mathematics',
          chapterTitle: 'Trigonometry',
          description: 'Understand sin, cos, tan ratios.',
          notes: [{ title: 'Sheet 1', contentMarkdown: 'sin^2 + cos^2 = 1' }],
          concepts: [{ title: 'Identity 1', formulaExpression: 'sin^2 A + cos^2 A = 1' }],
        }}
        onProgressSave={onProgressSave}
      />
    );

    await waitFor(() => expect(window.YT.Player).toHaveBeenCalledTimes(1));
    expect(capturedOptions.videoId).toBe('u-nWzeitptE');
    expect(capturedOptions.host).toBe('https://www.youtube.com');
    expect(capturedOptions.playerVars).toMatchObject({
      rel: 0,
      playsinline: 1,
      enablejsapi: 1,
      fs: 0,
      controls: 1,
    });

    act(() => {
      capturedOptions.events.onReady({ target: mockPlayerInstance });
    });
    expect(mockIframe.getAttribute('referrerpolicy')).toBe('strict-origin-when-cross-origin');
    expect(mockPlayerInstance.seekTo).toHaveBeenCalledWith(42, true);

    // All 4 youtube test overlay buttons present
    expect(screen.getByTestId('knowledge-overlay-button')).toHaveTextContent('Knowledge');
    expect(screen.getByTestId('overlay-top-controls-btn')).toHaveTextContent('Audio & Speed');
    expect(screen.getByTestId('overlay-share-cover-btn')).toHaveTextContent('Save & Notes');
    expect(screen.getByTestId('overlay-fullscreen-btn')).toHaveTextContent('Fullscreen');

    // Open Knowledge panel -> shows real lesson metadata
    fireEvent.click(screen.getByTestId('knowledge-overlay-button'));
    expect(await screen.findByTestId('knowledge-panel')).toBeInTheDocument();
    expect(screen.getByText('Trigonometry Ratios')).toBeInTheDocument();

    // Open Save & Notes overlay pill -> switches Knowledge panel to Notes tab
    fireEvent.click(screen.getByTestId('overlay-share-cover-btn'));
    expect(await screen.findByText(/sin\^2 \+ cos\^2 = 1/i)).toBeInTheDocument();

    // Audio & Speed popover -> Mute & 1.5x speed
    fireEvent.click(screen.getByTestId('overlay-top-controls-btn'));
    expect(await screen.findByTestId('audio-controls-popover')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('popover-mute-btn'));
    expect(mockPlayerInstance.mute).toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('speed-btn-1.5'));
    expect(mockPlayerInstance.setPlaybackRate).toHaveBeenCalledWith(1.5);

    // Fullscreen toggle -> stage gets .is-stage-fullscreen & Knowledge drawer stays inside stage
    await act(async () => {
      fireEvent.click(screen.getByTestId('overlay-fullscreen-btn'));
    });
    expect(screen.getByTestId('video-stage').className).toContain('is-stage-fullscreen');
    expect(nativeBridge.setNativeFullscreen).toHaveBeenCalledWith(true);
    expect(screen.getByTestId('video-stage').querySelector('.rta-fullscreen-drawer')).toBeInTheDocument();

    // Hardware back button closes popover first, then exits fullscreen cleanly
    act(() => {
      const evt1 = new CustomEvent('lms:android-back', { cancelable: true });
      window.dispatchEvent(evt1);
      expect(evt1.defaultPrevented).toBe(true);
    });
    expect(screen.queryByTestId('audio-controls-popover')).not.toBeInTheDocument();

    act(() => {
      const evt2 = new CustomEvent('lms:android-back', { cancelable: true });
      window.dispatchEvent(evt2);
      expect(evt2.defaultPrevented).toBe(true);
    });
    expect(screen.getByTestId('video-stage').className).not.toContain('is-stage-fullscreen');
    expect(nativeBridge.setNativeFullscreen).toHaveBeenCalledWith(false);

    // Pause saves progress cleanly
    act(() => {
      capturedOptions.events.onStateChange({ target: mockPlayerInstance, data: 2 });
    });
    expect(onProgressSave).toHaveBeenCalledWith({
      positionSeconds: 65,
      durationSeconds: 600,
      markCompleted: false,
    });
  });

  it('pauses on native screen recording detection and visibilitychange backgrounding', async () => {
    let callbacks = {};
    vi.spyOn(nativeBridge, 'addScreenProtectionListeners').mockImplementation((cbs) => {
      callbacks = cbs;
      return () => {};
    });

    render(<LmsYouTubePlayer videoId="https://youtu.be/M7lc1UVf-VE" />);
    await waitFor(() => expect(window.YT.Player).toHaveBeenCalledTimes(1));
    expect(capturedOptions.videoId).toBe('M7lc1UVf-VE');

    act(() => {
      callbacks.onDetected?.({ isScreenRecording: true });
    });
    expect(mockPlayerInstance.pauseVideo).toHaveBeenCalled();
    expect(screen.getByTestId('screen-protection-overlay')).toBeInTheDocument();

    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(mockPlayerInstance.pauseVideo).toHaveBeenCalledTimes(2);
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
  });
});

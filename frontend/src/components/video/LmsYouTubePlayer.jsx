import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  extractYouTubeVideoId,
  isValidYouTubeId,
  loadYouTubeIframeAPI,
  mapYouTubeErrorCode,
} from './youtubeApiLoader.js';
import {
  addScreenProtectionListeners,
  getScreenProtectionStatus,
  setNativeFullscreen,
} from '../../services/nativeBridge.js';
import { DynamicWatermark } from './DynamicWatermark.jsx';
import { KnowledgeOverlayButton } from './KnowledgeOverlayButton.jsx';
import { KnowledgePanel } from './KnowledgePanel.jsx';
import './LmsYouTubePlayer.css';

const DEFAULT_OFFSETS = {
  knowledge: {
    desktop: { anchorEdge: 'bottom', horizontalEdge: 'right', bottom: 8, right: 16, width: 236, height: 54 },
    tablet: { anchorEdge: 'bottom', horizontalEdge: 'right', bottom: 8, right: 15, width: 224, height: 50 },
    mobile: { anchorEdge: 'bottom', horizontalEdge: 'right', bottom: 5, right: 10, width: 108, height: 28 },
    compact: { anchorEdge: 'bottom', horizontalEdge: 'right', bottom: 4, right: 8, width: 96, height: 26 },
  },
  topControls: {
    desktop: { anchorEdge: 'top', horizontalEdge: 'right', top: 8, right: 14, width: 148, height: 44 },
    tablet: { anchorEdge: 'top', horizontalEdge: 'right', top: 7, right: 12, width: 136, height: 40 },
    mobile: { anchorEdge: 'top', horizontalEdge: 'right', top: 5, right: 8, width: 94, height: 24 },
    compact: { anchorEdge: 'top', horizontalEdge: 'right', top: 4, right: 7, width: 86, height: 22 },
  },
  shareCover: {
    desktop: { anchorEdge: 'bottom', horizontalEdge: 'left', bottom: 8, left: 12, width: 132, height: 44 },
    tablet: { anchorEdge: 'bottom', horizontalEdge: 'left', bottom: 7, left: 10, width: 122, height: 40 },
    mobile: { anchorEdge: 'bottom', horizontalEdge: 'left', bottom: 5, left: 8, width: 86, height: 24 },
    compact: { anchorEdge: 'bottom', horizontalEdge: 'left', bottom: 4, left: 7, width: 78, height: 22 },
  },
  fullscreenBtn: {
    desktop: { anchorEdge: 'bottom', horizontalEdge: 'right', bottom: 68, right: 16, width: 124, height: 36 },
    tablet: { anchorEdge: 'bottom', horizontalEdge: 'right', bottom: 64, right: 15, width: 114, height: 34 },
    mobile: { anchorEdge: 'bottom', horizontalEdge: 'right', bottom: 38, right: 10, width: 82, height: 24 },
    compact: { anchorEdge: 'bottom', horizontalEdge: 'right', bottom: 34, right: 8, width: 74, height: 22 },
  },
};

const CALIBRATION_STORAGE_KEY = 'rta_overlay_calibration_v2';

function loadSavedCalibration() {
  try {
    const raw = window.localStorage?.getItem(CALIBRATION_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

const CONTROL_BAR_OFFSETS = {
  desktop: { anchorEdge: 'bottom', horizontalEdge: 'right', bottom: 8, right: 58, width: 92, height: 30 },
  tablet: { anchorEdge: 'bottom', horizontalEdge: 'right', bottom: 7, right: 54, width: 86, height: 28 },
  mobile: { anchorEdge: 'bottom', horizontalEdge: 'right', bottom: 5, right: 44, width: 76, height: 25 },
  compact: { anchorEdge: 'bottom', horizontalEdge: 'right', bottom: 4, right: 40, width: 70, height: 23 },
};

const CALIBRATION_TARGETS = [
  { id: 'knowledge', label: 'Knowledge Pill' },
  { id: 'topControls', label: 'Audio & Speed (Vol/CC/Gear)' },
  { id: 'shareCover', label: 'Save & Notes (Share/Later)' },
  { id: 'fullscreenBtn', label: 'Fullscreen Toggle' },
];

const PLAYBACK_RATES = [0.75, 1, 1.25, 1.5, 2];

const YT_ERROR_MESSAGES = {
  2: 'Invalid video ID parameter.',
  5: 'HTML5 player playback error in current browser/WebView.',
  100: 'Video not found or set to Private (unlisted videos work only when not Private).',
  101: 'Embedding is disabled by the video owner in YouTube Studio.',
  150: 'Embedding is disabled by the video owner in YouTube Studio (or restricted).',
  153: 'Video player configuration error — check Referer/Origin (use HTTPS scheme in Android WebView).',
};

function getViewportProfile(width) {
  if (width <= 390) return 'compact';
  if (width <= 600) return 'mobile';
  if (width <= 1024) return 'tablet';
  return 'desktop';
}

export function LmsYouTubePlayer({
  videoId,
  overlayEnabled = true,
  placementMode = 'overlay',
  showCalibration = false,
  resumeSeconds = 0,
  watermark = null,
  videoSecurity = null,
  lessonData = null,
  onProgressSave = null,
  onKnowledgeTabOpen = null,
}) {
  const normalizedVideoId = extractYouTubeVideoId(videoId) || String(videoId || '').trim();
  const hasValidVideoId = isValidYouTubeId(normalizedVideoId);

  const stageRef = useRef(null);
  const playerHostRef = useRef(null);
  const playerInstanceRef = useRef(null);
  const onProgressSaveRef = useRef(onProgressSave);
  const resumeSecondsRef = useRef(resumeSeconds);
  const captureActiveRef = useRef(false);

  useEffect(() => {
    onProgressSaveRef.current = onProgressSave;
  }, [onProgressSave]);

  useEffect(() => {
    resumeSecondsRef.current = resumeSeconds;
  }, [resumeSeconds]);

  const [isPlayerReady, setIsPlayerReady] = useState(false);
  const [playerState, setPlayerState] = useState(-1);
  const [currentTime, setCurrentTime] = useState(0);
  const [apiError, setApiError] = useState('');
  const [isKnowledgeOpen, setIsKnowledgeOpen] = useState(false);
  const [tabRequest, setTabRequest] = useState({ tab: 'ai', nonce: 0 });
  const [isAudioMenuOpen, setIsAudioMenuOpen] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [volume, setVolume] = useState(100);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [isStageFullscreen, setIsStageFullscreen] = useState(false);
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 });
  const [viewportProfile, setViewportProfile] = useState(() =>
    typeof window !== 'undefined' ? getViewportProfile(window.innerWidth) : 'desktop'
  );
  const [activeCalTarget, setActiveCalTarget] = useState('knowledge');
  const [customOffsets, setCustomOffsets] = useState(loadSavedCalibration);
  const [zIndexValue, setZIndexValue] = useState(50);
  const [captureWarningActive, setCaptureWarningActive] = useState(false);

  const dragSessionRef = useRef(null);
  const suppressClickRef = useRef(false);

  useEffect(() => {
    try {
      if (Object.keys(customOffsets).length === 0) {
        window.localStorage?.removeItem(CALIBRATION_STORAGE_KEY);
      } else {
        window.localStorage?.setItem(CALIBRATION_STORAGE_KEY, JSON.stringify(customOffsets));
      }
    } catch {
      // Ignore storage failures in restricted WebViews.
    }
  }, [customOffsets]);

  // Track responsive stage dimensions and viewport profile without mutating YouTube DOM
  useEffect(() => {
    const updateMetrics = () => {
      if (typeof window !== 'undefined') {
        setViewportProfile(getViewportProfile(window.innerWidth));
      }
      if (stageRef.current) {
        const rect = stageRef.current.getBoundingClientRect();
        setStageSize({
          width: Math.round(rect.width),
          height: Math.round(rect.height),
        });
      }
    };

    updateMetrics();
    window.addEventListener('resize', updateMetrics);

    let observer;
    if (typeof ResizeObserver !== 'undefined' && stageRef.current) {
      observer = new ResizeObserver(updateMetrics);
      observer.observe(stageRef.current);
    }

    return () => {
      window.removeEventListener('resize', updateMetrics);
      observer?.disconnect();
    };
  }, [isKnowledgeOpen]);

  // Sync fullscreenchange when browser fullscreen exits (e.g., via hardware ESC/system bar)
  useEffect(() => {
    const onFsChange = () => {
      const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
      const stageIsFs = Boolean(fsEl && stageRef.current && fsEl === stageRef.current);
      if (!fsEl) {
        setIsStageFullscreen(false);
        setNativeFullscreen(false);
      } else if (stageIsFs) {
        setIsStageFullscreen(true);
      }
    };

    document.addEventListener('fullscreenchange', onFsChange);
    document.addEventListener('webkitfullscreenchange', onFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      document.removeEventListener('webkitfullscreenchange', onFsChange);
    };
  }, []);

  // Ensure native landscape orientation resets if player unmounts while fullscreen
  useEffect(() => {
    return () => {
      setNativeFullscreen(false);
    };
  }, []);

  // Android hardware Back button exits fullscreen or audio popover cleanly
  useEffect(() => {
    const onAndroidBack = (event) => {
      if (isAudioMenuOpen) {
        event.preventDefault();
        setIsAudioMenuOpen(false);
        return;
      }
      if (isStageFullscreen) {
        event.preventDefault();
        setIsStageFullscreen(false);
        setNativeFullscreen(false);
        const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
        if (fsEl) {
          if (document.exitFullscreen) document.exitFullscreen().catch(() => {});
          else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
        }
      }
    };

    window.addEventListener('lms:android-back', onAndroidBack);
    return () => window.removeEventListener('lms:android-back', onAndroidBack);
  }, [isStageFullscreen, isAudioMenuOpen]);

  // Pause video automatically when Android/browser goes to background
  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden && playerInstanceRef.current?.pauseVideo) {
        try {
          playerInstanceRef.current.pauseVideo();
        } catch {
          // Ignore pause errors before player ready
        }
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  // Native Android screen-capture protection listener
  useEffect(() => {
    let mounted = true;
    getScreenProtectionStatus().then((status) => {
      if (!mounted) return;
      const unsafe = Boolean(status?.isCaptureActive || status?.isScreenRecording || status?.isUnsafeDisplayActive);
      captureActiveRef.current = unsafe;
      setCaptureWarningActive(unsafe);
      if (unsafe) {
        playerInstanceRef.current?.pauseVideo?.();
      }
    });

    const teardown = addScreenProtectionListeners({
      onDetected: () => {
        captureActiveRef.current = true;
        setCaptureWarningActive(true);
        playerInstanceRef.current?.pauseVideo?.();
      },
      onStopped: () => {
        captureActiveRef.current = false;
        setCaptureWarningActive(false);
      },
      onChanged: (payload) => {
        const unsafe = Boolean(payload?.isCaptureActive || payload?.isScreenRecording || payload?.isUnsafeDisplayActive);
        captureActiveRef.current = unsafe;
        setCaptureWarningActive(unsafe);
        if (unsafe) {
          playerInstanceRef.current?.pauseVideo?.();
        }
      },
    });

    return () => {
      mounted = false;
      teardown?.();
    };
  }, []);

  const emitProgress = useCallback((markCompleted = false) => {
    const p = playerInstanceRef.current;
    if (!p || !onProgressSaveRef.current) return;
    try {
      const pos = Math.floor(Number(p.getCurrentTime?.() || 0));
      const dur = Math.floor(Number(p.getDuration?.() || 0));
      onProgressSaveRef.current({
        positionSeconds: pos,
        durationSeconds: Math.max(dur, 1),
        markCompleted: Boolean(markCompleted),
      });
    } catch {
      // Ignore YT telemetry failures
    }
  }, []);

  // Initialize official YouTube IFrame Player API safely under React StrictMode
  useEffect(() => {
    let cancelled = false;
    const hostEl = playerHostRef.current;
    if (!hostEl) return undefined;

    setApiError('');
    setIsPlayerReady(false);
    setPlayerState(-1);
    setCurrentTime(0);

    if (!normalizedVideoId || !hasValidVideoId) {
      setApiError('Invalid or missing YouTube Video ID.');
      return undefined;
    }

    hostEl.innerHTML = '';
    const mountEl = document.createElement('div');
    mountEl.className = 'rta-yt-mount';
    hostEl.appendChild(mountEl);

    loadYouTubeIframeAPI()
      .then((YT) => {
        if (cancelled) return;

        const safeOrigin =
          window.location.origin &&
          window.location.origin !== 'null' &&
          window.location.origin.startsWith('http')
            ? window.location.origin
            : undefined;

        const player = new YT.Player(mountEl, {
          videoId: normalizedVideoId,
          width: '100%',
          height: '100%',
          host: 'https://www.youtube.com',
          playerVars: {
            rel: 0,
            playsinline: 1,
            enablejsapi: 1,
            fs: placementMode === 'overlay' ? 0 : 1,
            controls: 1,
            ...(safeOrigin ? { origin: safeOrigin } : {}),
          },
          events: {
            onReady: (event) => {
              if (cancelled) return;
              const iframeEl = event.target.getIframe?.();
              if (iframeEl && typeof iframeEl.setAttribute === 'function') {
                iframeEl.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
              }
              setIsPlayerReady(true);
              if (resumeSecondsRef.current > 0 && typeof event.target.seekTo === 'function') {
                event.target.seekTo(resumeSecondsRef.current, true);
              }
              if (captureActiveRef.current) {
                event.target.pauseVideo?.();
              }
            },
            onStateChange: (event) => {
              if (cancelled) return;
              setPlayerState(event.data);
              if (event.data === 1 && captureActiveRef.current) {
                event.target.pauseVideo?.();
                return;
              }
              if (event.data === 2) {
                emitProgress(false);
              } else if (event.data === 0) {
                emitProgress(true);
              }
            },
            onError: (event) => {
              if (cancelled) return;
              const mapped = mapYouTubeErrorCode(event.data);
              const detail =
                YT_ERROR_MESSAGES[event.data] ||
                mapped?.message ||
                'Unexpected YouTube embed playback error.';
              setApiError(`YouTube Player Error ${event.data}: ${detail}`);
            },
          },
        });

        playerInstanceRef.current = player;
      })
      .catch((err) => {
        if (!cancelled) {
          setApiError(err.message || 'Unable to load YouTube IFrame API');
        }
      });

    return () => {
      cancelled = true;
      try {
        playerInstanceRef.current?.destroy?.();
      } catch {
        // Ignore cleanup errors if player failed before ready.
      }
      playerInstanceRef.current = null;
      hostEl.innerHTML = '';
    };
  }, [normalizedVideoId, hasValidVideoId, placementMode, emitProgress]);

  // Poll official YT.Player.getCurrentTime() lightly while playing or panel open
  useEffect(() => {
    if (!isPlayerReady) return undefined;

    let ticks = 0;
    const timer = window.setInterval(() => {
      const player = playerInstanceRef.current;
      if (player && typeof player.getCurrentTime === 'function') {
        const t = player.getCurrentTime();
        if (Number.isFinite(t)) {
          setCurrentTime(t);
        }
        ticks += 1;
        if (playerState === 1 && ticks % 30 === 0) {
          emitProgress(false);
        }
      }
    }, 500);

    return () => window.clearInterval(timer);
  }, [isPlayerReady, playerState, emitProgress]);

  const activePreset =
    customOffsets[activeCalTarget] || DEFAULT_OFFSETS[activeCalTarget][viewportProfile];
  const isPlaying = playerState === 1;

  const handleToggleKnowledge = () => {
    setTabRequest((prev) => ({ tab: 'ai', nonce: prev.nonce + 1 }));
    setIsKnowledgeOpen((prev) => {
      const next = prev && tabRequest.tab === 'ai' ? false : true;
      if (next) onKnowledgeTabOpen?.('ai');
      return next;
    });
  };

  const handleOpenNotesFromShareCover = () => {
    setTabRequest((prev) => ({ tab: 'notes', nonce: prev.nonce + 1 }));
    setIsKnowledgeOpen((prev) => {
      const next = prev && tabRequest.tab === 'notes' ? false : true;
      if (next) onKnowledgeTabOpen?.('notes');
      return next;
    });
  };

  const handleToggleMute = () => {
    const p = playerInstanceRef.current;
    const nextMuted = !isMuted;
    setIsMuted(nextMuted);
    if (nextMuted) p?.mute?.();
    else p?.unMute?.();
  };

  const handleVolumeChange = (nextVol) => {
    const numeric = Number(nextVol);
    setVolume(numeric);
    setIsMuted(numeric === 0);
    const p = playerInstanceRef.current;
    if (numeric === 0) p?.mute?.();
    else {
      p?.unMute?.();
      p?.setVolume?.(numeric);
    }
  };

  const handleRateChange = (rate) => {
    setPlaybackRate(rate);
    playerInstanceRef.current?.setPlaybackRate?.(rate);
  };

  // Drag-to-align pointer listeners while Calibrate Coordinates is open
  useEffect(() => {
    if (!showCalibration) return undefined;

    const onPointerMove = (event) => {
      const drag = dragSessionRef.current;
      const stageEl = stageRef.current;
      if (!drag || !stageEl) return;

      const dx = event.clientX - drag.startX;
      const dy = event.clientY - drag.startY;
      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
        suppressClickRef.current = true;
      }

      const stageRect = stageEl.getBoundingClientRect();
      const btnWidth = drag.base.width;
      const btnHeight = drag.base.height;

      const nextLeft = Math.max(0, Math.min(stageRect.width - btnWidth, drag.startLeft + dx));
      const nextTop = Math.max(0, Math.min(stageRect.height - btnHeight, drag.startTop + dy));
      const centerX = nextLeft + btnWidth / 2;
      const centerY = nextTop + btnHeight / 2;
      const nextHorizontal = centerX < stageRect.width / 2 ? 'left' : 'right';
      const nextHorizontalVal =
        nextHorizontal === 'left'
          ? Math.round(nextLeft)
          : Math.round(stageRect.width - (nextLeft + btnWidth));
      const nextAnchor = centerY < stageRect.height / 2 ? 'top' : 'bottom';
      const nextVertical =
        nextAnchor === 'top'
          ? Math.round(nextTop)
          : Math.round(stageRect.height - (nextTop + btnHeight));

      setCustomOffsets((prev) => ({
        ...prev,
        [drag.targetId]: {
          ...drag.base,
          anchorEdge: nextAnchor,
          horizontalEdge: nextHorizontal,
          ...(nextAnchor === 'top' ? { top: nextVertical } : { bottom: nextVertical }),
          ...(nextHorizontal === 'left' ? { left: nextHorizontalVal } : { right: nextHorizontalVal }),
        },
      }));
    };

    const onPointerUp = () => {
      dragSessionRef.current = null;
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, [showCalibration]);

  const startOverlayDrag = (targetId, event) => {
    if (!showCalibration || !stageRef.current) return;
    const stageRect = stageRef.current.getBoundingClientRect();
    const btnRect = event.currentTarget.getBoundingClientRect();
    const base = customOffsets[targetId] || DEFAULT_OFFSETS[targetId][viewportProfile];

    setActiveCalTarget(targetId);
    suppressClickRef.current = false;
    dragSessionRef.current = {
      targetId,
      startX: event.clientX,
      startY: event.clientY,
      startLeft: btnRect.left - stageRect.left,
      startTop: btnRect.top - stageRect.top,
      base,
    };
  };

  const guardCalibrationClick = (targetId, action) => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    if (showCalibration) {
      setActiveCalTarget(targetId);
      return;
    }
    action();
  };

  const handleToggleStageFullscreen = async () => {
    const el = stageRef.current;
    if (!el) return;

    const nextFs = !isStageFullscreen;
    setIsStageFullscreen(nextFs);
    await setNativeFullscreen(nextFs);

    try {
      const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
      if (!nextFs && fsEl) {
        if (document.exitFullscreen) await document.exitFullscreen();
        else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
      } else if (nextFs && !fsEl) {
        if (el.requestFullscreen) await el.requestFullscreen();
        else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
      }
    } catch {
      // Android WebView uses fixed CSS stage + native landscape orientation fallback
    }
  };

  const handleOffsetChange = (field, value) => {
    const parsed =
      field === 'anchorEdge' || field === 'horizontalEdge' ? value : Number(value);
    setCustomOffsets((prev) => {
      const current = prev[activeCalTarget] || DEFAULT_OFFSETS[activeCalTarget][viewportProfile];
      const nextEntry = {
        ...current,
        [field]: parsed,
      };
      if (field === 'anchorEdge') {
        if (parsed === 'top' && nextEntry.top === undefined) {
          nextEntry.top = nextEntry.bottom ?? 8;
        }
        if (parsed === 'bottom' && nextEntry.bottom === undefined) {
          nextEntry.bottom = nextEntry.top ?? 8;
        }
      }
      if (field === 'horizontalEdge') {
        if (parsed === 'left' && nextEntry.left === undefined) {
          nextEntry.left = nextEntry.right ?? 12;
        }
        if (parsed === 'right' && nextEntry.right === undefined) {
          nextEntry.right = nextEntry.left ?? 14;
        }
      }
      return {
        ...prev,
        [activeCalTarget]: nextEntry,
      };
    });
  };

  return (
    <div
      className={`rta-player-layout ${isKnowledgeOpen ? 'has-panel-open' : ''}`}
      data-testid="rta-youtube-player"
    >
      <div className="rta-player-column">
        <div
          ref={stageRef}
          className={`rta-video-stage ${isStageFullscreen ? 'is-stage-fullscreen' : ''}`}
          data-testid="video-stage"
        >
          {/* Official YouTube Player iframe host (untouched internal DOM) */}
          <div ref={playerHostRef} className="rta-yt-host" />

          {watermark && videoSecurity?.studentWatermarkEnabled !== false && (
            <DynamicWatermark watermark={watermark} />
          )}

          {captureWarningActive && (
            <div className="rta-stage-placeholder" data-testid="screen-protection-overlay">
              <strong>{videoSecurity?.warningHeading || 'SCREEN RECORDING DETECTED!'}</strong>
              <p style={{ margin: 0, fontSize: '0.82rem', maxWidth: 340, color: '#cbd5e1' }}>
                {videoSecurity?.warningMessage ||
                  'For educational content protection, video playback has been paused while screen recording or casting is active.'}
              </p>
            </div>
          )}

          {/* Overlay Mode pills matching youtube test frame */}
          {placementMode === 'overlay' && (
            <>
              <KnowledgeOverlayButton
                visible={overlayEnabled}
                isOpen={isKnowledgeOpen && tabRequest.tab === 'ai'}
                onClick={() => guardCalibrationClick('knowledge', handleToggleKnowledge)}
                onPointerDown={(e) => startOverlayDrag('knowledge', e)}
                isCalibrating={showCalibration}
                isCalSelected={showCalibration && activeCalTarget === 'knowledge'}
                zIndex={zIndexValue}
                coordinates={customOffsets.knowledge || undefined}
                variant="overlay"
                label="Knowledge"
                iconType="sparkle"
                slot="knowledge"
                anchorEdge="bottom"
                testId="knowledge-overlay-button"
              />

              <KnowledgeOverlayButton
                visible={overlayEnabled}
                isOpen={isAudioMenuOpen}
                onClick={() =>
                  guardCalibrationClick('topControls', () => setIsAudioMenuOpen((prev) => !prev))
                }
                onPointerDown={(e) => startOverlayDrag('topControls', e)}
                isCalibrating={showCalibration}
                isCalSelected={showCalibration && activeCalTarget === 'topControls'}
                zIndex={zIndexValue}
                coordinates={customOffsets.topControls || undefined}
                variant="overlay"
                label="Audio & Speed"
                iconType="sliders"
                slot="top-controls"
                anchorEdge="top"
                testId="overlay-top-controls-btn"
                title="LMS Audio, Captions & Playback Speed Controls"
              />

              <KnowledgeOverlayButton
                visible={overlayEnabled}
                isOpen={isKnowledgeOpen && tabRequest.tab === 'notes'}
                onClick={() => guardCalibrationClick('shareCover', handleOpenNotesFromShareCover)}
                onPointerDown={(e) => startOverlayDrag('shareCover', e)}
                isCalibrating={showCalibration}
                isCalSelected={showCalibration && activeCalTarget === 'shareCover'}
                zIndex={zIndexValue}
                coordinates={customOffsets.shareCover || undefined}
                variant="overlay"
                label="Save & Notes"
                iconType="bookmark"
                slot="share-cover"
                anchorEdge="bottom"
                horizontalEdge="left"
                testId="overlay-share-cover-btn"
                title="Open Chapter Notes & Save Lesson"
              />

              <KnowledgeOverlayButton
                visible={overlayEnabled}
                isOpen={isStageFullscreen}
                onClick={() => guardCalibrationClick('fullscreenBtn', handleToggleStageFullscreen)}
                onPointerDown={(e) => startOverlayDrag('fullscreenBtn', e)}
                isCalibrating={showCalibration}
                isCalSelected={showCalibration && activeCalTarget === 'fullscreenBtn'}
                zIndex={zIndexValue}
                coordinates={customOffsets.fullscreenBtn || undefined}
                variant="overlay"
                label={isStageFullscreen ? 'Exit Full' : 'Fullscreen'}
                iconType={isStageFullscreen ? 'exitFullscreen' : 'fullscreen'}
                slot="fullscreen-btn"
                anchorEdge="bottom"
                horizontalEdge="right"
                testId="overlay-fullscreen-btn"
                title="Toggle LMS Fullscreen (keeps all overlay buttons visible)"
              />

              {overlayEnabled && isAudioMenuOpen && (
                <div
                  className="rta-audio-popover"
                  style={{ zIndex: zIndexValue + 5 }}
                  data-testid="audio-controls-popover"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="rta-audio-popover-row">
                    <span>Audio</span>
                    <button
                      type="button"
                      className="rta-mini-pill-btn"
                      onClick={handleToggleMute}
                      data-testid="popover-mute-btn"
                    >
                      {isMuted ? 'Unmute' : 'Mute'}
                    </button>
                  </div>
                  <label className="rta-audio-slider-label">
                    Volume: {isMuted ? 0 : volume}%
                    <input
                      type="range"
                      min="0"
                      max="100"
                      value={isMuted ? 0 : volume}
                      onChange={(e) => handleVolumeChange(e.target.value)}
                      data-testid="popover-volume-slider"
                    />
                  </label>
                  <div className="rta-audio-speed-row">
                    <span>Speed</span>
                    <div className="rta-speed-chips">
                      {PLAYBACK_RATES.map((rate) => (
                        <button
                          key={rate}
                          type="button"
                          className={`rta-mini-pill-btn ${playbackRate === rate ? 'is-active' : ''}`}
                          onClick={() => handleRateChange(rate)}
                          data-testid={`speed-btn-${rate}`}
                        >
                          {rate}x
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </>
          )}

          {/* If LMS Container Fullscreen is active, keep Knowledge panel accessible inside stage */}
          {isStageFullscreen && isKnowledgeOpen && (
            <div className="rta-fullscreen-drawer">
              <KnowledgePanel
                isOpen={isKnowledgeOpen}
                onClose={() => setIsKnowledgeOpen(false)}
                currentTimeSeconds={currentTime}
                isPlaying={isPlaying}
                videoId={normalizedVideoId}
                tabRequest={tabRequest}
                lessonData={lessonData}
                onTabChange={onKnowledgeTabOpen}
              />
            </div>
          )}
        </div>

        {/* Compliant LMS trigger rendered outside iframe only in compliant mode */}
        {placementMode === 'compliant' && (
          <div className="rta-lms-action-bar">
            <div className="rta-action-buttons">
              <KnowledgeOverlayButton
                visible={overlayEnabled}
                isOpen={isKnowledgeOpen}
                onClick={handleToggleKnowledge}
                variant="compliant"
              />
            </div>
          </div>
        )}

        {apiError && (
          <div className="rta-api-error" role="alert" data-testid="rta-player-error">
            {apiError}
          </div>
        )}

        {showCalibration && (
          <div className="rta-calibration-box" data-testid="calibration-box">
            <div className="rta-calibration-header">
              <strong>
                Experimental Coordinate Calibration ({viewportProfile})
              </strong>
              <div className="rta-calibration-presets">
                {CALIBRATION_TARGETS.map((target) => (
                  <button
                    key={target.id}
                    type="button"
                    className={`rta-link-reset ${activeCalTarget === target.id ? 'is-active' : ''}`}
                    onClick={() => setActiveCalTarget(target.id)}
                    data-testid={`cal-target-${target.id}`}
                  >
                    {target.label}
                  </button>
                ))}
                <button
                  type="button"
                  className="rta-link-reset"
                  onClick={() =>
                    setCustomOffsets((prev) => {
                      const next = { ...prev };
                      delete next.knowledge;
                      return next;
                    })
                  }
                  data-testid="preset-pill-btn"
                >
                  Watch on YT Pill ({DEFAULT_OFFSETS.knowledge[viewportProfile].width}×
                  {DEFAULT_OFFSETS.knowledge[viewportProfile].height})
                </button>
                <button
                  type="button"
                  className="rta-link-reset"
                  onClick={() =>
                    setCustomOffsets((prev) => ({
                      ...prev,
                      knowledge: CONTROL_BAR_OFFSETS[viewportProfile],
                    }))
                  }
                  data-testid="preset-controlbar-btn"
                >
                  Control Bar Logo ({CONTROL_BAR_OFFSETS[viewportProfile].width}×
                  {CONTROL_BAR_OFFSETS[viewportProfile].height})
                </button>
                <button
                  type="button"
                  className="rta-link-reset"
                  onClick={() => {
                    setCustomOffsets({});
                    setZIndexValue(50);
                  }}
                >
                  Reset All
                </button>
              </div>
            </div>
            <p className="rta-cal-hint">
              Drag any dashed yellow pill directly over YouTube icons on the video, or fine-tune values below (auto-saved).
            </p>
            <div className="rta-calibration-grid">
              <label>
                Vertical Edge:
                <select
                  value={activePreset.anchorEdge || 'bottom'}
                  onChange={(e) => handleOffsetChange('anchorEdge', e.target.value)}
                  className="rta-cal-select"
                >
                  <option value="bottom">Bottom</option>
                  <option value="top">Top</option>
                </select>
              </label>
              <label>
                Horizontal Edge:
                <select
                  value={activePreset.horizontalEdge || 'right'}
                  onChange={(e) => handleOffsetChange('horizontalEdge', e.target.value)}
                  className="rta-cal-select"
                >
                  <option value="right">Right</option>
                  <option value="left">Left</option>
                </select>
              </label>
              <label>
                {(activePreset.anchorEdge || 'bottom') === 'top' ? 'Top' : 'Bottom'}:{' '}
                {(activePreset.anchorEdge || 'bottom') === 'top'
                  ? activePreset.top ?? 8
                  : activePreset.bottom ?? 8}
                px
                <input
                  type="range"
                  min="0"
                  max="120"
                  value={
                    (activePreset.anchorEdge || 'bottom') === 'top'
                      ? activePreset.top ?? 8
                      : activePreset.bottom ?? 8
                  }
                  onChange={(e) =>
                    handleOffsetChange(
                      (activePreset.anchorEdge || 'bottom') === 'top' ? 'top' : 'bottom',
                      e.target.value
                    )
                  }
                />
              </label>
              <label>
                {(activePreset.horizontalEdge || 'right') === 'left' ? 'Left' : 'Right'}:{' '}
                {(activePreset.horizontalEdge || 'right') === 'left'
                  ? activePreset.left ?? 12
                  : activePreset.right ?? 14}
                px
                <input
                  type="range"
                  min="0"
                  max={Math.max(460, stageSize.width || 600)}
                  value={
                    (activePreset.horizontalEdge || 'right') === 'left'
                      ? activePreset.left ?? 12
                      : activePreset.right ?? 14
                  }
                  onChange={(e) =>
                    handleOffsetChange(
                      (activePreset.horizontalEdge || 'right') === 'left' ? 'left' : 'right',
                      e.target.value
                    )
                  }
                />
              </label>
              <label>
                Width: {activePreset.width}px
                <input
                  type="range"
                  min="52"
                  max="280"
                  value={activePreset.width}
                  onChange={(e) => handleOffsetChange('width', e.target.value)}
                />
              </label>
              <label>
                Height: {activePreset.height}px
                <input
                  type="range"
                  min="20"
                  max="72"
                  value={activePreset.height}
                  onChange={(e) => handleOffsetChange('height', e.target.value)}
                />
              </label>
              <label>
                z-index: {zIndexValue}
                <input
                  type="range"
                  min="1"
                  max="9999"
                  step="10"
                  value={zIndexValue}
                  onChange={(e) => setZIndexValue(Number(e.target.value))}
                />
              </label>
            </div>
          </div>
        )}
      </div>

      {!isStageFullscreen && isKnowledgeOpen && (
        <div className="rta-panel-column">
          <KnowledgePanel
            isOpen={isKnowledgeOpen}
            onClose={() => setIsKnowledgeOpen(false)}
            currentTimeSeconds={currentTime}
            isPlaying={isPlaying}
            videoId={normalizedVideoId}
            tabRequest={tabRequest}
            lessonData={lessonData}
            onTabChange={onKnowledgeTabOpen}
          />
        </div>
      )}
    </div>
  );
}

export default LmsYouTubePlayer;

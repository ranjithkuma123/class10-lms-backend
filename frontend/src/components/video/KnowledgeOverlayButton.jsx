import React from 'react';
import './KnowledgeOverlayButton.css';

export function KnowledgeOverlayButton({
  visible = true,
  isOpen = false,
  onClick,
  onPointerDown,
  isCalibrating = false,
  isCalSelected = false,
  zIndex = 50,
  coordinates,
  variant = 'overlay',
  label = 'Knowledge',
  iconType = 'sparkle',
  slot = 'knowledge',
  anchorEdge = 'bottom',
  horizontalEdge = 'right',
  testId = 'knowledge-overlay-button',
  title,
}) {
  if (!visible) {
    return null;
  }

  const slotClass =
    variant === 'overlay' && slot && slot !== 'knowledge'
      ? `rta-knowledge-btn--slot-${slot}`
      : '';

  const style =
    variant === 'overlay'
      ? {
          zIndex,
          ...(coordinates
            ? {
                ...(anchorEdge === 'top' || coordinates.anchorEdge === 'top'
                  ? { top: `${coordinates.top ?? 8}px`, bottom: 'auto' }
                  : { bottom: `${coordinates.bottom ?? 8}px`, top: 'auto' }),
                ...(horizontalEdge === 'left' || coordinates.horizontalEdge === 'left'
                  ? { left: `${coordinates.left ?? 12}px`, right: 'auto' }
                  : { right: `${coordinates.right ?? 16}px`, left: 'auto' }),
                '--rta-ov-width': `${coordinates.width}px`,
                '--rta-ov-height': `${coordinates.height}px`,
              }
            : null),
        }
      : undefined;

  const renderIcon = () => {
    if (iconType === 'sliders') {
      return (
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.1">
          <path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6" strokeLinecap="round" />
        </svg>
      );
    }
    if (iconType === 'bookmark') {
      return (
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.1">
          <path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1z" strokeLinejoin="round" />
        </svg>
      );
    }
    if (iconType === 'fullscreen') {
      return (
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2">
          <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    }
    if (iconType === 'exitFullscreen') {
      return (
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2">
          <path d="M8 3v3a2 2 0 0 1-2 2H3m18 0h-3a2 2 0 0 1-2-2V3m0 18v-3a2 2 0 0 1 2-2h3M3 16h3a2 2 0 0 1 2 2v3" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    }
    return (
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" aria-hidden="true">
        <path
          d="M12 2.75L14.2 8.45L20 10.65L14.2 12.85L12 18.55L9.8 12.85L4 10.65L9.8 8.45L12 2.75Z"
          fill="currentColor"
        />
        <circle cx="18.75" cy="5.25" r="1.45" fill="currentColor" />
      </svg>
    );
  };

  return (
    <button
      type="button"
      className={`rta-knowledge-btn rta-knowledge-btn--${variant} ${slotClass} ${
        isOpen ? 'is-open' : ''
      } ${isCalibrating ? 'is-calibrating' : ''} ${isCalSelected ? 'is-cal-selected' : ''}`}
      style={style}
      onClick={onClick}
      onPointerDown={onPointerDown}
      aria-expanded={isOpen}
      aria-label={
        isOpen ? `Close ${label} panel` : `Open ${label}`
      }
      title={
        title ||
        (variant === 'overlay'
          ? 'Open Class 10 Knowledge Companion (Summary, Concepts, Notes & Doubt)'
          : 'Open Class 10 Knowledge Panel')
      }
      data-testid={testId}
    >
      <span className="rta-knowledge-btn__icon" aria-hidden="true">
        {renderIcon()}
      </span>
      <span className="rta-knowledge-btn__label">{label}</span>
    </button>
  );
}

export default KnowledgeOverlayButton;

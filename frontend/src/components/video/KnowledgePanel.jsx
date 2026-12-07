import React, { useEffect, useState, useMemo } from 'react';
import { buildLessonKnowledge } from '../../data/lessonKnowledgeData.js';
import { formatPlayerTime } from './youtubeApiLoader.js';
import './KnowledgePanel.css';

const TABS = [
  { id: 'ai', label: 'AI Explanation', shortLabel: 'AI' },
  { id: 'bilingual', label: 'Telugu + English', shortLabel: 'తెలుగు + EN' },
  { id: 'concepts', label: 'Important Concepts', shortLabel: 'Concepts' },
  { id: 'notes', label: 'Chapter Notes', shortLabel: 'Notes' },
  { id: 'practice', label: 'Practice Questions', shortLabel: 'Quiz' },
  { id: 'doubt', label: 'Ask Your Doubt', shortLabel: 'Doubt' },
];

export function KnowledgePanel({
  isOpen,
  onClose,
  currentTimeSeconds = 0,
  isPlaying = false,
  videoId,
  tabRequest,
  lessonData = null,
  onTabChange = null,
}) {
  const [activeTab, setActiveTab] = useState(tabRequest?.tab || 'ai');

  useEffect(() => {
    if (tabRequest?.tab) {
      setActiveTab(tabRequest.tab);
      onTabChange?.(tabRequest.tab);
    }
  }, [tabRequest, onTabChange]);

  const knowledge = useMemo(() => buildLessonKnowledge(lessonData), [lessonData]);

  const [selectedAnswers, setSelectedAnswers] = useState({});
  const [doubtInput, setDoubtInput] = useState('');
  const [submittedDoubts, setSubmittedDoubts] = useState([]);

  if (!isOpen) {
    return null;
  }

  const handleSelectTab = (tabId) => {
    setActiveTab(tabId);
    onTabChange?.(tabId);
  };

  const handleSelectOption = (questionId, optionIndex) => {
    setSelectedAnswers((prev) => ({
      ...prev,
      [questionId]: optionIndex,
    }));
  };

  const handleDoubtSubmit = (event) => {
    event.preventDefault();
    const cleaned = doubtInput.trim();
    if (!cleaned) return;

    const timestamp = formatPlayerTime(currentTimeSeconds);
    setSubmittedDoubts((prev) => [
      {
        id: `d-${Date.now()}`,
        timestamp,
        question: cleaned,
        answer:
          'Doubt noted with your current video timestamp so playback keeps running without interruption.',
      },
      ...prev,
    ]);
    setDoubtInput('');
  };

  const answeredCount = Object.keys(selectedAnswers).length;
  const correctCount = knowledge.practiceQuestions.reduce((acc, q) => {
    return selectedAnswers[q.id] === q.correctIndex ? acc + 1 : acc;
  }, 0);

  return (
    <aside
      className="rta-knowledge-panel"
      aria-label="Class 10 Knowledge Panel"
      data-testid="knowledge-panel"
    >
      <header className="rta-kp-header">
        <div className="rta-kp-brand">
          <div className="rta-kp-logo" aria-hidden="true">
            10
          </div>
          <div>
            <div className="rta-kp-kicker">
              {knowledge.academyName} • {knowledge.chapterBadge}
            </div>
            <h2 className="rta-kp-title">Knowledge Companion</h2>
          </div>
        </div>

        <div className="rta-kp-header-meta">
          <span
            className={`rta-kp-live-pill ${isPlaying ? 'is-playing' : ''}`}
            title="Live playback telemetry via YouTube IFrame API"
          >
            <span className="rta-kp-dot" />
            {isPlaying ? 'Playing' : 'Synced'} • {formatPlayerTime(currentTimeSeconds)}
          </span>
          <button
            type="button"
            className="rta-kp-close"
            onClick={onClose}
            aria-label="Close Knowledge Panel"
            data-testid="close-knowledge-panel"
          >
            ✕
          </button>
        </div>
      </header>

      <nav className="rta-kp-tabs" aria-label="Knowledge Sections" role="tablist">
        {TABS.map((tab) => {
          const selected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={selected}
              className={`rta-kp-tab ${selected ? 'is-active' : ''}`}
              onClick={() => handleSelectTab(tab.id)}
              data-testid={`kp-tab-${tab.id}`}
            >
              {tab.label}
            </button>
          );
        })}
      </nav>

      <div className="rta-kp-body" role="tabpanel">
        {activeTab === 'ai' && (
          <section className="rta-kp-section">
            <div className="rta-kp-card rta-kp-card--highlight">
              <div className="rta-kp-card-badge">
                Lesson Companion{videoId ? ` • ${videoId}` : ''}
              </div>
              <h3>{knowledge.lessonTitle}</h3>
              <p>{knowledge.aiSummary.overview}</p>
            </div>

            <div className="rta-kp-card">
              <h4>Key Takeaways at {formatPlayerTime(currentTimeSeconds)}</h4>
              <ul className="rta-kp-list">
                {knowledge.aiSummary.takeaways.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>
          </section>
        )}

        {activeTab === 'bilingual' && (
          <section className="rta-kp-section">
            <div className="rta-kp-card">
              <div className="rta-kp-card-badge">English Explanation</div>
              <p>{knowledge.bilingual.englishSummary}</p>
            </div>

            <div className="rta-kp-card rta-kp-card--telugu">
              <div className="rta-kp-card-badge">తెలుగు వివరణ (Telugu Explanation)</div>
              <p className="rta-telugu-text">{knowledge.bilingual.teluguSummary}</p>
            </div>

            {knowledge.bilingual.glossary.length > 0 && (
              <div className="rta-kp-card">
                <h4>Bilingual Concept Bridge</h4>
                <div className="rta-glossary-list">
                  {knowledge.bilingual.glossary.map((entry) => (
                    <div key={entry.term} className="rta-glossary-item">
                      <div className="rta-glossary-term">{entry.term}</div>
                      <div className="rta-glossary-te rta-telugu-text">{entry.telugu}</div>
                      <div className="rta-glossary-desc">{entry.explanation}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}

        {activeTab === 'concepts' && (
          <section className="rta-kp-section">
            {knowledge.concepts.map((concept, cIdx) => (
              <div key={`${concept.title}-${cIdx}`} className="rta-kp-card">
                <div className="rta-kp-card-header-row">
                  <h4>{concept.title}</h4>
                  <span className="rta-kp-mini-badge">{concept.badge}</span>
                </div>
                <ul className="rta-kp-list">
                  {concept.points.map((pt, idx) => (
                    <li key={idx}>{pt}</li>
                  ))}
                </ul>
              </div>
            ))}
          </section>
        )}

        {activeTab === 'notes' && (
          <section className="rta-kp-section">
            {knowledge.chapterNotes.map((note, nIdx) => (
              <div key={`${note.heading}-${nIdx}`} className="rta-kp-card">
                <h4>{note.heading}</h4>
                <p>{note.body}</p>
              </div>
            ))}
          </section>
        )}

        {activeTab === 'practice' && (
          <section className="rta-kp-section">
            {knowledge.practiceQuestions.length === 0 ? (
              <div className="rta-kp-card">
                <h4>Lesson Practice Questions</h4>
                <p>Practice MCQs for this lesson are available in the Quiz section below.</p>
              </div>
            ) : (
              <>
                <div className="rta-kp-quiz-summary">
                  <span>
                    Answered: <strong>{answeredCount}</strong> / {knowledge.practiceQuestions.length}
                  </span>
                  <span>
                    Score: <strong>{correctCount}</strong> / {knowledge.practiceQuestions.length}
                  </span>
                </div>

                {knowledge.practiceQuestions.map((q, qIdx) => {
                  const picked = selectedAnswers[q.id];
                  const hasPicked = picked !== undefined;
                  const isCorrect = picked === q.correctIndex;

                  return (
                    <div key={q.id} className="rta-kp-card">
                      <h4>
                        Q{qIdx + 1}. {q.question}
                      </h4>
                      <div className="rta-quiz-options">
                        {q.options.map((option, optIdx) => {
                          const isThisPicked = picked === optIdx;
                          const isRightOption = optIdx === q.correctIndex;
                          let stateClass = '';
                          if (hasPicked) {
                            if (isRightOption) stateClass = 'is-correct';
                            else if (isThisPicked) stateClass = 'is-wrong';
                          }

                          return (
                            <button
                              key={optIdx}
                              type="button"
                              className={`rta-quiz-option ${stateClass}`}
                              onClick={() => handleSelectOption(q.id, optIdx)}
                            >
                              <span className="rta-quiz-letter">
                                {String.fromCharCode(65 + optIdx)}
                              </span>
                              <span>{option}</span>
                            </button>
                          );
                        })}
                      </div>
                      {hasPicked && (
                        <div className={`rta-quiz-feedback ${isCorrect ? 'is-correct' : 'is-wrong'}`}>
                          {isCorrect ? 'Correct! ' : 'Review: '}
                          {q.explanation}
                        </div>
                      )}
                    </div>
                  );
                })}
              </>
            )}
          </section>
        )}

        {activeTab === 'doubt' && (
          <section className="rta-kp-section">
            <form className="rta-kp-card rta-doubt-form" onSubmit={handleDoubtSubmit}>
              <div className="rta-kp-card-header-row">
                <h4>Ask Your Doubt</h4>
                <span className="rta-kp-mini-badge">
                  Auto-tagged @ {formatPlayerTime(currentTimeSeconds)}
                </span>
              </div>
              <textarea
                rows={3}
                value={doubtInput}
                onChange={(e) => setDoubtInput(e.target.value)}
                placeholder="Type your question in English or Telugu about this part of the video..."
              />
              <button type="submit" className="rta-doubt-submit">
                Post Doubt Without Pausing Video
              </button>
            </form>

            <div className="rta-doubt-list">
              {submittedDoubts.map((item) => (
                <div key={item.id} className="rta-kp-card">
                  <div className="rta-kp-card-header-row">
                    <span className="rta-kp-mini-badge">Timestamp {item.timestamp}</span>
                    <span className="rta-kp-instructor-tag">{knowledge.instructor}</span>
                  </div>
                  <p className="rta-doubt-question">{item.question}</p>
                  <p className="rta-doubt-answer">{item.answer}</p>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </aside>
  );
}

export default KnowledgePanel;

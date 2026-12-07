export const DEFAULT_VIDEO_PRESETS = [
  {
    id: 'u-nWzeitptE',
    label: 'Ramu Tech Academy (Unlisted)',
  },
];

export const LESSON_KNOWLEDGE = {
  academyName: 'Class 10 SSC LMS',
  courseTitle: 'AP & TS Class 10 SSC',
  chapterBadge: 'Video Lesson',
  lessonTitle: 'Class 10 Concept Video & Interactive Study Companion',
  instructor: 'SSC Faculty',
  aiSummary: {
    overview:
      'Watch the lesson inline and use the Knowledge companion to review AI takeaways, bilingual notes, important concepts, chapter notes, and practice questions without leaving the video.',
    takeaways: [
      'Use Save & Notes anytime to review structured handwritten & chapter notes alongside the video.',
      'Open Audio & Speed in the top-right pill to adjust volume, mute, or 0.75x–2x playback speed.',
      'Tap Fullscreen to expand the video cleanly while keeping Knowledge and Save & Notes accessible.',
    ],
  },
  bilingual: {
    englishSummary:
      'Review step-by-step explanations and key formulas right next to the video so you never lose your timestamp or flow.',
    teluguSummary:
      'వీడియో చూస్తున్నప్పుడే ముఖ్యమైన కాన్సెప్ట్‌లు, నోట్స్, మరియు సందేహాలను (Doubts) సులభంగా చూడవచ్చు.',
    glossary: [],
  },
  concepts: [],
  chapterNotes: [],
  practiceQuestions: [],
};

/**
 * Builds KnowledgePanel data dynamically from live lessonDetails + loaded tab data,
 * with safe fallbacks so all tabs always render cleanly inside the video drawer.
 */
export function buildLessonKnowledge(lessonData) {
  if (!lessonData) return LESSON_KNOWLEDGE;

  const subject = lessonData.subjectTitle || LESSON_KNOWLEDGE.courseTitle;
  const chapter = lessonData.chapterTitle || LESSON_KNOWLEDGE.chapterBadge;
  const title = lessonData.title || LESSON_KNOWLEDGE.lessonTitle;
  const description = (lessonData.description || '').trim();
  const objectives = (lessonData.learningObjectives || '').trim();
  const teacher = lessonData.teacherName || LESSON_KNOWLEDGE.instructor;

  const takeaways = [];
  if (objectives) {
    takeaways.push(objectives);
  }
  if (Array.isArray(lessonData.revision) && lessonData.revision.length > 0) {
    for (const item of lessonData.revision.slice(0, 4)) {
      const text = item.title || item.formulaExpression || item.contentMarkdown;
      if (text) takeaways.push(text);
    }
  }
  if (takeaways.length === 0) {
    takeaways.push(...LESSON_KNOWLEDGE.aiSummary.takeaways);
  }

  const concepts = Array.isArray(lessonData.concepts) && lessonData.concepts.length > 0
    ? lessonData.concepts.map((c, idx) => ({
        title: c.title || `Concept ${idx + 1}`,
        badge: c.formulaExpression ? 'Formula' : 'Concept',
        points: [
          c.explanationMarkdown,
          c.formulaExpression ? `Formula: ${c.formulaExpression}` : null,
          ...(Array.isArray(c.examples) ? c.examples : []),
          ...(Array.isArray(c.definitions) ? c.definitions : []),
        ].filter(Boolean),
      }))
    : [
        {
          title: title,
          badge: subject,
          points: [
            description || 'Follow step-by-step explanations during video playback.',
            objectives || `Taught by ${teacher}`,
          ].filter(Boolean),
        },
      ];

  const chapterNotes = Array.isArray(lessonData.notes) && lessonData.notes.length > 0
    ? lessonData.notes.map((n, idx) => ({
        heading: n.title || `Note ${idx + 1}`,
        body:
          n.contentMarkdown ||
          (n.locked
            ? 'Activate your Class 10 SSC subscription to unlock full handwritten notes.'
            : 'Open Handwritten Notes tab below for attached study sheets.'),
      }))
    : [
        {
          heading: `${subject} • ${chapter}`,
          body:
            description ||
            'Chapter notes for this lesson are available in the Handwritten Notes tab below.',
        },
      ];

  const practiceQuestions = Array.isArray(lessonData.mcqs) && lessonData.mcqs.length > 0
    ? lessonData.mcqs.map((q) => ({
        id: q.id,
        question: q.questionText || q.question || 'Practice Question',
        options: Array.isArray(q.options) ? q.options : [],
        correctIndex: typeof q.correctOptionIndex === 'number' ? q.correctOptionIndex : 0,
        explanation: q.explanation || 'Review the lesson explanation for the worked solution.',
      }))
    : [];

  return {
    academyName: subject,
    courseTitle: subject,
    chapterBadge: chapter,
    lessonTitle: title,
    instructor: teacher,
    aiSummary: {
      overview: description || LESSON_KNOWLEDGE.aiSummary.overview,
      takeaways,
    },
    bilingual: {
      englishSummary: description || LESSON_KNOWLEDGE.bilingual.englishSummary,
      teluguSummary: LESSON_KNOWLEDGE.bilingual.teluguSummary,
      glossary: LESSON_KNOWLEDGE.bilingual.glossary,
    },
    concepts,
    chapterNotes,
    practiceQuestions,
  };
}

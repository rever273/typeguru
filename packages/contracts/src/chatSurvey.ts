export const CHAT_SURVEY_QUESTIONS = [
  "practice-focus", "difficulty", "world-home", "notice-errors", "read-text", "find-progress",
  "world-points", "training-layout", "world-building-start", "world-practice-points", "world-community", "chat-purpose",
] as const;
export const CHAT_SURVEY_RETIRED = ["next-step", "start-practice", "lesson-length", "find-settings"] as const;
export type ChatSurveyQuestion = (typeof CHAT_SURVEY_QUESTIONS)[number];
export type ChatSurveyRecordedQuestion = ChatSurveyQuestion | (typeof CHAT_SURVEY_RETIRED)[number];
export const CHAT_SURVEY_COMMENT_MAX = 500;

export interface ChatSurveySummary {
  rows: Array<{
    question: ChatSurveyRecordedQuestion;
    experience: number;
    score: number | null;
    responded: number;
    count: number;
  }>;
  comments: Array<{
    question: ChatSurveyRecordedQuestion;
    score: number;
    comment: string;
    lessons: number;
    practice_ms: number;
    project_days: number;
  }>;
}

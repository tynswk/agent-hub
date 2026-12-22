// 新規セッションのモデル一覧（dots-pwa-sessions/app.js と同じ）
export type Kind = 'claude' | 'agy';

// 版を付けない別名で送り、最新版への解決は Claude Code CLI に任せる（Host ADR-0013）
export const CLAUDE_MODELS: [string, string][] = [
  ['opus', 'Opus'],
  ['sonnet', 'Sonnet'],
  ['haiku', 'Haiku'],
];
export const AGY_MODELS: [string, string][] = [
  ['gemini-4-neon-medium', 'Neon Medium'],
  ['gemini-4-neon-low', 'Neon Low'],
  ['gemini-4-neon-high', 'Neon High'],
  ['gemini-4-neon-xhigh', 'Neon XHigh'],
  ['gemini-pro-orchestrator-neon', 'Orchestrator (Neon)'],
  ['gemini-helium-medium', 'Helium Medium'],
  ['gemini-helium-low', 'Helium Low'],
  ['gemini-helium-high', 'Helium High'],
  ['gemini-helium-xhigh', 'Helium XHigh'],
  ['gemini-4-argon-medium', 'Argon Medium'],
  ['gemini-3.8-flash-medium', 'Gemini 3.8 Flash'],
];
export const EFFORTS: [string, string][] = [
  ['low', '低'],
  ['medium', '中'],
  ['high', '高'],
];

export function modelName(id: string) {
  const hit = [...CLAUDE_MODELS, ...AGY_MODELS].find(([v]) => v === id);
  return hit ? hit[1] : id;
}

import { MAX_GAME_LEVEL } from './config';
import { DEFAULT_NICKNAME, sanitizeDriverName } from './nickname';
import { supabase } from './supabaseClient';

export interface LeaderboardEntry {
  user_id: string;
  nickname: string;
  level_id: number;
  clear_time_seconds: number;
  truck_used: string;
  created_at?: string;
}

export interface SubmitLeaderboardInput {
  levelId: number;
  clearTimeSeconds: number;
  truckUsed: string;
  nickname: string;
}

export interface SubmitLeaderboardResult {
  submitted: boolean;
  isNewBest: boolean;
  userId?: string;
  error?: string;
}

export interface FetchLeaderboardResult {
  entries: LeaderboardEntry[];
  currentUserId: string | null;
  error?: string;
}

const LEADERBOARD_TABLE = 'leaderboards';
const MAX_CLEAR_TIME_SECONDS = 3600;
const MIN_CLEAR_TIME_SECONDS = 0.5;

/**
 * Formats a clear time in seconds strictly as `MM:SS.ms` (2-digit centiseconds).
 */
export function formatClearTime(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds >= 0 ? seconds : 0;
  const totalCentis = Math.round(safe * 100);
  const mins = Math.floor(totalCentis / 6000);
  const secs = Math.floor((totalCentis % 6000) / 100);
  const centis = totalCentis % 100;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(centis).padStart(2, '0')}`;
}

function sanitizeTruckLabel(value: string): string {
  const cleaned = String(value ?? '')
    .replace(/<[^>]*>/g, '')
    .replace(/[<>]/g, '')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40);
  return cleaned.length > 0 ? cleaned : 'Ridge Pickup 4×4';
}

function normalizeLevelId(levelId: number): number | null {
  if (!Number.isInteger(levelId) || levelId < 1 || levelId > MAX_GAME_LEVEL) {
    return null;
  }
  return levelId;
}

function normalizeClearTime(seconds: number): number | null {
  if (!Number.isFinite(seconds)) return null;
  const rounded = Math.round(seconds * 100) / 100;
  if (rounded < MIN_CLEAR_TIME_SECONDS || rounded > MAX_CLEAR_TIME_SECONDS) {
    return null;
  }
  return rounded;
}

async function getExistingSessionUserId(): Promise<string | null> {
  if (!supabase) return null;
  try {
    const { data } = await supabase.auth.getSession();
    return data.session?.user?.id ?? null;
  } catch {
    return null;
  }
}

async function ensureAuthUserId(): Promise<{ userId: string | null; error?: string }> {
  if (!supabase) return { userId: null, error: 'Leaderboard service is not configured.' };
  const existing = await getExistingSessionUserId();
  if (existing) return { userId: existing };
  try {
    const { data, error } = await supabase.auth.signInAnonymously();
    if (error || !data.user?.id) {
      return {
        userId: null,
        error: error?.message ?? 'Could not establish anonymous session.',
      };
    }
    return { userId: data.user.id };
  } catch (err) {
    return {
      userId: null,
      error: err instanceof Error ? err.message : 'Anonymous sign-in failed.',
    };
  }
}

/**
 * Inserts a new clear time into `leaderboards` only if the player is online and
 * beats their previously recorded personal best for that level (or has no row yet).
 */
export async function submitLeaderboardTime(
  input: SubmitLeaderboardInput
): Promise<SubmitLeaderboardResult> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { submitted: false, isNewBest: false, error: 'Offline mode.' };
  }
  if (!supabase) {
    return { submitted: false, isNewBest: false, error: 'Supabase client is unavailable.' };
  }

  const levelId = normalizeLevelId(input.levelId);
  const clearTimeSeconds = normalizeClearTime(input.clearTimeSeconds);
  if (levelId === null || clearTimeSeconds === null) {
    return { submitted: false, isNewBest: false, error: 'Invalid level or clear time.' };
  }

  const auth = await ensureAuthUserId();
  if (!auth.userId) {
    return { submitted: false, isNewBest: false, error: auth.error };
  }

  const nickname = sanitizeDriverName(input.nickname, DEFAULT_NICKNAME);
  const truckUsed = sanitizeTruckLabel(input.truckUsed);

  try {
    const { data: existingRows, error: fetchError } = await supabase
      .from(LEADERBOARD_TABLE)
      .select('clear_time_seconds')
      .eq('user_id', auth.userId)
      .eq('level_id', levelId)
      .order('clear_time_seconds', { ascending: true })
      .limit(1);

    if (fetchError) {
      return {
        submitted: false,
        isNewBest: false,
        userId: auth.userId,
        error: fetchError.message,
      };
    }

    const bestRow = Array.isArray(existingRows) ? existingRows[0] : null;
    const prevBest =
      bestRow && typeof bestRow.clear_time_seconds === 'number'
        ? bestRow.clear_time_seconds
        : null;

    if (prevBest !== null && clearTimeSeconds >= prevBest) {
      return { submitted: false, isNewBest: false, userId: auth.userId };
    }

    const { error: insertError } = await supabase.from(LEADERBOARD_TABLE).insert({
      user_id: auth.userId,
      nickname,
      level_id: levelId,
      clear_time_seconds: clearTimeSeconds,
      truck_used: truckUsed,
    });

    if (insertError) {
      return {
        submitted: false,
        isNewBest: false,
        userId: auth.userId,
        error: insertError.message,
      };
    }

    return { submitted: true, isNewBest: true, userId: auth.userId };
  } catch (err) {
    return {
      submitted: false,
      isNewBest: false,
      userId: auth.userId,
      error: err instanceof Error ? err.message : 'Leaderboard upload failed.',
    };
  }
}

/**
 * Fetches the Top 10 fastest clear times for the selected level from `leaderboards`.
 */
export async function fetchTopLeaderboardTimes(
  levelId: number
): Promise<FetchLeaderboardResult> {
  const safeLevelId = normalizeLevelId(levelId);
  if (safeLevelId === null) {
    return { entries: [], currentUserId: null, error: 'Invalid level selected.' };
  }
  if (!supabase) {
    return {
      entries: [],
      currentUserId: null,
      error: 'Leaderboard service is not configured.',
    };
  }

  const currentUserId = await getExistingSessionUserId();

  try {
    const { data, error } = await supabase
      .from(LEADERBOARD_TABLE)
      .select('user_id, nickname, level_id, clear_time_seconds, truck_used, created_at')
      .eq('level_id', safeLevelId)
      .order('clear_time_seconds', { ascending: true })
      .limit(10);

    if (error) {
      return { entries: [], currentUserId, error: error.message };
    }

    const entries: LeaderboardEntry[] = [];
    if (Array.isArray(data)) {
      for (const row of data) {
        const time = normalizeClearTime(Number(row.clear_time_seconds));
        if (time === null || typeof row.user_id !== 'string') continue;
        entries.push({
          user_id: row.user_id,
          nickname: sanitizeDriverName(String(row.nickname ?? ''), DEFAULT_NICKNAME),
          level_id: safeLevelId,
          clear_time_seconds: time,
          truck_used: sanitizeTruckLabel(String(row.truck_used ?? '')),
          created_at: typeof row.created_at === 'string' ? row.created_at : undefined,
        });
      }
    }

    return { entries, currentUserId };
  } catch (err) {
    return {
      entries: [],
      currentUserId,
      error: err instanceof Error ? err.message : 'Failed to load leaderboard.',
    };
  }
}

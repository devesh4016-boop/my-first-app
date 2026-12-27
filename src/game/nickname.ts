export const DEFAULT_NICKNAME = 'Rookie Plow';
export const MAX_NICKNAME_LENGTH = 16;

const PROFANITY_PATTERNS: readonly RegExp[] = [
  /\b(fuck\w*|shit\w*|bitch\w*|asshole\w*|bastard\w*|dick\w*|cock\w*|cunt\w*|pussy\w*|whore\w*|slut\w*|nigg\w*|fagg?\w*|retard\w*|damn\w*|crap\w*)\b/gi,
];

/**
 * Sanitizes a player-entered driver nickname:
 * - Removes HTML tags, angle brackets, and control characters
 * - Strips common profanity
 * - Collapses extra whitespace and caps length at 16 characters
 * - Falls back to "Rookie Plow" if empty
 */
export function sanitizeDriverName(
  value: unknown,
  fallback = DEFAULT_NICKNAME
): string {
  if (typeof value !== 'string') return fallback;
  let cleaned = value
    .replace(/<[^>]*>/g, '')
    .replace(/[\u0000-\u001f\u007f<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  for (const rx of PROFANITY_PATTERNS) {
    cleaned = cleaned.replace(rx, '');
  }

  cleaned = cleaned.replace(/\s+/g, ' ').trim().slice(0, MAX_NICKNAME_LENGTH).trim();
  return cleaned.length > 0 ? cleaned : fallback;
}

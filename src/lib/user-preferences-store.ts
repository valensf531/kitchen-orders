import { getSql } from '@/lib/db';
import {
  DEFAULT_USER_PREFERENCES,
  normalizeUserPreferences,
  type UserPreferences,
} from '@/lib/user-preferences';

type PreferencesRow = {
  sound_enabled: boolean;
  sound_tone: string | null;
  theme: string | null;
  language: string | null;
};

class UserPreferencesStore {
  async get(userId: string): Promise<UserPreferences> {
    const sql = getSql();
    const rows = await sql<PreferencesRow>`
      SELECT sound_enabled, sound_tone, theme, language
      FROM user_preferences
      WHERE user_id = ${userId}
      LIMIT 1
    `;
    if (rows.length === 0) return DEFAULT_USER_PREFERENCES;
    return normalizeUserPreferences(rows[0]);
  }

  async upsert(userId: string, preferences: UserPreferences): Promise<UserPreferences> {
    const sql = getSql();
    const rows = await sql<PreferencesRow>`
      INSERT INTO user_preferences (user_id, sound_enabled, sound_tone, theme, language, updated_at)
      VALUES (${userId}, ${preferences.soundEnabled}, ${preferences.soundTone}, ${preferences.theme}, ${preferences.language}, NOW())
      ON CONFLICT (user_id) DO UPDATE SET
        sound_enabled = EXCLUDED.sound_enabled,
        sound_tone = EXCLUDED.sound_tone,
        theme = EXCLUDED.theme,
        language = EXCLUDED.language,
        updated_at = NOW()
      RETURNING sound_enabled, sound_tone, theme, language
    `;
    return normalizeUserPreferences(rows[0]);
  }
}

export const userPreferencesStore = new UserPreferencesStore();

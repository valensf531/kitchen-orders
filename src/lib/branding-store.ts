import { getSql } from '@/lib/db';
import {
  normalizeMenuTheme,
  type CustomMenuTheme,
  type MenuTheme,
} from '@/lib/menu-theme';
import { normalizeMenuStyle, type MenuStyle } from '@/lib/menu-style';

export interface Branding {
  userId: string;
  name: string;
  logoUrl: string | null;
  menuStyle: MenuStyle;
  theme: MenuTheme;
  customTheme: CustomMenuTheme | null;
  timezone: string;
  currencyCode: string;
  currencySymbol: string;
  /* Módulo de reservas activo para este restaurante. */
  reservationsEnabled: boolean;
  updatedAt: string;
}

export const MAX_BRANDING_NAME = 80;
/* Tope del logo como data-URL (~500KB de imagen) para no inflar la base. */
export const MAX_LOGO_CHARS = 700_000;

type BrandingRow = {
  user_id: string;
  name: string;
  logo_url: string | null;
  menu_style: string | null;
  theme_primary: string | null;
  theme_accent: string | null;
  theme_background: string | null;
  theme_surface: string | null;
  theme_text: string | null;
  custom_theme_name: string | null;
  custom_theme_primary: string | null;
  custom_theme_accent: string | null;
  custom_theme_background: string | null;
  custom_theme_surface: string | null;
  custom_theme_text: string | null;
  timezone: string | null;
  currency_code: string | null;
  currency_symbol: string | null;
  reservations_enabled: boolean | null;
  updated_at: string;
};

/* Valida nombre y logo. Devuelve mensaje de error o null si está ok. */
export function validateBranding(input: { name?: unknown; logoUrl?: unknown }): string | null {
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (name.length > MAX_BRANDING_NAME) {
    return `El nombre no puede superar ${MAX_BRANDING_NAME} caracteres`;
  }
  const logoUrl = input.logoUrl;
  if (logoUrl !== undefined && logoUrl !== null && logoUrl !== '') {
    if (
      typeof logoUrl !== 'string' ||
      !(
        logoUrl.startsWith('data:image/') ||
        /^https?:\/\//i.test(logoUrl)
      )
    ) {
      return 'El logo debe ser una imagen';
    }
    /* Un SVG puede ejecutar scripts si se abre directamente: solo se
       aceptan imágenes raster (PNG/JPEG/WebP/GIF) como data URL. */
    if (logoUrl.startsWith('data:image/svg')) {
      return 'El logo debe ser PNG, JPG, WebP o GIF (no SVG)';
    }
    if (logoUrl.startsWith('data:image/') && logoUrl.length > MAX_LOGO_CHARS) {
      return 'El logo es demasiado grande (máx. ~500KB)';
    }
  }
  return null;
}

function mapRow(row: BrandingRow): Branding {
  const customThemeName = row.custom_theme_name?.trim() ?? '';

  return {
    userId: row.user_id,
    name: row.name ?? '',
    logoUrl: row.logo_url ?? null,
    menuStyle: normalizeMenuStyle(row.menu_style),
    theme: normalizeMenuTheme({
      primary: row.theme_primary,
      accent: row.theme_accent,
      background: row.theme_background,
      surface: row.theme_surface,
      text: row.theme_text,
    }),
    customTheme: customThemeName
      ? {
          name: customThemeName,
          theme: normalizeMenuTheme({
            primary: row.custom_theme_primary,
            accent: row.custom_theme_accent,
            background: row.custom_theme_background,
            surface: row.custom_theme_surface,
            text: row.custom_theme_text,
          }),
        }
      : null,
    timezone: row.timezone || 'America/Argentina/Buenos_Aires',
    currencyCode: row.currency_code || 'ARS',
    currencySymbol: row.currency_symbol || '$',
    reservationsEnabled: row.reservations_enabled !== false,
    updatedAt: row.updated_at,
  };
}

class BrandingStore {
  async getByUserId(userId: string): Promise<Branding | null> {
    const sql = getSql();
    const rows = await sql`
      SELECT user_id, name, logo_url, menu_style,
             theme_primary, theme_accent, theme_background, theme_surface, theme_text,
             custom_theme_name, custom_theme_primary, custom_theme_accent,
             custom_theme_background, custom_theme_surface, custom_theme_text,
             timezone, currency_code, currency_symbol, reservations_enabled,
             updated_at
      FROM restaurant_settings WHERE user_id = ${userId} LIMIT 1
    `;
    if (rows.length === 0) return null;
    return mapRow(rows[0] as BrandingRow);
  }

  /* ¿El restaurante tiene el módulo de reservas activo? Sin configuración
     guardada se asume activo (default del producto). */
  async isReservationsEnabled(userId: string): Promise<boolean> {
    const branding = await this.getByUserId(userId);
    return branding ? branding.reservationsEnabled : true;
  }

  /* En este modelo hay una instancia por restaurante: la primera fila de
     configuración es la marca del local. */
  async upsert(
    userId: string,
    input: {
      name: string;
      logoUrl: string | null;
      menuStyle: MenuStyle;
      theme: MenuTheme;
      customTheme: CustomMenuTheme | null;
      timezone: string;
      currencyCode: string;
      currencySymbol: string;
      reservationsEnabled: boolean;
    },
  ): Promise<Branding> {
    const sql = getSql();
    const now = new Date().toISOString();
    const customTheme = input.customTheme?.theme;
    await sql`
      INSERT INTO restaurant_settings (
        user_id, name, logo_url, menu_style,
        theme_primary, theme_accent, theme_background, theme_surface, theme_text,
        custom_theme_name, custom_theme_primary, custom_theme_accent,
        custom_theme_background, custom_theme_surface, custom_theme_text,
        timezone, currency_code, currency_symbol, reservations_enabled,
        created_at, updated_at
      )
      VALUES (
        ${userId}, ${input.name}, ${input.logoUrl}, ${input.menuStyle},
        ${input.theme.primary}, ${input.theme.accent}, ${input.theme.background},
        ${input.theme.surface}, ${input.theme.text},
        ${input.customTheme?.name ?? ''},
        ${customTheme?.primary ?? input.theme.primary},
        ${customTheme?.accent ?? input.theme.accent},
        ${customTheme?.background ?? input.theme.background},
        ${customTheme?.surface ?? input.theme.surface},
        ${customTheme?.text ?? input.theme.text},
        ${input.timezone}, ${input.currencyCode}, ${input.currencySymbol},
        ${input.reservationsEnabled},
        ${now}, ${now}
      )
      ON CONFLICT (user_id)
      DO UPDATE SET
        name = EXCLUDED.name,
        logo_url = EXCLUDED.logo_url,
        menu_style = EXCLUDED.menu_style,
        theme_primary = EXCLUDED.theme_primary,
        theme_accent = EXCLUDED.theme_accent,
        theme_background = EXCLUDED.theme_background,
        theme_surface = EXCLUDED.theme_surface,
        theme_text = EXCLUDED.theme_text,
        custom_theme_name = EXCLUDED.custom_theme_name,
        custom_theme_primary = EXCLUDED.custom_theme_primary,
        custom_theme_accent = EXCLUDED.custom_theme_accent,
        custom_theme_background = EXCLUDED.custom_theme_background,
        custom_theme_surface = EXCLUDED.custom_theme_surface,
        custom_theme_text = EXCLUDED.custom_theme_text,
        timezone = EXCLUDED.timezone,
        currency_code = EXCLUDED.currency_code,
        currency_symbol = EXCLUDED.currency_symbol,
        reservations_enabled = EXCLUDED.reservations_enabled,
        updated_at = EXCLUDED.updated_at
    `;
    return {
      userId,
      name: input.name,
      logoUrl: input.logoUrl,
      menuStyle: input.menuStyle,
      theme: input.theme,
      customTheme: input.customTheme,
      timezone: input.timezone,
      currencyCode: input.currencyCode,
      currencySymbol: input.currencySymbol,
      reservationsEnabled: input.reservationsEnabled,
      updatedAt: now,
    };
  }
}

export const brandingStore = new BrandingStore();

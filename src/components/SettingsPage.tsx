'use client';

import { useState, useEffect } from 'react';
import QRCode from 'qrcode';
import { Settings, MapPin, Plus, Edit3, Trash2, X, Loader2, Check, DollarSign, Sparkles, Star, ImagePlus, ImageIcon, Users, KeyRound, QrCode, UtensilsCrossed, Tags, Printer, Download, Dices, Copy, Eye, EyeOff, AlertCircle, ChevronUp, ChevronDown, Palette, ExternalLink, Store, SlidersHorizontal, CalendarClock, CalendarDays, Search, RefreshCw, Link2 } from 'lucide-react';
import { Zone } from '@/types/table';
import { normalizeMenuStyle, type MenuStyle } from '@/lib/menu-style';
import {
  DEFAULT_CURRENCY_CODE,
  DEFAULT_CURRENCY_SYMBOL,
  DEFAULT_TIMEZONE,
} from '@/lib/locale';
import {
  DEFAULT_MENU_THEME,
  MAX_CUSTOM_THEME_NAME,
  MENU_THEME_PRESETS,
  THEME_KEYS,
  contrastRatio,
  isHexColor,
  normalizeMenuTheme,
  sameMenuTheme,
  themeStyle,
  type CustomMenuTheme,
  type MenuTheme,
} from '@/lib/menu-theme';
import { TableCardPreview } from './TableCardPreview';
import { ConfirmDialog } from './ConfirmDialog';
import { Dialog } from './Dialog';
import { PreferencesPanel } from './PreferencesPanel';
import { updateInstanceBranding } from '@/hooks/use-instance-branding';
import { updateReservationsEnabled } from '@/hooks/use-reservations-enabled';
import {
  validateOptionGroups,
  type MenuOptionGroup,
} from '@/lib/menu-options';
import {
  scheduleLabel,
  type MenuSchedule,
} from '@/lib/menu-schedule';
import {
  buildTableMenuUrl,
  buildTableCardPNG,
  downloadDataUrl,
  openPrintWindow,
  tableCardsPrintSheetHtml,
  type TableCardData,
} from '@/lib/table-card';
import {
  PREDEFINED_TAGS,
  TAG_TONES,
  TAG_TONE_BADGE_CLASSES,
  TAG_TONE_SOLID_CLASSES,
  resolveTagMeta,
  type CustomTag,
  type TagMeta,
} from '@/lib/menu-tags';

interface MenuCategory {
  id: string;
  name: string;
  order: number;
  kind: 'food' | 'drink';
}

interface MenuItem {
  id: string;
  name: string;
  price: number;
  categoryId: string;
  available: boolean;
  imageUrl?: string;
  description?: string;
  ingredients?: string;
  tags: string[];
  featured: boolean;
  optionGroups?: MenuOptionGroup[];
  stock?: number | null;
  schedule?: MenuSchedule | null;
}

export type ConfigTab =
  | 'brand'
  | 'zones'
  | 'menu'
  | 'appearance'
  | 'tags'
  | 'qrs'
  | 'reservations'
  | 'staff'
  | 'account'
  | 'preferences';

interface ConfigTabDef {
  id: ConfigTab;
  label: string;
  icon: typeof MapPin;
  hint: string;
}

interface SettingsTable {
  id: string;
  number: number;
  zone: string;
  publicToken?: string;
}

/* Agrupación del menú de Configuración: restaurante, operación y cuenta.
   Las opciones nuevas (Marca, Mi cuenta) dejan de estar mezcladas con QRs. */
const CONFIG_GROUPS: { label: string; tabs: ConfigTabDef[] }[] = [
  {
    label: 'Restaurante',
    tabs: [
      { id: 'brand', label: 'Marca', icon: Store, hint: 'Nombre, logo, moneda y zona horaria.' },
      { id: 'zones', label: 'Local', icon: MapPin, hint: 'Zonas del salón y sus mesas.' },
      { id: 'menu', label: 'Menú', icon: UtensilsCrossed, hint: 'Categorías y productos de la carta.' },
      { id: 'appearance', label: 'Apariencia', icon: Palette, hint: 'Estilo y colores del menú y la carta.' },
      { id: 'tags', label: 'Etiquetas', icon: Tags, hint: 'Sellos para destacar productos.' },
    ],
  },
  {
    label: 'Operación',
    tabs: [
      { id: 'qrs', label: 'QRs', icon: QrCode, hint: 'Carta pública y QR de cada mesa.' },
      { id: 'reservations', label: 'Reservas', icon: CalendarDays, hint: 'Activá o desactivá el módulo de reservas.' },
      { id: 'staff', label: 'Personal', icon: Users, hint: 'Vendedores y cocineros.' },
    ],
  },
  {
    label: 'Cuenta',
    tabs: [
      { id: 'preferences', label: 'Preferencias', icon: SlidersHorizontal, hint: 'Sonido, tema e idioma de tu cuenta.' },
      { id: 'account', label: 'Mi cuenta', icon: KeyRound, hint: 'Tu contraseña y seguridad.' },
    ],
  },
];

const CONFIG_TABS = CONFIG_GROUPS.flatMap((group) => group.tabs);

const THEME_COLOR_FIELDS: { key: keyof MenuTheme; label: string }[] = [
  { key: 'primary', label: 'Principal' },
  { key: 'accent', label: 'Acento' },
  { key: 'background', label: 'Fondo' },
  { key: 'surface', label: 'Superficie' },
  { key: 'text', label: 'Texto' },
];

const SCHEDULE_DAYS = [
  { value: 1, label: 'Lun' },
  { value: 2, label: 'Mar' },
  { value: 3, label: 'Mié' },
  { value: 4, label: 'Jue' },
  { value: 5, label: 'Vie' },
  { value: 6, label: 'Sáb' },
  { value: 0, label: 'Dom' },
];

function makeOptionId(prefix: string): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function readCustomTheme(value: unknown): CustomMenuTheme | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as { name?: unknown; theme?: unknown };
  const name = typeof record.name === 'string' ? record.name.trim() : '';
  if (!name) return null;
  return { name, theme: normalizeMenuTheme(record.theme) };
}

function SectionHeader({ title, hint, action }: { title: string; hint: string; action?: React.ReactNode }) {
  return (
    <div className="p-4 border-b border-line-soft flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 className="font-semibold text-ink">{title}</h2>
        <p className="text-xs text-ink-muted mt-0.5">{hint}</p>
      </div>
      {action}
    </div>
  );
}

/* Búsqueda tolerante a tildes: "cafe" encuentra "Café". */
function normalizeSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('es');
}

/* Color del tema con selector nativo y hex editable. */
function ThemeColorField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const [draft, setDraft] = useState(value);

  useEffect(() => {
    setDraft(value);
  }, [value]);

  const commit = () => {
    const next = draft.trim();
    if (!isHexColor(next)) {
      setDraft(value);
      return;
    }
    const normalized = next.toLowerCase();
    setDraft(normalized);
    if (normalized !== value) onChange(normalized);
  };

  return (
    <div className="block">
      <span className="mb-1 block text-xs font-semibold text-ink-soft">{label}</span>
      <div className="flex items-center gap-2 rounded-lg border border-line bg-surface px-2 py-1.5 focus-within:border-teal-400">
        <input
          type="color"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          aria-label={`Elegir color ${label}`}
          className="h-7 w-8 cursor-pointer rounded border-0 bg-transparent p-0"
        />
        <input
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              commit();
            }
          }}
          aria-label={`Código hex ${label}`}
          maxLength={7}
          spellCheck={false}
          className="w-20 bg-transparent font-mono text-[11px] uppercase text-ink-muted outline-none"
        />
      </div>
    </div>
  );
}

interface StaffMember {
  id: string;
  name: string;
  email: string;
  role: 'staff' | 'kitchen';
  createdAt: string;
}

type SettingsConfirm =
  | { kind: 'remove-staff'; id: string; name: string }
  | { kind: 'reset-password'; member: StaffMember }
  | { kind: 'delete-zone'; id: string; name: string; tableCount: number }
  | { kind: 'delete-category'; id: string; name: string }
  | { kind: 'delete-tag'; id: string; label: string }
  | { kind: 'no-categories' };

function TagBadge({ meta }: { meta: TagMeta }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${TAG_TONE_BADGE_CLASSES[meta.tone]}`}>
      <span aria-hidden="true">{meta.icon}</span>
      {meta.label}
    </span>
  );
}

/* Lee un archivo de imagen, lo reescala a máx. 1024px y lo devuelve como JPEG
   en data URL, para guardarlo directo en la base (sin storage externo). */
function compressImageToDataUrl(file: File, maxSize = 1024, quality = 0.82): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new window.Image();
      img.onload = () => {
        const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('canvas'));
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = () => reject(new Error('image'));
      img.src = String(reader.result);
    };
    reader.onerror = () => reject(new Error('reader'));
    reader.readAsDataURL(file);
  });
}

export function SettingsPage({
  initialTab = 'brand',
}: {
  initialTab?: ConfigTab;
} = {}) {
  const [activeTab, setActiveTab] = useState<ConfigTab>(initialTab);
  const [zones, setZones] = useState<Zone[]>([]);
  const [categories, setCategories] = useState<MenuCategory[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [customTags, setCustomTags] = useState<CustomTag[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingZones, setLoadingZones] = useState(true);
  const [zonesLoadError, setZonesLoadError] = useState('');
  const [menuLoadError, setMenuLoadError] = useState('');
  const [submittingZone, setSubmittingZone] = useState(false);
  const [submittingCategory, setSubmittingCategory] = useState(false);
  const [submittingItem, setSubmittingItem] = useState(false);
  const [submittingTag, setSubmittingTag] = useState(false);
  const [zoneError, setZoneError] = useState('');
  const [categoryError, setCategoryError] = useState('');
  const [itemError, setItemError] = useState('');
  /* Aviso visible para acciones fuera de modales (borrados, toggle). */
  const [actionNotice, setActionNotice] = useState('');
  const [editingZone, setEditingZone] = useState<Zone | null>(null);
  const [editingCategory, setEditingCategory] = useState<MenuCategory | null>(null);
  const [editingItem, setEditingItem] = useState<MenuItem | null>(null);
  const [editingTag, setEditingTag] = useState<CustomTag | null>(null);
  const [seeding, setSeeding] = useState(false);
  const [seedError, setSeedError] = useState('');
  const [showZoneModal, setShowZoneModal] = useState(false);
  const [showCategoryModal, setShowCategoryModal] = useState(false);
  const [showItemModal, setShowItemModal] = useState(false);
  const [showTagModal, setShowTagModal] = useState(false);
  const [deletingItem, setDeletingItem] = useState<MenuItem | null>(null);
  const [deletingItemBusy, setDeletingItemBusy] = useState(false);
  const [deleteItemError, setDeleteItemError] = useState('');
  const [reorderingCategories, setReorderingCategories] = useState(false);
  const [confirmAction, setConfirmAction] = useState<SettingsConfirm | null>(null);

  /* Acceso efectivo (restaurante + rol) y personal vinculado. */
  const [restaurantId, setRestaurantId] = useState('');
  const [isAdmin, setIsAdmin] = useState(false);
  const [accessLoaded, setAccessLoaded] = useState(false);
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [loadingStaff, setLoadingStaff] = useState(false);
  const [newStaffName, setNewStaffName] = useState('');
  const [newStaffEmail, setNewStaffEmail] = useState('');
  const [newStaffPassword, setNewStaffPassword] = useState('');
  const [showStaffPassword, setShowStaffPassword] = useState(false);
  const [copiedStaffPassword, setCopiedStaffPassword] = useState(false);
  const [newStaffKind, setNewStaffKind] = useState<'staff' | 'kitchen'>('staff');
  const [submittingStaff, setSubmittingStaff] = useState(false);
  const [staffError, setStaffError] = useState('');
  const [staffNotice, setStaffNotice] = useState('');
  /* Clave generada al resetear: se muestra en un modal grande para que el
     admin no tenga que buscarla entre los avisos del formulario. */
  const [revealedStaffPassword, setRevealedStaffPassword] = useState<{
    name: string;
    email: string;
    password: string;
  } | null>(null);
  const [copiedRevealedPassword, setCopiedRevealedPassword] = useState(false);

  /* Marca del restaurante (nombre + logo para tarjetas y menú público). */
  const [brandingName, setBrandingName] = useState('');
  const [brandingLogo, setBrandingLogo] = useState<string | null>(null);
  const [timezone, setTimezone] = useState(DEFAULT_TIMEZONE);
  const [currencyCode, setCurrencyCode] = useState(DEFAULT_CURRENCY_CODE);
  const [currencySymbol, setCurrencySymbol] = useState(DEFAULT_CURRENCY_SYMBOL);
  const [publicBaseUrl, setPublicBaseUrl] = useState('');
  const publicOrigin: string =
    publicBaseUrl ||
    process.env.NEXT_PUBLIC_BASE_URL ||
    (typeof window !== 'undefined' ? window.location.origin : '');
  const [brandingLoaded, setBrandingLoaded] = useState(false);
  const [savingBranding, setSavingBranding] = useState(false);
  const [brandingError, setBrandingError] = useState('');
  const [brandingNotice, setBrandingNotice] = useState('');
  const [logoError, setLogoError] = useState('');
  /* Interruptor del módulo de reservas (por restaurante). */
  const [reservationsEnabled, setReservationsEnabled] = useState(true);
  const [savingReservationsEnabled, setSavingReservationsEnabled] = useState(false);
  const [reservationsEnabledError, setReservationsEnabledError] = useState('');
  const [reservationsEnabledNotice, setReservationsEnabledNotice] = useState('');
  const [menuStyle, setMenuStyle] = useState<MenuStyle>('photos');
  const [savingMenuStyle, setSavingMenuStyle] = useState(false);
  const [menuStyleError, setMenuStyleError] = useState('');
  const [menuStyleNotice, setMenuStyleNotice] = useState('');
  const [menuTheme, setMenuTheme] = useState<MenuTheme>(DEFAULT_MENU_THEME);
  const [customTheme, setCustomTheme] = useState<CustomMenuTheme | null>(null);
  const [customThemeName, setCustomThemeName] = useState('');
  const [customThemeDraft, setCustomThemeDraft] = useState<MenuTheme>(DEFAULT_MENU_THEME);
  const [customThemeEditorOpen, setCustomThemeEditorOpen] = useState(false);
  const [savingMenuTheme, setSavingMenuTheme] = useState(false);
  const [menuThemeError, setMenuThemeError] = useState('');
  const [menuThemeNotice, setMenuThemeNotice] = useState('');

  /* Mesas y QR de la pestaña QRs. */
  const [tables, setTables] = useState<SettingsTable[]>([]);
  const [loadingTables, setLoadingTables] = useState(false);
  const [generatingCard, setGeneratingCard] = useState(false);
  const [tableQrs, setTableQrs] = useState<Record<string, string>>({});
  const [tableQrsLoading, setTableQrsLoading] = useState(false);
  const [tableQrsError, setTableQrsError] = useState('');
  const [tableQrsRefresh, setTableQrsRefresh] = useState(0);
  const [shareQr, setShareQr] = useState('');
  const [shareQrLoading, setShareQrLoading] = useState(false);
  const [qrPreviewTableId, setQrPreviewTableId] = useState<string | null>(null);
  const [qrSearch, setQrSearch] = useState('');
  const [qrZoneFilter, setQrZoneFilter] = useState('');
  const [copiedQrKey, setCopiedQrKey] = useState<string | null>(null);

  const fetchBranding = async () => {
    try {
      const res = await fetch('/api/settings');
      if (!res.ok) return;
      const data = await res.json();
      if (typeof data.publicBaseUrl === 'string' && data.publicBaseUrl.trim()) {
        setPublicBaseUrl(data.publicBaseUrl.trim().replace(/\/+$/, ''));
      }
      setBrandingName(data.branding?.name ?? '');
      setBrandingLogo(data.branding?.logoUrl ?? null);
      setTimezone(data.branding?.timezone ?? DEFAULT_TIMEZONE);
      setCurrencyCode(data.branding?.currencyCode ?? DEFAULT_CURRENCY_CODE);
      setCurrencySymbol(data.branding?.currencySymbol ?? DEFAULT_CURRENCY_SYMBOL);
      setMenuStyle(normalizeMenuStyle(data.branding?.menuStyle));
      setMenuTheme(normalizeMenuTheme(data.branding?.theme));
      const savedCustom = readCustomTheme(data.branding?.customTheme);
      setCustomTheme(savedCustom);
      setCustomThemeName(savedCustom?.name ?? '');
      setCustomThemeDraft(savedCustom?.theme ?? normalizeMenuTheme(data.branding?.theme));
      if (typeof data.reservationsEnabled === 'boolean') {
        setReservationsEnabled(data.reservationsEnabled);
      } else if (typeof data.branding?.reservationsEnabled === 'boolean') {
        setReservationsEnabled(data.branding.reservationsEnabled);
      }
    } catch {
      /* Sin marca: se usa el fallback. */
    } finally {
      setBrandingLoaded(true);
    }
  };

  const fetchTables = async () => {
    setLoadingTables(true);
    try {
      const res = await fetch('/api/tables');
      if (!res.ok) return;
      const data = await res.json();
      setTables(data.tables ?? []);
    } catch {
      /* Sin mesas: se muestra vacío. */
    } finally {
      setLoadingTables(false);
    }
  };

  const handleLogoChange = async (file: File | undefined) => {
    setLogoError('');
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setLogoError('El archivo seleccionado no es una imagen');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setLogoError('La imagen es demasiado grande (máx. 10 MB)');
      return;
    }
    try {
      const dataUrl = await compressImageToDataUrl(file, 512, 0.85);
      setBrandingLogo(dataUrl);
    } catch {
      setLogoError('No se pudo procesar el logo. Probá con otra imagen.');
    }
  };

  const handleSaveBranding = async () => {
    setBrandingError('');
    setBrandingNotice('');
    setSavingBranding(true);
    try {
      const res = await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: brandingName,
          logoUrl: brandingLogo,
          timezone,
          currencyCode,
          currencySymbol,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setBrandingError(data?.error ?? 'No se pudo guardar la marca');
        return;
      }
      setBrandingName(data.branding?.name ?? '');
      setBrandingLogo(data.branding?.logoUrl ?? null);
      setTimezone(data.branding?.timezone ?? DEFAULT_TIMEZONE);
      setCurrencyCode(data.branding?.currencyCode ?? DEFAULT_CURRENCY_CODE);
      setCurrencySymbol(data.branding?.currencySymbol ?? DEFAULT_CURRENCY_SYMBOL);
      setMenuStyle(normalizeMenuStyle(data.branding?.menuStyle));
      setMenuTheme(normalizeMenuTheme(data.branding?.theme));
      const savedCustom = readCustomTheme(data.branding?.customTheme);
      setCustomTheme(savedCustom);
      setCustomThemeName(savedCustom?.name ?? '');
      setCustomThemeDraft(savedCustom?.theme ?? normalizeMenuTheme(data.branding?.theme));
      if (typeof data.branding?.reservationsEnabled === 'boolean') {
        setReservationsEnabled(data.branding.reservationsEnabled);
      }
      updateInstanceBranding({
        name: data.branding?.name ?? '',
        logoUrl: data.branding?.logoUrl ?? null,
        themePrimary: normalizeMenuTheme(data.branding?.theme).primary,
      });
      setBrandingNotice('Marca y configuración regional guardadas.');
    } catch {
      setBrandingError('Error de red. Intentá de nuevo.');
    } finally {
      setSavingBranding(false);
    }
  };

  const handleToggleReservations = async (next: boolean) => {
    if (savingReservationsEnabled) return;
    const previous = reservationsEnabled;
    setReservationsEnabled(next);
    setSavingReservationsEnabled(true);
    setReservationsEnabledError('');
    setReservationsEnabledNotice('');
    try {
      const res = await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reservationsEnabled: next }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setReservationsEnabled(previous);
        setReservationsEnabledError(
          data?.error ?? 'No se pudo guardar el estado del módulo.',
        );
        return;
      }
      const saved =
        typeof data?.branding?.reservationsEnabled === 'boolean'
          ? data.branding.reservationsEnabled
          : next;
      setReservationsEnabled(saved);
      updateReservationsEnabled(saved);
      setReservationsEnabledNotice(
        saved
          ? 'Módulo de reservas activado. Ya aparece en el menú del personal.'
          : 'Módulo de reservas desactivado. La sección se oculta para todo el personal.',
      );
    } catch {
      setReservationsEnabled(previous);
      setReservationsEnabledError('Error de red. Revisá tu conexión e intentá de nuevo.');
    } finally {
      setSavingReservationsEnabled(false);
    }
  };

  const handleMenuStyleChange = async (style: MenuStyle) => {
    if (savingMenuStyle || style === menuStyle) return;
    const previous = menuStyle;
    setMenuStyle(style);
    setSavingMenuStyle(true);
    setMenuStyleError('');
    setMenuStyleNotice('');
    try {
      const res = await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ menuStyle: style }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setMenuStyle(previous);
        setMenuStyleError(data?.error ?? 'No se pudo guardar el estilo del menú.');
        return;
      }
      setMenuStyle(normalizeMenuStyle(data?.branding?.menuStyle));
      setMenuTheme(normalizeMenuTheme(data?.branding?.theme));
      setMenuStyleNotice('Estilo guardado. Ya se aplica en el menú de pedidos y en la carta pública.');
    } catch {
      setMenuStyle(previous);
      setMenuStyleError('Error de red. Revisá tu conexión e intentá de nuevo.');
    } finally {
      setSavingMenuStyle(false);
    }
  };

  const updateThemeColor = (key: keyof MenuTheme, value: string) => {
    setCustomThemeDraft((current) => ({ ...current, [key]: value }));
    setMenuThemeError('');
    setMenuThemeNotice('');
  };

  const openCustomThemeEditor = () => {
    if (customTheme) {
      setCustomThemeName(customTheme.name);
      setCustomThemeDraft({ ...customTheme.theme });
    } else {
      setCustomThemeName('');
      setCustomThemeDraft({ ...menuTheme });
    }
    setMenuThemeError('');
    setMenuThemeNotice('');
    setCustomThemeEditorOpen(true);
  };

  const closeCustomThemeEditor = () => {
    setCustomThemeEditorOpen(false);
    setMenuThemeError('');
  };

  const handleApplyTheme = async (theme: MenuTheme) => {
    if (savingMenuTheme) return;
    const previous = menuTheme;
    setMenuTheme({ ...theme });
    setCustomThemeEditorOpen(false);
    setSavingMenuTheme(true);
    setMenuThemeError('');
    setMenuThemeNotice('');
    try {
      const res = await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ theme }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setMenuTheme(previous);
        setMenuThemeError(data?.error ?? 'No se pudo aplicar el tema.');
        return;
      }
      setMenuTheme(normalizeMenuTheme(data?.branding?.theme));
      setCustomTheme(readCustomTheme(data?.branding?.customTheme));
      updateInstanceBranding({
        name: brandingName,
        logoUrl: brandingLogo,
        themePrimary: normalizeMenuTheme(data?.branding?.theme).primary,
      });
      setMenuThemeNotice('Tema aplicado al menú de pedidos y a la carta pública.');
    } catch {
      setMenuTheme(previous);
      setMenuThemeError('Error de red. Revisá tu conexión e intentá de nuevo.');
    } finally {
      setSavingMenuTheme(false);
    }
  };

  const handleSaveCustomTheme = async () => {
    const name = customThemeName.trim();
    if (!name) {
      setMenuThemeError('Poné un nombre para tu tema personalizado.');
      return;
    }
    if (savingMenuTheme) return;
    const theme = { ...customThemeDraft };
    setSavingMenuTheme(true);
    setMenuThemeError('');
    setMenuThemeNotice('');
    try {
      const res = await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          theme,
          customTheme: { name, theme },
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setMenuThemeError(data?.error ?? 'No se pudo guardar el tema personalizado.');
        return;
      }
      setMenuTheme(normalizeMenuTheme(data?.branding?.theme));
      const savedCustom = readCustomTheme(data?.branding?.customTheme);
      setCustomTheme(savedCustom);
      setCustomThemeName(savedCustom?.name ?? name);
      setCustomThemeDraft(savedCustom?.theme ?? theme);
      updateInstanceBranding({
        name: brandingName,
        logoUrl: brandingLogo,
        themePrimary: normalizeMenuTheme(data?.branding?.theme).primary,
      });
      setCustomThemeEditorOpen(false);
      setMenuThemeNotice(`Tema "${savedCustom?.name ?? name}" guardado y aplicado en el menú y la carta.`);
    } catch {
      setMenuThemeError('Error de red. Revisá tu conexión e intentá de nuevo.');
    } finally {
      setSavingMenuTheme(false);
    }
  };

  const activeThemePreset = MENU_THEME_PRESETS.find((preset) =>
    sameMenuTheme(menuTheme, preset.theme),
  )?.id;
  const customThemeActive = customTheme ? sameMenuTheme(menuTheme, customTheme.theme) : false;
  const themeContrastLow =
    contrastRatio(menuTheme.text, menuTheme.background) < 4.5 ||
    contrastRatio(menuTheme.text, menuTheme.surface) < 4.5 ||
    contrastRatio(menuTheme.primary, menuTheme.surface) < 3;
  const draftContrastLow =
    contrastRatio(customThemeDraft.text, customThemeDraft.background) < 4.5 ||
    contrastRatio(customThemeDraft.text, customThemeDraft.surface) < 4.5 ||
    contrastRatio(customThemeDraft.primary, customThemeDraft.surface) < 3;

  const fetchStaff = async () => {
    setLoadingStaff(true);
    setStaffError('');
    try {
      const res = await fetch('/api/users');
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setStaffError(data?.error ?? 'No se pudo cargar el personal. Recargá la página.');
        return;
      }
      const data = await res.json();
      setStaff(data.staff ?? []);
    } catch {
      setStaffError('Error de red al cargar el personal. Recargá la página.');
    } finally {
      setLoadingStaff(false);
    }
  };

  useEffect(() => {
    let active = true;
    fetch('/api/access')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return;
        setRestaurantId(data.restaurantId ?? '');
        setIsAdmin(Boolean(data.isAdmin));
        if (data.isAdmin) void fetchStaff();
      })
      .catch(() => {})
      .finally(() => {
        if (active) setAccessLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);

  /* Contraseña aleatoria segura (12 caracteres sin ambiguos) para
     cuentas nuevas: el admin la comparte con el empleado. */
  const generateStaffPassword = () => {
    const alphabet = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
    const bytes = new Uint32Array(12);
    window.crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
  };

  const handleGenerateStaffPassword = () => {
    setNewStaffPassword(generateStaffPassword());
    setShowStaffPassword(true);
    setCopiedStaffPassword(false);
  };

  const handleCopyStaffPassword = async () => {
    if (!newStaffPassword) return;
    try {
      await navigator.clipboard.writeText(newStaffPassword);
      setCopiedStaffPassword(true);
      setTimeout(() => setCopiedStaffPassword(false), 2000);
    } catch {
      /* Portapapeles no disponible: la contraseña queda visible arriba. */
    }
  };

  const handleCreateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setStaffError('');
    setStaffNotice('');
    setSubmittingStaff(true);
    try {
      const res = await fetch('/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newStaffName,
          email: newStaffEmail,
          password: newStaffPassword || undefined,
          kind: newStaffKind,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setStaffError(data.error ?? 'No se pudo agregar');
        return;
      }
      setNewStaffName('');
      setNewStaffEmail('');
      setNewStaffPassword('');
      setShowStaffPassword(false);
      setCopiedStaffPassword(false);
      const kindLabel = newStaffKind === 'kitchen' ? 'cocinero' : 'vendedor';
      setStaffNotice(data.linked ? `Cuenta vinculada como ${kindLabel}.` : `Cuenta de ${kindLabel} creada.`);
      await fetchStaff();
    } catch {
      setStaffError('Error de red. Intentá de nuevo.');
    } finally {
      setSubmittingStaff(false);
    }
  };

  /* Cambio de contraseña propio (better-auth verifica la actual). */
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [submittingPassword, setSubmittingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const [passwordNotice, setPasswordNotice] = useState('');

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError('');
    setPasswordNotice('');
    if (newPassword.length < 8) {
      setPasswordError('La nueva contraseña debe tener al menos 8 caracteres.');
      return;
    }
    setSubmittingPassword(true);
    try {
      const res = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword, revokeOtherSessions: true }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setPasswordError(
          res.status === 401 || res.status === 400
            ? 'La contraseña actual no es correcta.'
            : (data?.message ?? 'No se pudo cambiar la contraseña.'),
        );
        return;
      }
      setCurrentPassword('');
      setNewPassword('');
      setPasswordNotice('Contraseña actualizada. Se cerraron tus otras sesiones.');
    } catch {
      setPasswordError('Error de red. Intentá de nuevo.');
    } finally {
      setSubmittingPassword(false);
    }
  };

  const handleDeleteStaff = async (id: string) => {
    setStaffError('');
    try {
      const res = await fetch(`/api/users/${id}`, { method: 'DELETE' });
      if (!res.ok) {
        setStaffError('No se pudo quitar el acceso.');
        return;
      }
      await fetchStaff();
    } catch {
      setStaffError('Error de red. Intentá de nuevo.');
    }
  };

  const handleChangeStaffRole = async (id: string, role: 'staff' | 'kitchen') => {
    setStaffError('');
    setStaffNotice('');
    try {
      const res = await fetch(`/api/users/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role }),
      });
      if (!res.ok) {
        setStaffError('No se pudo cambiar el rol.');
        return;
      }
      setStaff(prev => prev.map(member => member.id === id ? { ...member, role } : member));
      setStaffNotice(role === 'kitchen' ? 'Rol cambiado a cocina.' : 'Rol cambiado a vendedor.');
    } catch {
      setStaffError('Error de red. Intentá de nuevo.');
    }
  };

  const handleResetStaffPassword = async (member: StaffMember) => {
    const password = generateStaffPassword();
    setStaffError('');
    setStaffNotice('');
    try {
      const res = await fetch(`/api/users/${member.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      if (!res.ok) {
        setStaffError('No se pudo resetear la contraseña.');
        return;
      }
      setStaffNotice(`Contraseña de ${member.name} actualizada.`);
      setCopiedRevealedPassword(false);
      setRevealedStaffPassword({
        name: member.name,
        email: member.email,
        password,
      });
    } catch {
      setStaffError('Error de red. Intentá de nuevo.');
    }
  };

  const handleCopyRevealedPassword = async () => {
    if (!revealedStaffPassword) return;
    try {
      await navigator.clipboard.writeText(revealedStaffPassword.password);
      setCopiedRevealedPassword(true);
      setTimeout(() => setCopiedRevealedPassword(false), 2000);
    } catch {
      /* Portapapeles no disponible: la clave queda visible para copiarla a mano. */
    }
  };

  useEffect(() => {
    if (!revealedStaffPassword) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setRevealedStaffPassword(null);
    };
    document.addEventListener('keydown', onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
    };
  }, [revealedStaffPassword]);

  const [newZoneName, setNewZoneName] = useState('');
  const [newCategoryName, setNewCategoryName] = useState('');
  const [newCategoryKind, setNewCategoryKind] = useState<'food' | 'drink'>('food');
  const [newItemName, setNewItemName] = useState('');
  const [newItemPrice, setNewItemPrice] = useState('');
  const [newItemCategory, setNewItemCategory] = useState('');
  const [newItemImageUrl, setNewItemImageUrl] = useState('');
  const [newItemDescription, setNewItemDescription] = useState('');
  const [newItemIngredients, setNewItemIngredients] = useState('');
  const [newItemTags, setNewItemTags] = useState<string[]>([]);
  const [newItemFeatured, setNewItemFeatured] = useState(false);
  const [newItemStock, setNewItemStock] = useState('');
  const [newItemScheduleEnabled, setNewItemScheduleEnabled] = useState(false);
  const [newItemScheduleDays, setNewItemScheduleDays] = useState<number[]>([]);
  const [newItemScheduleFrom, setNewItemScheduleFrom] = useState('');
  const [newItemScheduleTo, setNewItemScheduleTo] = useState('');
  const [newItemOptionGroups, setNewItemOptionGroups] = useState<MenuOptionGroup[]>([]);
  const [imageError, setImageError] = useState('');

  const [newTagLabel, setNewTagLabel] = useState('');
  const [newTagIcon, setNewTagIcon] = useState('');
  const [newTagTone, setNewTagTone] = useState('stone');
  const [tagError, setTagError] = useState('');

  useEffect(() => {
    if (!accessLoaded || !isAdmin) return;
    loadZones();
    loadMenuData();
    void fetchBranding();
    void fetchTables();
  }, [accessLoaded, isAdmin]);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  /* QR propio de cada mesa para la grilla de la pestaña QRs. */
  useEffect(() => {
    if (activeTab !== 'qrs') return;
    if (!restaurantId || tables.length === 0) {
      setTableQrs({});
      setTableQrsLoading(false);
      return;
    }
    let active = true;
    setTableQrsLoading(true);
    setTableQrsError('');
    Promise.all(
      tables.map(async (table) => {
        if (!table.publicToken) return null;
        try {
          const dataUrl = await QRCode.toDataURL(
            buildTableMenuUrl(publicOrigin, restaurantId, table.number, table.publicToken),
            { width: 480, margin: 1, color: { dark: '#0f172a', light: '#ffffff' } },
          );
          return [table.id, dataUrl] as const;
        } catch {
          return null;
        }
      }),
    )
      .then((entries) => {
        if (!active) return;
        const next: Record<string, string> = {};
        let failed = false;
        for (const entry of entries) {
          if (entry) next[entry[0]] = entry[1];
          else failed = true;
        }
        setTableQrs(next);
        if (failed) {
          setTableQrsError('Algunos QR no se pudieron generar. Reintentá.');
        }
      })
      .finally(() => {
        if (active) setTableQrsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [activeTab, restaurantId, tables, publicOrigin, tableQrsRefresh]);

  /* QR de la carta pública, el link que se comparte en redes. */
  useEffect(() => {
    if (activeTab !== 'qrs' || !restaurantId) {
      setShareQr('');
      setShareQrLoading(false);
      return;
    }
    let active = true;
    setShareQrLoading(true);
    const url = `${publicOrigin}/carta?restaurant=${encodeURIComponent(restaurantId)}`;
    QRCode.toDataURL(url, {
      width: 360,
      margin: 1,
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then((dataUrl) => {
        if (active) setShareQr(dataUrl);
      })
      .catch(() => {
        if (active) setShareQr('');
      })
      .finally(() => {
        if (active) setShareQrLoading(false);
      });
    return () => {
      active = false;
    };
  }, [activeTab, restaurantId, publicOrigin]);

  useEffect(() => {
    if (!qrPreviewTableId) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setQrPreviewTableId(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [qrPreviewTableId]);

  const zoneNameOfTable = (table: SettingsTable) =>
    zones.find((z) => z.slug === table.zone)?.name ?? table.zone;

  const sortedTables = [...tables].sort(
    (a, b) =>
      zoneNameOfTable(a).localeCompare(zoneNameOfTable(b)) || a.number - b.number,
  );

  const qrZoneOptions = Array.from(new Set(tables.map((table) => table.zone)))
    .map((slug) => ({
      slug,
      name: zones.find((zone) => zone.slug === slug)?.name ?? slug,
      count: tables.filter((table) => table.zone === slug).length,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const qrSearchTerm = normalizeSearch(qrSearch.trim());
  const visibleTables = sortedTables.filter((table) => {
    if (qrZoneFilter && table.zone !== qrZoneFilter) return false;
    if (!qrSearchTerm) return true;
    return normalizeSearch(`mesa ${table.number} ${zoneNameOfTable(table)}`).includes(qrSearchTerm);
  });

  const qrPreviewTable = tables.find((table) => table.id === qrPreviewTableId) ?? null;
  const qrPreviewQr = qrPreviewTable ? tableQrs[qrPreviewTable.id] ?? '' : '';
  const qrPreviewZoneName = qrPreviewTable ? zoneNameOfTable(qrPreviewTable) : '';
  const qrPreviewUrl =
    qrPreviewTable?.publicToken && restaurantId
      ? buildTableMenuUrl(publicOrigin, restaurantId, qrPreviewTable.number, qrPreviewTable.publicToken)
      : '';

  const copyQrLink = async (value: string, key: string) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedQrKey(key);
      window.setTimeout(() => {
        setCopiedQrKey((current) => (current === key ? null : current));
      }, 1800);
    } catch {
      setTableQrsError('No se pudo copiar el link. Copialo manualmente.');
    }
  };

  const handlePrintAll = async () => {
    if (tables.length === 0) return;
    setGeneratingCard(true);
    try {
      const cards: TableCardData[] = [];
      for (const table of sortedTables) {
        if (!table.publicToken) {
          throw new Error('missing-token');
        }
        const qr = await QRCode.toDataURL(
          buildTableMenuUrl(publicOrigin, restaurantId, table.number, table.publicToken),
          {
            width: 520,
            margin: 1,
          },
        );
        cards.push({ qrDataUrl: qr, zoneName: zoneNameOfTable(table), tableNumber: table.number });
      }
      openPrintWindow(tableCardsPrintSheetHtml(cards, { restaurantName: brandingName, logoUrl: brandingLogo }));
    } catch {
      setTableQrsError('No se pudieron generar las tarjetas.');
    } finally {
      setGeneratingCard(false);
    }
  };

  const openTableQrPreview = (table: SettingsTable) => {
    if (!table.publicToken) {
      setTableQrsError('No se pudo firmar el QR de la mesa. Recargá la página.');
      return;
    }
    setQrPreviewTableId(table.id);
  };

  const downloadTableQr = async (table: SettingsTable) => {
    const qrDataUrl = tableQrs[table.id];
    if (!qrDataUrl) return;
    try {
      const png = await buildTableCardPNG(
        { qrDataUrl, zoneName: zoneNameOfTable(table), tableNumber: table.number },
        { restaurantName: brandingName, logoUrl: brandingLogo },
      );
      downloadDataUrl(png, `mesa-${table.number}.png`);
    } catch {
      setTableQrsError('No se pudo generar la tarjeta.');
    }
  };

  const printTableQr = (table: SettingsTable) => {
    const qrDataUrl = tableQrs[table.id];
    if (!qrDataUrl) return;
    openPrintWindow(
      tableCardsPrintSheetHtml(
        [{ qrDataUrl, zoneName: zoneNameOfTable(table), tableNumber: table.number }],
        { restaurantName: brandingName, logoUrl: brandingLogo },
      ),
    );
  };

  const loadZones = async () => {
    setLoadingZones(true);
    setZonesLoadError('');
    try {
      const res = await fetch('/api/zones');
      if (res.ok) {
        const data = await res.json();
        setZones(data.zones || []);
      } else {
        setZonesLoadError('No se pudieron cargar las zonas.');
      }
    } catch {
      setZonesLoadError('Error de red al cargar las zonas.');
    } finally {
      setLoadingZones(false);
    }
  };

  const loadMenuData = async () => {
    setLoading(true);
    setMenuLoadError('');
    try {
      const res = await fetch('/api/menu');
      if (res.ok) {
        const data = await res.json();
        setCategories(data.categories || []);
        setMenuItems((data.items || []).map((item: MenuItem) => ({
          ...item,
          tags: Array.isArray(item.tags) ? item.tags : [],
          featured: Boolean(item.featured),
        })));
        setCustomTags(data.tags || []);
        if (data.categories?.length > 0) {
          setNewItemCategory(data.categories[0].id);
        }
      } else {
        setMenuLoadError('No se pudo cargar el menú.');
      }
    } catch {
      setMenuLoadError('Error de red al cargar el menú.');
    } finally {
      setLoading(false);
    }
  };

  const handleSaveZone = async () => {
    if (!newZoneName.trim() || submittingZone) return;
    setSubmittingZone(true);
    setZoneError('');

    const readError = async (res: Response, fallback: string) => {
      if (res.status === 409) return 'Ya existe una zona con un nombre similar.';
      const data = await res.json().catch(() => null);
      return (data?.error as string | undefined) ?? fallback;
    };

    let saved = false;
    try {
      if (editingZone) {
        const res = await fetch(`/api/zones/${editingZone.id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: newZoneName }),
        });
        if (res.ok) {
          const data = await res.json();
          setZones(prev => prev.map(z => z.id === editingZone.id ? data.zone : z));
          /* Renombrar puede cambiar el slug: las mesas migran en el
             backend, así que se refrescan para no mostrar datos viejos. */
          void fetchTables();
          saved = true;
        } else {
          setZoneError(await readError(res, 'No se pudo guardar la zona.'));
        }
      } else {
        const res = await fetch('/api/zones', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: newZoneName }),
        });
        if (res.ok) {
          const data = await res.json();
          setZones(prev => [...prev, data.zone]);
          saved = true;
        } else {
          setZoneError(await readError(res, 'No se pudo crear la zona.'));
        }
      }
    } catch {
      setZoneError('Error de red. Revisá tu conexión e intentá de nuevo.');
    } finally {
      setSubmittingZone(false);
    }

    if (!saved) return;

    setShowZoneModal(false);
    setEditingZone(null);
    setNewZoneName('');
    setZoneError('');
  };

  const handleDeleteZone = async (id: string) => {
    const zone = zones.find((z) => z.id === id);
    setActionNotice('');
    try {
      const res = await fetch(`/api/zones/${id}`, { method: 'DELETE' });
      if (res.ok) {
        const data = await res.json().catch(() => null);
        const removedSlugs = zone ? [zone.slug] : [];
        setZones(prev => prev.filter(z => z.id !== id));
        /* Las mesas en cascada ya no existen en el backend. */
        if (removedSlugs.length > 0 || typeof data?.tablesDeleted === 'number') {
          setTables(prev => prev.filter(t => !removedSlugs.includes(t.zone)));
        }
      } else {
        const data = await res.json().catch(() => null);
        setActionNotice(
          data?.error ?? 'No se pudo eliminar la zona. Intentá de nuevo.',
        );
      }
    } catch {
      setActionNotice('Error de red. Revisá tu conexión e intentá de nuevo.');
    }
  };

  const handleSaveCategory = async () => {
    if (!newCategoryName.trim() || submittingCategory) return;
    setSubmittingCategory(true);
    setCategoryError('');

    let saved = false;
    try {
      if (editingCategory) {
        const res = await fetch(`/api/menu/categories/${editingCategory.id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: newCategoryName, kind: newCategoryKind }),
        });
        if (res.ok) {
          const data = await res.json();
          setCategories(prev => prev.map(c => c.id === editingCategory.id ? data.category : c));
          saved = true;
        } else {
          const data = await res.json().catch(() => null);
          setCategoryError((data?.error as string | undefined) ?? 'No se pudo guardar la categoría.');
        }
      } else {
        const res = await fetch('/api/menu/categories', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: newCategoryName, kind: newCategoryKind }),
        });
        if (res.ok) {
          const data = await res.json();
          setCategories(prev => [...prev, data.category]);
          if (categories.length === 0) {
            setNewItemCategory(data.category.id);
          }
          saved = true;
        } else {
          const data = await res.json().catch(() => null);
          setCategoryError((data?.error as string | undefined) ?? 'No se pudo crear la categoría.');
        }
      }
    } catch {
      setCategoryError('Error de red. Revisá tu conexión e intentá de nuevo.');
    } finally {
      setSubmittingCategory(false);
    }

    if (!saved) return;

    setShowCategoryModal(false);
    setEditingCategory(null);
    setNewCategoryName('');
    setNewCategoryKind('food');
    setCategoryError('');
  };

  const handleDeleteCategory = async (id: string) => {
    setActionNotice('');
    try {
      const res = await fetch(`/api/menu/categories/${id}`, { method: 'DELETE' });
      if (res.ok) {
        setCategories(prev => prev.filter(c => c.id !== id));
        setMenuItems(prev => prev.filter(i => i.categoryId !== id));
      } else {
        setActionNotice('No se pudo eliminar la categoría. Intentá de nuevo.');
      }
    } catch {
      setActionNotice('Error de red. Revisá tu conexión e intentá de nuevo.');
    }
  };

  const handleMoveCategory = async (id: string, direction: -1 | 1) => {
    if (reorderingCategories) return;
    const index = categories.findIndex((category) => category.id === id);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= categories.length) return;

    const previous = categories;
    const next = [...categories];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);

    setCategories(next.map((category, order) => ({ ...category, order })));
    setActionNotice('');
    setReorderingCategories(true);
    try {
      const res = await fetch('/api/menu/categories', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ order: next.map((category) => category.id) }),
      });
      if (!res.ok) {
        setCategories(previous);
        setActionNotice('No se pudo cambiar el orden. Intentá de nuevo.');
      }
    } catch {
      setCategories(previous);
      setActionNotice('Error de red. Revisá tu conexión e intentá de nuevo.');
    } finally {
      setReorderingCategories(false);
    }
  };

  const handleImageChange = async (file: File | undefined) => {
    setImageError('');
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setImageError('El archivo seleccionado no es una imagen');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setImageError('La imagen es demasiado grande (máx. 10 MB)');
      return;
    }
    try {
      const dataUrl = await compressImageToDataUrl(file);
      setNewItemImageUrl(dataUrl);
    } catch {
      setImageError('No se pudo procesar la imagen. Probá con otra foto.');
    }
  };

  const addOptionGroup = () => {
    setNewItemOptionGroups((prev) => [
      ...prev,
      {
        id: makeOptionId('grp'),
        name: 'Extras',
        selection: 'multiple',
        required: false,
        maxSelections: 1,
        options: [{ id: makeOptionId('opt'), name: '', priceDelta: 0 }],
      },
    ]);
  };

  const updateOptionGroup = (groupId: string, patch: Partial<MenuOptionGroup>) => {
    setNewItemOptionGroups((prev) =>
      prev.map((group) => (group.id === groupId ? { ...group, ...patch } : group)),
    );
  };

  const removeOptionGroup = (groupId: string) => {
    setNewItemOptionGroups((prev) => prev.filter((group) => group.id !== groupId));
  };

  const addOption = (groupId: string) => {
    setNewItemOptionGroups((prev) =>
      prev.map((group) => {
        if (group.id !== groupId) return group;
        const options = [
          ...group.options,
          { id: makeOptionId('opt'), name: '', priceDelta: 0 },
        ];
        return {
          ...group,
          options,
          maxSelections:
            group.selection === 'multiple' ? options.length : group.maxSelections,
        };
      }),
    );
  };

  const updateOption = (
    groupId: string,
    optionId: string,
    patch: { name?: string; priceDelta?: number },
  ) => {
    setNewItemOptionGroups((prev) =>
      prev.map((group) =>
        group.id === groupId
          ? {
              ...group,
              options: group.options.map((option) =>
                option.id === optionId ? { ...option, ...patch } : option,
              ),
            }
          : group,
      ),
    );
  };

  const removeOption = (groupId: string, optionId: string) => {
    setNewItemOptionGroups((prev) =>
      prev.map((group) => {
        if (group.id !== groupId || group.options.length <= 1) return group;
        const options = group.options.filter((option) => option.id !== optionId);
        return {
          ...group,
          options,
          maxSelections: Math.min(group.maxSelections, options.length),
        };
      }),
    );
  };

  const handleSaveItem = async () => {
    if (!newItemName.trim() || !newItemCategory || submittingItem) return;
    const price = Number(newItemPrice.replace(',', '.'));
    if (!Number.isFinite(price) || price <= 0) {
      setItemError('Ingresá un precio mayor a 0.');
      return;
    }
    const stock =
      newItemStock.trim() === '' ? null : Number(newItemStock);
    if (stock !== null && (!Number.isInteger(stock) || stock < 0)) {
      setItemError('El stock debe ser un número entero mayor o igual a 0.');
      return;
    }
    if (newItemScheduleEnabled) {
      if ((newItemScheduleFrom && !newItemScheduleTo) || (!newItemScheduleFrom && newItemScheduleTo)) {
        setItemError('Completá la hora desde y hasta, o dejá ambas vacías.');
        return;
      }
      if (newItemScheduleFrom && newItemScheduleFrom === newItemScheduleTo) {
        setItemError('La hora desde y hasta no pueden ser iguales.');
        return;
      }
    }
    const optionError = validateOptionGroups(newItemOptionGroups);
    if (optionError) {
      setItemError(optionError);
      return;
    }
    setSubmittingItem(true);
    setItemError('');

    const payload = {
      name: newItemName,
      price,
      categoryId: newItemCategory,
      imageUrl: newItemImageUrl || undefined,
      description: newItemDescription.trim() || undefined,
      ingredients: newItemIngredients.trim() || undefined,
      tags: newItemTags,
      featured: newItemFeatured,
      stock,
      optionGroups: newItemOptionGroups,
      schedule: newItemScheduleEnabled
        ? {
            days: newItemScheduleDays,
            from: newItemScheduleFrom || null,
            to: newItemScheduleTo || null,
          }
        : null,
    };

    const resetItemForm = () => {
      setShowItemModal(false);
      setEditingItem(null);
      setNewItemName('');
      setNewItemPrice('');
      setNewItemCategory(categories[0]?.id || '');
      setNewItemImageUrl('');
      setNewItemDescription('');
      setNewItemIngredients('');
      setNewItemTags([]);
      setNewItemFeatured(false);
      setNewItemStock('');
      setNewItemScheduleEnabled(false);
      setNewItemScheduleDays([]);
      setNewItemScheduleFrom('');
      setNewItemScheduleTo('');
      setNewItemOptionGroups([]);
      setImageError('');
      setItemError('');
    };

    try {
      if (editingItem) {
        const res = await fetch(`/api/menu/items/${editingItem.id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (res.ok) {
          const data = await res.json();
          setMenuItems(prev => prev.map(i => i.id === editingItem.id ? data.item : i));
          resetItemForm();
        } else {
          const data = await res.json().catch(() => null);
          setItemError((data?.error as string | undefined) ?? 'No se pudo guardar el producto.');
        }
      } else {
        const res = await fetch('/api/menu/items', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (res.ok) {
          const data = await res.json();
          setMenuItems(prev => [...prev, data.item]);
          resetItemForm();
        } else {
          const data = await res.json().catch(() => null);
          setItemError((data?.error as string | undefined) ?? 'No se pudo crear el producto.');
        }
      }
    } catch {
      setItemError('Error de red. Revisá tu conexión e intentá de nuevo.');
    } finally {
      setSubmittingItem(false);
    }
  };

  const handleDeleteItem = async () => {
    if (!deletingItem || deletingItemBusy) return;
    setDeleteItemError('');
    setDeletingItemBusy(true);
    try {
      const res = await fetch(`/api/menu/items/${deletingItem.id}`, { method: 'DELETE' });
      if (res.ok) {
        setMenuItems(prev => prev.filter(i => i.id !== deletingItem.id));
        setDeletingItem(null);
      } else {
        setDeleteItemError('No se pudo eliminar el producto. Intentá de nuevo.');
      }
    } catch {
      setDeleteItemError('Error de red. Revisá tu conexión e intentá de nuevo.');
    } finally {
      setDeletingItemBusy(false);
    }
  };

  const handleSeedMenu = async () => {
    setSeeding(true);
    setSeedError('');
    try {
      const res = await fetch('/api/menu/seed', { method: 'POST' });
      if (res.ok) {
        await loadMenuData();
      } else {
        const data = await res.json();
        setSeedError(data.error || 'Error al generar el menú');
      }
    } catch {
      setSeedError('Error al generar el menú');
    } finally {
      setSeeding(false);
    }
  };

  const handleToggleItemAvailability = async (id: string, available: boolean) => {
    setActionNotice('');
    try {
      const res = await fetch(`/api/menu/items/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ available: !available }),
      });
      if (res.ok) {
        setMenuItems(prev => prev.map(i => i.id === id ? { ...i, available: !available } : i));
      } else {
        setActionNotice('No se pudo cambiar la disponibilidad. Intentá de nuevo.');
      }
    } catch {
      setActionNotice('Error de red. Revisá tu conexión e intentá de nuevo.');
    }
  };

  const handleSaveTag = async () => {
    if (!newTagLabel.trim() || submittingTag) return;
    setSubmittingTag(true);
    setTagError('');

    const payload = {
      label: newTagLabel,
      icon: newTagIcon.trim() || undefined,
      tone: newTagTone,
    };

    let saved = false;
    try {
      if (editingTag) {
        const res = await fetch(`/api/menu/tags/${editingTag.id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (res.ok) {
          const data = await res.json();
          setCustomTags(prev => prev.map(t => t.id === editingTag.id ? data.tag : t));
          saved = true;
        } else {
          const data = await res.json().catch(() => ({}));
          setTagError(data.error || 'Error al guardar la etiqueta');
        }
      } else {
        const res = await fetch('/api/menu/tags', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (res.ok) {
          const data = await res.json();
          setCustomTags(prev => [...prev, data.tag]);
          saved = true;
        } else {
          const data = await res.json().catch(() => ({}));
          setTagError(data.error || 'Error al guardar la etiqueta');
        }
      }
    } catch {
      setTagError('Error al guardar la etiqueta. Revisá tu conexión e intentá de nuevo.');
    } finally {
      setSubmittingTag(false);
    }

    if (!saved) return;

    setShowTagModal(false);
    setEditingTag(null);
    setNewTagLabel('');
    setNewTagIcon('');
    setNewTagTone('stone');
  };

  const handleDeleteTag = async (id: string) => {
    setActionNotice('');
    try {
      const res = await fetch(`/api/menu/tags/${id}`, { method: 'DELETE' });
      if (res.ok) {
        setCustomTags(prev => prev.filter(t => t.id !== id));
        setMenuItems(prev => prev.map(i => ({ ...i, tags: i.tags.filter(tag => tag !== id) })));
      } else {
        setActionNotice('No se pudo eliminar la etiqueta. Intentá de nuevo.');
      }
    } catch {
      setActionNotice('Error de red. Revisá tu conexión e intentá de nuevo.');
    }
  };

  const openEditTag = (tag: CustomTag) => {
    setEditingTag(tag);
    setNewTagLabel(tag.label);
    setNewTagIcon(tag.icon ?? '');
    setNewTagTone(tag.tone ?? 'stone');
    setTagError('');
    setShowTagModal(true);
  };

  const toggleItemTag = (key: string) =>
    setNewItemTags(prev => prev.includes(key) ? prev.filter(tag => tag !== key) : [...prev, key]);

  /* QR del restaurante efectivo (para el personal, el del dueño). */
  const publicMenuUrl = typeof window !== 'undefined' && restaurantId
    ? `${publicOrigin}/menu?restaurant=${encodeURIComponent(restaurantId)}`
    : '';
  /* Vitrina de solo lectura para Instagram/WhatsApp (sin pedido). */
  const cartaUrl = typeof window !== 'undefined' && restaurantId
    ? `${publicOrigin}/carta?restaurant=${encodeURIComponent(restaurantId)}`
    : '';

  const confirmCopy = (() => {
    switch (confirmAction?.kind) {
      case 'remove-staff':
        return {
          title: `Quitar acceso a ${confirmAction.name}`,
          message:
            'Ya no podrá entrar al restaurante. Se cierran sus sesiones abiertas.',
          confirmLabel: 'Quitar acceso',
          danger: true,
          hideCancel: false,
        };
      case 'reset-password':
        return {
          title: `Resetear contraseña de ${confirmAction.member.name}`,
          message:
            'Se genera una contraseña nueva y se cierran sus sesiones abiertas. La nueva clave se muestra al confirmar.',
          confirmLabel: 'Resetear contraseña',
          danger: false,
          hideCancel: false,
        };
      case 'delete-zone':
        return {
          title: `Eliminar zona ${confirmAction.name}`,
          message:
            confirmAction.tableCount > 0
              ? `También se eliminarán sus ${confirmAction.tableCount} mesa(s). Si hay cuentas abiertas, el sistema no lo va a permitir.`
              : 'La zona se elimina. Si hay cuentas abiertas, el sistema no lo va a permitir.',
          confirmLabel: 'Eliminar zona',
          danger: true,
          hideCancel: false,
        };
      case 'delete-category':
        return {
          title: `Eliminar categoría ${confirmAction.name}`,
          message: 'Se eliminan todos los productos asociados. No se puede deshacer.',
          confirmLabel: 'Eliminar categoría',
          danger: true,
          hideCancel: false,
        };
      case 'delete-tag':
        return {
          title: `Eliminar etiqueta ${confirmAction.label}`,
          message: 'Se quita de todos los productos que la usan.',
          confirmLabel: 'Eliminar etiqueta',
          danger: true,
          hideCancel: false,
        };
      case 'no-categories':
        return {
          title: 'Falta una categoría',
          message: 'Primero creá al menos una categoría para poder agregar productos.',
          confirmLabel: 'Entendido',
          danger: false,
          hideCancel: true,
        };
      default:
        return null;
    }
  })();

  const handleConfirmAction = () => {
    const action = confirmAction;
    if (!action) return;
    setConfirmAction(null);
    switch (action.kind) {
      case 'remove-staff':
        void handleDeleteStaff(action.id);
        break;
      case 'reset-password':
        void handleResetStaffPassword(action.member);
        break;
      case 'delete-zone':
        void handleDeleteZone(action.id);
        break;
      case 'delete-category':
        void handleDeleteCategory(action.id);
        break;
      case 'delete-tag':
        void handleDeleteTag(action.id);
        break;
      case 'no-categories':
        break;
    }
  };

  const activeTabDef = CONFIG_TABS.find((tab) => tab.id === activeTab) ?? CONFIG_TABS[0];
  const ActiveTabIcon = activeTabDef.icon;
  const tabCount = (id: ConfigTab): number | null => {
    switch (id) {
      case 'zones':
        return zones.length;
      case 'menu':
        return menuItems.length;
      case 'tags':
        return customTags.length;
      case 'staff':
        return staff.length;
      default:
        return null;
    }
  };

  const preferencesPanel = (
    <div className="bg-surface rounded-xl border border-line overflow-hidden">
      <SectionHeader
        title="Preferencias"
        hint="Sonido, tema e idioma. Se guardan en tu usuario y te siguen entre dispositivos."
      />
      <div className="p-4 sm:p-5">
        <PreferencesPanel />
      </div>
    </div>
  );

  const reservationsPanel = (
    <div className="bg-surface rounded-xl border border-line overflow-hidden">
      <SectionHeader
        title="Módulo de reservas"
        hint="Decidí si el personal puede ver y usar el calendario de reservas."
      />
      <div className="space-y-3 p-4 sm:p-5">
        <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-canvas-deep p-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-ink">
              {reservationsEnabled ? 'Reservas activadas' : 'Reservas desactivadas'}
            </p>
            <p className="text-xs text-ink-muted">
              {reservationsEnabled
                ? 'La sección Reservas aparece para vendedores y administradores.'
                : 'La sección Reservas queda oculta para todo el personal.'}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={reservationsEnabled}
            aria-label={
              reservationsEnabled
                ? 'Desactivar módulo de reservas'
                : 'Activar módulo de reservas'
            }
            disabled={savingReservationsEnabled}
            onClick={() => void handleToggleReservations(!reservationsEnabled)}
            className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors disabled:opacity-60 ${
              reservationsEnabled
                ? 'border-teal-600 bg-teal-600'
                : 'border-line bg-line'
            }`}
          >
            <span
              className={`inline-flex h-5 w-5 items-center justify-center rounded-full bg-surface shadow transition-transform ${
                reservationsEnabled ? 'translate-x-6' : 'translate-x-1'
              }`}
            >
              {savingReservationsEnabled && (
                <Loader2 className="h-3 w-3 animate-spin text-ink-muted" />
              )}
            </span>
          </button>
        </div>
        <p className="text-xs text-ink-muted">
          Al desactivarlo, las reservas ya cargadas se conservan. Al volver a
          activarlo aparecen de nuevo en el calendario.
        </p>
        {reservationsEnabledError && (
          <p className="text-sm text-rose-600">{reservationsEnabledError}</p>
        )}
        {reservationsEnabledNotice && (
          <p className="text-sm text-emerald-600">{reservationsEnabledNotice}</p>
        )}
      </div>
    </div>
  );

  const accountPanel = (
    <div className="bg-surface rounded-xl border border-line overflow-hidden">
      <SectionHeader
        title="Mi cuenta"
        hint="Cambiá tu contraseña cuando quieras. Se cierran tus otras sesiones."
      />
      <form onSubmit={handleChangePassword} className="p-4 sm:p-5">
        <div className="grid gap-3 sm:grid-cols-3 sm:items-end">
          <label className="block">
            <span className="block text-sm font-medium text-ink-soft mb-1">Contraseña actual</span>
            <div className="relative">
              <input
                type={showCurrentPassword ? 'text' : 'password'}
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                autoComplete="current-password"
                className="w-full pl-3 pr-10 py-2 border border-line rounded-lg text-sm"
              />
              <button
                type="button"
                onClick={() => setShowCurrentPassword((value) => !value)}
                aria-label={showCurrentPassword ? 'Ocultar contraseña actual' : 'Mostrar contraseña actual'}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-ink-muted hover:bg-canvas-deep hover:text-ink-soft"
              >
                {showCurrentPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </label>
          <label className="block">
            <span className="block text-sm font-medium text-ink-soft mb-1">
              Nueva <span className="font-normal text-ink-muted">(mín. 8)</span>
            </span>
            <div className="relative">
              <input
                type={showNewPassword ? 'text' : 'password'}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                autoComplete="new-password"
                className="w-full pl-3 pr-10 py-2 border border-line rounded-lg text-sm"
              />
              <button
                type="button"
                onClick={() => setShowNewPassword((value) => !value)}
                aria-label={showNewPassword ? 'Ocultar contraseña nueva' : 'Mostrar contraseña nueva'}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-ink-muted hover:bg-canvas-deep hover:text-ink-soft"
              >
                {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </label>
          <button
            type="submit"
            disabled={submittingPassword}
            className="inline-flex h-[42px] items-center justify-center gap-2 px-4 bg-action hover:bg-action disabled:opacity-50 text-white rounded-lg text-sm font-medium"
          >
            {submittingPassword && <Loader2 className="w-4 h-4 animate-spin" />}
            Cambiar contraseña
          </button>
        </div>
        {passwordError && <p className="mt-3 text-sm text-rose-600">{passwordError}</p>}
        {passwordNotice && <p className="mt-3 text-sm text-emerald-600">{passwordNotice}</p>}
      </form>
    </div>
  );

  const brandPanel = (
    <div className="space-y-4">
      {brandingError && <p className="text-sm text-rose-600">{brandingError}</p>}
      {brandingNotice && <p className="text-sm text-emerald-600">{brandingNotice}</p>}
      <div className="bg-surface rounded-xl border border-line overflow-hidden">
        <SectionHeader
          title="Identidad"
          hint="Nombre y logo para las tarjetas de mesa y el menú público."
        />
        <div className="p-4 sm:p-5 grid gap-4 sm:grid-cols-[minmax(0,1fr)_220px]">
          <div className="space-y-4">
            <label className="block">
              <span className="block text-sm font-medium text-ink-soft mb-1">
                Nombre del restaurante
              </span>
              <input
                value={brandingName}
                onChange={(e) => setBrandingName(e.target.value)}
                placeholder="Ej. La Esquina"
                maxLength={80}
                className="w-full px-3 py-2 border border-line rounded-lg text-sm"
              />
            </label>
            <div>
              <span className="block text-sm font-medium text-ink-soft mb-1">Logo</span>
              {brandingLogo ? (
                <div className="flex items-center gap-3">
                  {/* eslint-disable-next-line @next/next/no-img-element -- preview local (data URL); next/image no aplica. */}
                  <img
                    src={brandingLogo}
                    alt="Logo del restaurante"
                    className="w-16 h-16 object-contain rounded-lg border border-line bg-surface"
                  />
                  <button
                    type="button"
                    onClick={() => setBrandingLogo(null)}
                    className="px-3 py-2 bg-rose-50 hover:bg-rose-100 text-rose-600 rounded-lg text-sm font-medium"
                  >
                    Quitar
                  </button>
                </div>
              ) : (
                <label className="flex flex-col items-center justify-center gap-1 border-2 border-dashed border-line rounded-lg py-5 cursor-pointer hover:border-teal-400 hover:bg-teal-50/40 transition-colors">
                  <ImagePlus className="w-5 h-5 text-ink-muted" />
                  <span className="text-sm font-medium text-ink-soft">Subir logo</span>
                  <span className="text-xs text-ink-muted">PNG o JPG · se ajusta solo</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      void handleLogoChange(file);
                    }}
                  />
                </label>
              )}
              {logoError && <p className="text-sm text-rose-600 mt-2">{logoError}</p>}
            </div>
          </div>

          <div className="rounded-xl border border-line bg-canvas-deep p-3">
            <p className="text-[10px] font-bold uppercase tracking-widest text-ink-muted">
              Vista previa
            </p>
            <div className="mt-2 rounded-lg border border-line bg-surface p-4 text-center shadow-sm">
              {brandingLogo ? (
                // eslint-disable-next-line @next/next/no-img-element -- preview local (data URL).
                <img
                  src={brandingLogo}
                  alt="Vista previa del logo"
                  className="mx-auto h-14 w-14 object-contain"
                />
              ) : (
                <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-xl bg-teal-50 text-lg font-black text-teal-700">
                  {(brandingName.trim().charAt(0) || 'R').toUpperCase()}
                </div>
              )}
              <p className="mt-3 truncate text-sm font-bold text-ink">
                {brandingName.trim() || 'Tu restaurante'}
              </p>
              <p className="mt-1 text-[11px] text-ink-muted">
                {currencyCode || 'ARS'} · {currencySymbol || '$'}
              </p>
              <p className="text-[11px] text-ink-muted">{timezone || 'Zona horaria'}</p>
            </div>
          </div>
        </div>
      </div>

      <div className="bg-surface rounded-xl border border-line overflow-hidden">
        <SectionHeader
          title="Moneda y zona horaria"
          hint="Se usan en el menú, la caja, las estadísticas y los reportes."
        />
        <div className="p-4 sm:p-5 grid gap-4 sm:grid-cols-3">
          <label className="block">
            <span className="block text-sm font-medium text-ink-soft mb-1">Zona horaria</span>
            <input
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
              placeholder="America/Argentina/Buenos_Aires"
              list="timezone-options"
              className="w-full px-3 py-2 border border-line rounded-lg text-sm"
            />
            <datalist id="timezone-options">
              <option value="America/Argentina/Buenos_Aires" />
              <option value="America/Sao_Paulo" />
              <option value="Europe/Madrid" />
              <option value="UTC" />
            </datalist>
            <span className="mt-1 block text-[11px] text-ink-muted">
              Define cuándo empieza y termina el día.
            </span>
          </label>
          <label className="block">
            <span className="block text-sm font-medium text-ink-soft mb-1">Moneda (ISO)</span>
            <input
              value={currencyCode}
              onChange={(e) => setCurrencyCode(e.target.value.toUpperCase())}
              maxLength={3}
              placeholder="ARS"
              className="w-full px-3 py-2 border border-line rounded-lg text-sm uppercase"
            />
            <span className="mt-1 block text-[11px] text-ink-muted">
              Código de 3 letras: ARS, USD, EUR.
            </span>
          </label>
          <label className="block">
            <span className="block text-sm font-medium text-ink-soft mb-1">
              Símbolo de moneda
            </span>
            <input
              value={currencySymbol}
              onChange={(e) => setCurrencySymbol(e.target.value)}
              maxLength={5}
              placeholder="$"
              className="w-full px-3 py-2 border border-line rounded-lg text-sm"
            />
            <span className="mt-1 block text-[11px] text-ink-muted">
              Se muestra antes de cada precio.
            </span>
          </label>
        </div>
      </div>
    </div>
  );

  return (
    <div className="p-4 sm:p-6">
      <div className="max-w-6xl mx-auto">
        <div className="flex items-center gap-3 mb-4">
          <div className="w-10 h-10 rounded-xl bg-action flex items-center justify-center shrink-0">
            <Settings className="w-5 h-5 text-white" />
          </div>
          <div className="min-w-0">
            <h1 className="text-xl font-bold text-ink leading-tight">Configuración</h1>
            <p className="text-xs text-ink-muted">Restaurante, operación y tu cuenta en un solo lugar.</p>
          </div>
        </div>

        {!accessLoaded ? (
          <div className="p-6 text-center text-ink-muted">
            <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2" />
            Cargando permisos…
          </div>
        ) : !isAdmin ? (
          <div className="space-y-4">
            <div className="bg-surface rounded-xl border border-line p-8 text-center">
              <p className="font-bold text-ink">Solo administradores</p>
              <p className="text-sm text-ink-muted mt-1">
                Las zonas, el menú, las etiquetas, los QR y el personal los gestiona un administrador.
                Podés cambiar tus preferencias y tu contraseña acá abajo.
              </p>
            </div>
            {preferencesPanel}
            {accountPanel}
          </div>
        ) : (
          <div className="lg:grid lg:grid-cols-[230px_minmax(0,1fr)] lg:gap-6 lg:items-start">
            <aside className="hidden lg:block">
              <div className="sticky top-6 rounded-xl border border-line bg-surface p-3">
                {CONFIG_GROUPS.map((group, groupIndex) => (
                  <div key={group.label} className={groupIndex === 0 ? '' : 'mt-4'}>
                    <p className="mb-1.5 px-3 text-[10px] font-bold uppercase tracking-[0.18em] text-ink-muted">
                      {group.label}
                    </p>
                    <nav aria-label={group.label} className="space-y-1">
                      {group.tabs.map((tab) => {
                        const Icon = tab.icon;
                        const isActive = activeTab === tab.id;
                        const count = tabCount(tab.id);
                        return (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => { setActiveTab(tab.id); setActionNotice(''); }}
                            aria-current={isActive ? 'page' : undefined}
                            className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                              isActive
                                ? 'settings-tab-active shadow-sm'
                                : 'text-ink-soft hover:bg-canvas-deep hover:text-ink'
                            }`}
                          >
                            <Icon className="h-4 w-4 shrink-0" />
                            <span className="flex-1 text-left">{tab.label}</span>
                            {typeof count === 'number' && count > 0 && (
                              <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${isActive ? 'settings-tab-active-count' : 'bg-canvas-deep text-ink-muted'}`}>
                                {count}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </nav>
                  </div>
                ))}
              </div>
            </aside>

            <div className="min-w-0">
              <nav
                aria-label="Secciones de configuración"
                className="mb-4 flex gap-1.5 overflow-x-auto pb-1 lg:hidden"
              >
                {CONFIG_TABS.map((tab) => {
                  const Icon = tab.icon;
                  const isActive = activeTab === tab.id;
                  const count = tabCount(tab.id);
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => { setActiveTab(tab.id); setActionNotice(''); }}
                      aria-current={isActive ? 'page' : undefined}
                      className={`flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-2 text-sm font-medium transition-colors ${
                        isActive
                          ? 'settings-tab-active'
                          : 'border-line bg-surface text-ink-soft hover:bg-canvas-deep'
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                      {tab.label}
                      {typeof count === 'number' && count > 0 && (
                        <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${isActive ? 'settings-tab-active-count' : 'bg-canvas-deep text-ink-muted'}`}>
                          {count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </nav>

              <div className="mb-4 flex flex-wrap items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-action text-white">
                  <ActiveTabIcon className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <h2 className="text-base font-bold text-ink">{activeTabDef.label}</h2>
                  <p className="text-xs text-ink-muted">{activeTabDef.hint}</p>
                </div>
                {activeTab === 'brand' && (
                  <button
                    type="button"
                    onClick={handleSaveBranding}
                    disabled={savingBranding || !brandingLoaded}
                    className="inline-flex items-center gap-2 rounded-lg bg-action px-4 py-2 text-sm font-medium text-white hover:bg-action disabled:opacity-50"
                  >
                    {savingBranding && <Loader2 className="h-4 w-4 animate-spin" />}
                    Guardar marca
                  </button>
                )}
              </div>

              {actionNotice && (
                <div className="mb-4 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <p className="flex-1">{actionNotice}</p>
                  <button
                    type="button"
                    onClick={() => setActionNotice('')}
                    aria-label="Cerrar aviso"
                    className="rounded-lg p-1 hover:bg-rose-100"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {activeTab === 'brand' && brandPanel}
              {activeTab === 'reservations' && reservationsPanel}
              {activeTab === 'preferences' && preferencesPanel}
              {activeTab === 'account' && accountPanel}

              {activeTab === 'zones' && (
          <div className="bg-surface rounded-xl border border-line overflow-hidden">
            <SectionHeader
              title={`Zonas del salón${zones.length > 0 ? ` (${zones.length})` : ''}`}
              hint="Ej. Terraza, Adentro, Barra. Cada zona agrupa sus mesas."
              action={
              <button
                onClick={() => { setEditingZone(null); setNewZoneName(''); setZoneError(''); setShowZoneModal(true); }}
                className="flex items-center gap-2 px-3 py-2 bg-action hover:bg-action text-white rounded-lg text-sm font-medium transition-all duration-150"
              >
                <Plus className="w-4 h-4" />
                Nueva zona
              </button>
              }
            />

            <div className="divide-y divide-line-soft">
              {loadingZones ? (
                <div className="p-6 text-center"><Loader2 className="w-5 h-5 animate-spin mx-auto text-ink-muted" /></div>
              ) : zonesLoadError ? (
                <div className="p-8 text-center">
                  <p className="font-medium text-ink-soft">No se pudieron cargar las zonas</p>
                  <p className="text-sm text-ink-muted mt-1 mb-4">{zonesLoadError} Revisá tu conexión.</p>
                  <button
                    type="button"
                    onClick={() => loadZones()}
                    className="px-4 py-2 bg-action hover:bg-action text-white rounded-lg text-sm font-medium"
                  >
                    Reintentar
                  </button>
                </div>
              ) : zones.length === 0 ? (
                <div className="p-8 text-center">
                  <div className="w-12 h-12 rounded-xl bg-canvas-deep flex items-center justify-center mx-auto mb-3">
                    <MapPin className="w-6 h-6 text-ink-muted" />
                  </div>
                  <p className="font-medium text-ink-soft">Sin zonas todavía</p>
                  <p className="text-sm text-ink-muted mt-1 mb-4">Creá la primera para empezar a cargar mesas.</p>
                </div>
              ) : (
                zones.map((zone) => (
                  <div key={zone.id} className="p-4 flex items-center justify-between hover:bg-canvas-deep">
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-lg bg-teal-100 flex items-center justify-center">
                        <MapPin className="w-4 h-4 text-teal-600" />
                      </div>
                      <div>
                        <p className="font-medium text-ink">{zone.name}</p>
                        <p className="text-sm text-ink-muted">{zone.slug}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      <button onClick={() => { setEditingZone(zone); setNewZoneName(zone.name); setZoneError(''); setShowZoneModal(true); }} className="p-2 text-ink-muted hover:text-indigo-600 hover:bg-indigo-50 rounded-lg" aria-label={`Editar zona ${zone.name}`}>
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() =>
                          setConfirmAction({
                            kind: 'delete-zone',
                            id: zone.id,
                            name: zone.name,
                            tableCount: tables.filter((t) => t.zone === zone.slug)
                              .length,
                          })
                        }
                        className="p-2 text-ink-muted hover:text-rose-600 hover:bg-rose-50 rounded-lg"
                        aria-label={`Eliminar zona ${zone.name}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {activeTab === 'tags' && (
          <div className="space-y-4">
            <div className="bg-surface rounded-xl border border-line overflow-hidden">
              <SectionHeader
                title={`Tus etiquetas${customTags.length > 0 ? ` (${customTags.length})` : ''}`}
                hint="Crealas una vez y reutilizalas en varios productos."
                action={
                <button
                  onClick={() => { setEditingTag(null); setNewTagLabel(''); setNewTagIcon(''); setNewTagTone('stone'); setTagError(''); setShowTagModal(true); }}
                  className="flex items-center gap-2 px-3 py-2 bg-action hover:bg-action text-white rounded-lg text-sm font-medium transition-all duration-150"
                >
                  <Plus className="w-4 h-4" />
                  Nueva etiqueta
                </button>
                }
              />

              <div className="divide-y divide-line-soft">
                {customTags.length === 0 ? (
                  <div className="p-8 text-center">
                    <p className="font-medium text-ink-soft">Sin etiquetas propias</p>
                    <p className="text-sm text-ink-muted mt-1">Ej. “De la casa”, “Picante suave”, “Sin gluten”.</p>
                  </div>
                ) : (
                  customTags.map((tag) => {
                    const meta = resolveTagMeta(tag.id, customTags);
                    return (
                      <div key={tag.id} className="p-4 flex items-center justify-between hover:bg-canvas-deep">
                        <div className="flex items-center gap-3">
                          <div className={`w-9 h-9 rounded-lg flex items-center justify-center text-lg ${TAG_TONE_SOLID_CLASSES[meta.tone]}`}>
                            {meta.icon}
                          </div>
                          <div>
                            <TagBadge meta={meta} />
                            <p className="text-xs text-ink-muted mt-1">
                              {menuItems.filter(i => i.tags.includes(tag.id)).length} productos la usan
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-1">
                          <button onClick={() => openEditTag(tag)} className="p-2 text-ink-muted hover:text-indigo-600 hover:bg-indigo-50 rounded-lg">
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() =>
                              setConfirmAction({
                                kind: 'delete-tag',
                                id: tag.id,
                                label: tag.label,
                              })
                            }
                            className="p-2 text-ink-muted hover:text-rose-600 hover:bg-rose-50 rounded-lg"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            <div className="bg-surface rounded-xl border border-line overflow-hidden">
              <SectionHeader title="Predefinidas" hint="Vienen con el sistema y están siempre disponibles." />
              <div className="p-4">
                <div className="flex flex-wrap gap-2">
                  {PREDEFINED_TAGS.map((tag) => (
                    <TagBadge key={tag.key} meta={tag} />
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {isAdmin && activeTab === 'staff' && (
          <div className="grid gap-4 lg:grid-cols-5">
            <div className="bg-surface rounded-xl border border-line overflow-hidden lg:col-span-3">
              <SectionHeader
                title={`Personal${staff.length > 0 ? ` (${staff.length})` : ''}`}
                hint="Vendedores ven cocina, salón y caja. Cocineros solo cocina."
              />
              <div className="divide-y divide-line-soft">
                {loadingStaff ? (
                  <div className="p-6 flex items-center justify-center gap-2 text-ink-muted">
                    <Loader2 className="w-4 h-4 animate-spin" /> Cargando…
                  </div>
                ) : staff.length === 0 ? (
                  <div className="p-8 text-center">
                    <div className="w-12 h-12 rounded-xl bg-canvas-deep flex items-center justify-center mx-auto mb-3">
                      <Users className="w-6 h-6 text-ink-muted" />
                    </div>
                    <p className="font-medium text-ink-soft">Sin personal todavía</p>
                    <p className="text-sm text-ink-muted mt-1">Agregalos con el formulario.</p>
                  </div>
                ) : (
                  staff.map((member) => (
                    <div key={member.id} className="p-4 flex items-center justify-between hover:bg-canvas-deep">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-ink truncate">{member.name}</p>
                        <p className="text-xs text-ink-muted truncate">{member.email}</p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <select
                          value={member.role}
                          onChange={(e) => handleChangeStaffRole(member.id, e.target.value as 'staff' | 'kitchen')}
                          aria-label={`Rol de ${member.name}`}
                          className={`px-2 py-1 text-[11px] font-bold rounded-lg border uppercase tracking-wide ${
                            member.role === 'kitchen'
                              ? 'bg-amber-50 text-amber-700 border-amber-200'
                              : 'bg-teal-50 text-teal-700 border-teal-200'
                          }`}
                        >
                          <option value="staff">Vendedor</option>
                          <option value="kitchen">Cocina</option>
                        </select>
                        <button
                          onClick={() =>
                            setConfirmAction({ kind: 'reset-password', member })
                          }
                          className="p-2 text-ink-muted hover:text-amber-600 hover:bg-amber-50 rounded-lg"
                          aria-label={`Resetear contraseña de ${member.name}`}
                          title="Resetear contraseña"
                        >
                          <KeyRound className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() =>
                            setConfirmAction({
                              kind: 'remove-staff',
                              id: member.id,
                              name: member.name,
                            })
                          }
                          className="p-2 text-ink-muted hover:text-rose-600 hover:bg-rose-50 rounded-lg"
                          aria-label={`Quitar acceso a ${member.name}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="bg-surface rounded-xl border border-line overflow-hidden lg:col-span-2">
              <SectionHeader title="Agregar" hint="Si el email ya existe, se vincula. Si no, se crea." />
              <form onSubmit={handleCreateStaff} className="p-4 space-y-3">
                <div className="grid gap-3">
                  <label className="block">
                    <span className="block text-sm font-medium text-ink-soft mb-1">Nombre</span>
                    <input
                      value={newStaffName}
                      onChange={(e) => setNewStaffName(e.target.value)}
                      placeholder="Ej. María"
                      className="w-full px-3 py-2 border border-line rounded-lg text-sm"
                    />
                  </label>
                  <label className="block">
                    <span className="block text-sm font-medium text-ink-soft mb-1">Email</span>
                    <input
                      type="email"
                      value={newStaffEmail}
                      onChange={(e) => setNewStaffEmail(e.target.value)}
                      placeholder="maria@ejemplo.com"
                      className="w-full px-3 py-2 border border-line rounded-lg text-sm"
                    />
                  </label>
                </div>
                <label className="block">
                  <span className="block text-sm font-medium text-ink-soft mb-1">Tipo</span>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setNewStaffKind('staff')}
                      aria-pressed={newStaffKind === 'staff'}
                      className={`px-3 py-2 rounded-lg text-sm font-medium border transition-all duration-150 ${
                        newStaffKind === 'staff'
                          ? 'bg-teal-600 border-teal-600 text-white'
                          : 'bg-surface border-line text-ink-soft hover:bg-canvas-deep'
                      }`}
                    >
                      Vendedor
                    </button>
                    <button
                      type="button"
                      onClick={() => setNewStaffKind('kitchen')}
                      aria-pressed={newStaffKind === 'kitchen'}
                      className={`px-3 py-2 rounded-lg text-sm font-medium border transition-all duration-150 ${
                        newStaffKind === 'kitchen'
                          ? 'bg-amber-500 border-amber-500 text-white'
                          : 'bg-surface border-line text-ink-soft hover:bg-canvas-deep'
                      }`}
                    >
                      Cocinero
                    </button>
                  </div>
                  <span className="block text-xs text-ink-muted mt-1">
                    {newStaffKind === 'kitchen' ? 'Solo ve Cocina.' : 'Ve cocina, salón y caja.'}
                  </span>
                </label>
                <label className="block">
                  <span className="block text-sm font-medium text-ink-soft mb-1">
                    Contraseña <span className="font-normal text-ink-muted">(solo si la cuenta no existe · mín. 8)</span>
                  </span>
                  <div className="relative">
                    <input
                      type={showStaffPassword ? 'text' : 'password'}
                      value={newStaffPassword}
                      onChange={(e) => setNewStaffPassword(e.target.value)}
                      placeholder="Solo para cuentas nuevas"
                      autoComplete="new-password"
                      className="w-full pl-3 pr-28 py-2 border border-line rounded-lg text-sm"
                    />
                    <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-0.5">
                      <button
                        type="button"
                        onClick={handleGenerateStaffPassword}
                        title="Generar contraseña segura"
                        aria-label="Generar contraseña segura"
                        className="p-1.5 text-ink-muted hover:text-teal-600 hover:bg-teal-50 rounded-lg transition-colors"
                      >
                        <Dices className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowStaffPassword((v) => !v)}
                        title={showStaffPassword ? 'Ocultar' : 'Mostrar'}
                        aria-label={showStaffPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                        className="p-1.5 text-ink-muted hover:text-ink-soft hover:bg-canvas-deep rounded-lg transition-colors"
                      >
                        {showStaffPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                      <button
                        type="button"
                        onClick={handleCopyStaffPassword}
                        disabled={!newStaffPassword}
                        title="Copiar para compartirla"
                        aria-label="Copiar contraseña"
                        className="p-1.5 text-ink-muted hover:text-ink-soft hover:bg-canvas-deep rounded-lg transition-colors disabled:opacity-40"
                      >
                        {copiedStaffPassword ? <Check className="w-4 h-4 text-teal-600" /> : <Copy className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                  <span className="block text-xs text-ink-muted mt-1">
                    {copiedStaffPassword ? '¡Copiada! Compartila con el empleado.' : 'Generala con el dado y compartila con el empleado.'}
                  </span>
                </label>
                {staffError && <p className="text-sm text-rose-600">{staffError}</p>}
                {staffNotice && <p className="text-sm text-emerald-600">{staffNotice}</p>}
                <button
                  type="submit"
                  disabled={submittingStaff}
                  className="inline-flex items-center gap-2 px-4 py-2 bg-action hover:bg-action disabled:opacity-50 text-white rounded-lg text-sm font-medium"
                >
                  {submittingStaff && <Loader2 className="w-4 h-4 animate-spin" />}
                  Agregar
                </button>
              </form>
            </div>
          </div>
        )}

        {activeTab === 'appearance' && (
          <div className="space-y-4">
            <div className="bg-surface rounded-xl border border-line overflow-hidden">
              <SectionHeader
                title="Estilo del menú"
                hint="Elegí cómo se muestran los productos en el menú de pedidos y en la carta pública."
                action={
                  savingMenuStyle ? (
                    <span className="inline-flex items-center gap-2 text-xs font-medium text-ink-muted">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Guardando…
                    </span>
                  ) : undefined
                }
              />
              <div className="p-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => handleMenuStyleChange('photos')}
                    disabled={savingMenuStyle}
                    aria-pressed={menuStyle === 'photos'}
                    className={`flex flex-col gap-3 rounded-xl border-2 p-3 text-left transition-all duration-150 disabled:opacity-60 ${
                      menuStyle === 'photos'
                        ? 'border-teal-500 bg-teal-50/40'
                        : 'border-line bg-surface hover:border-line'
                    }`}
                  >
                    <div className="w-full rounded-lg border border-line bg-canvas-deep p-2.5">
                      <div className="mb-2 flex h-14 items-center justify-center rounded-md bg-gradient-to-br from-amber-100 to-slate-200">
                        <ImageIcon className="h-5 w-5 text-ink-muted" />
                      </div>
                      <span className="mb-1.5 block h-2 w-20 rounded-full bg-line" />
                      <span className="block h-1.5 w-12 rounded-full bg-line" />
                    </div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold text-ink">Con fotos</p>
                        <p className="mt-0.5 text-xs text-ink-muted">
                          Tarjetas grandes con imagen, descripción y precio.
                        </p>
                      </div>
                      <span
                        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                          menuStyle === 'photos'
                            ? 'border-teal-600 bg-teal-600 text-white'
                            : 'border-line bg-surface text-transparent'
                        }`}
                      >
                        <Check className="h-3 w-3" />
                      </span>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleMenuStyleChange('list')}
                    disabled={savingMenuStyle}
                    aria-pressed={menuStyle === 'list'}
                    className={`flex flex-col gap-3 rounded-xl border-2 p-3 text-left transition-all duration-150 disabled:opacity-60 ${
                      menuStyle === 'list'
                        ? 'border-teal-500 bg-teal-50/40'
                        : 'border-line bg-surface hover:border-line'
                    }`}
                  >
                    <div className="w-full rounded-lg border border-line bg-canvas-deep p-2.5">
                      {[0, 1, 2].map((row) => (
                        <div
                          key={row}
                          className="flex items-center gap-2 border-b border-line py-1.5 last:border-0"
                        >
                          <div className="min-w-0 flex-1 space-y-1">
                            <span className="block h-1.5 w-16 rounded-full bg-line" />
                            <span className="block h-1 w-10 rounded-full bg-line" />
                          </div>
                          <span className="h-1.5 w-5 rounded-full bg-teal-300" />
                          <span className="flex h-4 w-4 items-center justify-center rounded-full bg-teal-500 text-white">
                            <Plus className="h-2.5 w-2.5" />
                          </span>
                        </div>
                      ))}
                    </div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold text-ink">Sin fotos</p>
                        <p className="mt-0.5 text-xs text-ink-muted">
                          Lista compacta: más productos por pantalla y carga más rápida.
                        </p>
                      </div>
                      <span
                        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                          menuStyle === 'list'
                            ? 'border-teal-600 bg-teal-600 text-white'
                            : 'border-line bg-surface text-transparent'
                        }`}
                      >
                        <Check className="h-3 w-3" />
                      </span>
                    </div>
                  </button>
                </div>
                {menuStyleError && <p className="mt-3 text-sm text-rose-600">{menuStyleError}</p>}
                {menuStyleNotice && <p className="mt-3 text-sm text-emerald-600">{menuStyleNotice}</p>}
              </div>
            </div>

            <div className="bg-surface rounded-xl border border-line overflow-hidden">
              <SectionHeader
                title="Tema de colores"
                hint="Elegí un preset o creá tu propio tema para el menú de pedidos y la carta pública."
                action={
                  savingMenuTheme ? (
                    <span className="inline-flex items-center gap-2 text-xs font-medium text-ink-muted">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Guardando…
                    </span>
                  ) : undefined
                }
              />
              <div className="p-4 space-y-4">
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {MENU_THEME_PRESETS.map((preset) => {
                    const selected = !customThemeActive && activeThemePreset === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => handleApplyTheme(preset.theme)}
                        disabled={savingMenuTheme}
                        aria-pressed={selected}
                        className={`rounded-xl border-2 p-2.5 text-left transition-all duration-150 disabled:opacity-60 ${
                          selected
                            ? 'border-teal-500 bg-teal-50/40'
                            : 'border-line bg-surface hover:border-line'
                        }`}
                      >
                        <span className="flex overflow-hidden rounded-md border border-black/5">
                          {THEME_KEYS.map((key) => (
                            <span
                              key={key}
                              className="h-7 flex-1"
                              style={{ backgroundColor: preset.theme[key] }}
                            />
                          ))}
                        </span>
                        <span className="mt-2 flex items-center justify-between gap-2">
                          <span>
                            <span className="block text-sm font-semibold text-ink">
                              {preset.name}
                            </span>
                            <span className="block text-[11px] text-ink-muted">
                              {preset.description}
                            </span>
                          </span>
                          {selected && <Check className="h-4 w-4 shrink-0 text-teal-600" />}
                        </span>
                      </button>
                    );
                  })}

                  {customTheme ? (
                    <button
                      type="button"
                      onClick={() => handleApplyTheme(customTheme.theme)}
                      disabled={savingMenuTheme}
                      aria-pressed={customThemeActive}
                      className={`rounded-xl border-2 p-2.5 text-left transition-all duration-150 disabled:opacity-60 ${
                        customThemeActive
                          ? 'border-teal-500 bg-teal-50/40'
                          : 'border-line bg-surface hover:border-line'
                      }`}
                    >
                      <span className="flex overflow-hidden rounded-md border border-black/5">
                        {THEME_KEYS.map((key) => (
                          <span
                            key={key}
                            className="h-7 flex-1"
                            style={{ backgroundColor: customTheme.theme[key] }}
                          />
                        ))}
                      </span>
                      <span className="mt-2 flex items-center justify-between gap-2">
                        <span>
                          <span className="block truncate text-sm font-semibold text-ink">
                            {customTheme.name}
                          </span>
                          <span className="block text-[11px] text-ink-muted">
                            Tema personalizado
                          </span>
                        </span>
                        {customThemeActive && (
                          <Check className="h-4 w-4 shrink-0 text-teal-600" />
                        )}
                      </span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={openCustomThemeEditor}
                      className="rounded-xl border-2 border-dashed border-line p-2.5 text-left transition-colors hover:border-teal-400 hover:bg-teal-50/30"
                    >
                      <span className="flex h-7 items-center justify-center rounded-md border border-dashed border-line text-ink-muted">
                        <Plus className="h-3.5 w-3.5" />
                      </span>
                      <span className="mt-2 block text-sm font-semibold text-ink-soft">
                        Crear tema
                      </span>
                      <span className="block text-[11px] text-ink-muted">
                        Con tus propios colores
                      </span>
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-ink-muted">
                    Los cambios se aplican al instante en el menú y la carta.
                  </p>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => void handleApplyTheme(DEFAULT_MENU_THEME)}
                      disabled={savingMenuTheme || sameMenuTheme(menuTheme, DEFAULT_MENU_THEME)}
                      className="text-sm font-medium text-ink-muted hover:text-ink disabled:opacity-40"
                    >
                      Restablecer
                    </button>
                    <button
                      type="button"
                      onClick={openCustomThemeEditor}
                      className="text-sm font-medium text-teal-700 hover:text-teal-800"
                    >
                      {customTheme ? 'Editar tema personalizado' : 'Crear tema personalizado'}
                    </button>
                  </div>
                </div>

                {menuThemeError && (
                  <p role="alert" className="text-sm text-rose-600">{menuThemeError}</p>
                )}
                {menuThemeNotice && (
                  <p role="status" className="text-sm text-emerald-600">{menuThemeNotice}</p>
                )}
                {themeContrastLow && !customThemeEditorOpen && (
                  <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
                    El texto o los colores principales tienen poco contraste. Probá tonos más oscuros o un fondo más claro.
                  </p>
                )}

                {customThemeEditorOpen && (
                  <div className="space-y-3 rounded-xl border border-line bg-canvas-deep/70 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-ink-soft">
                        {customTheme ? 'Editar tema personalizado' : 'Crear tema personalizado'}
                      </p>
                      <button
                        type="button"
                        onClick={closeCustomThemeEditor}
                        className="text-sm font-medium text-ink-muted hover:text-ink-soft"
                      >
                        Cancelar
                      </button>
                    </div>

                    <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                    <label className="block flex-1">
                      <span className="mb-1 block text-xs font-semibold text-ink-soft">
                        Nombre del tema personalizado
                      </span>
                      <input
                        id="custom-theme-name"
                        type="text"
                        value={customThemeName}
                        onChange={(event) => {
                          setCustomThemeName(event.target.value);
                          setMenuThemeError('');
                          setMenuThemeNotice('');
                        }}
                        placeholder="Ej. Mi café de barrio"
                        maxLength={MAX_CUSTOM_THEME_NAME}
                        className="w-full px-3 py-2 border border-line rounded-lg text-sm"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={handleSaveCustomTheme}
                      disabled={savingMenuTheme}
                      className="inline-flex items-center justify-center gap-2 px-4 py-2 bg-action hover:bg-action disabled:opacity-50 text-white rounded-lg text-sm font-medium"
                    >
                      {savingMenuTheme ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Palette className="w-4 h-4" />
                      )}
                      Guardar y aplicar
                    </button>
                  </div>

                  {customTheme && (
                    <p className="text-xs text-ink-muted">
                      Tema guardado: <span className="font-semibold">{customTheme.name}</span>.
                      Tocá su tarjeta para volver a aplicarlo.
                    </p>
                  )}

                  <div>
                    <p className="mb-2 text-xs font-semibold text-ink-soft">
                      Colores del tema
                    </p>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
                      {THEME_COLOR_FIELDS.map((field) => (
                        <ThemeColorField
                          key={field.key}
                          label={field.label}
                          value={customThemeDraft[field.key]}
                          onChange={(value) => updateThemeColor(field.key, value)}
                        />
                      ))}
                    </div>
                    {draftContrastLow && (
                      <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
                        El texto o los colores principales tienen poco contraste. Probá tonos más oscuros o un fondo más claro.
                      </p>
                    )}
                  </div>

                  <div className="rounded-xl border border-line p-3" style={themeStyle(customThemeDraft)}>
                    <div className="rounded-xl bg-[var(--menu-bg)] p-3">
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <p className="text-[10px] font-bold uppercase tracking-widest text-[var(--menu-muted)]">
                            Vista previa
                          </p>
                          <p className="text-lg font-black text-[var(--menu-text)]">Flat white</p>
                          <p className="text-xs text-[var(--menu-muted)]">
                            Doble espresso y leche texturizada
                          </p>
                        </div>
                        <span className="rounded-full bg-[var(--menu-accent)] px-2.5 py-1 text-[10px] font-bold text-[var(--menu-on-accent)]">
                          Nuevo
                        </span>
                      </div>
                      <div className="mt-3 flex items-center justify-between gap-3 rounded-lg bg-[var(--menu-surface)] p-3">
                        <div>
                          <p className="text-sm font-bold text-[var(--menu-text)]">Café de la casa</p>
                          <p className="text-xs text-[var(--menu-muted)]">Notas de cacao y avellana</p>
                        </div>
                        <span className="inline-flex items-center gap-2">
                          <span className="text-sm font-black text-[var(--menu-text)]">{currencySymbol} 3.200</span>
                          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--menu-primary)] text-[var(--menu-on-primary)]">
                            <Plus className="h-4 w-4" />
                          </span>
                        </span>
                      </div>
                    </div>
                  </div>
                  </div>
                )}

                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-xs text-ink-muted">
                    Los colores se aplican al menú de pedidos y a la carta pública.
                  </p>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    {publicMenuUrl && (
                      <a
                        href={publicMenuUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-sm font-medium text-teal-700 hover:text-teal-800"
                      >
                        Abrir menú de pedidos
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                    {cartaUrl && (
                      <a
                        href={cartaUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-sm font-medium text-teal-700 hover:text-teal-800"
                      >
                        Abrir carta pública
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'menu' && (
          <div className="space-y-4">
            {menuLoadError && (
              <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl flex flex-wrap items-center gap-3">
                <p className="flex-1 text-sm text-rose-700 font-medium min-w-[200px]">
                  {menuLoadError} Revisá tu conexión.
                </p>
                <button
                  type="button"
                  onClick={() => loadMenuData()}
                  className="px-4 py-2 bg-action hover:bg-action text-white rounded-lg text-sm font-medium"
                >
                  Reintentar
                </button>
              </div>
            )}
            <div className="bg-surface rounded-xl border border-line overflow-hidden">
              <SectionHeader
                title={`Categorías${categories.length > 0 ? ` (${categories.length})` : ''}`}
                hint="Agrupan los productos en el QR. Usá las flechas para ordenarlas en el menú."
                action={
                <div className="flex items-center gap-2">
                  {categories.length === 0 && (
                    <button
                      onClick={handleSeedMenu}
                      disabled={seeding}
                      className="inline-flex items-center gap-2 px-3 py-2 bg-surface border border-line hover:bg-canvas-deep text-ink-soft rounded-lg text-sm font-medium transition-all duration-150 disabled:opacity-50"
                    >
                      {seeding ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                      {seeding ? 'Generando…' : 'Ejemplo'}
                    </button>
                  )}
                  <button
                    onClick={() => { setEditingCategory(null); setNewCategoryName(''); setNewCategoryKind('food'); setCategoryError(''); setShowCategoryModal(true); }}
                    className="flex items-center gap-2 px-3 py-2 bg-action hover:bg-action text-white rounded-lg text-sm font-medium transition-all duration-150"
                  >
                    <Plus className="w-4 h-4" />
                    Nueva
                  </button>
                </div>
                }
              />

              <div className="p-4">
                {loading ? (
                  <div className="text-center py-4"><Loader2 className="w-5 h-5 animate-spin mx-auto text-ink-muted" /></div>
                ) : categories.length === 0 ? (
                  <div className="text-center py-6">
                    <p className="text-ink-muted mb-4">No hay categorías</p>
                    <button
                      onClick={handleSeedMenu}
                      disabled={seeding}
                      className="inline-flex items-center gap-2 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-sm font-medium transition-all duration-150 disabled:opacity-50"
                    >
                      {seeding ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                      {seeding ? 'Generando...' : 'Generar Menú Ejemplo'}
                    </button>
                    {seedError && <p className="text-rose-600 text-sm mt-2">{seedError}</p>}
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {categories.map((category, index) => (
                      <div key={category.id} className="flex items-center gap-1.5 px-3 py-2 bg-canvas-deep rounded-lg">
                        <span className="text-sm font-medium text-ink-soft">{category.name}</span>
                        {(category.kind ?? 'food') === 'drink' && (
                          <span className="px-1.5 py-0.5 text-[10px] font-bold rounded-full bg-amber-100 text-amber-700 uppercase tracking-wide">
                            Bebidas
                          </span>
                        )}
                        <div className="flex items-center gap-0.5 ml-1">
                          <button
                            type="button"
                            onClick={() => handleMoveCategory(category.id, -1)}
                            disabled={index === 0 || reorderingCategories}
                            aria-label={`Mover ${category.name} hacia arriba`}
                            title="Mover arriba"
                            className="p-1 text-ink-muted hover:text-indigo-600 disabled:opacity-30 disabled:hover:text-ink-muted"
                          >
                            <ChevronUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMoveCategory(category.id, 1)}
                            disabled={index === categories.length - 1 || reorderingCategories}
                            aria-label={`Mover ${category.name} hacia abajo`}
                            title="Mover abajo"
                            className="p-1 text-ink-muted hover:text-indigo-600 disabled:opacity-30 disabled:hover:text-ink-muted"
                          >
                            <ChevronDown className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <button onClick={() => { setEditingCategory(category); setNewCategoryName(category.name); setNewCategoryKind(category.kind ?? 'food'); setCategoryError(''); setShowCategoryModal(true); }} className="p-1 text-ink-muted hover:text-indigo-600" aria-label={`Editar ${category.name}`}>
                          <Edit3 className="w-3 h-3" />
                        </button>
                        <button
                          onClick={() =>
                            setConfirmAction({
                              kind: 'delete-category',
                              id: category.id,
                              name: category.name,
                            })
                          }
                          className="p-1 text-ink-muted hover:text-rose-600"
                          aria-label={`Eliminar ${category.name}`}
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="bg-surface rounded-xl border border-line overflow-hidden">
              <SectionHeader
                title={`Productos${menuItems.length > 0 ? ` (${menuItems.length})` : ''}`}
                hint="Tocá el tilde para pausar un producto sin borrarlo."
                action={
                <button
                  onClick={() => {
                     if (categories.length === 0) { setConfirmAction({ kind: 'no-categories' }); return; }
                     setEditingItem(null); setNewItemName(''); setNewItemPrice(''); setNewItemCategory(categories[0].id); setNewItemImageUrl(''); setNewItemDescription(''); setNewItemIngredients(''); setNewItemTags([]); setNewItemFeatured(false); setNewItemStock(''); setNewItemScheduleEnabled(false); setNewItemScheduleDays([]); setNewItemScheduleFrom(''); setNewItemScheduleTo(''); setNewItemOptionGroups([]); setImageError(''); setItemError(''); setShowItemModal(true);
                  }}
                  className="flex items-center gap-2 px-3 py-2 bg-action hover:bg-action text-white rounded-lg text-sm font-medium transition-all duration-150"
                >
                  <Plus className="w-4 h-4" />
                  Nuevo producto
                </button>
                }
              />

              <div className="divide-y divide-line-soft">
                {loading ? (
                  <div className="p-6 text-center"><Loader2 className="w-5 h-5 animate-spin mx-auto text-ink-muted" /></div>
                ) : menuItems.length === 0 ? (
                  <div className="p-6 text-center text-ink-muted">No hay productos en el menú</div>
                ) : (
                  categories.map((category) => {
                    const categoryItems = menuItems.filter(i => i.categoryId === category.id);
                    if (categoryItems.length === 0) return null;
                    return (
                      <div key={category.id}>
                        <div className="px-4 py-2 bg-canvas-deep text-sm font-medium text-ink-muted">{category.name}</div>
                        {categoryItems.map((item) => (
                          <div key={item.id} className="p-4 flex items-center justify-between hover:bg-canvas-deep">
                            <div className="flex items-center gap-3 min-w-0">
                              <button onClick={() => handleToggleItemAvailability(item.id, item.available)} className={`w-6 h-6 shrink-0 rounded flex items-center justify-center transition-all duration-150 ${item.available ? 'bg-teal-600 text-white' : 'bg-line text-ink-muted'}`}>
                                <Check className="w-3.5 h-3.5" />
                              </button>
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  {item.featured && <Star className="w-4 h-4 shrink-0 fill-amber-400 text-amber-400" aria-label="Destacado" />}
                                  <p className={`font-medium truncate ${item.available ? 'text-ink' : 'text-ink-muted'}`}>{item.name}</p>
                                </div>
                                <p className="text-sm font-semibold text-indigo-600">{currencySymbol}{item.price.toFixed(2)}</p>
                                {item.tags.length > 0 && (
                                  <div className="flex flex-wrap gap-1 mt-1.5">
                                    {item.tags.slice(0, 4).map((tag) => (
                                      <TagBadge key={tag} meta={resolveTagMeta(tag, customTags)} />
                                    ))}
                                    {item.tags.length > 4 && (
                                      <span className="text-xs text-ink-muted font-medium">+{item.tags.length - 4}</span>
                                    )}
                                  </div>
                                )}
                                {((item.optionGroups?.length ?? 0) > 0 ||
                                  (item.stock !== null && item.stock !== undefined) ||
                                  item.schedule) && (
                                  <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] font-semibold text-ink-muted">
                                    {(item.optionGroups?.length ?? 0) > 0 && (
                                      <span className="inline-flex items-center gap-0.5">
                                        <SlidersHorizontal className="w-3 h-3" />
                                        {item.optionGroups?.length} opciones
                                      </span>
                                    )}
                                    {item.stock !== null && item.stock !== undefined && (
                                      <span className={item.stock === 0 ? 'text-rose-500' : ''}>
                                        Stock: {item.stock}
                                      </span>
                                    )}
                                    {item.schedule && (
                                      <span className="inline-flex items-center gap-0.5">
                                        <CalendarClock className="w-3 h-3" />
                                        {scheduleLabel(item.schedule)}
                                      </span>
                                    )}
                                  </div>
                                )}
                              </div>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                               <button onClick={() => { setEditingItem(item); setNewItemName(item.name); setNewItemPrice(String(item.price)); setNewItemCategory(item.categoryId); setNewItemImageUrl(item.imageUrl ?? ''); setNewItemDescription(item.description ?? ''); setNewItemIngredients(item.ingredients ?? ''); setNewItemTags(item.tags); setNewItemFeatured(item.featured); setNewItemStock(item.stock == null ? '' : String(item.stock)); setNewItemScheduleEnabled(Boolean(item.schedule)); setNewItemScheduleDays(item.schedule?.days ?? []); setNewItemScheduleFrom(item.schedule?.from ?? ''); setNewItemScheduleTo(item.schedule?.to ?? ''); setNewItemOptionGroups(item.optionGroups ?? []); setImageError(''); setItemError(''); setShowItemModal(true); }} className="p-2 text-ink-muted hover:text-indigo-600 hover:bg-indigo-50 rounded-lg">
                                <Edit3 className="w-4 h-4" />
                              </button>
                              <button
                                onClick={() => { setDeleteItemError(''); setDeletingItem(item); }}
                                className="p-2 text-ink-muted hover:text-rose-600 hover:bg-rose-50 rounded-lg"
                                aria-label={`Eliminar ${item.name}`}
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        )}

        {activeTab === 'qrs' && (
          <div className="space-y-4">
            <div className="overflow-hidden rounded-xl border border-line bg-surface">
              <div className="grid gap-0 md:grid-cols-[minmax(0,1fr)_260px]">
                <div className="p-4 sm:p-5">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-50 px-2.5 py-1 text-[10px] font-bold uppercase tracking-widest text-teal-700">
                    <ExternalLink className="h-3 w-3" />
                    Para compartir
                  </span>
                  <h2 className="mt-2 text-lg font-bold text-ink">Carta pública</h2>
                  <p className="mt-1 max-w-xl text-sm text-ink-muted">
                    Para Instagram, WhatsApp o la puerta del local. Muestra el menú actualizado y no permite pedir.
                  </p>
                  <div className="mt-4 flex items-stretch gap-2">
                    <div className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-line bg-canvas-deep px-3 py-2.5">
                      <Link2 className="h-4 w-4 shrink-0 text-ink-muted" />
                      <span className="truncate text-xs text-ink-muted">{cartaUrl || 'Cargando…'}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void copyQrLink(cartaUrl, 'share')}
                      disabled={!cartaUrl}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-action px-3 py-2 text-xs font-semibold text-white hover:bg-action disabled:opacity-50"
                    >
                      {copiedQrKey === 'share' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      {copiedQrKey === 'share' ? 'Copiado' : 'Copiar'}
                    </button>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => { if (cartaUrl) window.open(cartaUrl, '_blank', 'noopener,noreferrer'); }}
                      disabled={!cartaUrl}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-sm font-medium text-ink-soft hover:bg-canvas-deep disabled:opacity-50"
                    >
                      Abrir carta
                      <ExternalLink className="h-3.5 w-3.5" />
                    </button>
                    {publicMenuUrl && (
                      <a
                        href={publicMenuUrl}
                        target="_blank"
                        rel="noreferrer"
                        title="Abre el menú sin mesa, solo para probarlo"
                        className="inline-flex items-center gap-1 text-xs font-semibold text-ink-muted hover:text-ink"
                      >
                        Probar menú
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                </div>
                <div className="flex flex-col items-center justify-center gap-2 border-t border-line-soft bg-canvas-deep p-4 md:border-l md:border-t-0">
                  {shareQr ? (
                    <>
                      {/* eslint-disable-next-line @next/next/no-img-element -- QR generado como data URL; next/image no lo optimiza. */}
                      <img
                        src={shareQr}
                        alt="QR de la carta pública"
                        className="h-32 w-32 rounded-xl border border-line bg-surface p-2"
                      />
                      <button
                        type="button"
                        onClick={() => downloadDataUrl(shareQr, 'carta-qr.png')}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-soft hover:text-ink"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Descargar QR
                      </button>
                    </>
                  ) : (
                    <div className="flex h-32 w-32 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-line bg-surface text-ink-muted">
                      {shareQrLoading ? <Loader2 className="h-5 w-5 animate-spin" /> : <QrCode className="h-6 w-6" />}
                      <span className="text-[11px]">{shareQrLoading ? 'Generando…' : restaurantId ? 'Sin QR' : 'Sin link'}</span>
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="overflow-hidden rounded-xl border border-line bg-surface">
              <SectionHeader
                title={`QR de mesas${tables.length > 0 ? ` (${tables.length})` : ''}`}
                hint="Cada mesa tiene su QR firmado: al escanearlo, el menú abre con la mesa ya elegida."
                action={
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setTableQrsRefresh((value) => value + 1)}
                      disabled={tableQrsLoading || tables.length === 0}
                      className="inline-flex items-center gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-sm font-medium text-ink-soft hover:bg-canvas-deep disabled:opacity-50"
                    >
                      <RefreshCw className={`h-4 w-4 ${tableQrsLoading ? 'animate-spin' : ''}`} />
                      Actualizar
                    </button>
                    <button
                      type="button"
                      onClick={handlePrintAll}
                      disabled={generatingCard || tables.length === 0}
                      className="inline-flex items-center gap-2 rounded-lg bg-action px-3 py-2 text-sm font-medium text-white hover:bg-action disabled:opacity-50"
                    >
                      {generatingCard ? <Loader2 className="h-4 w-4 animate-spin" /> : <Printer className="h-4 w-4" />}
                      Imprimir todas
                    </button>
                  </div>
                }
              />

              <div className="border-b border-line-soft p-3 sm:p-4">
                <div className="flex flex-col gap-2 sm:flex-row">
                  <label className="relative flex-1">
                    <span className="sr-only">Buscar mesa o zona</span>
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
                    <input
                      value={qrSearch}
                      onChange={(event) => setQrSearch(event.target.value)}
                      placeholder="Buscar mesa o zona…"
                      className="w-full rounded-lg border border-line py-2 pl-9 pr-3 text-sm"
                    />
                  </label>
                  <select
                    value={qrZoneFilter}
                    onChange={(event) => setQrZoneFilter(event.target.value)}
                    aria-label="Filtrar por zona"
                    className="rounded-lg border border-line bg-surface px-3 py-2 text-sm sm:w-52"
                  >
                    <option value="">Todas las zonas</option>
                    {qrZoneOptions.map((zone) => (
                      <option key={zone.slug} value={zone.slug}>
                        {zone.name} ({zone.count})
                      </option>
                    ))}
                  </select>
                </div>
                {tables.length > 0 && (
                  <p className="mt-2 text-xs text-ink-muted">
                    {visibleTables.length === tables.length
                      ? `${tables.length} ${tables.length === 1 ? 'mesa' : 'mesas'} listas para imprimir.`
                      : `${visibleTables.length} de ${tables.length} mesas.`}
                  </p>
                )}
              </div>

              <div className="p-3 sm:p-4">
                {loadingTables ? (
                  <p className="flex items-center gap-2 text-sm text-ink-muted">
                    <Loader2 className="h-4 w-4 animate-spin" /> Cargando mesas…
                  </p>
                ) : tables.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-line p-6 text-center">
                    <QrCode className="mx-auto h-8 w-8 text-ink-muted" />
                    <p className="mt-2 font-medium text-ink-soft">Todavía no hay mesas</p>
                    <p className="mt-1 text-sm text-ink-muted">
                      Creá las mesas del salón y cada una va a tener su QR listo para imprimir.
                    </p>
                    <button
                      type="button"
                      onClick={() => setActiveTab('zones')}
                      className="mt-3 inline-flex items-center gap-2 rounded-lg bg-action px-3 py-2 text-sm font-medium text-white hover:bg-action"
                    >
                      <MapPin className="h-4 w-4" />
                      Configurar mesas
                    </button>
                  </div>
                ) : visibleTables.length === 0 ? (
                  <div className="p-6 text-center">
                    <p className="text-sm text-ink-muted">No hay mesas con ese filtro.</p>
                    <button
                      type="button"
                      onClick={() => { setQrSearch(''); setQrZoneFilter(''); }}
                      className="mt-2 text-sm font-semibold text-teal-700 hover:text-teal-800"
                    >
                      Limpiar filtros
                    </button>
                  </div>
                ) : (
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                    {visibleTables.map((table) => {
                      const qrDataUrl = tableQrs[table.id];
                      const zoneName = zoneNameOfTable(table);
                      const menuUrl = table.publicToken
                        ? buildTableMenuUrl(publicOrigin, restaurantId, table.number, table.publicToken)
                        : '';
                      return (
                        <div key={table.id} className="flex flex-col rounded-xl border border-line p-3 transition-colors hover:border-line">
                          <button
                            type="button"
                            onClick={() => openTableQrPreview(table)}
                            title="Ver tarjeta"
                            aria-label={`Ver tarjeta QR de la mesa ${table.number}`}
                            className="group block rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2"
                          >
                            <div className="flex aspect-square items-center justify-center rounded-lg bg-canvas-deep p-3">
                              {qrDataUrl ? (
                                // eslint-disable-next-line @next/next/no-img-element -- QR generado como data URL; next/image no lo optimiza.
                                <img
                                  src={qrDataUrl}
                                  alt={`QR de ${zoneName} · Mesa ${table.number}`}
                                  className="h-full w-full bg-surface transition-opacity group-hover:opacity-80"
                                />
                              ) : (
                                <div className="flex flex-col items-center gap-2 text-ink-muted">
                                  {tableQrsLoading ? <Loader2 className="h-6 w-6 animate-spin" /> : <QrCode className="h-6 w-6" />}
                                  <span className="text-xs">{tableQrsLoading ? 'Generando…' : 'Sin QR'}</span>
                                </div>
                              )}
                            </div>
                          </button>
                          <div className="mt-3 flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="font-bold text-ink">Mesa {table.number}</p>
                              <p className="truncate text-xs text-ink-muted">{zoneName}</p>
                            </div>
                            <button
                              type="button"
                              onClick={() => { if (menuUrl) window.open(menuUrl, '_blank', 'noopener,noreferrer'); }}
                              disabled={!menuUrl}
                              title="Abrir menú de la mesa"
                              aria-label={`Abrir menú de la mesa ${table.number}`}
                              className="shrink-0 rounded-lg p-2 text-ink-muted hover:bg-canvas-deep hover:text-ink-soft disabled:opacity-40"
                            >
                              <ExternalLink className="h-4 w-4" />
                            </button>
                          </div>
                          <div className="mt-auto grid grid-cols-2 gap-1.5 pt-3">
                            <button
                              type="button"
                              onClick={() => { void downloadTableQr(table); }}
                              disabled={!qrDataUrl}
                              title="Descargar tarjeta PNG"
                              aria-label={`Descargar tarjeta QR de la mesa ${table.number}`}
                              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-action py-2 text-xs font-medium text-white hover:bg-action disabled:opacity-50"
                            >
                              <Download className="h-3.5 w-3.5" />
                              Descargar
                            </button>
                            <button
                              type="button"
                              onClick={() => printTableQr(table)}
                              disabled={!qrDataUrl}
                              title="Imprimir tarjeta"
                              aria-label={`Imprimir tarjeta QR de la mesa ${table.number}`}
                              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-line bg-surface py-2 text-xs font-medium text-ink-soft hover:bg-canvas-deep disabled:opacity-50"
                            >
                              <Printer className="h-3.5 w-3.5" />
                              Imprimir
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
                {tableQrsError && (
                  <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    <p className="min-w-0 flex-1">{tableQrsError}</p>
                    <button
                      type="button"
                      onClick={() => { setTableQrsError(''); setTableQrsRefresh((value) => value + 1); }}
                      className="shrink-0 rounded-md bg-surface px-2 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                    >
                      Reintentar
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
            </div>
          </div>
        )}
      </div>

      {qrPreviewTable && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-overlay p-4 backdrop-blur-sm"
          role="presentation"
          onClick={() => setQrPreviewTableId(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="qr-preview-title"
            className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-xl bg-surface shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="sticky top-0 flex items-start justify-between gap-3 border-b border-line-soft bg-surface p-4">
              <div>
                <h3 id="qr-preview-title" className="font-bold text-ink">
                  Mesa {qrPreviewTable.number} · {qrPreviewZoneName}
                </h3>
                <p className="text-xs text-ink-muted">Tarjeta lista para plastificar</p>
              </div>
              <button
                type="button"
                onClick={() => setQrPreviewTableId(null)}
                aria-label="Cerrar vista previa"
                className="rounded-lg p-1.5 text-ink-muted hover:bg-canvas-deep hover:text-ink-soft"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="p-5">
              <TableCardPreview
                restaurantName={brandingName}
                logoUrl={brandingLogo}
                qrDataUrl={qrPreviewQr}
                zoneName={qrPreviewZoneName}
                tableNumber={qrPreviewTable.number}
              />
              <div className="mt-4 flex items-center gap-2 rounded-lg border border-line bg-canvas-deep px-3 py-2">
                <span className="min-w-0 flex-1 truncate text-xs text-ink-muted">
                  {qrPreviewUrl || 'Link no disponible'}
                </span>
                <button
                  type="button"
                  onClick={() => void copyQrLink(qrPreviewUrl, qrPreviewTable.id)}
                  disabled={!qrPreviewUrl}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-surface px-2 py-1.5 text-xs font-semibold text-ink-soft hover:text-ink disabled:opacity-50"
                >
                  {copiedQrKey === qrPreviewTable.id ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedQrKey === qrPreviewTable.id ? 'Copiado' : 'Copiar'}
                </button>
              </div>
              <div className="mt-3 grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => { if (qrPreviewUrl) window.open(qrPreviewUrl, '_blank', 'noopener,noreferrer'); }}
                  disabled={!qrPreviewUrl}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-line bg-surface py-2.5 text-sm font-medium text-ink-soft hover:bg-canvas-deep disabled:opacity-50"
                >
                  <ExternalLink className="h-4 w-4" />
                  Abrir
                </button>
                <button
                  type="button"
                  onClick={() => { void downloadTableQr(qrPreviewTable); }}
                  disabled={!qrPreviewQr}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-line bg-surface py-2.5 text-sm font-medium text-ink-soft hover:bg-canvas-deep disabled:opacity-50"
                >
                  <Download className="h-4 w-4" />
                  PNG
                </button>
                <button
                  type="button"
                  onClick={() => printTableQr(qrPreviewTable)}
                  disabled={!qrPreviewQr}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-600 py-2.5 text-sm font-medium text-white hover:bg-teal-700 disabled:opacity-50"
                >
                  <Printer className="h-4 w-4" />
                  Imprimir
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showZoneModal && (
        <Dialog
          open
          onClose={() => setShowZoneModal(false)}
          labelledBy="zone-modal-title"
          className="bg-surface rounded-xl w-full max-w-md overflow-hidden shadow-2xl"
        >
            <div className="flex items-center justify-between p-4 border-b border-line-soft">
              <h3 id="zone-modal-title" className="text-base font-bold text-ink">{editingZone ? 'Editar Zona' : 'Nueva Zona'}</h3>
              <button onClick={() => setShowZoneModal(false)} aria-label="Cerrar" className="p-1.5 text-ink-muted hover:text-ink-soft rounded-lg"><X className="w-5 h-5" /></button>
            </div>
            <div className="p-4">
              <label className="block text-sm font-medium text-ink-soft mb-2">Nombre de la Zona</label>
              <input type="text" value={newZoneName} onChange={(e) => setNewZoneName(e.target.value)} placeholder="Ej: Terraza VIP" className="w-full px-3 py-2.5 border border-line rounded-lg" autoFocus />
              {zoneError && <p className="text-sm text-rose-600 mt-2">{zoneError}</p>}
            </div>
            <div className="flex gap-3 p-4 bg-canvas-deep">
              <button onClick={() => setShowZoneModal(false)} className="flex-1 py-2.5 bg-surface border border-line text-ink-soft rounded-lg font-medium hover:bg-canvas-deep">Cancelar</button>
              <button onClick={handleSaveZone} disabled={submittingZone} className="flex-1 py-2.5 bg-teal-600 text-white rounded-lg font-medium hover:bg-teal-700 disabled:opacity-50">{submittingZone ? 'Guardando...' : 'Guardar'}</button>
            </div>
        </Dialog>
      )}

      {showCategoryModal && (
        <Dialog
          open
          onClose={() => setShowCategoryModal(false)}
          labelledBy="category-modal-title"
          className="bg-surface rounded-xl w-full max-w-md overflow-hidden shadow-2xl"
        >
            <div className="flex items-center justify-between p-4 border-b border-line-soft">
              <h3 id="category-modal-title" className="text-base font-bold text-ink">{editingCategory ? 'Editar Categoría' : 'Nueva Categoría'}</h3>
              <button onClick={() => setShowCategoryModal(false)} aria-label="Cerrar" className="p-1.5 text-ink-muted hover:text-ink-soft rounded-lg"><X className="w-5 h-5" /></button>
            </div>
            <div className="p-4 space-y-4">
              <div>
                <label className="block text-sm font-medium text-ink-soft mb-2">Nombre de la Categoría</label>
                <input type="text" value={newCategoryName} onChange={(e) => setNewCategoryName(e.target.value)} placeholder="Ej: Pizzas, Bebidas" className="w-full px-3 py-2.5 border border-line rounded-lg" autoFocus />
              </div>
              <button
                type="button"
                onClick={() => setNewCategoryKind((k) => (k === 'drink' ? 'food' : 'drink'))}
                aria-pressed={newCategoryKind === 'drink'}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg border text-sm font-medium transition-all duration-150 ${
                  newCategoryKind === 'drink'
                    ? 'bg-amber-50 border-amber-300 text-amber-700'
                    : 'bg-surface border-line text-ink-muted hover:bg-canvas-deep'
                }`}
              >
                <span>Es categoría de bebidas</span>
                <span className={`w-9 h-5 rounded-full relative transition-colors ${newCategoryKind === 'drink' ? 'bg-amber-500' : 'bg-line'}`}>
                  <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-surface shadow transition-all ${newCategoryKind === 'drink' ? 'left-[18px]' : 'left-0.5'}`} />
                </span>
              </button>
              <p className="text-xs text-ink-muted -mt-2">Las bebidas aparecen con checkbox en Cocina (se entregan primero).</p>
              {categoryError && <p className="text-sm text-rose-600">{categoryError}</p>}
            </div>
            <div className="flex gap-3 p-4 bg-canvas-deep">
              <button onClick={() => setShowCategoryModal(false)} className="flex-1 py-2.5 bg-surface border border-line text-ink-soft rounded-lg font-medium hover:bg-canvas-deep">Cancelar</button>
              <button onClick={handleSaveCategory} disabled={submittingCategory} className="flex-1 py-2.5 bg-indigo-600 text-white rounded-lg font-medium hover:bg-indigo-700 disabled:opacity-50">{submittingCategory ? 'Guardando...' : 'Guardar'}</button>
            </div>
        </Dialog>
      )}

      {showItemModal && (
        <Dialog
          open
          onClose={() => setShowItemModal(false)}
          labelledBy="item-modal-title"
          className="bg-surface rounded-xl w-full max-w-2xl overflow-y-auto max-h-[90vh] shadow-2xl"
        >
            <div className="flex items-center justify-between p-4 border-b border-line-soft sticky top-0 bg-surface">
              <h3 id="item-modal-title" className="text-base font-bold text-ink">{editingItem ? 'Editar producto' : 'Nuevo producto'}</h3>
              <button onClick={() => setShowItemModal(false)} aria-label="Cerrar" className="p-1.5 text-ink-muted hover:text-ink-soft rounded-lg"><X className="w-5 h-5" /></button>
            </div>
            <div className="p-4 space-y-4">
              <div>
                <label className="block text-sm font-medium text-ink-soft mb-2">Nombre del producto</label>
                <input type="text" value={newItemName} onChange={(e) => setNewItemName(e.target.value)} placeholder="Ej: Pizza Muzzarella" className="w-full px-3 py-2.5 border border-line rounded-lg" autoFocus />
              </div>
              <div>
                <label className="block text-sm font-medium text-ink-soft mb-2">Precio</label>
                <div className="relative">
                  <DollarSign className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-muted" />
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="0.01"
                    value={newItemPrice}
                    onChange={(e) => {
                      setNewItemPrice(e.target.value);
                      if (itemError) setItemError('');
                    }}
                    placeholder="0"
                    className="w-full pl-9 pr-3 py-2.5 border border-line rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-ink-soft mb-2">Categoría</label>
                <select value={newItemCategory} onChange={(e) => setNewItemCategory(e.target.value)} className="w-full px-3 py-2.5 border border-line rounded-lg">
                  {categories.map((cat) => (<option key={cat.id} value={cat.id}>{cat.name}</option>))}
                </select>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="item-stock" className="block text-sm font-medium text-ink-soft mb-2">
                    Stock (opcional)
                  </label>
                  <input
                    id="item-stock"
                    type="number"
                    inputMode="numeric"
                    min="0"
                    step="1"
                    value={newItemStock}
                    onChange={(e) => setNewItemStock(e.target.value)}
                    placeholder="Sin límite"
                    className="w-full px-3 py-2.5 border border-line rounded-lg"
                  />
                  <p className="mt-1 text-xs text-ink-muted">
                    Vacío = sin límite. Se descuenta con cada pedido.
                  </p>
                </div>

                <div className="rounded-lg border border-line p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-medium text-ink-soft">Disponibilidad horaria</p>
                      <p className="text-xs text-ink-muted">Días y horario para venderlo.</p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={newItemScheduleEnabled}
                      onClick={() => setNewItemScheduleEnabled((value) => !value)}
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                        newItemScheduleEnabled ? 'bg-teal-600' : 'bg-line'
                      }`}
                    >
                      <span
                        className={`inline-block h-5 w-5 rounded-full bg-surface shadow transition-transform ${
                          newItemScheduleEnabled ? 'translate-x-5' : 'translate-x-0.5'
                        }`}
                      />
                    </button>
                  </div>

                  {newItemScheduleEnabled && (
                    <div className="mt-3 space-y-3">
                      <div className="flex flex-wrap gap-1.5">
                        {SCHEDULE_DAYS.map((day) => {
                          const active = newItemScheduleDays.includes(day.value);
                          return (
                            <button
                              key={day.value}
                              type="button"
                              aria-pressed={active}
                              onClick={() =>
                                setNewItemScheduleDays((prev) =>
                                  active
                                    ? prev.filter((value) => value !== day.value)
                                    : [...prev, day.value],
                                )
                              }
                              className={`rounded-md border px-2.5 py-1 text-xs font-semibold transition-colors ${
                                active
                                  ? 'settings-tab-active'
                                  : 'border-line bg-surface text-ink-muted hover:bg-canvas-deep'
                              }`}
                            >
                              {day.label}
                            </button>
                          );
                        })}
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <label className="block">
                          <span className="mb-1 block text-[11px] font-semibold text-ink-muted">Desde</span>
                          <input
                            type="time"
                            value={newItemScheduleFrom}
                            onChange={(e) => setNewItemScheduleFrom(e.target.value)}
                            className="w-full px-2.5 py-1.5 border border-line rounded-lg text-sm"
                          />
                        </label>
                        <label className="block">
                          <span className="mb-1 block text-[11px] font-semibold text-ink-muted">Hasta</span>
                          <input
                            type="time"
                            value={newItemScheduleTo}
                            onChange={(e) => setNewItemScheduleTo(e.target.value)}
                            className="w-full px-2.5 py-1.5 border border-line rounded-lg text-sm"
                          />
                        </label>
                      </div>
                      <p className="text-[11px] text-ink-muted">
                        Sin días marcados = todos los días. Sin horas = todo el día.
                      </p>
                    </div>
                  )}
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-ink-soft mb-2">Descripción</label>
                <textarea value={newItemDescription} onChange={(e) => setNewItemDescription(e.target.value)} placeholder="Ej: Salsa de tomate, muzzarella y albahaca fresca" rows={3} className="w-full px-3 py-2.5 border border-line rounded-lg resize-none" />
              </div>
              <div>
                <label className="block text-sm font-medium text-ink-soft mb-2">Ingredientes</label>
                <textarea value={newItemIngredients} onChange={(e) => setNewItemIngredients(e.target.value)} placeholder="Ej: Tomate, muzzarella, albahaca. Contiene gluten y lactosa." rows={2} className="w-full px-3 py-2.5 border border-line rounded-lg resize-none" />
                <p className="text-xs text-ink-muted mt-1">Se muestra en el detalle del producto para clientes con alergias o restricciones.</p>
              </div>
              <div>
                <label className="block text-sm font-medium text-ink-soft mb-2">Etiquetas</label>
                <div className="flex flex-wrap gap-2">
                  {PREDEFINED_TAGS.map((tag) => (
                    <button
                      key={tag.key}
                      type="button"
                      onClick={() => toggleItemTag(tag.key)}
                      aria-pressed={newItemTags.includes(tag.key)}
                      className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-all duration-150 ${
                        newItemTags.includes(tag.key)
                          ? 'bg-amber-500 border-amber-500 text-white'
                          : 'bg-surface border-line text-ink-muted hover:bg-canvas-deep'
                      }`}
                    >
                      {tag.icon} {tag.label}
                    </button>
                  ))}
                  {customTags.map((tag) => (
                    <button
                      key={tag.id}
                      type="button"
                      onClick={() => toggleItemTag(tag.id)}
                      aria-pressed={newItemTags.includes(tag.id)}
                      className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-all duration-150 ${
                        newItemTags.includes(tag.id)
                          ? 'bg-amber-500 border-amber-500 text-white'
                          : 'bg-surface border-line text-ink-muted hover:bg-canvas-deep'
                      }`}
                    >
                      {tag.icon ?? '🏷️'} {tag.label}
                    </button>
                  ))}
                </div>
                <p className="text-xs text-ink-muted mt-2">Podés crear más etiquetas en la pestaña «Etiquetas».</p>
              </div>
              {menuStyle === 'photos' && (
                <div>
                  <label className="block text-sm font-medium text-ink-soft mb-2">Foto del producto</label>
                  {newItemImageUrl ? (
                    <div className="flex items-center gap-3">
                      {/* eslint-disable-next-line @next/next/no-img-element -- vista previa local (object URL/data URL); next/image no aplica. */}
                      <img src={newItemImageUrl} alt="Vista previa de la foto del producto" className="w-20 h-20 object-cover rounded-lg border border-line" />
                      <button
                        type="button"
                        onClick={() => setNewItemImageUrl('')}
                        className="px-3 py-2 bg-rose-50 hover:bg-rose-100 text-rose-600 rounded-lg text-sm font-medium transition-colors"
                      >
                        Quitar foto
                      </button>
                    </div>
                  ) : (
                    <label className="flex flex-col items-center justify-center gap-1 border-2 border-dashed border-line rounded-lg py-6 cursor-pointer hover:border-teal-400 hover:bg-teal-50/40 transition-colors">
                      <ImagePlus className="w-6 h-6 text-ink-muted" />
                      <span className="text-sm font-medium text-ink-soft">Subir una imagen</span>
                      <span className="text-xs text-ink-muted">JPG o PNG · se optimiza automáticamente</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="sr-only"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          handleImageChange(file);
                        }}
                      />
                    </label>
                  )}
                  <p className="text-xs text-ink-muted mt-2">
                    Para que se vea mejor: foto horizontal de 1200×800 px (3:2) o 1280×720 px (16:9), con el producto centrado. Las fotos verticales o cuadradas se recortan.
                  </p>
                  {imageError && <p className="text-sm text-rose-600 mt-2">{imageError}</p>}
                </div>
              )}
              <button
                type="button"
                onClick={() => setNewItemFeatured(!newItemFeatured)}
                aria-pressed={newItemFeatured}
                className={`w-full flex items-center justify-center gap-2 py-2.5 rounded-lg border text-sm font-semibold transition-all duration-150 ${
                  newItemFeatured
                    ? 'bg-amber-50 border-amber-300 text-amber-700'
                    : 'bg-surface border-line text-ink-muted hover:bg-canvas-deep'
                }`}
              >
                <Star className={`w-4 h-4 ${newItemFeatured ? 'fill-amber-400 text-amber-400' : ''}`} />
                {newItemFeatured ? 'Destacado del chef' : 'Marcar como recomendado'}
              </button>

              <div className="rounded-lg border border-line p-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-medium text-ink-soft">Extras</p>
                    <p className="text-xs text-ink-muted">
                      Opcionales: el cliente puede elegir uno, varios o ninguno.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={addOptionGroup}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-1.5 text-xs font-semibold text-teal-700 hover:bg-teal-100"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Extras
                  </button>
                </div>

                {newItemOptionGroups.length === 0 ? (
                  <p className="mt-2 text-xs text-ink-muted">Sin extras.</p>
                ) : (
                  <div className="mt-3 space-y-3">
                    {newItemOptionGroups.map((group) => (
                      <div key={group.id} className="rounded-lg border border-line bg-canvas-deep/70 p-3">
                        <div className="flex items-center gap-2">
                          <input
                            value={group.name}
                            onChange={(e) => updateOptionGroup(group.id, { name: e.target.value })}
                            placeholder="Ej. Tamaño"
                            className="flex-1 px-2.5 py-1.5 border border-line rounded-lg text-sm bg-surface"
                          />
                          <button
                            type="button"
                            onClick={() => removeOptionGroup(group.id)}
                            aria-label="Eliminar grupo"
                            className="p-1.5 text-ink-muted hover:text-rose-600 hover:bg-rose-50 rounded-lg"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>

                        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-ink-soft">
                          <span className="text-ink-muted">Máximo por pedido:</span>
                          <input
                            type="number"
                            min={1}
                            max={group.options.length}
                            value={group.maxSelections}
                            onChange={(e) =>
                              updateOptionGroup(group.id, {
                                maxSelections: Math.max(
                                  1,
                                  Math.min(
                                    group.options.length,
                                    Number(e.target.value) || 1,
                                  ),
                                ),
                              })
                            }
                            className="w-14 rounded-lg border border-line bg-surface px-2 py-1 text-xs"
                          />
                          <span className="text-ink-muted">opciones (puede no elegir ninguna)</span>
                        </div>

                        <div className="mt-2 space-y-1.5">
                          {group.options.map((option) => (
                            <div key={option.id} className="flex items-center gap-2">
                              <input
                                value={option.name}
                                onChange={(e) =>
                                  updateOption(group.id, option.id, { name: e.target.value })
                                }
                                placeholder="Ej. Grande"
                                className="min-w-0 flex-1 px-2.5 py-1.5 border border-line rounded-lg text-sm bg-surface"
                              />
                              <div className="relative w-28 shrink-0">
                                <DollarSign className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-ink-muted" />
                                <input
                                  type="number"
                                  min="0"
                                  step="0.01"
                                  value={option.priceDelta}
                                  onChange={(e) =>
                                    updateOption(group.id, option.id, {
                                      priceDelta: Math.max(0, Number(e.target.value) || 0),
                                    })
                                  }
                                  className="w-full pl-7 pr-2 py-1.5 border border-line rounded-lg text-sm bg-surface"
                                />
                              </div>
                              <button
                                type="button"
                                onClick={() => removeOption(group.id, option.id)}
                                disabled={group.options.length <= 1}
                                aria-label="Eliminar opción"
                                className="p-1.5 text-ink-muted hover:text-rose-600 hover:bg-rose-50 rounded-lg disabled:opacity-30"
                              >
                                <X className="w-4 h-4" />
                              </button>
                            </div>
                          ))}
                        </div>

                        <button
                          type="button"
                          onClick={() => addOption(group.id)}
                          className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-900"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Opción
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {itemError && <p className="text-sm text-rose-600">{itemError}</p>}
            </div>
            <div className="flex gap-3 p-4 bg-canvas-deep sticky bottom-0">
              <button onClick={() => setShowItemModal(false)} className="flex-1 py-2.5 bg-surface border border-line text-ink-soft rounded-lg font-medium hover:bg-canvas-deep">Cancelar</button>
              <button onClick={handleSaveItem} disabled={submittingItem} className="flex-1 py-2.5 bg-indigo-600 text-white rounded-lg font-medium hover:bg-indigo-700 disabled:opacity-50">{submittingItem ? 'Guardando...' : 'Guardar'}</button>
            </div>
        </Dialog>
      )}

      {showTagModal && (
        <Dialog
          open
          onClose={() => setShowTagModal(false)}
          labelledBy="tag-modal-title"
          className="bg-surface rounded-xl w-full max-w-md overflow-hidden shadow-2xl"
        >
            <div className="flex items-center justify-between p-4 border-b border-line-soft">
              <h3 id="tag-modal-title" className="text-base font-bold text-ink">{editingTag ? 'Editar Etiqueta' : 'Nueva Etiqueta'}</h3>
              <button onClick={() => setShowTagModal(false)} aria-label="Cerrar" className="p-1.5 text-ink-muted hover:text-ink-soft rounded-lg"><X className="w-5 h-5" /></button>
            </div>
            <div className="p-4 space-y-4">
              <div>
                <label className="block text-sm font-medium text-ink-soft mb-2">Nombre</label>
                <input type="text" value={newTagLabel} onChange={(e) => setNewTagLabel(e.target.value)} placeholder="Ej: Sin gluten certificado" maxLength={50} className="w-full px-3 py-2.5 border border-line rounded-lg" autoFocus />
              </div>
              <div>
                <label className="block text-sm font-medium text-ink-soft mb-2">Ícono (emoji, opcional)</label>
                <input type="text" value={newTagIcon} onChange={(e) => setNewTagIcon(e.target.value)} placeholder="Ej: 🥜" maxLength={4} className="w-24 px-3 py-2.5 border border-line rounded-lg text-center text-lg" />
              </div>
              <div>
                <label className="block text-sm font-medium text-ink-soft mb-2">Color</label>
                <select value={newTagTone} onChange={(e) => setNewTagTone(e.target.value)} className="w-full px-3 py-2.5 border border-line rounded-lg">
                  {TAG_TONES.map((tone) => (
                    <option key={tone.value} value={tone.value}>{tone.label}</option>
                  ))}
                </select>
              </div>
              <div className="flex items-center gap-2 text-sm text-ink-muted">
                <span>Vista previa:</span>
                <TagBadge meta={{ key: 'preview', label: newTagLabel.trim() || 'Tu etiqueta', icon: newTagIcon.trim() || '🏷️', tone: TAG_TONES.find(t => t.value === newTagTone)?.value ?? 'stone' }} />
              </div>
              {tagError && <p className="text-sm text-rose-600">{tagError}</p>}
            </div>
            <div className="flex gap-3 p-4 bg-canvas-deep">
              <button onClick={() => setShowTagModal(false)} className="flex-1 py-2.5 bg-surface border border-line text-ink-soft rounded-lg font-medium hover:bg-canvas-deep">Cancelar</button>
              <button onClick={handleSaveTag} disabled={submittingTag} className="flex-1 py-2.5 bg-amber-500 text-white rounded-lg font-medium hover:bg-amber-600 disabled:opacity-50">{submittingTag ? 'Guardando...' : 'Guardar'}</button>
            </div>
        </Dialog>
      )}

      {deletingItem && (
        <Dialog
          open
          onClose={() => !deletingItemBusy && setDeletingItem(null)}
          labelledBy="delete-item-title"
          dismissible={!deletingItemBusy}
          className="bg-surface rounded-xl w-full max-w-sm overflow-hidden shadow-2xl"
        >
            <div className="flex items-start gap-3 p-4">
              <div className="w-9 h-9 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                <Trash2 className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3 id="delete-item-title" className="text-base font-bold text-ink">Eliminar producto</h3>
                <p className="text-sm text-ink-muted mt-1">
                  ¿Eliminar «{deletingItem.name}» del menú? Esta acción no se puede deshacer.
                </p>
              </div>
            </div>
            {deleteItemError && <p className="px-4 pb-3 text-sm text-rose-600">{deleteItemError}</p>}
            <div className="flex gap-3 p-4 bg-canvas-deep">
              <button
                type="button"
                onClick={() => setDeletingItem(null)}
                disabled={deletingItemBusy}
                className="flex-1 py-2.5 bg-surface border border-line text-ink-soft rounded-lg font-medium hover:bg-canvas-deep disabled:opacity-50"
                autoFocus
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleDeleteItem}
                disabled={deletingItemBusy}
                className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 bg-rose-600 text-white rounded-lg font-medium hover:bg-rose-700 disabled:opacity-50"
              >
                {deletingItemBusy && <Loader2 className="w-4 h-4 animate-spin" />}
                {deletingItemBusy ? 'Eliminando…' : 'Eliminar'}
              </button>
            </div>
        </Dialog>
      )}

      {confirmCopy && (
        <ConfirmDialog
          open
          title={confirmCopy.title}
          message={confirmCopy.message}
          confirmLabel={confirmCopy.confirmLabel}
          danger={confirmCopy.danger}
          hideCancel={confirmCopy.hideCancel}
          onCancel={() => setConfirmAction(null)}
          onConfirm={handleConfirmAction}
        />
      )}

      {revealedStaffPassword && (
        <Dialog
          open
          onClose={() => setRevealedStaffPassword(null)}
          labelledBy="staff-password-title"
          className="w-full max-w-md overflow-hidden rounded-2xl bg-surface shadow-2xl"
        >
            <div className="flex items-start justify-between gap-3 border-b border-line-soft p-5">
              <div className="flex min-w-0 items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
                  <KeyRound className="h-5 w-5" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <h2 id="staff-password-title" className="text-lg font-bold text-ink">
                    Contraseña nueva de {revealedStaffPassword.name}
                  </h2>
                  <p className="mt-1 truncate text-xs text-ink-muted">{revealedStaffPassword.email}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRevealedStaffPassword(null)}
                aria-label="Cerrar"
                className="shrink-0 rounded-lg p-1.5 text-ink-muted transition-colors hover:bg-canvas-deep hover:text-ink-soft"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5">
              <div className="rounded-xl border-2 border-amber-300 bg-amber-50 px-4 py-4 text-center">
                <p className="text-[11px] font-bold uppercase tracking-widest text-amber-700">
                  Copiala ahora y compartila
                </p>
                <p className="mt-2 select-all break-all font-mono text-2xl font-bold tracking-wider text-ink">
                  {revealedStaffPassword.password}
                </p>
              </div>
              <p className="mt-3 text-xs text-ink-muted">
                Por seguridad no se vuelve a mostrar. Se cerraron sus sesiones abiertas.
              </p>
            </div>

            <div className="flex gap-2 p-5 pt-0">
              <button
                type="button"
                onClick={() => void handleCopyRevealedPassword()}
                className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-line bg-surface px-3 py-2.5 text-sm font-semibold text-ink-soft transition-colors hover:bg-canvas-deep"
              >
                {copiedRevealedPassword ? (
                  <Check className="h-4 w-4 text-teal-600" />
                ) : (
                  <Copy className="h-4 w-4" />
                )}
                {copiedRevealedPassword ? '¡Copiada!' : 'Copiar contraseña'}
              </button>
              <button
                type="button"
                onClick={() => setRevealedStaffPassword(null)}
                className="flex-1 rounded-xl bg-teal-600 px-3 py-2.5 text-sm font-bold text-white transition-colors hover:bg-teal-700"
              >
                Listo
              </button>
            </div>
        </Dialog>
      )}
    </div>
  );
}

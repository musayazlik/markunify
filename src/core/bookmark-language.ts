/**
 * The language bookmarks are named and organised in: folder names, bookmark
 * titles and the new folders AI sorting creates. It is set apart from the
 * language of Markunify's own pages (shared/i18n.ts), so the panel can be in
 * English while the bookmarks are named in Turkish, or the other way round.
 * Texts written for the user to read (reasons, summaries) stay in the panel
 * language. Pure logic, unit tested.
 */

/** Languages offered for bookmarks, with their names in their own language. A model writes far more; these cover most users. */
export const BOOKMARK_LANGUAGES = {
  tr: 'Türkçe',
  en: 'English',
  de: 'Deutsch',
  fr: 'Français',
  es: 'Español',
  it: 'Italiano',
  pt: 'Português',
  nl: 'Nederlands',
  pl: 'Polski',
  ru: 'Русский',
  uk: 'Українська',
  ar: 'العربية',
  fa: 'فارسی',
  hi: 'हिन्दी',
  ja: '日本語',
  ko: '한국어',
  zh: '中文',
} as const;

export type BookmarkLanguageCode = keyof typeof BOOKMARK_LANGUAGES;
/** `ui`: the panel language. `keep`: each folder and bookmark keeps the language it is in. */
export type BookmarkLanguage = 'ui' | 'keep' | BookmarkLanguageCode;

export const DEFAULT_BOOKMARK_LANGUAGE: BookmarkLanguage = 'ui';

export const isBookmarkLanguage = (value: unknown): value is BookmarkLanguage =>
  value === 'ui' || value === 'keep' || (typeof value === 'string' && Object.hasOwn(BOOKMARK_LANGUAGES, value));

/**
 * The language to ask the model for, e.g. "tr" or "en-US"; undefined when
 * every name keeps its own language.
 */
export function namingLanguage(choice: BookmarkLanguage, uiLanguage: string): string | undefined {
  if (choice === 'keep') return undefined;
  if (choice === 'ui') return uiLanguage || 'en';
  return choice;
}

/** How a prompt names the language: "Türkçe (tr)", or the code alone for one not in the list. */
export function languageLabel(code: string): string {
  const base = code.toLowerCase().split(/[-_]/)[0] ?? '';
  const name = (BOOKMARK_LANGUAGES as Record<string, string>)[base];
  return name ? `${name} (${code})` : code;
}

/** The rule a naming prompt adds for new folder names and titles. */
export function nameLanguageRule(language: string | undefined, what = 'names'): string {
  return language
    ? `Write ${what} in the language ${languageLabel(language)}; translate existing ones into it where needed (proper names and product names stay as they are).`
    : `Keep the language of the existing ${what}.`;
}

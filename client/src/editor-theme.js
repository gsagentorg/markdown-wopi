// Monaco's built-in vs/vs-dark themes style `emphasis` as italic (and `strong` as bold) but
// they have no rule for the GFM strikethrough token this app adds in markdown-grammar-guard.js.
// These themes inherit the built-ins and only add that one token style. The CJK italic problem is
// separate: the CJK fallback face has no real italic, and the workbench sets
// `font-synthesis: none` at :root, so workbench.css re-enables style synthesis inside
// `.monaco-editor` only.
const RULES = [{ token: 'emphasis.strikethrough', fontStyle: 'strikethrough' }];

export const EDITOR_THEME_NAMES = { light: 'wopi-vs', dark: 'wopi-vs-dark' };

export const EDITOR_THEMES = {
  light: { base: 'vs', inherit: true, rules: RULES, colors: {} },
  dark: { base: 'vs-dark', inherit: true, rules: RULES, colors: {} },
};

export function editorThemeName(dark) {
  return dark ? EDITOR_THEME_NAMES.dark : EDITOR_THEME_NAMES.light;
}

export function registerEditorThemes(monaco) {
  monaco.editor.defineTheme(EDITOR_THEME_NAMES.light, EDITOR_THEMES.light);
  monaco.editor.defineTheme(EDITOR_THEME_NAMES.dark, EDITOR_THEMES.dark);
  return EDITOR_THEME_NAMES;
}

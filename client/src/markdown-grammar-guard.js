// Monaco's markdown grammar opens an HTML tag state on any `<` followed by word chars:
//
//   [/<(\w+)(\-|\w)*/, { token: 'tag', next: '@tag.$1' }]
//
// Math notes are full of comparison lines such as `$a_1<a_2$`, `-1<y_{k+1}<y_k<1` and
// `|x|<1`, and those lines have no
// `>` at all, so the tag state never pops and everything below loses markdown highlighting.
// The grammar's own comment says it cannot back up one character, so we guard the rule instead:
// only enter the tag state when a `>` actually closes it on the same line.
import { language as markdownGrammar } from 'monaco-editor/languages/definitions/markdown/markdown.js';

const GUARD = /<([a-zA-Z][\w-]*)(?=[^>\n]*>)/;
// Exact upstream source of the unguarded opener. Matching it by identity means a Monaco upgrade
// that rewrites the rule makes this report replaced: 0 instead of silently patching nothing.
const UNGUARDED_OPENER = /<(\w+)(\-|\w)*/.source;

export function patchMarkdownGrammar(grammar = markdownGrammar) {
  const t = grammar?.tokenizer;
  if (!t || !Array.isArray(t.html)) return { patched: false, replaced: 0, reason: 'no html state' };
  if (grammar.__wopiAngleGuard) return { patched: false, replaced: 0, reason: 'already patched' };
  let replaced = 0;
  t.html = t.html.map((rule) => {
    const head = Array.isArray(rule) ? rule[0] : null;
    if (head instanceof RegExp && head.source === UNGUARDED_OPENER) {
      replaced += 1;
      return [GUARD, { cases: { '@empty': { token: 'tag', next: '@tag.$1' }, '@default': { token: 'tag', next: '@tag.$1' } } }];
    }
    return rule;
  });
  if (replaced > 0) grammar.__wopiAngleGuard = true;
  return { patched: replaced > 0, replaced, reason: replaced > 0 ? 'ok' : 'upstream rule not found' };
}


// Upstream's markdown grammar has no GFM strikethrough rule: `~~text~~` tokenises as plain text,
// so the theme has nothing to decorate. Insert one next to the emphasis rules, before them so a
// struck range is not split up by the single-asterisk rule. Content excludes backslashes and
// tildes, and @escapes keeps escaped characters intact; a single `~` and `~~~` fences are
// untouched because the opener requires exactly two tildes followed by a non-tilde.
const STRIKETHROUGH_RULE = [/~~([^\\~]|@escapes)+~~/, 'emphasis.strikethrough'];
const EMPHASIS_RULE = String.raw`\*([^\\*]|@escapes)+\*`;

export function patchMarkdownStrikethrough(grammar = markdownGrammar) {
  const t = grammar?.tokenizer;
  if (!t || !Array.isArray(t.linecontent)) return { patched: false, inserted: 0, reason: 'no linecontent state' };
  if (grammar.__wopiStrikethrough) return { patched: false, inserted: 0, reason: 'already patched' };
  const index = t.linecontent.findIndex((rule) => Array.isArray(rule) && rule[0] instanceof RegExp && rule[0].source === EMPHASIS_RULE);
  if (index < 0) return { patched: false, inserted: 0, reason: 'upstream emphasis rule not found' };
  t.linecontent.splice(index, 0, STRIKETHROUGH_RULE);
  grammar.__wopiStrikethrough = true;
  return { patched: true, inserted: 1, reason: 'ok' };
}

export function registerSafeMarkdownTokens(monaco) {
  const result = patchMarkdownGrammar();
  const strikethrough = patchMarkdownStrikethrough();
  // Mutating the shared grammar is enough for the lazy loader; setting the provider keeps it
  // correct if the language was already registered before this module ran.
  monaco.languages.setMonarchTokensProvider('markdown', markdownGrammar);
  return { ...result, strikethrough };
}

export const angleGuard = GUARD;
export { markdownGrammar as language };


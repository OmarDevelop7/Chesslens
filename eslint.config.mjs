// Report-only lint. Nothing here gates a commit yet: every rule that would fail the build is set
// to "warn", so this measures the codebase instead of blocking the work in progress on it.
// When the phases are done the same file is the gate: promote the rules to "error", no rewriting.
//
// The limits are the brief's: 40-line functions (hard cap 50), complexity 10, depth 3, 300-line
// files. max-lines is 300 with comments and blanks skipped, because a well-commented file is not
// a long one.
import js from '@eslint/js';

const NODE_GLOBALS = {
  require: 'readonly', module: 'readonly', exports: 'readonly', process: 'readonly', __dirname: 'readonly',
  console: 'readonly', Buffer: 'readonly', setTimeout: 'readonly', clearTimeout: 'readonly', setInterval: 'readonly',
  clearInterval: 'readonly', fetch: 'readonly', URL: 'readonly', AbortController: 'readonly', TextEncoder: 'readonly',
  TextDecoder: 'readonly', globalThis: 'readonly', structuredClone: 'readonly',
};

const PAGE_GLOBALS = {
  window: 'readonly', document: 'readonly', navigator: 'readonly', location: 'readonly', localStorage: 'readonly',
  requestAnimationFrame: 'readonly', cancelAnimationFrame: 'readonly', ResizeObserver: 'readonly', Worker: 'readonly',
  Audio: 'readonly', Image: 'readonly', getComputedStyle: 'readonly', CustomEvent: 'readonly', fetch: 'readonly',
};

const SHARED_RULES = {
  // The brief's numbers, as warnings until the phases are finished.
  complexity: ['warn', 10],
  'max-depth': ['warn', 3],
  'max-lines': ['warn', { max: 300, skipBlankLines: true, skipComments: true }],
  'max-lines-per-function': ['warn', { max: 50, skipBlankLines: true, skipComments: true }],
  'max-params': ['warn', 4],
  'no-magic-numbers': ['warn', { ignore: [-1, 0, 1, 2, 100], ignoreArrayIndexes: true, enforceConst: true }],
  'no-unused-vars': ['warn', { args: 'none', caughtErrors: 'none' }],
  'no-console': ['warn', { allow: ['error', 'warn', 'log'] }],
  eqeqeq: ['warn', 'smart'],
  'no-var': 'off',            // the page scripts are deliberately classic scripts for now
  'prefer-const': 'warn',
  'no-shadow': 'warn',
};

// Report-only means report-only: the recommended set arrives with its rules at "error", which would
// fail a run today. Demoting them keeps the same rules and the same findings, at warning level.
const demote = rules => Object.fromEntries(Object.entries(rules).map(([name, value]) =>
  [name, Array.isArray(value) ? ['warn', ...value.slice(1)] : value === 'error' ? 'warn' : value]));

export default [
  { ignores: ['node_modules/**', 'dist/**', 'engine/**', 'app/engine/**', 'app/vendor/**', '**/*.min.js'] },
  { ...js.configs.recommended, rules: demote(js.configs.recommended.rules) },
  {
    files: ['**/*.js'],
    languageOptions: { ecmaVersion: 2023, sourceType: 'commonjs', globals: NODE_GLOBALS },
    rules: SHARED_RULES,
  },
  {
    // The renderer is ES modules now, so it is parsed as one. The two files that are still classic
    // scripts are the vendor chess.js (ignored) and the page's own two: they keep the script mode.
    files: ['app/app.js', 'app/clui.js', 'app/js/**/*.js'],
    languageOptions: { sourceType: 'module', ecmaVersion: 2023, globals: { ...PAGE_GLOBALS, ...NODE_GLOBALS } },
    rules: SHARED_RULES,
  },
  {
    // implib is the import normalizer, served to the page as a classic script from src/.
    files: ['implib.js'],
    languageOptions: { sourceType: 'script', globals: { ...PAGE_GLOBALS, ...NODE_GLOBALS } },
    rules: { ...SHARED_RULES, 'no-undef': 'off' },
  },
  {
    // This config file is an ES module; the app itself is not.
    files: ['**/*.mjs'],
    languageOptions: { ecmaVersion: 2023, sourceType: 'module', globals: NODE_GLOBALS },
  },
  {
    files: ['test/**/*.js'],
    rules: { 'max-lines': 'off', 'max-lines-per-function': 'off', 'no-magic-numbers': 'off' },
  },
];

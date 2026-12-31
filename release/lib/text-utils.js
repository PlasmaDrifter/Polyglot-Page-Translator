/**
 * Polyglot Page Translator
 * Text utilities, script detectors, and DOM filtering helpers
 */

// Tags that should NEVER be translated
const IGNORED_TAGS = new Set([
  'SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE',
  'PRE', 'CODE', 'KBD', 'SAMP', 'VAR',
  'TEXTAREA', 'INPUT', 'SELECT', 'OPTION',
  'AUDIO', 'VIDEO', 'CANVAS', 'SVG', 'MATH',
  'IFRAME', 'OBJECT', 'EMBED', 'BUTTON', 'TIME'
]);

// Unicode script regex ranges for fast script classification
const SCRIPT_PATTERNS = {
  hiragana: /[\u3040-\u309f]/,            // Japanese Hiragana
  katakana: /[\u30a0-\u30ff]/,            // Japanese Katakana
  hangul: /[\uac00-\ud7af\u1100-\u11ff]/, // Korean Hangul
  cjk: /[\u4e00-\u9fff\u3400-\u4dbf]/,    // Chinese characters (also used in Japanese kanji)
  cyrillic: /[\u0400-\u04ff]/,            // Russian, Ukrainian, Bulgarian, Serbian, etc.
  arabic: /[\u0600-\u06ff\u0750-\u077f]/, // Arabic, Persian, Urdu
  hebrew: /[\u0590-\u05ff]/,              // Hebrew, Yiddish
  greek: /[\u0370-\u03ff]/,               // Greek
  devanagari: /[\u0900-\u097f]/,          // Hindi, Marathi, Nepali, Sanskrit
  bengali: /[\u0980-\u09ff]/,             // Bengali, Assamese
  gurmukhi: /[\u0a00-\u0a7f]/,            // Punjabi
  gujarati: /[\u0a80-\u0aff]/,            // Gujarati
  oriya: /[\u0b00-\u0b7f]/,               // Odia
  tamil: /[\u0b80-\u0bff]/,               // Tamil
  telugu: /[\u0c00-\u0c7f]/,              // Telugu
  kannada: /[\u0c80-\u0cff]/,             // Kannada
  malayalam: /[\u0d00-\u0d7f]/,           // Malayalam
  sinhala: /[\u0d80-\u0dff]/,             // Sinhala
  thai: /[\u0e00-\u0e7f]/,                // Thai
  lao: /[\u0e80-\u0eff]/,                 // Lao
  tibetan: /[\u0f00-\u0fff]/,             // Tibetan
  myanmar: /[\u1000-\u109f]/,             // Myanmar (Burmese)
  georgian: /[\u10a0-\u10ff]/,            // Georgian
  ethiopic: /[\u1200-\u137f]/,            // Amharic, Tigrinya
  armenian: /[\u0530-\u058f]/,            // Armenian
  khmer: /[\u1780-\u17ff]/                // Khmer
};

const SCRIPT_CODE_MAP = [
  ['hiragana', 'ja'],
  ['katakana', 'ja'],
  ['hangul', 'ko'],
  ['cjk', 'zh'],
  ['cyrillic', 'ru'],
  ['arabic', 'ar'],
  ['hebrew', 'he'],
  ['greek', 'el'],
  ['devanagari', 'hi'],
  ['bengali', 'bn'],
  ['gurmukhi', 'pa'],
  ['gujarati', 'gu'],
  ['oriya', 'or'],
  ['tamil', 'ta'],
  ['telugu', 'te'],
  ['kannada', 'kn'],
  ['malayalam', 'ml'],
  ['sinhala', 'si'],
  ['thai', 'th'],
  ['lao', 'lo'],
  ['tibetan', 'bo'],
  ['myanmar', 'my'],
  ['georgian', 'ka'],
  ['ethiopic', 'am'],
  ['armenian', 'hy'],
  ['khmer', 'km']
];

/**
 * Checks if a string contains any letter from a non-Latin script.
 */
function hasNonLatinLetter(text) {
  if (!text) return false;
  return /\p{L}/u.test(text.replace(/\p{Script=Latin}/gu, ''));
}

/**
 * Checks if a string contains accented or extended non-ASCII Latin letters.
 */
function hasNonAsciiLatinLetter(text) {
  if (!text) return false;
  const nonAscii = text.replace(/[\x00-\x7F]/g, '');
  return nonAscii.length > 0 && /\p{Script=Latin}/u.test(nonAscii);
}

/**
 * Quick heuristic to check if text contains non-Latin scripts
 */
function detectScriptHint(text) {
  if (!text) return null;
  for (const [script, code] of SCRIPT_CODE_MAP) {
    if (SCRIPT_PATTERNS[script].test(text)) return code;
  }
  return null;
}

// High-confidence, uniquely English words that do not collide with common
// function words in Spanish, French, German, Portuguese, Italian, Dutch, Nordic,
// Polish, or Turkish.
const EN_UNIQUE_WORDS = new Set([
  'the', 'and', 'that', 'with', 'this', 'from', 'they', 'them', 'their', 'theirs',
  'there', 'these', 'those', 'which', 'what', 'when', 'where', 'while', 'whose',
  'whom', 'would', 'could', 'should', 'about', 'after', 'before', 'because',
  'between', 'during', 'without', 'against', 'through', 'though', 'although',
  'however', 'have', 'been', 'were', 'your', 'yours', 'just', 'know', 'knew',
  'known', 'think', 'thought', 'really', 'actually', 'very', 'every', 'always',
  'never', 'already', 'maybe', 'probably', 'definitely', 'usually', 'something',
  'anything', 'everything', 'nothing', 'someone', 'anyone', 'everyone', 'people',
  'things', 'other', 'others', 'another', 'same', 'such', 'both', 'each', 'much',
  'many', 'some', 'only', 'good', 'great', 'make', 'makes', 'made', 'making',
  'going', 'doing', 'getting', 'looking', 'being', 'having', 'saying', 'trying',
  'using', 'wanted', 'need', 'needed', 'does', 'doesn', 'didn', 'wasn', 'weren',
  'isn', 'aren', 'haven', 'hasn', 'wouldn', 'couldn', 'shouldn', 'right', 'might',
  'must', 'since', 'until', 'again', 'into', 'onto', 'upon', 'than', 'then',
  'here', 'well', 'like', 'used', 'different', 'better', 'worse', 'worst',
  'pretty', 'little', 'quite', 'enough', 'either', 'neither', 'whether', 'unless',
  'rather', 'almost', 'often', 'sometimes', 'perhaps', 'anyway', 'instead',
  'please', 'thanks', 'thank', 'agree', 'point', 'sense', 'yeah', 'yep', 'nope',
  'okay'
]);

// English-only contractions (apostrophe normalized to ASCII ')
const EN_CONTRACTIONS = new Set([
  "i'm", "it's", "don't", "doesn't", "didn't", "can't", "won't", "isn't",
  "aren't", "wasn't", "weren't", "haven't", "hasn't", "hadn't", "wouldn't",
  "couldn't", "shouldn't", "you're", "we're", "they're", "that's", "there's",
  "what's", "who's", "here's", "let's", "i've", "you've", "we've", "they've",
  "i'll", "you'll", "we'll", "they'll", "i'd", "you'd", "we'd", "they'd",
  "he's", "she's"
]);

// High-frequency Latin-script non-English function words / greetings that
// signal text should be verified by the translation engine rather than skipped.
const FOREIGN_LATIN_MARKERS = new Set([
  // Spanish
  'que', 'para', 'pero', 'esta', 'este', 'esto', 'estos', 'estas', 'ese', 'esa',
  'eso', 'muy', 'por', 'una', 'uno', 'unos', 'unas', 'hay', 'todo', 'todos',
  'toda', 'todas', 'nada', 'algo', 'aqui', 'bien', 'quiero', 'tengo', 'estoy',
  'como', 'porque', 'tambien', 'hola', 'gracias', 'entiendo', 'gusta', 'encanta',
  'voy', 'puedo', 'puede', 'tienen', 'tiene', 'hacer', 'estamos', 'bueno', 'buena',
  'ahora', 'despues', 'antes', 'siempre', 'nunca', 'mucho', 'mucha', 'muchos',
  'muchas', 'sobre', 'entre', 'cuando', 'donde', 'quien', 'adios', 'es',
  // French
  'qui', 'quoi', 'pour', 'avec', 'dans', 'vous', 'nous', 'elle', 'elles', 'ils',
  'mais', 'une', 'des', 'les', 'sont', 'tres', 'suis', 'etes', 'bonjour', 'merci',
  'bonsoir', 'salut', 'demain', 'hier', 'toujours', 'jamais', 'aussi', 'comme',
  'parce', 'alors', 'donc', 'chez', 'sous', 'vers', 'cette', 'cet', 'ces',
  'votre', 'notre', 'leur', 'leurs', 'tout', 'tous', 'toute', 'toutes', 'rien',
  'quel', 'quelle', 'peut', 'faut', 'faire', 'vraiment', 'beaucoup',
  "c'est", "n'est", "qu'il", "qu'on", "j'ai", "d'un", "d'une", "l'on", "s'il",
  "j'aime", "qu'est", "d'accord",
  // German
  'nicht', 'auch', 'aber', 'oder', 'wenn', 'weil', 'dass', 'eine', 'einen',
  'einem', 'einer', 'eines', 'das', 'dem', 'ist', 'sind', 'und', 'ich', 'wir',
  'sie', 'mit', 'von', 'auf', 'aus', 'bei', 'nach', 'zum', 'zur', 'sehr', 'noch',
  'schon', 'nur', 'wie', 'doch', 'danke', 'hallo', 'bitte', 'heute', 'morgen',
  'immer', 'etwas', 'nichts', 'kein', 'keine', 'keinen', 'mein', 'dein', 'sein',
  'ihr', 'unser', 'euer', 'dieser', 'diese', 'dieses', 'diesem', 'diesen',
  'ordnung', 'kann', 'wird', 'werden', 'wurde', 'haben', 'habe', 'gibt', 'geht',
  'bist', 'seid',
  // Italian
  'sono', 'che', 'gli', 'della', 'dello', 'delle', 'degli', 'dei', 'nella',
  'nello', 'nelle', 'negli', 'molto', 'molta', 'tutto', 'tutti', 'anche', 'dove',
  'quando', 'sempre', 'ciao', 'grazie', 'prego', 'presto', 'bene', 'questo',
  'questa', 'questi', 'queste', 'quello', 'quella', 'siamo', 'siete', 'avere',
  'hanno', 'fatto', 'cosa', 'perche', 'dopo', 'prima', 'senza', 'sopra', 'sotto',
  'miei', 'tuoi', 'suoi', 'nostro', 'vostro',
  // Portuguese
  'nao', 'voce', 'voces', 'umas', 'muito', 'muita', 'muitos', 'muitas', 'isso',
  'isto', 'aquilo', 'tudo', 'esse', 'essa', 'esses', 'essas', 'pelo', 'pela',
  'sao', 'obrigado', 'obrigada', 'ola', 'hoje', 'ontem', 'agora', 'tambem',
  'entao', 'onde', 'quem', 'fazer', 'pode', 'podem', 'tenho', 'estou', 'estao',
  'meu', 'minha', 'seu', 'sua', 'dele', 'dela', 'ainda', 'mais', 'menos',
  'coisa', 'jeito', 'gente',
  // Dutch
  'het', 'een', 'niet', 'voor', 'ook', 'maar', 'naar', 'hij', 'zij', 'wij', 'jij',
  'jullie', 'mijn', 'jouw', 'zijn', 'onze', 'deze', 'welke', 'waar', 'wanneer',
  'waarom', 'omdat', 'heel', 'zeer', 'goed', 'slecht', 'orde', 'graag', 'dank',
  'bedankt', 'gewoon', 'echt', 'altijd', 'nooit', 'iets', 'niets', 'alles',
  'moet', 'kunnen', 'hebben', 'heeft', 'worden', 'wordt', 'aan', 'uit', 'bij',
  // Nordic (Swedish / Norwegian / Danish)
  'och', 'att', 'det', 'inte', 'ikke', 'med', 'jag', 'jeg', 'ett', 'eller',
  'godt', 'dig', 'mig', 'varfor', 'hvorfor', 'hvad', 'hvordan', 'mycket',
  'meget', 'aldrig', 'alltid', 'allting', 'nagon', 'ingen', 'skal', 'vil',
  // Polish
  'jest', 'nie', 'ale', 'jak', 'tylko', 'oraz', 'jako', 'dla', 'bardzo', 'teraz',
  'tutaj', 'gdzie', 'kiedy', 'dlaczego', 'wszystko', 'dobry', 'dziekuje',
  'prosze', 'czy', 'tez', 'moze', 'mam', 'masz', 'juz', 'przez', 'przed', 'przy',
  // Turkish
  'bir', 'icin', 'olan', 'gibi', 'daha', 'yok', 'cok', 'nasil', 'neden', 'nerede',
  'simdi', 'burada', 'hersey', 'evet', 'hayir', 'tesekkur', 'degil', 'bunu',
  'bunun', 'sana', 'bana', 'benim', 'senin', 'onun', 'bizim'
]);

/**
 * Conservative client-side check to see if text is already in the target language.
 * Optimized to avoid false skips of non-English Latin-script and mixed-language text.
 */
function isLikelyTargetLanguage(text, targetLang = 'en', scriptHint = null) {
  if (!text || typeof text !== 'string') return false;
  const target = (targetLang || 'en').toLowerCase().split('-')[0];

  // If a non-target language or script hint was detected, never skip
  if (scriptHint) {
    const hintBase = String(scriptHint).toLowerCase().split('-')[0];
    if (hintBase && hintBase !== target) return false;
  }

  if (target === 'en') {
    // Never skip text containing any non-Latin letter or non-ASCII Latin diacritic
    if (hasNonLatinLetter(text) || hasNonAsciiLatinLetter(text)) return false;

    const normalized = text.toLowerCase().replace(/[\u2018\u2019\u02BC]/g, "'");
    const words = normalized.match(/[a-z]+(?:'[a-z]+)?/g) || [];
    if (words.length === 0) return true;

    // Single words are never safely skipped here
    if (words.length === 1) return false;

    const uniqueEnHits = new Set();
    let hasContraction = false;

    for (const w of words) {
      if (FOREIGN_LATIN_MARKERS.has(w)) {
        return false;
      }
      if (EN_CONTRACTIONS.has(w)) {
        hasContraction = true;
        uniqueEnHits.add(w);
      } else if (EN_UNIQUE_WORDS.has(w)) {
        uniqueEnHits.add(w);
      }
    }

    const hitCount = uniqueEnHits.size;

    // Short 2-3 word phrases: require strong uniquely-English evidence
    if (words.length <= 3) {
      return hitCount >= 2 || hasContraction;
    }

    // Longer text: require both multiple distinct English words and sufficient ratio
    return (hitCount >= 2 || hasContraction) && (hitCount / words.length) >= 0.15;
  }

  return false;
}

/**
 * Normalizes a domain pattern for comparison (lowercase, strips protocol/path/wildcard).
 */
function normalizeDomain(domain) {
  return String(domain || '')
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, '')
    .replace(/\/.*$/, '')
    .replace(/:\d+$/, '')
    .replace(/^\*\./, '');
}

/**
 * Checks whether a hostname matches any domain entry (exact or subdomain match).
 */
function matchesDomainList(hostname, domains) {
  const host = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || !Array.isArray(domains) || domains.length === 0) return false;
  return domains.some(domain => {
    const clean = normalizeDomain(domain);
    return Boolean(clean) && (host === clean || host.endsWith(`.${clean}`));
  });
}

/**
 * Detects localhost, .local, loopback, and private LAN/self-hosted webapp hosts.
 */
function isLocalOrPrivateHost(hostname) {
  const host = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host.startsWith('fe80:') ||
    host.startsWith('fc') ||
    host.startsWith('fd')
  ) {
    return true;
  }

  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const a = Number(ipv4[1]);
    const b = Number(ipv4[2]);
    const c = Number(ipv4[3]);
    const d = Number(ipv4[4]);
    if (a <= 255 && b <= 255 && c <= 255 && d <= 255) {
      if (a === 127 || a === 10 || a === 0) return true;
      if (a === 192 && b === 168) return true;
      if (a === 172 && b >= 16 && b <= 31) return true;
      if (a === 169 && b === 254) return true;
    }
  }

  return false;
}

/**
 * Normalizes text for translation queries and cache keys
 */
function normalizeText(text) {
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * Normalizes text for comparing whether a translation actually changed the source string.
 */
function normalizeComparableText(text) {
  return String(text || '')
    .replace(/[\u2018\u2019\u02BC]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * Normalizes a #rgb or #rrggbb hex color string to lowercase #rrggbb, or returns null.
 */
function normalizeHexColor(raw) {
  if (typeof raw !== 'string') return null;
  let clean = raw.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    clean = clean.split('').map(c => c + c).join('');
  }
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  return `#${clean.toLowerCase()}`;
}

/**
 * Converts a hex color string to an rgba() CSS value, falling back to default yellow if invalid.
 */
function hexToRgba(hex, alpha = 0.18) {
  const normalized = normalizeHexColor(hex);
  if (!normalized) return `rgba(234, 179, 8, ${alpha})`;
  const num = parseInt(normalized.slice(1), 16);
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Checks whether an element or any of its parents has translate="no" or class="notranslate"
 */
function isElementExcluded(el) {
  if (!el || el.nodeType !== Node.ELEMENT_NODE) return false;

  const tagUpper = typeof el.tagName === 'string' ? el.tagName.toUpperCase() : '';
  if (IGNORED_TAGS.has(tagUpper)) return true;
  if (el.namespaceURI === 'http://www.w3.org/2000/svg' || el.namespaceURI === 'http://www.w3.org/1998/Math/MathML') return true;
  if (el.getAttribute && el.getAttribute('translate') === 'no') return true;
  if (el.classList && el.classList.contains('notranslate')) return true;
  if (el.getAttribute && el.getAttribute('data-polyglot-ignore') !== null) return true;
  if (el.isContentEditable) return true;

  // Check closest excluded ancestor (include svg/math because inline SVG nodes use lowercase tagName;
  // allow Reddit post/body permalinks under /r/.../comments/ and /user/.../comments/ while keeping profile/subreddit links excluded)
  const excludedAncestor = el.closest && el.closest('svg, math, pre, code, kbd, samp, script, style, textarea, input, select, button, time, a[href*="/user/"]:not([href*="/comments/"]):not([slot="title"]):not([slot="text-body"]), a[href*="/u/"]:not([href*="/comments/"]):not([slot="title"]):not([slot="text-body"]), a[href*="/r/"]:not([href*="/comments/"]):not([slot="title"]):not([slot="text-body"]), [slot*="meta" i], [slot*="author" i], [slot*="avatar" i], [slot*="header" i]:not([slot*="post-content" i]), [slot*="credit" i], [slot*="action" i], [slot*="flair" i], [data-testid*="author"], [data-testid*="timestamp"], [data-testid*="reaction" i], [data-reaction], [data-reactions], .author, .reactionsBar, .reactionsBar-link, .reactionSummary, .reactions, .reaction-bar, .reaction-list, .reaction-summary, .reaction-tooltip, .reaction-users, [class*="reactionsBar" i], [class*="reaction-bar" i], [class*="reactions-bar" i], [class*="reaction-list" i], [class*="reactions-list" i], [class*="reactionList" i], [class*="reaction-summary" i], [class*="reactionSummary" i], [class*="reaction-tooltip" i], [class*="reactionTooltip" i], [class*="reaction-users" i], [class*="reactionUsers" i], faceplate-hovercard, shreddit-comment-author-meta, shreddit-post-author-meta, a[rel="author"], [itemprop="author"], .username, .user-name, .byline, [translate="no"], .notranslate, [data-polyglot-ignore], [role="button"], [role="toolbar"], [role="menu"], [role="menubar"], [role="menuitem"], [role="tablist"], [role="tab"], [role="tooltip"]');
  return Boolean(excludedAncestor);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    IGNORED_TAGS,
    SCRIPT_PATTERNS,
    hasNonLatinLetter,
    hasNonAsciiLatinLetter,
    detectScriptHint,
    isLikelyTargetLanguage,
    normalizeDomain,
    matchesDomainList,
    isLocalOrPrivateHost,
    normalizeText,
    normalizeComparableText,
    normalizeHexColor,
    hexToRgba,
    isElementExcluded
  };
}

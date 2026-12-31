/**
 * Polyglot Page Translator - Content Script
 * Traverses DOM, extracts translatable blocks and mixed-container inline runs,
 * applies translations (in-place or bilingual), tracks multi-language statistics,
 * and supports dynamic DOM mutations.
 */

(() => {
  // Prevent double injection
  if (window.__polyglotInjected) return;
  window.__polyglotInjected = true;

  // State
  let isTranslating = false;
  let isPageTranslated = false;
  let currentTargetLang = 'en';
  let currentDisplayMode = 'replace'; // 'replace' | 'bilingual'
  let showTranslationIndicator = true;
  let showPageProgressPill = true;
  let translationIndicatorStyle = 'dot-large'; // 'none' | 'dot-large' | 'dot-small' | 'brackets' | 'arrows' | 'bar' | 'highlight'
  let translationIndicatorColor = '#eab308';
  let elementIdCounter = 0;
  let translateRunId = 0;
  let activeProgressDone = 0;
  let activeProgressTotal = 0;
  let isSendingDynamicBatch = false;
  let progressPillEl = null;
  let progressShowTimer = null;
  let progressHideTimer = null;
  let autoTranslateTimer = null;

  const ALL_INDICATOR_CLASSES = [
    'polyglot-indicator-dot-large',
    'polyglot-indicator-dot-small',
    'polyglot-indicator-brackets',
    'polyglot-indicator-arrows',
    'polyglot-indicator-bar',
    'polyglot-indicator-highlight'
  ];
  const INDICATOR_EDGE_HIDE_START = 'polyglot-edge-hide-start';
  const INDICATOR_EDGE_HIDE_END = 'polyglot-edge-hide-end';

  // Track translated units: id -> { element, parentElement, runNodes, isWrapped, originalChildNodes, originalText, displayMode, injectedNode }
  const trackedUnits = new Map();
  const languageStats = {};
  let totalTranslatedCount = 0;

  function applyIndicatorStyle(color) {
    const validColor = normalizeHexColor(color);
    if (!validColor) return;
    document.documentElement.style.setProperty('--polyglot-dot-color', validColor);
    document.documentElement.style.setProperty('--polyglot-highlight-bg', hexToRgba(validColor, 0.18));
    document.documentElement.style.setProperty('--polyglot-hover-tint', hexToRgba(validColor, 0.12));
  }

  function getIndicatorClass(style) {
    switch (style) {
      case 'none': return '';
      case 'dot-small': return 'polyglot-indicator-dot-small';
      case 'brackets': return 'polyglot-indicator-brackets';
      case 'arrows': return 'polyglot-indicator-arrows';
      case 'bar': return 'polyglot-indicator-bar';
      case 'highlight': return 'polyglot-indicator-highlight';
      case 'dot-large':
      default:
        return 'polyglot-indicator-dot-large';
    }
  }

  function formatProgressLabel() {
    if (activeProgressTotal <= 1) return 'Translating...';
    const currentStep = Math.min(activeProgressDone + 1, activeProgressTotal);
    return `Translating ${currentStep}/${activeProgressTotal}...`;
  }

  function mountOrUpdateProgressPill() {
    if (!showPageProgressPill || !document.body) return;
    const prevApplying = isApplyingMutations;
    isApplyingMutations = true;
    try {
      if (!progressPillEl || !progressPillEl.isConnected) {
        const pill = document.createElement('div');
        pill.id = 'polyglot-progress-pill';
        pill.setAttribute('translate', 'no');
        pill.setAttribute('role', 'status');
        pill.setAttribute('aria-live', 'polite');

        const dot = document.createElement('span');
        dot.className = 'polyglot-progress-dot';
        dot.setAttribute('aria-hidden', 'true');

        const text = document.createElement('span');
        text.className = 'polyglot-progress-text';
        text.textContent = formatProgressLabel();

        pill.appendChild(dot);
        pill.appendChild(text);
        document.body.appendChild(pill);
        progressPillEl = pill;
        // Force style flush so opacity transition animates smoothly
        requestAnimationFrame(() => {
          if (progressPillEl === pill) {
            pill.classList.add('is-visible');
          }
        });
      } else {
        progressPillEl.classList.remove('is-hiding');
        progressPillEl.classList.add('is-visible');
        const text = progressPillEl.querySelector('.polyglot-progress-text');
        if (text) text.textContent = formatProgressLabel();
      }
    } finally {
      isApplyingMutations = prevApplying;
    }
  }

  function scheduleProgressPill() {
    clearTimeout(progressHideTimer);
    progressHideTimer = null;
    if (!showPageProgressPill || activeProgressTotal <= 0) return;

    if (progressPillEl && progressPillEl.isConnected) {
      mountOrUpdateProgressPill();
      return;
    }

    if (progressShowTimer !== null) return;
    progressShowTimer = setTimeout(() => {
      progressShowTimer = null;
      if ((isTranslating || isSendingDynamicBatch) && activeProgressTotal > 0 && showPageProgressPill) {
        mountOrUpdateProgressPill();
      }
    }, 150);
  }

  function hideProgressPill(immediate = false) {
    clearTimeout(progressShowTimer);
    progressShowTimer = null;
    clearTimeout(progressHideTimer);
    progressHideTimer = null;

    if (!progressPillEl) return;
    const pill = progressPillEl;

    if (immediate) {
      const prevApplying = isApplyingMutations;
      isApplyingMutations = true;
      try {
        pill.remove();
      } finally {
        isApplyingMutations = prevApplying;
      }
      progressPillEl = null;
      return;
    }

    pill.classList.remove('is-visible');
    pill.classList.add('is-hiding');
    progressHideTimer = setTimeout(() => {
      progressHideTimer = null;
      const prevApplying = isApplyingMutations;
      isApplyingMutations = true;
      try {
        if (pill.parentNode) pill.remove();
      } finally {
        isApplyingMutations = prevApplying;
      }
      if (progressPillEl === pill) {
        progressPillEl = null;
      }
    }, 180);
  }

  let mutationObserver = null;
  let mutationTimeout = null;
  let isApplyingMutations = false;
  let isTranslatingNewNodes = false;

  // Tags that represent phrasing/inline styling content
  const INLINE_TAGS = new Set([
    'A', 'SPAN', 'B', 'I', 'STRONG', 'EM', 'U', 'S', 'SMALL', 'MARK',
    'SUB', 'SUP', 'TIME', 'ABBR', 'CITE', 'Q', 'DFN', 'BDI', 'BDO'
  ]);

  // Block level tags that define structural boundaries
  const BLOCK_TAGS = new Set([
    'P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
    'LI', 'BLOCKQUOTE', 'ARTICLE', 'SECTION',
    'TD', 'TH', 'DD', 'DT', 'FIGCAPTION', 'SUMMARY',
    'DIV', 'HEADER', 'FOOTER', 'MAIN', 'ASIDE', 'NAV',
    'TABLE', 'THEAD', 'TBODY', 'TFOOT', 'TR', 'UL', 'OL', 'DL',
    'FORM', 'FIELDSET', 'FIGURE'
  ]);

  // Semantic prose containers where inline phrasing tags (<strong>, <em>) form one sentence
  const PROSE_TAGS = new Set([
    'P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
    'LI', 'BLOCKQUOTE', 'DD', 'DT', 'FIGCAPTION', 'SUMMARY'
  ]);

  const CHILD_BLOCK_SELECTOR = 'p, div, h1, h2, h3, h4, h5, h6, li, blockquote, table, section, article, ul, ol, header, footer, aside, nav, form, fieldset, figure';

  const BOILERPLATE_SELECTOR = [
    'nav',
    'svg',
    'math',
    '[role="navigation"]',
    '[role="toolbar"]',
    '[role="menu"]',
    '[role="menubar"]',
    '[role="menuitem"]',
    '[role="tablist"]',
    '[role="tab"]',
    '[role="tooltip"]',
    'button',
    '[role="button"]',
    'time',
    '.sidebar',
    '#header',
    '.header-container',
    '.vector-menu',
    '#mw-navigation',
    '.mw-editsection',
    // Reddit-specific navigation and boilerplate components
    'reddit-header',
    'reddit-header-large',
    'shreddit-nav',
    'reddit-sidebar-nav',
    'reddit-recent-pages',
    'reddit-breadcrumbs',
    'reddit-pills',
    // Reddit flairs, tags, badges, and metadata
    'shreddit-post-flair',
    '[data-testid*="post-flair"]',
    '[aria-label*="flair" i]',
    '.flair',
    '.badge',
    '[data-testid*="subreddit-name"]',
    // Reddit metadata slots
    '[slot*="meta" i]',
    '[slot*="author" i]',
    '[slot*="avatar" i]',
    '[slot*="credit" i]',
    '[slot*="header" i]:not([slot*="post-content" i])',
    '[slot*="action" i]',
    '[slot*="flair" i]',
    '[slot*="byline" i]',
    // Reddit author and user components/links
    'shreddit-comment-author-meta',
    'shreddit-post-author-meta',
    'faceplate-hovercard',
    '[data-testid*="author"]',
    '[data-testid*="user-name"]',
    '[data-testid*="username"]',
    '[data-testid*="timestamp"]',
    '[data-click-id="user"]',
    '[data-click-id="subreddit"]',
    'a[href*="/user/"]:not([href*="/comments/"]):not([slot="title"]):not([slot="text-body"])',
    'a[href*="/u/"]:not([href*="/comments/"]):not([slot="title"]):not([slot="text-body"])',
    'a[href*="/r/"]:not([href*="/comments/"]):not([slot="title"]):not([slot="text-body"])',
    '.author',
    '.tagline',
    '.subreddit',
    // General web author / user markup
    'a[rel="author"]',
    '[itemprop="author"]',
    '.username',
    '.user-name',
    '.byline',
    '[data-hovercard-type="user"]',
    'ytd-channel-name',
    '#channel-name',
    '#author-text',
    // Reaction bars, summaries, tooltips, and emoji user lists
    '.reactionsBar',
    '.reactionsBar-link',
    '.reactionSummary',
    '.reactions',
    '.reaction-bar',
    '.reaction-list',
    '.reaction-summary',
    '.reaction-tooltip',
    '.reaction-users',
    '[class*="reactionsBar" i]',
    '[class*="reaction-bar" i]',
    '[class*="reactions-bar" i]',
    '[class*="reaction-list" i]',
    '[class*="reactions-list" i]',
    '[class*="reactionList" i]',
    '[class*="reaction-summary" i]',
    '[class*="reactionSummary" i]',
    '[class*="reaction-tooltip" i]',
    '[class*="reactionTooltip" i]',
    '[class*="reaction-users" i]',
    '[class*="reactionUsers" i]',
    '[data-testid*="reaction" i]',
    '[data-reaction]',
    '[data-reactions]',
    // Reddit action rows, counters, and trackers
    'shreddit-post-action-row',
    'shreddit-comment-action-row',
    'shreddit-action-row',
    'shreddit-interaction-bar',
    'faceplate-number',
    'faceplate-dropdown-menu',
    'faceplate-tooltip',
    'faceplate-form',
    'shreddit-aspect-ratio',
    'shreddit-player'
  ].join(', ');

  /**
   * Checks whether an element is a structural/block element or custom element (e.g. <shreddit-post>)
   */
  function isStructuralElement(el) {
    if (!el || el.nodeType !== Node.ELEMENT_NODE) return false;
    const tag = el.tagName.toUpperCase();
    if (BLOCK_TAGS.has(tag)) return true;
    if (tag === 'BUTTON' || tag === 'TIME') return true;
    // Any custom Web Component element (contains a hyphen in tag name) is structural
    if (tag.includes('-')) return true;
    if (isBoilerplateContainer(el)) return true;
    return false;
  }

  /**
   * Returns a reliable language/script hint for an element without letting
   * document-level <html lang="..."> shadow detected non-Latin scripts.
   */
  function getElementLangHint(el, text) {
    const scriptHint = detectScriptHint(text);
    if (scriptHint) return scriptHint;

    const closestLangEl = el && el.closest ? el.closest('[lang]') : null;
    if (closestLangEl && closestLangEl !== document.documentElement && closestLangEl !== document.body) {
      const raw = (closestLangEl.getAttribute('lang') || '').trim().toLowerCase().split('-')[0];
      if (raw) return raw;
    }

    return null;
  }

  /**
   * Checks whether a text snippet represents meaningful translatable content.
   */
  function isMeaningfulRun(text, isHeading = false) {
    if (!text || typeof text !== 'string') return false;
    const trimmed = text.replace(/\s+/g, ' ').trim();
    const hasNonLatin = hasNonLatinLetter(trimmed);
    const minLen = hasNonLatin ? 2 : 3;
    if (trimmed.length < minLen) return false;

    // Skip wiki edit tags, pure numbers/punctuation/emojis (incl. ZWJ & variation selectors), and shortcodes
    if (/^\[edit\]$/i.test(trimmed)) return false;
    if (/^[\d\s\p{P}\p{S}\p{M}\p{Cf}]+$/u.test(trimmed)) return false;
    if (/^:[a-z0-9_+-]+:\s*$/i.test(trimmed)) return false;

    // Reject HTML/XML comments and markup tags (e.g. "<!-- ... -->", "<div class=...>")
    if (/<!--|-->/.test(trimmed) || /^<\/?[a-z][\w:-]*(?:\s+[^<>]*)?\/?>$/i.test(trimmed)) {
      return false;
    }

    // Reject CSS rules / declarations (e.g. ".buffering-track-fill { stroke-dasharray: 100; }")
    if (/^[.#@]?[a-z0-9_-][\w\s.,#:>+~*()\[\]="'-]*\{\s*[\w-]+\s*:[^}]*;?\s*\}$/i.test(trimmed)) {
      return false;
    }

    // Reject JavaScript / TypeScript / Python / SQL / module-loader code snippets
    if (/^\s*(?:\(?\s*\(\)\s*=>|function\s*\*?\s*\w*\s*\(|(?:const|let|var)\s+\w+\s*=|class\s+\w+\s*[{:(]|import\s+.*?\s+from\s+|export\s+(?:default\s+|const\s+|let\s+|function\s+|class\s+)|def\s+\w+\s*\(|SELECT\s+.+\s+FROM\s+)|;\s*\}\)?\s*;?\s*$/i.test(trimmed)) {
      return false;
    }
    if (/\b(SML\.load|webpackChunk|window\.__|document\.querySelector|console\.(?:log|warn|error)|\.addEventListener\(|\.prototype\.)\b/.test(trimmed)) {
      return false;
    }
    // If text is code-heavy (high proportion of programming syntax characters)
    const codeSymbols = (trimmed.match(/[{}\[\]();=><+\-*\/~^%$#@!&|]/g) || []).length;
    if (trimmed.length > 12 && (codeSymbols / trimmed.length) > 0.22) {
      return false;
    }
    // Reject snippets containing multiple inline code statements (e.g. "a = 1; b = 2;")
    const semicolons = (trimmed.match(/;/g) || []).length;
    if (semicolons >= 2 && /[={}()<>]/.test(trimmed)) {
      return false;
    }

    // Skip standalone handles (@user), Reddit user/subreddit tags (u/user, r/sub)
    if (/^(@|\/?u\/|\/?r\/)[\p{L}\p{N}._-]+\s*$/iu.test(trimmed)) {
      return false;
    }

    // Skip reaction summary username lists (e.g. "Reactions: user1, user2 and user3")
    if (/^[\s\u2022\u00b7]*(?:reactions?\s*:|reacted\s+by\s*:?)\s*@?[\p{L}\p{N}._-]+(?:\s*,\s*@?[\p{L}\p{N}._-]+)*(?:\s+(?:and|&)\s+(?:@?[\p{L}\p{N}._-]+|\d+\s+others?))?[\s\u2022\u00b7]*$/iu.test(trimmed)) {
      return false;
    }

    // Skip numeric stat/delta/unit tokens (e.g. "0 - 24h", "+16 - 24h", "391 dl (5.7/d)")
    if (/\d/.test(trimmed) && /^[\s+\-\u2013\u2014().,:/\d%]+(?:[a-z]{1,2}[\s+\-\u2013\u2014().,:/\d%]+)*[a-z]{1,2}?[\s+\-\u2013\u2014().,:/\d%]*$/i.test(trimmed)) {
      return false;
    }

    // Short metadata bylines containing relative timestamps or metrics rows only
    // (avoid dropping full comments/paragraphs that merely mention a timeframe or count)
    if (trimmed.length <= 48) {
      if (/^[\s\u2022\u00b7|\-\u2013\u2014()]*\d+\s*(?:s|m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days|w|wk|wks|week|weeks|mo|mos|month|months|y|yr|yrs|year|years)?\s*\.?\s*ago(?:\s*[\u2022\u00b7|\-\u2013\u2014]+\s*edited\b.*)?[\s\u2022\u00b7|\-\u2013\u2014()]*$/i.test(trimmed)) {
        return false;
      }
      if (/^[\s\u2022\u00b7|\-\u2013\u2014()]*(?:just now|moments ago|edited\s+\d+\s*\w*\.?\s*(?:ago)?)[\s\u2022\u00b7|\-\u2013\u2014()]*$/i.test(trimmed)) {
        return false;
      }
      if (/^[\s\u2022\u00b7|\-\u2013\u2014()]*\d+[.,\dkKmM]*\s+(?:votes?|comments?|points?|replies?|views?|shares?|likes?|upvotes?)(?:[\s\u2022\u00b7|\-\u2013\u2014()]+\d+[.,\dkKmM]*\s+(?:votes?|comments?|points?|replies?|views?|shares?|likes?|upvotes?))*[\s\u2022\u00b7|\-\u2013\u2014()]*$/i.test(trimmed)) {
        return false;
      }
    }

    // If text contains non-Latin scripts, 2+ characters is valid
    if (hasNonLatin) return true;

    // Clean words: tokens containing letters, excluding pure punctuation/bullets
    const cleanWords = trimmed.split(/\s+/).filter(w => /\p{L}/u.test(w) && !/^[\p{P}\p{S}]+$/u.test(w));
    if (cleanWords.length === 0) return false;

    // Single standalone word handling
    if (cleanWords.length === 1) {
      const single = cleanWords[0].replace(/^[\p{P}\p{S}]+|[\p{P}\p{S}]+$/gu, '');
      // Identifiers containing underscores (e.g. snake_case usernames)
      if (!single || single.includes('_')) return false;
      // Alphanumeric mix or camelCase/PascalCase (e.g. User123, CoolGamer)
      if (/\d/.test(single) && /\p{L}/u.test(single)) return false;
      if (/[a-z][A-Z]/.test(single)) return false;
      // Single standalone words are only valid in headings (never in body runs/author bars)
      if (!isHeading) return false;
      return single.length >= 3 && /^\p{L}+$/u.test(single);
    }

    // Require at least 2 clean words for Latin text
    return cleanWords.length >= 2;
  }

  /**
   * Checks if an element is a navigation or boilerplate UI container
   */
  function isBoilerplateContainer(el) {
    if (!el || el.nodeType !== Node.ELEMENT_NODE) return false;
    if (typeof el.tagName === 'string' && el.tagName.toUpperCase() === 'NAV') return true;
    return Boolean(el.closest && el.closest(BOILERPLATE_SELECTOR));
  }

  /**
   * Collects all candidate units (both leaf elements and wrapped inline runs)
   */
  function collectCandidateUnits(root = document.body, targetLang = 'en') {
    const units = [];
    if (!root) return units;

    // Query candidate container elements plus any custom Web Components
    const elements = Array.from(root.querySelectorAll(
      'p, div, h1, h2, h3, h4, h5, h6, li, blockquote, article, section, td, th, dd, dt, figcaption, summary, [slot="title"]'
    ));
    const seenElements = new Set(elements);

    // Also include any standalone leaf custom elements (e.g. <custom-text> without child tags)
    // Never include container custom elements (Web Components like <shreddit-post>, <shreddit-comment>)
    root.querySelectorAll('*').forEach(el => {
      if (typeof el.tagName === 'string' && el.tagName.includes('-') && !seenElements.has(el)) {
        if (el.children.length === 0 && !isElementExcluded(el) && !isBoilerplateContainer(el)) {
          elements.push(el);
          seenElements.add(el);
        }
      }
    });

    if (root.tagName && !seenElements.has(root)) {
      elements.unshift(root);
      seenElements.add(root);
    }

    for (const el of elements) {
      if (isElementExcluded(el) || isBoilerplateContainer(el)) continue;
      if (el.hasAttribute('data-polyglot-id')) continue;
      if (el.hasAttribute('data-polyglot-skipped')) continue;
      if (el.classList && (
        el.classList.contains('polyglot-translation-block') ||
        el.classList.contains('polyglot-translation-inline') ||
        el.classList.contains('polyglot-text-unit') ||
        el.id === 'polyglot-selection-card' ||
        el.id === 'polyglot-progress-pill'
      )) continue;

      const elTagUpper = typeof el.tagName === 'string' ? el.tagName.toUpperCase() : '';
      const isHeading = ['H1', 'H2', 'H3', 'H4', 'H5', 'H6'].includes(elTagUpper) || el.getAttribute('slot') === 'title';
      const isProse = PROSE_TAGS.has(elTagUpper) || el.getAttribute('slot') === 'title';

      // Check child element composition
      const childElements = Array.from(el.children);
      const hasInteractiveOrExcludedChildren = childElements.some(child => {
        const tag = child.tagName.toUpperCase();
        return tag === 'BUTTON' || tag === 'A' || tag === 'TIME' ||
          tag.includes('-') ||
          isElementExcluded(child) ||
          isBoilerplateContainer(child) ||
          (child.classList && (child.classList.contains('badge') || child.classList.contains('flair')));
      });
      // Non-prose containers with child elements (e.g. dashboard KPI cards, flex/grid rows)
      // must keep their child elements separate instead of flattening them into textContent.
      const hasStructuredChildren = childElements.length > 0 && !isProse;
      const hasComplexChildren = hasStructuredChildren || hasInteractiveOrExcludedChildren || childElements.some(child => !INLINE_TAGS.has(child.tagName.toUpperCase()));
      const hasChildBlocks = childElements.length > 0 && (hasComplexChildren || Boolean(el.querySelector(CHILD_BLOCK_SELECTOR)));

      if (!hasChildBlocks) {
        // Pure leaf block (or prose block with only phrasing tags): Use textContent to avoid layout reflow
        const text = el.textContent || '';
        if (isMeaningfulRun(text, isHeading)) {
          // Fast check: skip only when text is confidently in target language
          const langHint = getElementLangHint(el, text);
          if (!hasNonLatinLetter(text) && isLikelyTargetLanguage(text, targetLang, langHint)) {
            el.setAttribute('data-polyglot-skipped', 'true');
            continue;
          }

          units.push({
            element: el,
            isWrapped: false,
            runNodes: null
          });
        }
      } else {
        // Container with nested child elements:
        // Collect bare text/inline runs WITHOUT mutating the DOM yet (wrapping happens only
        // in applyTranslations after a non-target language translation is confirmed).
        const childNodes = Array.from(el.childNodes);
        let currentRun = [];

        function flushRun() {
          if (currentRun.length === 0) return;
          const runNodes = currentRun.slice();
          currentRun = [];

          const runText = runNodes.map(n => n.textContent || '').join('');
          if (!isMeaningfulRun(runText, isHeading)) return;

          const langHint = getElementLangHint(el, runText);
          if (!hasNonLatinLetter(runText) && isLikelyTargetLanguage(runText, targetLang, langHint)) {
            return;
          }

          units.push({
            element: null,
            parentElement: el,
            isWrapped: true,
            runNodes
          });
        }

        for (const child of childNodes) {
          // Never collect HTML comments (nodeType 8), processing instructions, or other non-visible nodes
          if (child.nodeType !== Node.ELEMENT_NODE && child.nodeType !== Node.TEXT_NODE) {
            flushRun();
            continue;
          }

          if (child.nodeType === Node.ELEMENT_NODE) {
            const childTag = child.tagName.toUpperCase();
            if (IGNORED_TAGS.has(childTag) || isElementExcluded(child) || isBoilerplateContainer(child)) {
              flushRun();
              continue;
            }
            if (isStructuralElement(child)) {
              flushRun();
              continue;
            }
            // Inside non-prose containers, treat inline child elements (<span>, <a>, etc.)
            // as separate units so sibling badges/chips/links preserve their layout and classes.
            if (!isProse && INLINE_TAGS.has(childTag)) {
              flushRun();
              if (
                child.children.length === 0 &&
                !child.hasAttribute('data-polyglot-id') &&
                !child.hasAttribute('data-polyglot-skipped') &&
                !isPolyglotNode(child)
              ) {
                const childText = child.textContent || '';
                const childIsHeading = child.getAttribute('slot') === 'title';
                if (isMeaningfulRun(childText, childIsHeading)) {
                  const childHint = getElementLangHint(child, childText);
                  if (!hasNonLatinLetter(childText) && isLikelyTargetLanguage(childText, targetLang, childHint)) {
                    child.setAttribute('data-polyglot-skipped', 'true');
                  } else {
                    units.push({
                      element: child,
                      isWrapped: false,
                      runNodes: null
                    });
                  }
                }
              }
              continue;
            }
          }

          currentRun.push(child);
        }
        flushRun();
      }
    }

    return units;
  }

  function prepareBatchItems(candidateUnits, targetLang, displayMode) {
    const batchItems = [];
    for (const unit of candidateUnits) {
      const el = unit.element;
      const sourceEl = el || unit.parentElement;
      const originalText = unit.runNodes
        ? normalizeText(unit.runNodes.map(n => n.textContent || '').join(''))
        : normalizeText(el.textContent || '');
      if (!originalText) continue;
      const langHint = getElementLangHint(sourceEl, originalText);

      // Final fast check before network: skip sending only if confidently in target language
      if (!hasNonLatinLetter(originalText) && isLikelyTargetLanguage(originalText, targetLang, langHint)) {
        if (el) el.setAttribute('data-polyglot-skipped', 'true');
        continue;
      }

      const id = ++elementIdCounter;
      const originalChildNodes = unit.runNodes
        ? unit.runNodes.map(n => n.cloneNode(true))
        : Array.from(el.childNodes).map(n => n.cloneNode(true));
      if (el) {
        el.setAttribute('data-polyglot-id', String(id));
      }

      trackedUnits.set(id, {
        element: el,
        parentElement: unit.parentElement || null,
        runNodes: unit.runNodes || null,
        isWrapped: unit.isWrapped,
        originalChildNodes,
        originalText,
        displayMode,
        injectedNode: null
      });

      batchItems.push({ id, text: originalText });
    }
    return batchItems;
  }

  /**
   * Main Translation Controller
   */
  async function translatePage(targetLang = 'en', displayMode = 'replace') {
    clearTimeout(autoTranslateTimer);
    autoTranslateTimer = null;
    if (isTranslating) return;
    isTranslating = true;
    currentTargetLang = targetLang;
    currentDisplayMode = displayMode;
    applyIndicatorStyle(translationIndicatorColor);

    // Start observing early so content arriving during initial translation is queued
    startMutationObserver();

    const candidateUnits = collectCandidateUnits(document.body, targetLang);
    const batchItems = prepareBatchItems(candidateUnits, targetLang, displayMode);
    if (batchItems.length === 0) {
      isTranslating = false;
      isPageTranslated = true;
      syncTabState();
      if (pendingAddedRoots.size > 0) {
        clearTimeout(mutationTimeout);
        mutationTimeout = setTimeout(() => {
          if (isPageTranslated && !isTranslating) translateNewNodes();
        }, 100);
      }
      return;
    }

    // Process in batches of 25 items
    const runId = translateRunId;
    const CHUNK_SIZE = 25;
    activeProgressDone = 0;
    activeProgressTotal = Math.ceil(batchItems.length / CHUNK_SIZE);
    syncTabState();
    scheduleProgressPill();

    try {
      for (let i = 0; i < batchItems.length; i += CHUNK_SIZE) {
        if (runId !== translateRunId) break;
        const chunk = batchItems.slice(i, i + CHUNK_SIZE);
        try {
          const response = await chrome.runtime.sendMessage({
            action: 'TRANSLATE_BATCH',
            items: chunk,
            targetLang
          });

          if (runId !== translateRunId) break;
          if (response && response.success && response.results) {
            applyTranslations(response.results, displayMode, targetLang);
          }
        } catch (err) {
          console.error('Error during chunk translation:', err);
          if (runId !== translateRunId) break;
          for (const item of chunk) {
            const tracked = trackedUnits.get(item.id);
            if (tracked && tracked.element) {
              tracked.element.removeAttribute('data-polyglot-id');
            }
            trackedUnits.delete(item.id);
          }
        }

        activeProgressDone++;
        scheduleProgressPill();
        syncTabState();

        // Yield briefly so browser can render smoothly without blocking main thread
        await new Promise(r => setTimeout(r, 16));
      }
    } finally {
      if (runId === translateRunId) {
        isTranslating = false;
        isPageTranslated = true;
        activeProgressDone = 0;
        activeProgressTotal = 0;
        hideProgressPill();
        syncTabState();

        // Drain any DOM additions queued while initial translation was in flight
        if (pendingAddedRoots.size > 0) {
          clearTimeout(mutationTimeout);
          mutationTimeout = setTimeout(() => {
            if (isPageTranslated && !isTranslating) translateNewNodes();
          }, 100);
        }
      }
    }
  }

  function materializeWrappedRun(id, tracked) {
    const { runNodes, originalText } = tracked;
    if (!runNodes || runNodes.length === 0) return null;
    if (runNodes.some(n => !n || (n.nodeType !== Node.ELEMENT_NODE && n.nodeType !== Node.TEXT_NODE))) return null;
    const first = runNodes[0];
    if (!first || !first.isConnected || !first.parentNode) return null;
    const parent = first.parentNode;
    if (runNodes.some(n => !n.isConnected || n.parentNode !== parent)) return null;

    // Abort wrapping if SPA/framework already replaced the text while request was in flight
    const currentText = normalizeText(runNodes.map(n => n.textContent || '').join(''));
    if (currentText !== originalText) return null;

    const span = document.createElement('span');
    span.className = 'polyglot-text-unit';
    span.setAttribute('data-polyglot-wrapped', 'true');
    span.setAttribute('data-polyglot-id', String(id));
    parent.insertBefore(span, first);
    for (const n of runNodes) {
      span.appendChild(n);
    }
    tracked.element = span;
    tracked.runNodes = null;
    return span;
  }

  function getGroupContainer(el) {
    let curr = el ? el.parentElement : null;
    while (curr && curr !== document.body && curr !== document.documentElement) {
      const tag = (curr.tagName || '').toUpperCase();
      if (BLOCK_TAGS.has(tag) || curr.getAttribute('slot') === 'title') {
        return curr;
      }
      curr = curr.parentElement;
    }
    return curr || null;
  }

  function isProseContainer(el) {
    if (!el || el.nodeType !== Node.ELEMENT_NODE) return false;
    const tag = (el.tagName || '').toUpperCase();
    return PROSE_TAGS.has(tag) || el.getAttribute('slot') === 'title';
  }

  function isInlineReplacedUnit(el) {
    if (!el || !el.classList || !el.classList.contains('polyglot-replaced')) return false;
    const tag = (el.tagName || '').toUpperCase();
    return el.classList.contains('polyglot-text-unit') || !BLOCK_TAGS.has(tag);
  }

  function applyEdgeGroupClasses(group) {
    if (group.length <= 1) return;
    for (let i = 0; i < group.length; i++) {
      const el = group[i];
      if (i > 0) el.classList.add(INDICATOR_EDGE_HIDE_START);
      if (i < group.length - 1) el.classList.add(INDICATOR_EDGE_HIDE_END);
    }
  }

  function isTransparentSeparator(node) {
    if (!node) return true;
    if (node.nodeType === Node.TEXT_NODE) {
      return !node.textContent || node.textContent.trim().length === 0;
    }
    return node.nodeType !== Node.ELEMENT_NODE;
  }

  /**
   * Hides interior start/end indicator pseudo-elements when multiple translated
   * inline units belong to the same prose block or sit contiguously in one parent.
   */
  function syncIndicatorBoundaries(scope = document) {
    const replaced = Array.from(scope.querySelectorAll('.polyglot-replaced'));
    if (replaced.length === 0) return;

    for (const el of replaced) {
      el.classList.remove(INDICATOR_EDGE_HIDE_START, INDICATOR_EDGE_HIDE_END);
    }

    const proseGroups = new Map();
    const nonProseParents = new Set();

    for (const el of replaced) {
      if (!isInlineReplacedUnit(el)) continue;
      const container = getGroupContainer(el);
      if (container && isProseContainer(container)) {
        if (!proseGroups.has(container)) {
          proseGroups.set(container, []);
        }
        proseGroups.get(container).push(el);
      } else if (el.parentElement) {
        nonProseParents.add(el.parentElement);
      }
    }

    for (const group of proseGroups.values()) {
      applyEdgeGroupClasses(group);
    }

    for (const parent of nonProseParents) {
      const children = Array.from(parent.childNodes || []);
      let run = [];
      for (const node of children) {
        if (isTransparentSeparator(node)) continue;
        if (node.nodeType === Node.ELEMENT_NODE && isInlineReplacedUnit(node)) {
          run.push(node);
        } else {
          applyEdgeGroupClasses(run);
          run = [];
        }
      }
      applyEdgeGroupClasses(run);
    }
  }

  /**
   * Applies returned translations to the DOM
   */
  function applyTranslations(results, displayMode, targetLang) {
    const prevApplying = isApplyingMutations;
    isApplyingMutations = true;
    let didApplyReplace = false;
    try {
      for (const res of results) {
        const tracked = trackedUnits.get(res.id);
        if (!tracked) continue;
        if (!tracked.runNodes && (!tracked.element || !tracked.element.isConnected)) continue;

        const { originalText } = tracked;
        const detectedLang = res.detectedLang || 'unknown';

        // Never decorate, wrap, or lock failed/empty translation responses so they can be retried
        if (res.error || !res.translatedText || !res.translatedText.trim()) {
          if (tracked.element) tracked.element.removeAttribute('data-polyglot-id');
          trackedUnits.delete(res.id);
          continue;
        }

        // Skip decorating or wrapping unchanged/already-target responses and release cloned DOM snapshots
        if (res.isAlreadyTargetLang || normalizeComparableText(originalText) === normalizeComparableText(res.translatedText)) {
          if (tracked.element) {
            tracked.element.removeAttribute('data-polyglot-id');
            tracked.element.setAttribute('data-polyglot-skipped', 'true');
          }
          trackedUnits.delete(res.id);
          continue;
        }

        // Wrap deferred bare inline runs only now that translation is confirmed
        let element = tracked.element;
        if (!element && tracked.runNodes) {
          element = materializeWrappedRun(res.id, tracked);
          if (!element) {
            trackedUnits.delete(res.id);
            continue;
          }
        }

        // Increment stats for this detected language
        if (detectedLang && detectedLang !== 'unknown') {
          languageStats[detectedLang] = (languageStats[detectedLang] || 0) + 1;
          totalTranslatedCount++;
        }

        tracked.detectedLang = detectedLang;
        tracked.translatedText = res.translatedText;

        const langName = getLanguageName(detectedLang);
        const langBadge = `${detectedLang.toUpperCase()} → ${targetLang.toUpperCase()}`;

        if (displayMode === 'bilingual') {
          if (!element.parentNode) continue;
          // Create a bilingual translation block/inline element
          const tagUpper = typeof element.tagName === 'string' ? element.tagName.toUpperCase() : '';
          const isInline = tagUpper === 'SPAN' || tagUpper === 'A';
          const transNode = document.createElement(isInline ? 'span' : 'div');
          transNode.className = isInline ? 'polyglot-translation-inline' : 'polyglot-translation-block';
          transNode.setAttribute('data-polyglot-for', String(res.id));
          transNode.setAttribute('translate', 'no');

          const badgeSpan = document.createElement('span');
          badgeSpan.className = 'polyglot-lang-badge';
          badgeSpan.title = `Source: ${langName}`;
          badgeSpan.textContent = `[${langBadge}]`;

          transNode.appendChild(badgeSpan);
          transNode.appendChild(document.createTextNode(` ${res.translatedText}`));

          if (element.nextSibling) {
            element.parentNode.insertBefore(transNode, element.nextSibling);
          } else {
            element.parentNode.appendChild(transNode);
          }

          tracked.injectedNode = transNode;
        } else {
          // In-place replacement mode
          didApplyReplace = true;
          element.classList.add('polyglot-replaced');
          const indicatorClass = getIndicatorClass(translationIndicatorStyle);
          if (showTranslationIndicator && indicatorClass) {
            element.classList.add(indicatorClass);
          }
          element.setAttribute('data-polyglot-detected', detectedLang);
          element.setAttribute('title', `Original (${langName}): ${originalText}`);

          if (tracked.isWrapped) {
            // Preserve single hyperlink when a wrapped run only contains an anchor tag
            const nonEmptyChildren = Array.from(element.childNodes).filter(n =>
              n.nodeType === Node.ELEMENT_NODE || (n.nodeType === Node.TEXT_NODE && n.textContent.trim().length > 0)
            );
            if (nonEmptyChildren.length === 1 && nonEmptyChildren[0].nodeType === Node.ELEMENT_NODE && nonEmptyChildren[0].tagName === 'A') {
              nonEmptyChildren[0].textContent = res.translatedText;
            } else {
              element.textContent = res.translatedText;
            }
          } else {
            // Only leaf elements and prose tags (P/H1-H6/LI/etc.) reach here with isWrapped === false
            element.textContent = res.translatedText;
          }
        }
      }
      if (didApplyReplace) {
        syncIndicatorBoundaries(document);
      }
    } finally {
      isApplyingMutations = prevApplying;
    }
  }

  /**
   * Restores the page to its original pristine state
   */
  function restorePage() {
    clearTimeout(autoTranslateTimer);
    autoTranslateTimer = null;
    translateRunId++;
    stopMutationObserver();

    // 1. Restore modified units
    for (const tracked of trackedUnits.values()) {
      const { element, isWrapped, originalChildNodes, injectedNode, displayMode } = tracked;
      if (element && element.parentNode) {
        if (isWrapped) {
          // Unwrap span back into original child nodes
          if (originalChildNodes && originalChildNodes.length > 0) {
            for (const child of originalChildNodes) {
              element.parentNode.insertBefore(child, element);
            }
          }
          element.remove();
        } else {
          if (displayMode === 'replace') {
            if (originalChildNodes && originalChildNodes.length > 0) {
              element.textContent = '';
              for (const child of originalChildNodes) {
                element.appendChild(child);
              }
            }
            element.classList.remove(
              'polyglot-replaced',
              ...ALL_INDICATOR_CLASSES,
              INDICATOR_EDGE_HIDE_START,
              INDICATOR_EDGE_HIDE_END
            );
            element.removeAttribute('data-polyglot-detected');
            element.removeAttribute('title');
          }
          element.removeAttribute('data-polyglot-id');
          element.removeAttribute('data-polyglot-skipped');
        }
      }

      // 2. Remove injected bilingual blocks
      if (injectedNode && injectedNode.parentNode) {
        injectedNode.parentNode.removeChild(injectedNode);
      }
    }

    // 3. Clean up any stray polyglot elements or leftover indicator classes
    document.querySelectorAll('.polyglot-translation-block, .polyglot-translation-inline').forEach(el => el.remove());
    document.querySelectorAll('.polyglot-text-unit').forEach(el => {
      // If any wrapped span remains, unwrap it
      while (el.firstChild) {
        el.parentNode.insertBefore(el.firstChild, el);
      }
      el.remove();
    });
    document.querySelectorAll('.polyglot-replaced').forEach(el => {
      el.classList.remove(
        'polyglot-replaced',
        ...ALL_INDICATOR_CLASSES,
        INDICATOR_EDGE_HIDE_START,
        INDICATOR_EDGE_HIDE_END
      );
      el.removeAttribute('data-polyglot-detected');
      el.removeAttribute('title');
    });
    document.querySelectorAll('[data-polyglot-id], [data-polyglot-skipped]').forEach(el => {
      el.removeAttribute('data-polyglot-id');
      el.removeAttribute('data-polyglot-skipped');
    });

    trackedUnits.clear();
    for (const key of Object.keys(languageStats)) {
      delete languageStats[key];
    }
    totalTranslatedCount = 0;
    isPageTranslated = false;
    isTranslating = false;
    isSendingDynamicBatch = false;
    activeProgressDone = 0;
    activeProgressTotal = 0;

    hideProgressPill(true);
    removeSelectionPopup();
    syncTabState();
  }

  /**
   * MutationObserver for dynamic websites and infinite scrolling feeds
   */
  const pendingAddedRoots = new Set();

  function isPolyglotNode(node) {
    if (!node || node.nodeType !== Node.ELEMENT_NODE) return false;
    return Boolean(
      node.classList?.contains('polyglot-translation-block') ||
      node.classList?.contains('polyglot-translation-inline') ||
      node.classList?.contains('polyglot-text-unit') ||
      node.id === 'polyglot-selection-card' ||
      node.id === 'polyglot-progress-pill'
    );
  }

  function startMutationObserver() {
    if (mutationObserver || !document.body) return;

    mutationObserver = new MutationObserver((mutations) => {
      if (isApplyingMutations) return;
      let hasMeaningfulAdditions = false;

      for (const m of mutations) {
        if (m.type === 'characterData') {
          const parent = m.target && m.target.parentElement;
          if (!parent || isPolyglotNode(parent) || isElementExcluded(parent) || parent.closest?.('#polyglot-selection-card, #polyglot-progress-pill, .polyglot-translation-block, .polyglot-translation-inline')) {
            continue;
          }
          if (parent.hasAttribute('data-polyglot-skipped')) {
            parent.removeAttribute('data-polyglot-skipped');
          }
          if (parent.hasAttribute('data-polyglot-id') && !parent.classList.contains('polyglot-replaced')) {
            parent.removeAttribute('data-polyglot-id');
          }
          pendingAddedRoots.add(parent);
          hasMeaningfulAdditions = true;
        } else if (m.addedNodes && m.addedNodes.length > 0) {
          for (const node of m.addedNodes) {
            if (node.nodeType === Node.ELEMENT_NODE) {
              if (
                isPolyglotNode(node) ||
                isElementExcluded(node) ||
                node.closest?.('#polyglot-selection-card, #polyglot-progress-pill, .polyglot-translation-block, .polyglot-translation-inline')
              ) continue;
              pendingAddedRoots.add(node);
              hasMeaningfulAdditions = true;
            } else if (node.nodeType === Node.TEXT_NODE && node.textContent && node.textContent.trim().length >= 2) {
              const parent = node.parentElement;
              if (!parent || isPolyglotNode(parent) || isElementExcluded(parent) || parent.closest?.('#polyglot-selection-card, #polyglot-progress-pill, .polyglot-translation-block, .polyglot-translation-inline')) {
                continue;
              }
              if (parent.hasAttribute('data-polyglot-skipped')) {
                parent.removeAttribute('data-polyglot-skipped');
              }
              if (parent.hasAttribute('data-polyglot-id') && !parent.classList.contains('polyglot-replaced')) {
                parent.removeAttribute('data-polyglot-id');
              }
              pendingAddedRoots.add(parent);
              hasMeaningfulAdditions = true;
            }
          }
        }
      }

      if (hasMeaningfulAdditions) {
        clearTimeout(mutationTimeout);
        mutationTimeout = setTimeout(() => {
          if (isPageTranslated && !isTranslating && !isTranslatingNewNodes) {
            translateNewNodes();
          }
        }, 450);
      }
    });

    mutationObserver.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true
    });
  }

  function stopMutationObserver() {
    if (mutationObserver) {
      mutationObserver.disconnect();
      mutationObserver = null;
    }
    clearTimeout(mutationTimeout);
    pendingAddedRoots.clear();
  }

  function deduplicateRoots(roots) {
    const connected = roots.filter(r => r && r.isConnected);
    const rootSet = new Set(connected);
    return connected.filter(node => {
      let parent = node.parentElement;
      while (parent) {
        if (rootSet.has(parent)) return false;
        parent = parent.parentElement;
      }
      return true;
    });
  }

  async function translateNewNodes() {
    if (isTranslatingNewNodes || pendingAddedRoots.size === 0) return;
    isTranslatingNewNodes = true;
    const runId = translateRunId;

    try {
      const roots = deduplicateRoots(Array.from(pendingAddedRoots));
      pendingAddedRoots.clear();

      const newUnits = [];
      for (const root of roots) {
        const candidates = collectCandidateUnits(root, currentTargetLang);
        for (const c of candidates) {
          newUnits.push(c);
        }
      }

      if (newUnits.length === 0) return;

      const batchItems = prepareBatchItems(newUnits, currentTargetLang, currentDisplayMode);
      if (batchItems.length === 0) return;

      const CHUNK_SIZE = 25;
      isSendingDynamicBatch = true;
      activeProgressDone = 0;
      activeProgressTotal = Math.ceil(batchItems.length / CHUNK_SIZE);
      syncTabState();
      scheduleProgressPill();

      for (let i = 0; i < batchItems.length; i += CHUNK_SIZE) {
        if (runId !== translateRunId) break;
        const chunk = batchItems.slice(i, i + CHUNK_SIZE);
        try {
          const response = await chrome.runtime.sendMessage({
            action: 'TRANSLATE_BATCH',
            items: chunk,
            targetLang: currentTargetLang
          });

          if (runId !== translateRunId) break;
          if (response && response.success && response.results) {
            applyTranslations(response.results, currentDisplayMode, currentTargetLang);
          }
        } catch (err) {
          console.error('Error translating dynamic nodes:', err);
          if (runId !== translateRunId) break;
          for (const item of chunk) {
            const tracked = trackedUnits.get(item.id);
            if (tracked && tracked.element) {
              tracked.element.removeAttribute('data-polyglot-id');
            }
            trackedUnits.delete(item.id);
          }
        }

        activeProgressDone++;
        scheduleProgressPill();
        syncTabState();
      }
    } finally {
      const hadDynamicBatch = isSendingDynamicBatch;
      isTranslatingNewNodes = false;
      if (runId === translateRunId) {
        isSendingDynamicBatch = false;
        if (hadDynamicBatch) {
          activeProgressDone = 0;
          activeProgressTotal = 0;
          hideProgressPill();
          syncTabState();
        }
        if (isPageTranslated && !isTranslating && pendingAddedRoots.size > 0) {
          clearTimeout(mutationTimeout);
          mutationTimeout = setTimeout(() => {
            if (isPageTranslated && !isTranslating && !isTranslatingNewNodes) {
              translateNewNodes();
            }
          }, 200);
        }
      }
    }
  }

  function buildTabState() {
    const active = (isTranslating || isSendingDynamicBatch) && activeProgressTotal > 0;
    return {
      isTranslated: isPageTranslated,
      isTranslating: active,
      progress: active
        ? { completedBatches: activeProgressDone, totalBatches: activeProgressTotal }
        : null,
      displayMode: currentDisplayMode,
      targetLang: currentTargetLang,
      stats: {
        total: totalTranslatedCount,
        languages: { ...languageStats }
      }
    };
  }

  /**
   * Syncs tab state with the background service
   */
  function syncTabState() {
    chrome.runtime.sendMessage({
      action: 'UPDATE_TAB_STATE',
      state: buildTabState()
    }).catch(() => {});
  }



  /**
   * Selection Translation Tooltip
   */
  async function translateSelection(selectedText, targetLang) {
    if (!selectedText || !selectedText.trim()) return;

    removeSelectionPopup();

    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0) return;
    const range = selection.getRangeAt(0);
    const rect = range.getBoundingClientRect();

    const card = document.createElement('div');
    card.id = 'polyglot-selection-card';
    card.setAttribute('translate', 'no');
    const maxLeft = Math.max(10, window.scrollX + document.documentElement.clientWidth - 240);
    card.style.top = `${window.scrollY + rect.bottom + 6}px`;
    card.style.left = `${Math.min(maxLeft, Math.max(10, window.scrollX + rect.left))}px`;
    const header = document.createElement('div');
    header.className = 'polyglot-sel-header';

    const headerTitle = document.createElement('span');
    headerTitle.textContent = 'Translating selection...';

    const headerClose = document.createElement('button');
    headerClose.type = 'button';
    headerClose.id = 'polyglot-sel-close';
    headerClose.setAttribute('aria-label', 'Close translation');
    headerClose.textContent = '✕';

    header.appendChild(headerTitle);
    header.appendChild(headerClose);

    const body = document.createElement('div');
    body.className = 'polyglot-sel-body';
    body.textContent = `Translating to ${getLanguageName(targetLang)}...`;

    card.appendChild(header);
    card.appendChild(body);

    document.body.appendChild(card);
    headerClose.addEventListener('click', removeSelectionPopup);

    try {
      const response = await chrome.runtime.sendMessage({
        action: 'TRANSLATE_BATCH',
        items: [{ id: 1, text: selectedText }],
        targetLang
      });

      if (!card.isConnected) return;
      if (response && response.success && response.results && response.results[0]) {
        const item = response.results[0];
        if (item.error) {
          headerTitle.textContent = 'Translation failed';
          body.textContent = item.error;
        } else {
          const langName = getLanguageName(item.detectedLang);
          headerTitle.textContent = `${langName} → ${getLanguageName(targetLang)}`;
          body.textContent = item.translatedText;
        }
      } else {
        headerTitle.textContent = 'Translation failed';
        body.textContent = (response && response.error) || 'Empty translation response';
      }
    } catch (err) {
      if (!card.isConnected) return;
      headerTitle.textContent = 'Translation failed';
      body.textContent = err.message;
    }
  }

  function removeSelectionPopup() {
    const card = document.getElementById('polyglot-selection-card');
    if (card) card.remove();
  }

  document.addEventListener('mousedown', (e) => {
    const card = document.getElementById('polyglot-selection-card');
    if (card && !card.contains(e.target)) {
      removeSelectionPopup();
    }
  });

  /**
   * Message listener from popup / background
   */
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message || typeof message.action !== 'string') return false;
    if (message.action === 'TRANSLATE_PAGE') {
      if (isPageTranslated && !isTranslating) {
        restorePage();
      }
      translatePage(message.targetLang, message.displayMode);
      sendResponse({ success: true, started: true });
    } else if (message.action === 'RESTORE_PAGE') {
      restorePage();
      sendResponse({ success: true, restored: true });
    } else if (message.action === 'GET_STATUS') {
      sendResponse(buildTabState());
    } else if (message.action === 'TRANSLATE_SELECTION') {
      translateSelection(message.selectedText, message.targetLang);
      sendResponse({ success: true });
    }
    return false;
  });

  // Check settings and auto-translate on initial page load
  chrome.runtime.sendMessage({ action: 'GET_SETTINGS' }).then((response) => {
    if (response && response.settings) {
      const {
        autoTranslateAllPages,
        autoTranslateDomains,
        excludedDomains,
        skipLocalWebapps,
        targetLang,
        displayMode
      } = response.settings;
      if (typeof response.settings.showTranslationIndicator === 'boolean') {
        showTranslationIndicator = response.settings.showTranslationIndicator;
      }
      if (typeof response.settings.showPageProgressPill === 'boolean') {
        showPageProgressPill = response.settings.showPageProgressPill;
      }
      if (response.settings.translationIndicatorStyle) {
        translationIndicatorStyle = response.settings.translationIndicatorStyle;
      }
      if (response.settings.translationIndicatorColor) {
        translationIndicatorColor = response.settings.translationIndicatorColor;
      }

      const currentHost = window.location.hostname.toLowerCase();
      const isHttpPage = window.location.protocol === 'http:' || window.location.protocol === 'https:';
      const isExplicitlyExcluded = matchesDomainList(currentHost, excludedDomains);
      const isSkippedLocal = (skipLocalWebapps !== false) && (!isHttpPage || isLocalOrPrivateHost(currentHost));
      const isAllowlisted = matchesDomainList(currentHost, autoTranslateDomains);

      // Never auto-translate excluded sites or local/LAN webapps (unless explicitly allowlisted)
      const shouldAutoTranslate = !isExplicitlyExcluded && (
        isAllowlisted ||
        (Boolean(autoTranslateAllPages) && !isSkippedLocal)
      );

      if (shouldAutoTranslate) {
        clearTimeout(autoTranslateTimer);
        autoTranslateTimer = setTimeout(() => {
          autoTranslateTimer = null;
          translatePage(targetLang, displayMode);
        }, 800);
      }
    }
  }).catch(() => {});

  // Live-sync indicator and progress preferences if changed in popup Settings
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.settings && changes.settings.newValue) {
      const updated = changes.settings.newValue;
      const prevShowIndicator = showTranslationIndicator;
      const prevStyle = translationIndicatorStyle;
      const prevColor = translationIndicatorColor;

      if (typeof updated.showTranslationIndicator === 'boolean') {
        showTranslationIndicator = updated.showTranslationIndicator;
      }
      if (typeof updated.showPageProgressPill === 'boolean') {
        showPageProgressPill = updated.showPageProgressPill;
        if (!showPageProgressPill) {
          hideProgressPill(true);
        }
      }
      if (updated.translationIndicatorStyle) {
        translationIndicatorStyle = updated.translationIndicatorStyle;
      }
      if (updated.translationIndicatorColor) {
        translationIndicatorColor = updated.translationIndicatorColor;
      }

      if (showTranslationIndicator !== prevShowIndicator || translationIndicatorStyle !== prevStyle) {
        const indicatorClass = getIndicatorClass(translationIndicatorStyle);
        document.querySelectorAll('.polyglot-replaced').forEach(el => {
          el.classList.remove(...ALL_INDICATOR_CLASSES, INDICATOR_EDGE_HIDE_START, INDICATOR_EDGE_HIDE_END);
          if (showTranslationIndicator && indicatorClass) {
            el.classList.add(indicatorClass);
          }
        });
        syncIndicatorBoundaries(document);
      }

      if (translationIndicatorColor !== prevColor && (isPageTranslated || isTranslating)) {
        applyIndicatorStyle(translationIndicatorColor);
      }
    }
  });
})();

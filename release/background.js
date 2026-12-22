/**
 * Polyglot Page Translator - Background Script
 * Handles translation API calls, concurrency queue, caching, and state management.
 */

// Import language dictionaries if in browser environment with importScripts
try {
  importScripts('lib/languages.js', 'lib/text-utils.js');
} catch (e) {
  // Ignored if bundled or running in environments where importScripts is not needed
}

// In-memory cache for translated snippets
// Key: `${provider}:${targetLang}:${normalizedText}` -> { translatedText, detectedLang }
const translationCache = new Map();
const MAX_CACHE_SIZE = 5000;

// Tab state tracker: tabId -> { isTranslated, displayMode, targetLang, stats: { total, languages: { es: 5, ja: 3 } } }
const tabStates = new Map();

// Default settings
const DEFAULT_SETTINGS = {
  targetLang: 'en',
  displayMode: 'replace', // 'replace' or 'bilingual'
  provider: 'google',     // 'google', 'libretranslate', 'deepl'
  concurrencyLimit: 6,
  libreTranslateUrl: 'https://translate.argosopentech.com',
  libreTranslateApiKey: '',
  deeplApiKey: '',
  deeplApiUrl: 'https://api-free.deepl.com',
  showLanguageBadges: true,
  showOriginalOnHover: true,
  showTranslationIndicator: true,
  translationIndicatorStyle: 'dot-large',
  translationIndicatorColor: '#eab308',
  showBadgeProgress: true,
  showPageProgressPill: true,
  showPopupProgressPulse: true,
  autoTranslateAllPages: false,
  skipLocalWebapps: true,
  autoTranslateDomains: [],
  excludedDomains: []
};

// Delayed toolbar badge timers & active set: prevents flicker on fast cached runs
const badgeTimers = new Map();
const activeBadgeTabs = new Set();

function formatBadgeText(progress) {
  if (!progress || !progress.totalBatches || progress.totalBatches <= 1) {
    return '...';
  }
  const done = progress.completedBatches || 0;
  const total = progress.totalBatches;
  if (total <= 9) {
    return `${Math.min(done + 1, total)}/${total}`;
  }
  return `${Math.min(99, Math.round((done / total) * 100))}%`;
}

function clearTabBadge(tabId) {
  if (!tabId) return;
  const timer = badgeTimers.get(tabId);
  if (timer !== undefined) {
    clearTimeout(timer);
    badgeTimers.delete(tabId);
  }
  activeBadgeTabs.delete(tabId);
  if (chrome.action && chrome.action.setBadgeText) {
    chrome.action.setBadgeText({ tabId, text: '' }).catch(() => {});
  }
}

function applyTabBadge(tabId, text) {
  if (!chrome.action || !chrome.action.setBadgeText) return;
  chrome.action.setBadgeText({ tabId, text }).catch(() => {});
  if (chrome.action.setBadgeBackgroundColor) {
    chrome.action.setBadgeBackgroundColor({ tabId, color: '#2563eb' }).catch(() => {});
  }
  if (chrome.action.setBadgeTextColor) {
    chrome.action.setBadgeTextColor({ tabId, color: '#ffffff' }).catch(() => {});
  }
  activeBadgeTabs.add(tabId);
}

function updateTabBadge(tabId, state, settings) {
  if (!tabId || !chrome.action) return;
  if (!settings || settings.showBadgeProgress === false || !state || !state.isTranslating) {
    clearTabBadge(tabId);
    return;
  }

  const badgeText = formatBadgeText(state.progress);
  if (activeBadgeTabs.has(tabId)) {
    applyTabBadge(tabId, badgeText);
    return;
  }

  if (badgeTimers.has(tabId)) return;
  const timer = setTimeout(() => {
    badgeTimers.delete(tabId);
    const latest = tabStates.get(tabId);
    if (latest && latest.isTranslating) {
      applyTabBadge(tabId, formatBadgeText(latest.progress));
    }
  }, 150);
  badgeTimers.set(tabId, timer);
}

// Concurrency Semaphore
class RequestQueue {
  constructor(concurrency = 6) {
    this.concurrency = concurrency;
    this.running = 0;
    this.queue = [];
  }

  setConcurrency(limit) {
    this.concurrency = Math.max(1, Math.min(limit, 12));
  }

  add(task) {
    return new Promise((resolve, reject) => {
      this.queue.push({ task, resolve, reject });
      this.dequeue();
    });
  }

  dequeue() {
    if (this.running >= this.concurrency || this.queue.length === 0) {
      return;
    }

    const { task, resolve, reject } = this.queue.shift();
    this.running++;

    task()
      .then(resolve)
      .catch(reject)
      .finally(() => {
        this.running--;
        this.dequeue();
      });
  }
}

const queue = new RequestQueue(DEFAULT_SETTINGS.concurrencyLimit);

// Load settings from storage
async function getSettings() {
  const result = await chrome.storage.local.get('settings');
  return { ...DEFAULT_SETTINGS, ...(result.settings || {}) };
}

// Save settings to storage
async function saveSettings(newSettings) {
  const current = await getSettings();
  const merged = { ...current, ...newSettings };
  await chrome.storage.local.set({ settings: merged });
  queue.setConcurrency(merged.concurrencyLimit || 6);
  return merged;
}

// Cache helpers
function getCached(provider, targetLang, text) {
  const key = `${provider}:${targetLang}:${text}`;
  return translationCache.get(key) || null;
}

function setCache(provider, targetLang, text, value) {
  if (translationCache.size >= MAX_CACHE_SIZE) {
    // Evict oldest entries
    const firstKey = translationCache.keys().next().value;
    if (firstKey) translationCache.delete(firstKey);
  }
  const key = `${provider}:${targetLang}:${text}`;
  translationCache.set(key, value);
}

/**
 * Google Translate Free Client API
 * sl=auto provides per-snippet automatic language detection
 */
async function translateWithGoogle(text, targetLang) {
  const url = new URL('https://translate.googleapis.com/translate_a/single');
  url.searchParams.set('client', 'gtx');
  url.searchParams.set('sl', 'auto');
  url.searchParams.set('tl', targetLang);
  url.searchParams.set('dt', 't');
  url.searchParams.set('q', text);

  const response = await fetch(url.toString(), {
    method: 'GET',
    headers: { 'Accept': 'application/json' }
  });

  if (!response.ok) {
    throw new Error(`Google Translate error: HTTP ${response.status}`);
  }

  const data = await response.json();
  // data[0] contains array of [[translatedChunk, originalChunk], ...]
  // data[2] contains detected source language code, e.g. "es", "ja", "fr"
  // data[6] contains detection confidence in [0, 1] when available
  const chunks = data[0] || [];
  const translatedText = chunks.map(chunk => chunk[0] || '').join('');
  const detectedLang = (data[2] || 'unknown').toLowerCase();
  const confidence = typeof data[6] === 'number' ? data[6] : null;

  return {
    translatedText: translatedText.trim(),
    detectedLang,
    confidence
  };
}

/**
 * LibreTranslate API
 */
async function translateWithLibre(text, targetLang, settings) {
  const baseUrl = settings.libreTranslateUrl.replace(/\/+$/, '');
  const url = `${baseUrl}/translate`;

  const payload = {
    q: text,
    source: 'auto',
    target: targetLang,
    format: 'text'
  };

  if (settings.libreTranslateApiKey) {
    payload.api_key = settings.libreTranslateApiKey;
  }

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });

  if (!response.ok) {
    throw new Error(`LibreTranslate error: HTTP ${response.status}`);
  }

  const data = await response.json();
  const detectedLang = data.detectedLanguage ? (data.detectedLanguage.language || 'unknown') : 'unknown';

  return {
    translatedText: (data.translatedText || '').trim(),
    detectedLang: detectedLang.toLowerCase()
  };
}

/**
 * DeepL API
 */
async function translateWithDeepL(text, targetLang, settings) {
  if (!settings.deeplApiKey) {
    throw new Error('DeepL API Key is missing. Please configure it in the extension Settings tab.');
  }

  const baseUrl = settings.deeplApiUrl.replace(/\/+$/, '');
  const url = `${baseUrl}/v2/translate`;

  // DeepL target language codes for English are EN-GB or EN-US, Portuguese PT-BR or PT-PT
  let target = targetLang.toUpperCase();
  if (target === 'EN') target = 'EN-US';
  if (target === 'PT') target = 'PT-PT';

  const formData = new URLSearchParams();
  formData.append('text', text);
  formData.append('target_lang', target);

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Authorization': `DeepL-Auth-Key ${settings.deeplApiKey}`,
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: formData.toString()
  });

  if (!response.ok) {
    throw new Error(`DeepL API error: HTTP ${response.status}`);
  }

  const data = await response.json();
  const first = data.translations && data.translations[0];
  if (!first) throw new Error('DeepL returned empty translation');

  return {
    translatedText: (first.text || '').trim(),
    detectedLang: (first.detected_source_language || 'unknown').toLowerCase()
  };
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
 * Checks whether a returned translation indicates the source text is unchanged / already in targetLang.
 * Skips no-op responses even when the detector misclassifies short UI labels (e.g. "Edit Avatar" -> "hu").
 */
function isResultAlreadyTarget(originalText, res, targetLang) {
  if (res && res.rejectedLowConfidence) return true;
  const detectedBase = (res.detectedLang || '').toLowerCase().split('-')[0];
  const targetBase = (targetLang || 'en').toLowerCase().split('-')[0];
  const isIdentical = normalizeComparableText(originalText) === normalizeComparableText(res.translatedText);
  return isIdentical || (detectedBase === targetBase && !res.translatedText);
}

/**
 * Returns the word count if text is a short ASCII Latin snippet (no diacritics or non-Latin scripts),
 * otherwise returns 0. Used to gate extra language-detection confidence verification.
 */
function getShortAsciiLatinWordCount(text) {
  const s = String(text || '').trim();
  if (!s || s.length > 48) return 0;
  // Exclude any non-ASCII letter (covers non-Latin scripts AND accented Latin diacritics)
  if (/[^\x00-\x7F]/.test(s)) return 0;
  const words = s.match(/[A-Za-z]+(?:'[A-Za-z]+)?/g) || [];
  return words.length > 0 && words.length <= 4 ? words.length : 0;
}

/**
 * Returns true if a short ASCII Latin translation from clients5 batch should be verified
 * via translate_a/single (client=gtx) for detection confidence.
 */
function shouldVerifyShortLatinDetection(text, res, targetLang) {
  if (!res || typeof res.confidence === 'number') return false;
  if (isResultAlreadyTarget(text, res, targetLang)) return false;
  const detectedBase = (res.detectedLang || '').toLowerCase().split('-')[0];
  const targetBase = (targetLang || 'en').toLowerCase().split('-')[0];
  if (!detectedBase || detectedBase === 'unknown' || detectedBase === targetBase) return false;
  return getShortAsciiLatinWordCount(text) > 0;
}

/**
 * Returns true if a verified short ASCII Latin detection has too-low confidence to trust
 * (e.g. proper noun "Tanya Roberts" -> Indonesian at 0.58 vs "On y va!" -> French at 0.94).
 */
function isLowConfidenceShortDetection(text, res) {
  if (!res || typeof res.confidence !== 'number') return false;
  const wc = getShortAsciiLatinWordCount(text);
  if (wc === 0) return false;
  const minConfidence = wc <= 2 ? 0.85 : 0.75;
  return res.confidence < minConfidence;
}

/**
 * Normalizes a verified Google result so low-confidence short ASCII Latin false positives
 * (e.g. person names) are rejected and cached as unchanged target-language text.
 */
function finalizeGoogleResult(text, res) {
  if (isLowConfidenceShortDetection(text, res)) {
    return {
      translatedText: text,
      detectedLang: res.detectedLang,
      confidence: res.confidence,
      rejectedLowConfidence: true
    };
  }
  return res;
}

/**
 * Splits items into batches constrained by both item count and total text length.
 */
function buildTranslationChunks(items, maxItems = 25, maxChars = 8000) {
  const chunks = [];
  let current = [];
  let currentChars = 0;

  for (const item of items) {
    const len = (item.text || '').length;
    if (current.length > 0 && (current.length >= maxItems || currentChars + len > maxChars)) {
      chunks.push(current);
      current = [];
      currentChars = 0;
    }
    current.push(item);
    currentChars += len;
  }

  if (current.length > 0) {
    chunks.push(current);
  }
  return chunks;
}

/**
 * Dispatches translation through queue and chosen provider
 */
async function translateSnippet(text, targetLang, settings) {
  const cached = getCached(settings.provider, targetLang, text);
  if (cached) {
    return cached;
  }

  const task = async () => {
    let result;
    if (settings.provider === 'libretranslate') {
      result = await translateWithLibre(text, targetLang, settings);
    } else if (settings.provider === 'deepl') {
      result = await translateWithDeepL(text, targetLang, settings);
    } else {
      result = await translateWithGoogle(text, targetLang);
      result = finalizeGoogleResult(text, result);
    }
    if (result && result.translatedText) {
      setCache(settings.provider, targetLang, text, result);
    }
    return result;
  };

  return await queue.add(task);
}

/**
 * Google Translate Batch API (using clients5 endpoint with dict-chrome-ex client)
 * Sends multiple texts in a single POST request while retaining independent language detection.
 */
async function translateWithGoogleBatch(texts, targetLang, attempt = 0) {
  if (texts.length === 0) return [];

  const url = `https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=auto&tl=${encodeURIComponent(targetLang)}`;
  const params = new URLSearchParams();
  for (const text of texts) {
    params.append('q', text);
  }

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params.toString()
  });

  if ((response.status === 429 || response.status >= 500) && attempt < 1) {
    await new Promise(resolve => setTimeout(resolve, 400));
    return translateWithGoogleBatch(texts, targetLang, attempt + 1);
  }

  if (!response.ok) {
    throw new Error(`Google batch translate error: HTTP ${response.status}`);
  }

  const data = await response.json();
  if (!Array.isArray(data)) {
    throw new Error('Google batch translate returned unexpected response format');
  }

  return data.map(item => {
    if (typeof item === 'string') {
      return { translatedText: item.trim(), detectedLang: 'unknown' };
    }
    if (Array.isArray(item)) {
      return {
        translatedText: (typeof item[0] === 'string' ? item[0] : '').trim(),
        detectedLang: (typeof item[1] === 'string' ? item[1] : 'unknown').toLowerCase()
      };
    }
    return { translatedText: '', detectedLang: 'unknown' };
  });
}

/**
 * Translates a batch of items with native batching for Google and queueing for other engines
 */
async function translateBatch(items, targetLang, settings) {
  if (!items || items.length === 0) return [];

  // 1. Resolve from in-memory cache first
  const resultsMap = new Map();
  const unCachedItems = [];

  for (const item of items) {
    const cached = getCached(settings.provider, targetLang, item.text);
    if (cached && cached.translatedText) {
      resultsMap.set(item.id, {
        id: item.id,
        originalText: item.text,
        translatedText: cached.translatedText,
        detectedLang: cached.detectedLang,
        isAlreadyTargetLang: isResultAlreadyTarget(item.text, cached, targetLang)
      });
    } else {
      unCachedItems.push(item);
    }
  }

  // 2. Translate un-cached items
  if (unCachedItems.length > 0) {
    if (settings.provider === 'google') {
      const chunks = buildTranslationChunks(unCachedItems, 25, 8000);
      for (const chunk of chunks) {
        const texts = chunk.map(c => c.text);

        try {
          const batchResults = await translateWithGoogleBatch(texts, targetLang);
          const verifyJobs = [];

          for (let j = 0; j < chunk.length; j++) {
            const item = chunk[j];
            const res = batchResults[j];

            if (!res || !res.translatedText) {
              resultsMap.set(item.id, {
                id: item.id,
                originalText: item.text,
                translatedText: item.text,
                detectedLang: 'unknown',
                error: 'Missing or empty translation in batch response'
              });
              continue;
            }

            if (shouldVerifyShortLatinDetection(item.text, res, targetLang)) {
              verifyJobs.push({ item, fallback: res });
              continue;
            }

            setCache(settings.provider, targetLang, item.text, res);

            resultsMap.set(item.id, {
              id: item.id,
              originalText: item.text,
              translatedText: res.translatedText,
              detectedLang: res.detectedLang,
              isAlreadyTargetLang: isResultAlreadyTarget(item.text, res, targetLang)
            });
          }

          if (verifyJobs.length > 0) {
            await Promise.all(verifyJobs.map(async ({ item, fallback }) => {
              let finalRes = fallback;
              try {
                const verified = await queue.add(() => translateWithGoogle(item.text, targetLang));
                if (verified && verified.translatedText) {
                  finalRes = finalizeGoogleResult(item.text, verified);
                }
              } catch (verifyErr) {
                console.warn('Confidence verification failed, using batch result:', verifyErr);
              }

              setCache(settings.provider, targetLang, item.text, finalRes);

              resultsMap.set(item.id, {
                id: item.id,
                originalText: item.text,
                translatedText: finalRes.translatedText,
                detectedLang: finalRes.detectedLang,
                isAlreadyTargetLang: isResultAlreadyTarget(item.text, finalRes, targetLang)
              });
            }));
          }
        } catch (err) {
          console.warn('Batch translation failed, falling back to single items:', err);
          // Fallback to item-by-item translation with queue
          await Promise.all(chunk.map(async (item) => {
            try {
              const res = await translateSnippet(item.text, targetLang, settings);
              if (!res || !res.translatedText) {
                resultsMap.set(item.id, {
                  id: item.id,
                  originalText: item.text,
                  translatedText: item.text,
                  detectedLang: 'unknown',
                  error: 'Empty translation returned'
                });
                return;
              }

              resultsMap.set(item.id, {
                id: item.id,
                originalText: item.text,
                translatedText: res.translatedText,
                detectedLang: res.detectedLang,
                isAlreadyTargetLang: isResultAlreadyTarget(item.text, res, targetLang)
              });
            } catch (singleErr) {
              resultsMap.set(item.id, {
                id: item.id,
                originalText: item.text,
                translatedText: item.text,
                detectedLang: 'unknown',
                error: singleErr.message
              });
            }
          }));
        }
      }
    } else {
      // Non-google providers (LibreTranslate or DeepL)
      await Promise.all(unCachedItems.map(async (item) => {
        try {
          const res = await translateSnippet(item.text, targetLang, settings);
          if (!res || !res.translatedText) {
            resultsMap.set(item.id, {
              id: item.id,
              originalText: item.text,
              translatedText: item.text,
              detectedLang: 'unknown',
              error: 'Empty translation returned'
            });
            return;
          }

          resultsMap.set(item.id, {
            id: item.id,
            originalText: item.text,
            translatedText: res.translatedText,
            detectedLang: res.detectedLang,
            isAlreadyTargetLang: isResultAlreadyTarget(item.text, res, targetLang)
          });
        } catch (singleErr) {
          resultsMap.set(item.id, {
            id: item.id,
            originalText: item.text,
            translatedText: item.text,
            detectedLang: 'unknown',
            error: singleErr.message
          });
        }
      }));
    }
  }

  // 3. Return items in original request order
  return items.map(item => resultsMap.get(item.id) || {
    id: item.id,
    originalText: item.text,
    translatedText: item.text,
    detectedLang: 'unknown',
    error: 'Missing translation result'
  });
}

// Initialize Context Menus
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: 'polyglot-translate-page',
      title: 'Translate Page',
      contexts: ['page']
    });

    chrome.contextMenus.create({
      id: 'polyglot-translate-selection',
      title: 'Translate Selection',
      contexts: ['selection']
    });
  });
});

// Handle Context Menu clicks
chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (!tab || !tab.id) return;

  if (info.menuItemId === 'polyglot-translate-page') {
    const settings = await getSettings();
    chrome.tabs.sendMessage(tab.id, {
      action: 'TRANSLATE_PAGE',
      targetLang: settings.targetLang,
      displayMode: settings.displayMode
    });
  } else if (info.menuItemId === 'polyglot-translate-selection') {
    const settings = await getSettings();
    chrome.tabs.sendMessage(tab.id, {
      action: 'TRANSLATE_SELECTION',
      selectedText: info.selectionText,
      targetLang: settings.targetLang
    });
  }
});

// Message Router
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    try {
      if (message.action === 'TRANSLATE_BATCH') {
        const settings = await getSettings();
        const targetLang = message.targetLang || settings.targetLang;
        const results = await translateBatch(message.items, targetLang, settings);
        sendResponse({ success: true, results });
      } else if (message.action === 'GET_SETTINGS') {
        const settings = await getSettings();
        sendResponse({ success: true, settings });
      } else if (message.action === 'SET_SETTINGS') {
        const updated = await saveSettings(message.settings);
        if (updated.showBadgeProgress === false) {
          for (const id of new Set([...tabStates.keys(), ...badgeTimers.keys(), ...activeBadgeTabs])) {
            clearTabBadge(id);
          }
        }
        sendResponse({ success: true, settings: updated });
      } else if (message.action === 'UPDATE_TAB_STATE') {
        const tabId = sender.tab ? sender.tab.id : message.tabId;
        if (tabId) {
          tabStates.set(tabId, message.state);
          const settings = await getSettings();
          updateTabBadge(tabId, message.state, settings);
        }
        sendResponse({ success: true });
      } else if (message.action === 'GET_TAB_STATE') {
        const tabId = message.tabId;
        const state = tabStates.get(tabId) || { isTranslated: false, stats: { total: 0, languages: {} } };
        sendResponse({ success: true, state });
      } else {
        sendResponse({ error: `Unknown action: ${message.action}` });
      }
    } catch (err) {
      console.error('Background message error:', err);
      sendResponse({ error: err.message });
    }
  })();

  return true; // Keep message channel open for async response
});

// Clear stale state & badge when navigating to a new page
chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === 'loading') {
    tabStates.delete(tabId);
    clearTabBadge(tabId);
  }
});

// Clean up state when tab is closed
chrome.tabs.onRemoved.addListener((tabId) => {
  tabStates.delete(tabId);
  clearTabBadge(tabId);
});

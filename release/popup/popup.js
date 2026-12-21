/**
 * Polyglot Page Translator - Unified Popup Logic (Translate + Settings)
 */

document.addEventListener('DOMContentLoaded', async () => {
  // Configurable report destinations (set REPORT_EMAIL or REPORT_FORM_URL to customize Option 2)
  const GITHUB_REPO_ISSUES_URL = 'https://github.com/PlasmaDrifter/Polyglot-Page-Translator/issues/new';
  const REPORT_EMAIL = '';
  const REPORT_FORM_URL = '';
  const MAX_PREFILL_NOTES = 1200;

  // Tabs
  const tabs = [
    document.getElementById('tab-translate'),
    document.getElementById('tab-settings'),
    document.getElementById('tab-report')
  ];
  const panels = [
    document.getElementById('panel-translate'),
    document.getElementById('panel-settings'),
    document.getElementById('panel-report')
  ];

  // Translate view controls
  const selectTargetLang = document.getElementById('select-target-lang');
  const modeReplace = document.getElementById('mode-replace');
  const modeBilingual = document.getElementById('mode-bilingual');
  const btnTranslate = document.getElementById('btn-translate');
  const btnRestore = document.getElementById('btn-restore');
  const statsTotal = document.getElementById('stats-total');
  const statsList = document.getElementById('stats-list');
  const chkAutoDomain = document.getElementById('chk-auto-domain');
  const autoDomainLabel = document.getElementById('auto-domain-label');
  const chkExcludeDomain = document.getElementById('chk-exclude-domain');
  const excludeDomainLabel = document.getElementById('exclude-domain-label');

  // Settings view controls
  const indicatorStyleSelect = document.getElementById('indicator-style-select');
  const indicatorColorGroup = document.getElementById('indicator-color-group');
  const indicatorColorInput = document.getElementById('indicator-color-input');
  const indicatorColorHex = document.getElementById('indicator-color-hex');
  const swatchButtons = Array.from(document.querySelectorAll('.swatch-btn'));
  const previewTextWrapper = document.getElementById('preview-text-wrapper');
  const chkProgressBadge = document.getElementById('chk-progress-badge');
  const chkProgressPill = document.getElementById('chk-progress-pill');
  const chkProgressPopup = document.getElementById('chk-progress-popup');
  const chkAutoAll = document.getElementById('chk-auto-all');
  const chkSkipLocal = document.getElementById('chk-skip-local');
  const newDomainInput = document.getElementById('new-domain-input');
  const btnAddDomain = document.getElementById('btn-add-domain');
  const domainsList = document.getElementById('domains-list');
  const newExcludedDomainInput = document.getElementById('new-excluded-domain-input');
  const btnAddExcludedDomain = document.getElementById('btn-add-excluded-domain');
  const excludedDomainsList = document.getElementById('excluded-domains-list');
  const providerSelect = document.getElementById('provider-select');
  const libreGroup = document.getElementById('libre-group');
  const libreUrl = document.getElementById('libre-url');
  const libreKey = document.getElementById('libre-key');
  const deeplGroup = document.getElementById('deepl-group');
  const deeplKey = document.getElementById('deepl-key');
  const deeplUrl = document.getElementById('deepl-url');
  const concurrencyInput = document.getElementById('concurrency-input');

  // Report view controls
  const reportSiteInput = document.getElementById('report-site');
  const reportIncludeUrl = document.getElementById('report-include-url');
  const reportIssueType = document.getElementById('report-issue-type');
  const reportNotesInput = document.getElementById('report-notes');
  const reportMeta = document.getElementById('report-meta');
  const btnReportGithub = document.getElementById('btn-report-github');
  const btnReportEmail = document.getElementById('btn-report-email');
  const btnReportCopy = document.getElementById('btn-report-copy');

  // Footer
  const statusIndicator = document.getElementById('status-indicator');
  const engineBadge = document.getElementById('engine-badge');

  let currentTab = null;
  let currentHost = '';
  let currentPageUrl = '';
  let activeSettings = {};
  let lastStatusText = 'Ready';
  let lastIsWorking = false;
  let showPopupProgressPulse = true;
  let statusResetTimer = null;
  let colorSaveTimer = null;
  let engineSaveTimer = null;

  const PREVIEW_STYLE_CLASSES = [
    'is-dot-large',
    'is-dot-small',
    'is-brackets',
    'is-arrows',
    'is-bar',
    'is-highlight'
  ];

  function hexToRgba(hex, alpha = 0.18) {
    let clean = (hex || '').replace('#', '').trim();
    if (clean.length === 3) {
      clean = clean.split('').map(c => c + c).join('');
    }
    if (!/^[0-9a-fA-F]{6}$/.test(clean)) {
      return `rgba(234, 179, 8, ${alpha})`;
    }
    const num = parseInt(clean, 16);
    const r = (num >> 16) & 255;
    const g = (num >> 8) & 255;
    const b = num & 255;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function applyStatusIndicator(text, isWorking = false) {
    lastStatusText = text;
    lastIsWorking = Boolean(isWorking);
    statusIndicator.textContent = text;
    statusIndicator.classList.remove('is-saved');
    statusIndicator.classList.toggle('is-working', lastIsWorking && showPopupProgressPulse);
  }

  function showTransientNotice(text, isSuccess = true) {
    clearTimeout(statusResetTimer);
    statusIndicator.textContent = text;
    statusIndicator.classList.remove('is-working');
    statusIndicator.classList.toggle('is-saved', isSuccess);
    statusResetTimer = setTimeout(() => {
      statusIndicator.textContent = lastStatusText;
      statusIndicator.classList.remove('is-saved');
      statusIndicator.classList.toggle('is-working', lastIsWorking && showPopupProgressPulse);
    }, 1600);
  }

  function showSavedNotice() {
    showTransientNotice('Saved', true);
  }

  async function persistSettings(partial, notify = true) {
    activeSettings = { ...activeSettings, ...partial };
    try {
      const res = await chrome.runtime.sendMessage({
        action: 'SET_SETTINGS',
        settings: partial
      });
      if (res && res.settings) {
        activeSettings = res.settings;
      }
      if (notify) {
        showSavedNotice();
      }
    } catch (err) {
      console.error('Failed to save settings:', err);
      statusIndicator.textContent = 'Save failed';
      statusIndicator.classList.remove('is-saved');
    }
  }

  // Accessible tab switching with roving tabindex
  function selectTab(index, moveFocus = false) {
    tabs.forEach((tab, i) => {
      const selected = i === index;
      tab.setAttribute('aria-selected', String(selected));
      tab.setAttribute('tabindex', selected ? '0' : '-1');
      panels[i].hidden = !selected;
    });
    if (moveFocus) {
      tabs[index].focus();
    }
    if (index === 2) {
      updateReportMeta();
    }
  }

  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => selectTab(index));
    tab.addEventListener('keydown', (e) => {
      let nextIndex = null;
      if (e.key === 'ArrowRight') nextIndex = (index + 1) % tabs.length;
      else if (e.key === 'ArrowLeft') nextIndex = (index - 1 + tabs.length) % tabs.length;
      else if (e.key === 'Home') nextIndex = 0;
      else if (e.key === 'End') nextIndex = tabs.length - 1;

      if (nextIndex !== null) {
        e.preventDefault();
        selectTab(nextIndex, true);
      }
    });
  });

  // 1. Populate target language dropdown
  function populateLanguages(selectedCode = 'en') {
    selectTargetLang.textContent = '';
    const priority = ['en', 'es', 'fr', 'de', 'ja', 'zh', 'ru', 'pt', 'it', 'ko', 'ar'];
    const sorted = [...SUPPORTED_LANGUAGES].sort((a, b) => {
      const aP = priority.indexOf(a.code);
      const bP = priority.indexOf(b.code);
      if (aP !== -1 && bP !== -1) return aP - bP;
      if (aP !== -1) return -1;
      if (bP !== -1) return 1;
      return a.name.localeCompare(b.name);
    });

    for (const lang of sorted) {
      const opt = document.createElement('option');
      opt.value = lang.code;
      opt.textContent = `${lang.name} (${lang.native})`;
      if (lang.code === selectedCode) {
        opt.selected = true;
      }
      selectTargetLang.appendChild(opt);
    }
  }

  // 2. Indicator controls and live preview
  function updateSwatchSelection(color) {
    const normalized = (color || '').toLowerCase();
    for (const btn of swatchButtons) {
      const match = (btn.getAttribute('data-color') || '').toLowerCase() === normalized;
      btn.setAttribute('aria-pressed', String(match));
    }
  }

  function updateIndicatorPreview() {
    const style = indicatorStyleSelect.value || 'dot-large';
    const color = indicatorColorInput.value || '#eab308';
    const isNone = style === 'none';

    indicatorColorGroup.hidden = isNone;
    indicatorColorHex.textContent = color.toLowerCase();
    updateSwatchSelection(color);

    document.documentElement.style.setProperty('--preview-color', color);
    document.documentElement.style.setProperty('--preview-highlight-bg', hexToRgba(color, 0.18));

    previewTextWrapper.classList.remove(...PREVIEW_STYLE_CLASSES);
    if (!isNone) {
      previewTextWrapper.classList.add(`is-${style}`);
    }
  }

  indicatorStyleSelect.addEventListener('change', () => {
    const style = indicatorStyleSelect.value;
    updateIndicatorPreview();
    persistSettings({
      translationIndicatorStyle: style,
      showTranslationIndicator: style !== 'none'
    });
  });

  indicatorColorInput.addEventListener('input', () => {
    updateIndicatorPreview();
    clearTimeout(colorSaveTimer);
    colorSaveTimer = setTimeout(() => {
      colorSaveTimer = null;
      persistSettings({ translationIndicatorColor: indicatorColorInput.value });
    }, 150);
  });

  for (const btn of swatchButtons) {
    btn.addEventListener('click', () => {
      const color = btn.getAttribute('data-color');
      if (!color) return;
      indicatorColorInput.value = color;
      updateIndicatorPreview();
      persistSettings({ translationIndicatorColor: color });
    });
  }

  // 3. Domain list rendering & management (allowlist + blocklist)
  function syncCurrentHostToggles() {
    if (!currentHost) return;
    chkAutoDomain.checked = matchesDomainList(currentHost, activeSettings.autoTranslateDomains || []);
    chkExcludeDomain.checked = matchesDomainList(currentHost, activeSettings.excludedDomains || []);
  }

  function renderDomainList(container, domains, emptyMessage, settingKey) {
    container.textContent = '';
    if (!domains || domains.length === 0) {
      const emptyDiv = document.createElement('div');
      emptyDiv.className = 'domains-empty';
      emptyDiv.textContent = emptyMessage;
      container.appendChild(emptyDiv);
      return;
    }

    for (const domain of domains) {
      const item = document.createElement('div');
      item.className = 'domain-item';

      const nameSpan = document.createElement('span');
      nameSpan.className = 'domain-name';
      nameSpan.textContent = domain;

      const deleteBtn = document.createElement('button');
      deleteBtn.type = 'button';
      deleteBtn.className = 'domain-delete-btn';
      deleteBtn.textContent = '×';
      deleteBtn.setAttribute('aria-label', `Remove ${domain}`);

      deleteBtn.addEventListener('click', async () => {
        const updated = (activeSettings[settingKey] || []).filter(d => d !== domain);
        renderDomainList(container, updated, emptyMessage, settingKey);
        await persistSettings({ [settingKey]: updated });
        syncCurrentHostToggles();
      });

      item.appendChild(nameSpan);
      item.appendChild(deleteBtn);
      container.appendChild(item);
    }
  }

  function renderDomains(domains = []) {
    renderDomainList(domainsList, domains, 'No domains configured.', 'autoTranslateDomains');
  }

  function renderExcludedDomains(domains = []) {
    renderDomainList(excludedDomainsList, domains, 'No excluded domains.', 'excludedDomains');
  }

  async function addDomainToList(inputEl, settingKey, otherKey) {
    const val = normalizeDomain(inputEl.value);
    if (!val) return;

    const current = Array.isArray(activeSettings[settingKey])
      ? [...activeSettings[settingKey]]
      : [];
    const partial = {};
    if (!current.includes(val)) {
      current.push(val);
      partial[settingKey] = current;
    }
    if (otherKey && Array.isArray(activeSettings[otherKey]) && activeSettings[otherKey].includes(val)) {
      partial[otherKey] = activeSettings[otherKey].filter(d => d !== val);
    }

    inputEl.value = '';
    if (Object.keys(partial).length > 0) {
      await persistSettings(partial);
      renderDomains(activeSettings.autoTranslateDomains || []);
      renderExcludedDomains(activeSettings.excludedDomains || []);
      syncCurrentHostToggles();
    }
  }

  btnAddDomain.addEventListener('click', () => addDomainToList(newDomainInput, 'autoTranslateDomains', 'excludedDomains'));
  newDomainInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      addDomainToList(newDomainInput, 'autoTranslateDomains', 'excludedDomains');
    }
  });

  btnAddExcludedDomain.addEventListener('click', () => addDomainToList(newExcludedDomainInput, 'excludedDomains', 'autoTranslateDomains'));
  newExcludedDomainInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      addDomainToList(newExcludedDomainInput, 'excludedDomains', 'autoTranslateDomains');
    }
  });

  chkProgressBadge.addEventListener('change', () => {
    persistSettings({ showBadgeProgress: chkProgressBadge.checked });
  });

  chkProgressPill.addEventListener('change', () => {
    persistSettings({ showPageProgressPill: chkProgressPill.checked });
  });

  chkProgressPopup.addEventListener('change', () => {
    showPopupProgressPulse = chkProgressPopup.checked;
    statusIndicator.classList.toggle('is-working', lastIsWorking && showPopupProgressPulse);
    persistSettings({ showPopupProgressPulse });
  });

  chkAutoAll.addEventListener('change', () => {
    persistSettings({ autoTranslateAllPages: chkAutoAll.checked });
  });

  chkSkipLocal.addEventListener('change', () => {
    persistSettings({ skipLocalWebapps: chkSkipLocal.checked });
  });

  // 4. Engine settings
  function updateProviderVisibility() {
    const provider = providerSelect.value;
    libreGroup.hidden = provider !== 'libretranslate';
    deeplGroup.hidden = provider !== 'deepl';
    engineBadge.textContent = provider.toUpperCase();
  }

  providerSelect.addEventListener('change', () => {
    updateProviderVisibility();
    persistSettings({ provider: providerSelect.value });
  });

  function scheduleEngineTextSave() {
    clearTimeout(engineSaveTimer);
    engineSaveTimer = setTimeout(() => {
      engineSaveTimer = null;
      saveEngineFields();
    }, 400);
  }

  function saveEngineFields() {
    clearTimeout(engineSaveTimer);
    engineSaveTimer = null;
    const rawConcurrency = parseInt(concurrencyInput.value, 10);
    const concurrencyLimit = Number.isFinite(rawConcurrency)
      ? Math.max(1, Math.min(12, rawConcurrency))
      : 6;
    if (String(concurrencyLimit) !== concurrencyInput.value) {
      concurrencyInput.value = String(concurrencyLimit);
    }

    persistSettings({
      libreTranslateUrl: libreUrl.value.trim(),
      libreTranslateApiKey: libreKey.value.trim(),
      deeplApiKey: deeplKey.value.trim(),
      deeplApiUrl: deeplUrl.value,
      concurrencyLimit
    });
  }

  window.addEventListener('pagehide', () => {
    if (colorSaveTimer !== null) {
      clearTimeout(colorSaveTimer);
      colorSaveTimer = null;
      persistSettings({ translationIndicatorColor: indicatorColorInput.value }, false);
    }
    if (engineSaveTimer !== null) {
      saveEngineFields();
    }
  });

  libreUrl.addEventListener('input', scheduleEngineTextSave);
  libreKey.addEventListener('input', scheduleEngineTextSave);
  deeplKey.addEventListener('input', scheduleEngineTextSave);
  libreUrl.addEventListener('blur', saveEngineFields);
  libreKey.addEventListener('blur', saveEngineFields);
  deeplKey.addEventListener('blur', saveEngineFields);
  deeplUrl.addEventListener('change', saveEngineFields);
  concurrencyInput.addEventListener('change', saveEngineFields);

  // Accessible password show/hide toggles
  document.querySelectorAll('.password-toggle').forEach(btn => {
    btn.addEventListener('click', () => {
      const targetId = btn.getAttribute('data-target');
      const input = targetId ? document.getElementById(targetId) : null;
      if (!input) return;
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      btn.setAttribute('aria-pressed', String(show));
      btn.setAttribute('aria-label', show ? 'Hide API key' : 'Show API key');
    });
  });

  // 5. Translate tab controls
  selectTargetLang.addEventListener('change', () => {
    persistSettings({ targetLang: selectTargetLang.value });
  });

  function onDisplayModeChange() {
    const displayMode = modeBilingual.checked ? 'bilingual' : 'replace';
    persistSettings({ displayMode });
  }
  modeReplace.addEventListener('change', onDisplayModeChange);
  modeBilingual.addEventListener('change', onDisplayModeChange);

  chkAutoDomain.addEventListener('change', async () => {
    if (!currentHost) return;
    let allow = Array.isArray(activeSettings.autoTranslateDomains)
      ? [...activeSettings.autoTranslateDomains]
      : [];
    let deny = Array.isArray(activeSettings.excludedDomains)
      ? [...activeSettings.excludedDomains]
      : [];

    if (chkAutoDomain.checked) {
      if (!allow.includes(currentHost)) allow.push(currentHost);
      deny = deny.filter(d => {
        const clean = normalizeDomain(d);
        return clean !== currentHost && !currentHost.endsWith(`.${clean}`);
      });
    } else {
      allow = allow.filter(d => {
        const clean = normalizeDomain(d);
        return clean !== currentHost && !currentHost.endsWith(`.${clean}`);
      });
    }

    renderDomains(allow);
    renderExcludedDomains(deny);
    await persistSettings({ autoTranslateDomains: allow, excludedDomains: deny });
    syncCurrentHostToggles();
  });

  chkExcludeDomain.addEventListener('change', async () => {
    if (!currentHost) return;
    let allow = Array.isArray(activeSettings.autoTranslateDomains)
      ? [...activeSettings.autoTranslateDomains]
      : [];
    let deny = Array.isArray(activeSettings.excludedDomains)
      ? [...activeSettings.excludedDomains]
      : [];

    if (chkExcludeDomain.checked) {
      if (!deny.includes(currentHost)) deny.push(currentHost);
      allow = allow.filter(d => {
        const clean = normalizeDomain(d);
        return clean !== currentHost && !currentHost.endsWith(`.${clean}`);
      });
    } else {
      deny = deny.filter(d => {
        const clean = normalizeDomain(d);
        return clean !== currentHost && !currentHost.endsWith(`.${clean}`);
      });
    }

    renderDomains(allow);
    renderExcludedDomains(deny);
    await persistSettings({ autoTranslateDomains: allow, excludedDomains: deny });
    syncCurrentHostToggles();

    if (chkExcludeDomain.checked && currentTab && currentTab.id) {
      chrome.tabs.sendMessage(currentTab.id, { action: 'RESTORE_PAGE' }).catch(() => {});
    }
  });

  function renderStats(stats) {
    statsList.textContent = '';
    if (!stats || !stats.languages || Object.keys(stats.languages).length === 0) {
      statsTotal.textContent = `${stats?.total || 0} Blocks`;
      const emptySpan = document.createElement('span');
      emptySpan.className = 'stats-empty';
      emptySpan.textContent = 'Click "Translate Page" to detect and translate all languages on this page.';
      statsList.appendChild(emptySpan);
      return;
    }

    statsTotal.textContent = `${stats.total} Blocks`;
    const sortedEntries = Object.entries(stats.languages).sort((a, b) => b[1] - a[1]);

    for (const [code, count] of sortedEntries) {
      const chip = document.createElement('div');
      chip.className = 'stats-chip';

      const nameSpan = document.createElement('span');
      nameSpan.textContent = getLanguageName(code);

      const countSpan = document.createElement('span');
      countSpan.className = 'stats-chip-count';
      countSpan.textContent = String(count);

      chip.appendChild(nameSpan);
      chip.appendChild(countSpan);
      statsList.appendChild(chip);
    }
  }

  function formatWorkingStatus(progress) {
    if (!progress || !progress.totalBatches || progress.totalBatches <= 1) {
      return 'Translating...';
    }
    const step = Math.min((progress.completedBatches || 0) + 1, progress.totalBatches);
    return `Translating ${step}/${progress.totalBatches}...`;
  }

  function updateUIWithState(state) {
    clearTimeout(statusResetTimer);
    if (state.isTranslating) {
      applyStatusIndicator(formatWorkingStatus(state.progress), true);
      btnTranslate.disabled = true;
      btnRestore.hidden = true;
    } else if (state.isTranslated) {
      applyStatusIndicator('Page translated', false);
      btnTranslate.disabled = false;
      btnTranslate.textContent = 'Re-translate';
      btnRestore.hidden = false;
    } else {
      applyStatusIndicator('Ready', false);
      btnTranslate.disabled = false;
      btnTranslate.textContent = 'Translate Page';
      btnRestore.hidden = true;
    }

    if (state.targetLang && state.isTranslated) {
      selectTargetLang.value = state.targetLang;
    }
    if (state.displayMode && state.isTranslated) {
      if (state.displayMode === 'bilingual') modeBilingual.checked = true;
      else modeReplace.checked = true;
    }

    renderStats(state.stats);
  }

  // Receive live progress updates pushed from the active tab's content script
  chrome.runtime.onMessage.addListener((message, sender) => {
    if (message && message.action === 'UPDATE_TAB_STATE' && message.state) {
      if (currentTab && sender.tab && sender.tab.id === currentTab.id) {
        updateUIWithState(message.state);
      }
    }
  });

  async function refreshTabState() {
    if (!currentTab || !currentTab.id) return;

    try {
      const status = await chrome.tabs.sendMessage(currentTab.id, { action: 'GET_STATUS' });
      if (status) {
        updateUIWithState(status);
        return;
      }
    } catch (e) {
      // Content script unavailable on restricted pages
    }

    try {
      const bgState = await chrome.runtime.sendMessage({ action: 'GET_TAB_STATE', tabId: currentTab.id });
      if (bgState && bgState.state) {
        updateUIWithState(bgState.state);
      }
    } catch (e) {
      // Background unavailable
    }
  }

  btnTranslate.addEventListener('click', async () => {
    if (!currentTab || !currentTab.id) return;

    const targetLang = selectTargetLang.value;
    const displayMode = modeBilingual.checked ? 'bilingual' : 'replace';

    applyStatusIndicator('Translating...', true);
    btnTranslate.disabled = true;

    await persistSettings({ targetLang, displayMode }, false);

    try {
      await chrome.tabs.sendMessage(currentTab.id, {
        action: 'TRANSLATE_PAGE',
        targetLang,
        displayMode
      });

      setTimeout(refreshTabState, 1200);
    } catch (err) {
      console.error('Failed to dispatch translation:', err);
      applyStatusIndicator('Cannot translate this page', false);
      btnTranslate.disabled = false;
    }
  });

  btnRestore.addEventListener('click', async () => {
    if (!currentTab || !currentTab.id) return;

    try {
      await chrome.tabs.sendMessage(currentTab.id, { action: 'RESTORE_PAGE' });
      setTimeout(refreshTabState, 150);
    } catch (err) {
      console.error('Failed to restore page:', err);
    }
  });

  // 6. Report site controls
  function getExtensionVersion() {
    try {
      return chrome.runtime.getManifest().version || 'unknown';
    } catch (e) {
      return 'unknown';
    }
  }

  function updateReportMeta() {
    const version = getExtensionVersion();
    const target = selectTargetLang.value || activeSettings.targetLang || 'en';
    const mode = modeBilingual.checked ? 'bilingual' : (activeSettings.displayMode || 'replace');
    const engine = providerSelect.value || activeSettings.provider || 'google';
    reportMeta.textContent = `Includes: v${version} | ${target} | ${mode} | ${engine}`;
  }

  function syncReportSiteField() {
    if (reportIncludeUrl.checked && currentPageUrl) {
      reportSiteInput.value = currentPageUrl;
    } else if (currentHost) {
      reportSiteInput.value = currentHost;
    }
  }

  function buildReportData() {
    const site = reportSiteInput.value.trim() || currentHost || 'unspecified site';
    const issueType = reportIssueType.value || 'Other';
    const version = getExtensionVersion();
    const targetLang = selectTargetLang.value || activeSettings.targetLang || 'en';
    const displayMode = modeBilingual.checked ? 'bilingual' : (activeSettings.displayMode || 'replace');
    const engine = providerSelect.value || activeSettings.provider || 'google';
    const rawNotes = reportNotesInput.value.trim();
    const notes = rawNotes.length > MAX_PREFILL_NOTES
      ? `${rawNotes.slice(0, MAX_PREFILL_NOTES)}\n\n[Truncated - paste remaining details here if needed]`
      : rawNotes;

    const title = `Site adjustment: ${site} (${issueType})`;
    const bodyLines = [
      `Site: ${site}`,
      `Issue type: ${issueType}`,
      `Extension version: ${version}`,
      `Target language: ${targetLang}`,
      `Display mode: ${displayMode}`,
      `Engine: ${engine}`
    ];
    if (notes) {
      bodyLines.push('', 'Details:', notes);
    }

    return {
      site,
      issueType,
      version,
      targetLang,
      displayMode,
      engine,
      notes,
      title,
      plainText: bodyLines.join('\n')
    };
  }

  function updateReportSecondaryLabel() {
    btnReportEmail.textContent = REPORT_FORM_URL ? 'Open Form' : 'Email Draft';
  }

  reportIncludeUrl.addEventListener('change', syncReportSiteField);
  selectTargetLang.addEventListener('change', updateReportMeta);
  modeReplace.addEventListener('change', updateReportMeta);
  modeBilingual.addEventListener('change', updateReportMeta);
  providerSelect.addEventListener('change', updateReportMeta);

  btnReportGithub.addEventListener('click', () => {
    const report = buildReportData();
    const url = new URL(GITHUB_REPO_ISSUES_URL);
    url.searchParams.set('template', 'site-report.yml');
    url.searchParams.set('title', report.title);
    url.searchParams.set('site', report.site);
    url.searchParams.set('issue-type', report.issueType);
    url.searchParams.set('extension-version', report.version);
    url.searchParams.set('target-language', `${report.targetLang} (${report.displayMode}, ${report.engine})`);
    if (report.notes) {
      url.searchParams.set('notes', report.notes);
    }
    chrome.tabs.create({ url: url.toString() }).catch(() => {
      window.open(url.toString(), '_blank', 'noopener,noreferrer');
    });
  });

  btnReportEmail.addEventListener('click', () => {
    const report = buildReportData();
    if (REPORT_FORM_URL) {
      const formUrl = new URL(REPORT_FORM_URL);
      formUrl.searchParams.set('site', report.site);
      formUrl.searchParams.set('issue_type', report.issueType);
      formUrl.searchParams.set('details', report.plainText);
      chrome.tabs.create({ url: formUrl.toString() }).catch(() => {
        window.open(formUrl.toString(), '_blank', 'noopener,noreferrer');
      });
      return;
    }

    const recipient = encodeURIComponent(REPORT_EMAIL);
    const subject = encodeURIComponent(`[Polyglot] ${report.title}`);
    const body = encodeURIComponent(report.plainText);
    const mailtoUrl = `mailto:${recipient}?subject=${subject}&body=${body}`;
    const link = document.createElement('a');
    link.href = mailtoUrl;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
  });

  btnReportCopy.addEventListener('click', async () => {
    const report = buildReportData();
    try {
      await navigator.clipboard.writeText(report.plainText);
      showTransientNotice('Report copied', true);
    } catch (err) {
      console.error('Failed to copy report:', err);
      showTransientNotice('Copy failed', false);
    }
  });

  // 7. Initialize popup state from settings + active tab
  try {
    const settingsResponse = await chrome.runtime.sendMessage({ action: 'GET_SETTINGS' });
    activeSettings = (settingsResponse && settingsResponse.settings) || {};

    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    currentTab = tab;

    if (currentTab && currentTab.url) {
      try {
        const parsedUrl = new URL(currentTab.url);
        if (parsedUrl.protocol === 'http:' || parsedUrl.protocol === 'https:') {
          currentHost = parsedUrl.hostname.toLowerCase();
          currentPageUrl = parsedUrl.toString();
          autoDomainLabel.textContent = `Always translate ${currentHost}`;
          excludeDomainLabel.textContent = `Never translate ${currentHost}`;
          syncCurrentHostToggles();
          syncReportSiteField();
        } else {
          chkAutoDomain.disabled = true;
          chkExcludeDomain.disabled = true;
          reportIncludeUrl.disabled = true;
        }
      } catch (e) {
        currentHost = '';
        currentPageUrl = '';
        chkAutoDomain.disabled = true;
        chkExcludeDomain.disabled = true;
        reportIncludeUrl.disabled = true;
      }
    } else {
      chkAutoDomain.disabled = true;
      chkExcludeDomain.disabled = true;
      reportIncludeUrl.disabled = true;
    }

    populateLanguages(activeSettings.targetLang || 'en');
    if (activeSettings.displayMode === 'bilingual') {
      modeBilingual.checked = true;
    } else {
      modeReplace.checked = true;
    }

    const effectiveStyle = activeSettings.showTranslationIndicator === false
      ? 'none'
      : (activeSettings.translationIndicatorStyle || 'dot-large');
    indicatorStyleSelect.value = effectiveStyle;
    indicatorColorInput.value = activeSettings.translationIndicatorColor || '#eab308';
    updateIndicatorPreview();

    chkProgressBadge.checked = activeSettings.showBadgeProgress !== false;
    chkProgressPill.checked = activeSettings.showPageProgressPill !== false;
    showPopupProgressPulse = activeSettings.showPopupProgressPulse !== false;
    chkProgressPopup.checked = showPopupProgressPulse;

    chkAutoAll.checked = Boolean(activeSettings.autoTranslateAllPages);
    chkSkipLocal.checked = activeSettings.skipLocalWebapps !== false;
    renderDomains(activeSettings.autoTranslateDomains || []);
    renderExcludedDomains(activeSettings.excludedDomains || []);

    providerSelect.value = activeSettings.provider || 'google';
    libreUrl.value = activeSettings.libreTranslateUrl || 'https://translate.argosopentech.com';
    libreKey.value = activeSettings.libreTranslateApiKey || '';
    deeplKey.value = activeSettings.deeplApiKey || '';
    deeplUrl.value = activeSettings.deeplApiUrl || 'https://api-free.deepl.com';
    concurrencyInput.value = String(activeSettings.concurrencyLimit || 6);
    updateProviderVisibility();
    updateReportSecondaryLabel();
    updateReportMeta();

    await refreshTabState();
  } catch (err) {
    console.error('Initialization error in popup:', err);
    statusIndicator.textContent = 'Error connecting';
  }
});

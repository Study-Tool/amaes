(function () {
    'use strict';

    const SCRIPT_VERSION = "v1.13.22";
    const CLIENT_VERSION = SCRIPT_VERSION.replace(/^v/i, '');
    const COMMUNITY_RELAY_URL = 'https://amaes-community-relay.acads-tools.workers.dev';
    const ANSWER_DB_SCHEMA_VERSION = 2;
    const ANSWER_SHARING_DISABLED_COURSES = new Set();
    const CONTRIBUTOR_ID_STORAGE_KEY = 'amaes_anonymous_contributor_id';
    const SUPPORTED_AMAES_HOSTS = ['semestral.amaes.com', 'semestralexam.amaes.com'];

    function isSupportedMoodleHost(host = (window.location && window.location.hostname)) {
        return SUPPORTED_AMAES_HOSTS.includes(host);
    }

    // ==========================================
    // Cross-Domain Persistent Storage Bridge (GM_storage <-> localStorage)
    // Ensures credentials, API keys, terms acceptance, and settings
    // seamlessly transfer between semestral.amaes.com and semestralexam.amaes.com
    // ==========================================
    const SHARED_STORAGE_KEYS = [
        'amaes_terms_acknowledged',
        'amaes_welcome_dismissed',
        'amaes_gemini_api_key',
        'amaes_gemini_api_keys',
        'amaes_jev_api_key',
        'amaes_jev_endpoint',
        'amaes_jev_enabled',
        'amaes_shared_ai_fallback_enabled',
        'amaes_ai_quiz_enabled',
        'amaes_ai_auto_select',
        'amaes_ai_provider',
        'amaes_ai_keys_by_provider',
        'amaes_ai_model_hint',
        'amaes_ai_base_url',
        'amaes_contributor_opt_out',
        'amaes_contributor_key_id',
        'amaes_contributor_owner_token',
        'amaes_contributor_mode',
        'amaes_contributor_key_fingerprint',
        'amaes_ai_retry_count',
        'amaes_ai_auto_copy_on_fail',
        'amaes_ai_auto_next_on_ai',
        'amaes_ai_plan_tier',
        'amaes_auto_quiz_mode',
        'amaes_quiz_personality',
        'amaes_auto_pick_quiz',
        'amaes_auto_next_quiz',
        'amaes_auto_next_verified',
        'amaes_auto_pick_study_guide_fallback',
        'amaes_auto_submit_quiz',
        'amaes_auto_push_github',
        'amaes_auto_copy_search',
        'amaes_auto_cloud_sync',
        'amaes_auto_scrape_amauoed',
        'amaes_auto_harvest_grades',
        'amaes_enable_hotkeys',
        'amaes_skip_passed_quizzes',
        'amaes_auto_close_course_index',
        'amaes_auto_highlight_quiz',
        'amaes_copy_include_confidence',
        'amaes_auto_copy_ai',
        'amaes_smart_skip_quiz',
        'amaes_show_in_question_ai_btns',
        'amaes_ai_prompt_hint',
        'amaes_auto_community_share',
        'amaes_auto_min_quiz',
        'amaes_theme',
        'amaes_toolkit_theme',
        'amaes_active_tab',
        'amaes_auto_submit_delay',
        'amaes_fast_quiz_mode',
        'amaes_adaptive_probe_quiz',
        'amaes_adaptive_probe_budget',
        'amaes_auto_mark_done_100',
        'amaes_enable_audio_alerts',
        'amaes_pref_minimized',
        'amaes_pref_show_logs',
        'amaes_preferred_web_ai',
        'amaes_anon_install_id',
        'amaes_anonymous_contributor_id'
    ];

    const toolkitStorage = {
        get(key, defaultValue = null) {
            try {
                if (typeof GM_getValue === 'function') {
                    const gmVal = GM_getValue(key, undefined);
                    if (gmVal !== undefined && gmVal !== null) {
                        try {
                            localStorage.setItem(key, typeof gmVal === 'string' ? gmVal : JSON.stringify(gmVal));
                        } catch (_) {}
                        return gmVal;
                    }
                }
            } catch (_) {}
            try {
                const localVal = localStorage.getItem(key);
                if (localVal !== null && localVal !== undefined) {
                    try {
                        if (typeof GM_setValue === 'function') {
                            GM_setValue(key, localVal);
                        }
                    } catch (_) {}
                    return localVal;
                }
            } catch (_) {}
            return defaultValue;
        },

        set(key, value) {
            try {
                if (typeof GM_setValue === 'function') {
                    GM_setValue(key, value);
                }
            } catch (_) {}
            try {
                localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value));
            } catch (_) {}
        },

        remove(key) {
            try {
                if (typeof GM_deleteValue === 'function') {
                    GM_deleteValue(key);
                }
            } catch (_) {}
            try {
                localStorage.removeItem(key);
            } catch (_) {}
        },

        syncAll() {
            try {
                SHARED_STORAGE_KEYS.forEach(k => {
                    const gmVal = (typeof GM_getValue === 'function') ? GM_getValue(k, undefined) : undefined;
                    const localVal = localStorage.getItem(k);
                    if (gmVal !== undefined && gmVal !== null) {
                        const strVal = typeof gmVal === 'string' ? gmVal : JSON.stringify(gmVal);
                        if (localVal !== strVal) {
                            try { localStorage.setItem(k, strVal); } catch (_) {}
                        }
                    } else if (localVal !== null && localVal !== undefined) {
                        if (typeof GM_setValue === 'function') {
                            try { GM_setValue(k, localVal); } catch (_) {}
                        }
                    }
                });
            } catch (_) {}
        }
    };

    toolkitStorage.syncAll();

    try {
        if (typeof localStorage !== 'undefined' && !localStorage.getItem('amaes_ge6301_unblock_v1')) {
            localStorage.removeItem('amaes_course_reviewability_GE6301');
            localStorage.removeItem('amaes_course_reviewability_shared_GE6301');
            localStorage.setItem('amaes_ge6301_unblock_v1', '1');
        }
    } catch (_) {}

    function isTermsAcknowledged() {
        const fromToolkit = (typeof toolkitStorage !== 'undefined') ? toolkitStorage.get('amaes_terms_acknowledged') : null;
        const fromLocal = (typeof localStorage !== 'undefined') ? localStorage.getItem('amaes_terms_acknowledged') : null;
        if (fromToolkit === 'true' || fromLocal === 'true') {
            if (fromToolkit !== 'true' && typeof toolkitStorage !== 'undefined') {
                toolkitStorage.set('amaes_terms_acknowledged', 'true');
            }
            if (fromLocal !== 'true' && typeof localStorage !== 'undefined') {
                try { localStorage.setItem('amaes_terms_acknowledged', 'true'); } catch (_) {}
            }
            return true;
        }
        return false;
    }

    // The installer page uses a same-page event as a privacy-safe installation check.
    if ((window.location.hostname === 'acads-tools.github.io' && window.location.pathname.startsWith('/amaes-toolkit')) ||
        window.location.hostname === 'amaestoolkit.pages.dev') {
        document.documentElement.setAttribute(
            'data-amaes-toolkit-version',
            SCRIPT_VERSION.replace(/^v/, '')
        );
        document.dispatchEvent(new CustomEvent('amaes-toolkit-detected', {
            detail: { version: SCRIPT_VERSION.replace(/^v/, '') }
        }));
        return;
    }

    // STRICT DOMAIN LOCK: Ensure execution ONLY on supported AMAES Moodle portals
    if (!isSupportedMoodleHost(window.location.hostname)) {
        return;
    }

    function compareVersions(left, right) {
        const a = String(left || '').trim().replace(/^v/i, '').split('.').map(Number);
        const b = String(right || '').trim().replace(/^v/i, '').split('.').map(Number);
        if (a.length !== 3 || b.length !== 3 || a.some(Number.isNaN) || b.some(Number.isNaN)) return null;
        for (let i = 0; i < 3; i += 1) {
            if (a[i] !== b[i]) return a[i] > b[i] ? 1 : -1;
        }
        return 0;
    }

    function showCompatibilityBlock(reason, minimumVersion = null) {
        const required = minimumVersion || 'the latest supported version';
        try {
            shouldStop = true;
            if (typeof autoQuizMode !== 'undefined') autoQuizMode = false;
            if (typeof pageLoadSolverTimer !== 'undefined' && pageLoadSolverTimer) {
                clearTimeout(pageLoadSolverTimer);
                pageLoadSolverTimer = null;
            }
            if (typeof autoNextTimer !== 'undefined' && autoNextTimer) {
                clearTimeout(autoNextTimer);
                autoNextTimer = null;
            }
            if (typeof summaryAutoSubmitTimer !== 'undefined' && summaryAutoSubmitTimer) {
                clearTimeout(summaryAutoSubmitTimer);
                clearInterval(summaryAutoSubmitTimer);
                summaryAutoSubmitTimer = null;
            }
            if (typeof activeQuizAutomationObserver !== 'undefined' && activeQuizAutomationObserver) {
                activeQuizAutomationObserver.disconnect();
                activeQuizAutomationObserver = null;
            }
            if (typeof window !== 'undefined' && window.__amaesQuizAutomationObserver) {
                window.__amaesQuizAutomationObserver.disconnect();
                window.__amaesQuizAutomationObserver = null;
            }
        } catch (_) {}
        document.getElementById('amaes-compat-banner')?.remove();

        // Close and remove any open toolkit panels, modals, quick info, settings, and HUDs
        const toolkitSelectors = [
            '#amaes-panel',
            '#amaes-toolkit-panel',
            '#amaes-welcome-modal',
            '#amaes-gemini-modal',
            '#amaes-contribute-modal',
            '#amaes-dev-modal',
            '#amaes-quiz-hud',
            '#amaes-capability-tip',
            '#amaes-full-qr-modal',
            '.amaes-blockage-hud'
        ];
        toolkitSelectors.forEach(sel => {
            document.querySelectorAll(sel).forEach(el => el.remove());
        });

        const banner = document.createElement('div');
        banner.id = 'amaes-compat-banner';
        banner.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:9999999;background:#0f172a;border-bottom:2px solid #ef4444;color:#f8fafc;padding:10px 16px;display:flex;align-items:center;justify-content:space-between;box-shadow:0 4px 12px rgba(0,0,0,0.3);font-family:system-ui,sans-serif;font-size:14px;';
        banner.innerHTML = `
            <div style="display:flex;align-items:center;gap:10px">
                <span style="display:inline-flex;align-items:center;color:#f59e0b"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg></span>
                <span>Update to v${required} to use the tool</span>
            </div>
            <a href="${SCRIPT_RAW_URL}" target="_blank" rel="noopener noreferrer"
               style="padding:6px 14px;background:#2563eb;color:#ffffff;border-radius:6px;text-decoration:none;font-weight:600;font-size:13px;white-space:nowrap">
               Update Now
            </a>
        `;
        if (document.body) {
            document.body.prepend(banner);
        } else {
            document.addEventListener('DOMContentLoaded', () => document.body?.prepend(banner));
        }
    }

    function checkPreloadedClientCompatibility() {
        let cachedMin = null;
        try {
            cachedMin = localStorage.getItem('amaes_cached_min_version');
            const clientCmp = compareVersions(CLIENT_VERSION, '1.0.0');
            if (cachedMin && clientCmp !== null && clientCmp < 0 && /^v?[1-9]\d*\./i.test(cachedMin.trim())) {
                localStorage.removeItem('amaes_cached_min_version');
                cachedMin = null;
            }
        } catch (_) {}

        let preloadedMin = null;
        try {
            const preloaded = (typeof globalThis !== 'undefined' && globalThis.__AMAES_REMOTE_CONFIG__)
                ? globalThis.__AMAES_REMOTE_CONFIG__
                : null;
            if (preloaded && typeof preloaded === 'object') {
                preloadedMin = preloaded.minVersion || preloaded.minimumVersion || null;
            }
        } catch (_) {}

        const requiredMin = preloadedMin || cachedMin;
        if (requiredMin) {
            const comparison = compareVersions(CLIENT_VERSION, requiredMin);
            if (comparison !== null && comparison < 0) {
                showCompatibilityBlock('version', requiredMin);
                return false;
            }
        }
        return true;
    }

    async function verifyClientCompatibility() {
        try {
            const cachedMin = localStorage.getItem('amaes_cached_min_version');
            const clientCmp = compareVersions(CLIENT_VERSION, '1.0.0');
            if (cachedMin && clientCmp !== null && clientCmp < 0 && /^v?[1-9]\d*\./i.test(cachedMin.trim())) {
                localStorage.removeItem('amaes_cached_min_version');
            }
        } catch (_) {}

        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 6000);
        try {
            const relayUrl = (typeof communityRelayUrl !== 'undefined' && communityRelayUrl) ? communityRelayUrl : COMMUNITY_RELAY_URL;
            const response = await fetch(`${relayUrl}/version`, {
                method: 'GET',
                cache: 'no-store',
                signal: controller.signal
            });
            if (!response.ok) throw new Error(`Compatibility endpoint returned ${response.status}`);
            const policy = await response.json();
            const minimum = policy.minimumVersion || policy.minVersion;
            if (minimum) {
                try {
                    localStorage.setItem('amaes_cached_min_version', String(minimum).trim());
                    if (policy.latestVersion) {
                        localStorage.setItem('amaes_cached_latest_version', String(policy.latestVersion).trim());
                    }
                } catch (_) {}
            }
            if (typeof persistRemoteConfigPayload === 'function') {
                persistRemoteConfigPayload(policy);
            }
            const comparison = compareVersions(CLIENT_VERSION, minimum);
            // ONLY block if comparison succeeded and client is strictly below minimum
            if (comparison !== null && comparison < 0) {
                showCompatibilityBlock('version', minimum);
                return false;
            }
            document.getElementById('amaes-compat-banner')?.remove();
            return true;
        } catch (error) {
            logDebug(`Client compatibility check failed: ${error.message}`);
            document.getElementById('amaes-compat-banner')?.remove();
            // Temporary network interruptions, worker cold starts, slow latency, or timeouts
            // must never lock out or wipe the screen of an active student session.
            return true;
        } finally {
            clearTimeout(timeout);
        }
    }

    function readRemoteSection(globalKey, storageKey) {
        try {
            const preloaded = (typeof globalThis !== 'undefined' && globalThis.__AMAES_REMOTE_CONFIG__ && globalThis.__AMAES_REMOTE_CONFIG__[globalKey])
                ? globalThis.__AMAES_REMOTE_CONFIG__[globalKey]
                : null;
            const stored = typeof localStorage !== 'undefined' ? JSON.parse(localStorage.getItem(storageKey) || '{}') : {};
            return Object.assign({}, preloaded || {}, stored && typeof stored === 'object' ? stored : {});
        } catch (_) {
            return {};
        }
    }

    function persistRemoteConfigPayload(payload) {
        if (!payload || typeof payload !== 'object') return;
        try {
            if (typeof globalThis !== 'undefined') {
                globalThis.__AMAES_REMOTE_CONFIG__ = Object.assign({}, globalThis.__AMAES_REMOTE_CONFIG__ || {}, payload);
            }
            if (typeof localStorage !== 'undefined') {
                if (payload.flags && typeof payload.flags === 'object') {
                    localStorage.setItem('amaes_remote_flags', JSON.stringify(payload.flags));
                }
                if (payload.selectors && typeof payload.selectors === 'object') {
                    localStorage.setItem('amaes_remote_selectors', JSON.stringify(payload.selectors));
                }
                if (payload.rules && typeof payload.rules === 'object') {
                    localStorage.setItem('amaes_remote_rules', JSON.stringify(payload.rules));
                }
                if (payload.themeVars && typeof payload.themeVars === 'object') {
                    localStorage.setItem('amaes_remote_theme_vars', JSON.stringify(payload.themeVars));
                }
                if (payload.cssRules && typeof payload.cssRules === 'object') {
                    localStorage.setItem('amaes_remote_css_rules', JSON.stringify(payload.cssRules));
                }
                if (typeof payload.announcement !== 'undefined') {
                    if (payload.announcement) {
                        localStorage.setItem('amaes_remote_announcement', typeof payload.announcement === 'string' ? payload.announcement : JSON.stringify(payload.announcement));
                    } else {
                        localStorage.removeItem('amaes_remote_announcement');
                    }
                }
            }
            applyRemoteStyleOverrides();
        } catch (_) {}
    }

    function getRemoteFeatureFlags() {
        return readRemoteSection('flags', 'amaes_remote_flags');
    }

    function getRemoteSelectors() {
        return readRemoteSection('selectors', 'amaes_remote_selectors');
    }

    function getRemoteSelector(key, fallback = '') {
        const selectors = getRemoteSelectors();
        const val = selectors && typeof selectors[key] === 'string' ? selectors[key].trim() : '';
        return val || fallback;
    }

    function getRemoteRules() {
        return readRemoteSection('rules', 'amaes_remote_rules');
    }

    function getRemoteRule(key, defaultValue = undefined) {
        const rules = getRemoteRules();
        if (rules && Object.prototype.hasOwnProperty.call(rules, key) && rules[key] !== undefined) {
            return rules[key];
        }
        return defaultValue;
    }

    function isSafeCssSelector(sel) {
        return typeof sel === 'string' && Boolean(sel.trim()) && sel.length <= 200 && !/[<>{}`\\]/.test(sel);
    }

    function isSafeCssDeclValue(val) {
        return typeof val === 'string' && val.length <= 240 && !/[{}<>`\\]|expression\s*\(|javascript:/i.test(val);
    }

    function applyRemoteStyleOverrides() {
        if (typeof document === 'undefined') return;
        try {
            const themeVars = readRemoteSection('themeVars', 'amaes_remote_theme_vars');
            const cssRules = readRemoteSection('cssRules', 'amaes_remote_css_rules');
            const rules = getRemoteRules();
            const hiddenSelectors = Array.isArray(rules.hiddenSelectors) ? rules.hiddenSelectors : [];

            const chunks = [];
            const varDecls = [];
            Object.entries(themeVars).forEach(([prop, val]) => {
                if (/^--[a-z0-9-]+$/i.test(prop) && isSafeCssDeclValue(String(val))) {
                    varDecls.push(`${prop}: ${String(val).trim()} !important;`);
                }
            });
            if (varDecls.length > 0) {
                chunks.push(`:root { ${varDecls.join(' ')} }`);
            }

            Object.entries(cssRules).forEach(([sel, props]) => {
                if (!isSafeCssSelector(sel) || !props || typeof props !== 'object') return;
                const decls = [];
                Object.entries(props).forEach(([prop, val]) => {
                    if (/^[a-z-]+$/i.test(prop) && isSafeCssDeclValue(String(val))) {
                        decls.push(`${prop}: ${String(val).trim()};`);
                    }
                });
                if (decls.length > 0) {
                    chunks.push(`${sel.trim()} { ${decls.join(' ')} }`);
                }
            });

            const safeHidden = hiddenSelectors.filter(isSafeCssSelector).map(s => s.trim());
            if (safeHidden.length > 0) {
                chunks.push(`${safeHidden.join(', ')} { display: none !important; }`);
            }

            const cssText = chunks.join('\n');
            let styleEl = document.getElementById('amaes-remote-style-overrides');
            if (!cssText) {
                if (styleEl) styleEl.remove();
                return;
            }
            if (!styleEl) {
                styleEl = document.createElement('style');
                styleEl.id = 'amaes-remote-style-overrides';
                (document.head || document.documentElement).appendChild(styleEl);
            }
            styleEl.textContent = cssText;
        } catch (_) {}
    }

    function isFeatureDisabledByAdmin(featureKey) {
        const flags = getRemoteFeatureFlags();
        if (flags.killSwitch === true) return true;
        if (featureKey && flags[featureKey] === false) return true;
        return false;
    }

    const SCRIPT_RAW_URL = "https://study-tool-amaes.pages.dev/#install-step";
    const GITHUB_REPO_URL = "https://github.com/Study-Tool/amaes";
    const WEBSITE_URL = "https://study-tool-amaes.pages.dev/";

    // Dynamic semester path detector (never hardcode e.g. /2612/ since term codes change every semester)
    function getSemesterBasePath() {
        if (typeof window !== 'undefined' && window.location) {
            const m = window.location.pathname.match(/^\/(\d{3,5})\//);
            if (m) {
                const path = `/${m[1]}/`;
                try {
                    sessionStorage.setItem('amaes_detected_sem_path', path);
                    localStorage.setItem('amaes_detected_sem_path', path);
                } catch (_) {}
                return path;
            }
            const anyDashLink = typeof document !== 'undefined' ? document.querySelector('a[href*="/my/courses.php"], a[href*="/my/"], a[href*="/course/"]') : null;
            if (anyDashLink) {
                const href = anyDashLink.getAttribute('href') || '';
                const lm = href.match(/\/(\d{3,5})\//);
                if (lm) {
                    const path = `/${lm[1]}/`;
                    try {
                        sessionStorage.setItem('amaes_detected_sem_path', path);
                        localStorage.setItem('amaes_detected_sem_path', path);
                    } catch (_) {}
                    return path;
                }
            }
            try {
                const saved = sessionStorage.getItem('amaes_detected_sem_path') || localStorage.getItem('amaes_detected_sem_path');
                if (saved) return saved;
            } catch (_) {}
        }
        return '/';
    }

    function getSemesterCoursesUrl() {
        const origin = (typeof window !== 'undefined' && window.location && window.location.origin) ? window.location.origin : 'https://semestral.amaes.com';
        if (origin.includes('semestralexam.amaes.com')) {
            return `${origin}${getSemesterBasePath()}`;
        }
        return `${origin}${getSemesterBasePath()}my/courses.php`;
    }

    // DEBUG SWITCH: Toggle to enable/disable the debug export button
    const DEBUG_MODE = true;

    // In-memory debug log buffer for AI diagnosis
    const debugLogs = [];
    function logDebug(msg, data = null) {
        const entry = `[${new Date().toLocaleTimeString()}] ${msg}${data ? ' ' + JSON.stringify(data) : ''}`;
        debugLogs.push(entry);
        console.log(`[AMAES Toolkit] ${entry}`);
    }

    // User Action & Reproduction Breadcrumbs Tracker
    const userBreadcrumbs = [];
    function recordBreadcrumb(category, action, details = null) {
        try {
            const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
            const entry = {
                time: timeStr,
                category: category || 'action',
                action: String(action || '').slice(0, 140),
                ...(details ? { details: String(details).slice(0, 180) } : {})
            };
            userBreadcrumbs.push(entry);
            if (userBreadcrumbs.length > 50) userBreadcrumbs.shift();
        } catch (_) {}
    }

    // Activity State & Real-Time Logging Engine (Doing, Done, Plan)
    const activityHistory = [];
    let currentDoing = "Ready. Select a tool above.";
    let currentPlan = "Ready for action";

    function setLog(doingMsg, color = null, planMsg = null, addToHistory = true) {
        if (doingMsg) currentDoing = doingMsg;
        if (planMsg) currentPlan = planMsg;

        const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

        if (addToHistory && doingMsg) {
            const cleanDoing = doingMsg.replace(/<[^>]*>?/gm, '');
            const cleanPlan = (planMsg || currentPlan).replace(/<[^>]*>?/gm, '');
            const last = activityHistory[0];
            if (!last || last.text !== cleanDoing) {
                activityHistory.unshift({
                    time: timeStr,
                    text: cleanDoing,
                    plan: cleanPlan,
                    color: color || "var(--text-secondary)"
                });
                if (activityHistory.length > 50) activityHistory.pop();
                recordBreadcrumb('toolkit', cleanDoing);
            }
        }

        const statusEl = document.getElementById('amaes-status');
        if (statusEl) {
            statusEl.innerHTML = currentDoing;
            statusEl.title = currentDoing.replace(/<[^>]*>?/gm, '');
            if (color) statusEl.style.color = color;
            else statusEl.style.color = "var(--text-primary)";
        }

        const planEl = document.getElementById('amaes-plan-text');
        if (planEl) {
            planEl.innerHTML = currentPlan;
            planEl.title = currentPlan.replace(/<[^>]*>?/gm, '');
        }

        const dotEl = document.getElementById('amaes-status-dot');
        if (dotEl) {
            dotEl.style.background = color || "var(--accent-green, #10b981)";
            dotEl.style.boxShadow = `0 0 8px ${color || 'rgba(16,185,129,0.7)'}`;
            dotEl.classList.remove('amaes-pulse');
            void dotEl.offsetWidth;
            dotEl.classList.add('amaes-pulse');
        }

        const countBadge = document.getElementById('amaes-log-count-badge');
        if (countBadge) {
            countBadge.innerText = `Log (${activityHistory.length})`;
        }

        const logsList = document.getElementById('amaes-logs-list');
        if (logsList && logsList.parentElement && logsList.parentElement.style.display !== 'none') {
            renderActivityLogs();
        }

        logDebug(`[${timeStr}] DOING: ${currentDoing.replace(/<[^>]*>?/gm, '')} | PLAN: ${currentPlan.replace(/<[^>]*>?/gm, '')}`);
    }

    function renderActivityLogs() {
        const logsList = document.getElementById('amaes-logs-list');
        if (!logsList) return;
        if (activityHistory.length === 0) {
            logsList.innerHTML = '<span style="color:var(--text-muted); font-style:italic;">No recorded events yet.</span>';
            return;
        }
        logsList.innerHTML = activityHistory.slice(0, 15).map(item => `
            <div style="display: flex; gap: 6px; line-height: 1.35; padding: 2px 0; border-bottom: 1px dotted rgba(255,255,255,0.06); font-size: 9.5px;">
                <span style="color: var(--text-muted); font-family: monospace; white-space: nowrap; flex-shrink: 0;">${item.time}</span>
                <span style="color: ${item.color || 'var(--text-secondary)'}; word-break: break-word;">${item.text}</span>
            </div>
        `).join('');
    }

    logDebug(`Toolkit initialized. Version: ${SCRIPT_VERSION}, Host: ${window.location.hostname}`);

    // Auto-remove any old/duplicate panel version if still present in DOM
    const oldPanel = document.getElementById('amaes-toolkit-panel') || document.getElementById('amaes-helper-panel');
    if (oldPanel) oldPanel.remove();

    let isRunning = false;
    let shouldStop = false;
    let activeQuizAutomationObserver = null;

    // Bundled Extension Asset Loader (fallback to portal CDN)
    const TOOLKIT_LOGO_URL = (typeof browser !== 'undefined' && browser.runtime && typeof browser.runtime.getURL === 'function')
        ? browser.runtime.getURL('/icon/128.png')
        : "https://study-tool-amaes.pages.dev/assets/amaes-toolkit-logo.png";

    // ==========================================
    // Unified Network Request Helper (Promise-based GM_xmlhttpRequest / fetch)
    // ==========================================
    function requestNetwork({ url, method = 'GET', headers = {}, data = null, responseType = 'text', timeout = 10000 }) {
        return new Promise((resolve, reject) => {
            const gmReq = (typeof GM_xmlhttpRequest !== 'undefined') ? GM_xmlhttpRequest :
                          (typeof GM !== 'undefined' && GM.xmlHttpRequest) ? GM.xmlHttpRequest : null;
            if (gmReq) {
                try {
                    gmReq({
                        method,
                        url,
                        headers,
                        data,
                        responseType,
                        timeout,
                        onload: (res) => resolve(res),
                        onerror: (err) => reject(new Error(err && err.statusText ? err.statusText : 'Network request failed')),
                        ontimeout: () => reject(new Error('Network request timed out'))
                    });
                } catch (e) {
                    reject(e);
                }
            } else {
                const fetchOptions = {
                    method,
                    headers,
                    body: (method !== 'GET' && method !== 'HEAD') ? data : undefined
                };
                const controller = (typeof AbortController !== 'undefined') ? new AbortController() : null;
                let timer = null;
                if (controller && timeout) {
                    fetchOptions.signal = controller.signal;
                    timer = setTimeout(() => controller.abort(), timeout);
                }
                fetch(url, fetchOptions)
                    .then(async (res) => {
                        if (timer) clearTimeout(timer);
                        const text = (responseType === 'blob') ? await res.blob() : await res.text();
                        resolve({
                            status: res.status,
                            statusText: res.statusText,
                            responseText: typeof text === 'string' ? text : '',
                            response: text
                        });
                    })
                    .catch((err) => {
                        if (timer) clearTimeout(timer);
                        reject(err);
                    });
            }
        });
    }

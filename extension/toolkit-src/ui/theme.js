    // ==========================================
    // Theme Management
    // ==========================================

    const THEMES = {
        dark: {
            bg: "#18181b",
            surface: "#27272a",
            surfaceSubtle: "#202023",
            border: "#3f3f46",
            borderSubtle: "#2e2e33",
            textPrimary: "#f4f4f5",
            textSecondary: "#a1a1aa",
            textMuted: "#71717a",
            accentBlue: "#3b82f6",
            accentBlueHover: "#2563eb",
            accentPink: "#f43f5e",
            accentPinkHover: "#e11d48",
            accentPurple: "#a855f7",
            accentPurpleHover: "#9333ea",
            accentGreen: "#10b981",
            accentGreenHover: "#059669",
            accentAmber: "#f59e0b",
            accentGray: "#52525b",
            shadow: "0 14px 36px rgba(0, 0, 0, 0.45)",
            statusBg: "#111114"
        },
        light: {
            bg: "#ffffff",
            surface: "#f4f4f5",
            surfaceSubtle: "#fafafa",
            border: "#e4e4e7",
            borderSubtle: "#ececee",
            textPrimary: "#18181b",
            textSecondary: "#52525b",
            textMuted: "#71717a",
            accentBlue: "#2563eb",
            accentBlueHover: "#1d4ed8",
            accentPink: "#e11d48",
            accentPinkHover: "#be123c",
            accentPurple: "#7c3aed",
            accentPurpleHover: "#6d28d9",
            accentGreen: "#059669",
            accentGreenHover: "#047857",
            accentAmber: "#d97706",
            accentGray: "#e4e4e7",
            shadow: "0 14px 36px rgba(0, 0, 0, 0.12)",
            statusBg: "#f8fafc"
        }
    };

    let currentTheme = localStorage.getItem('amaes_toolkit_theme') || 'dark';
    if (!THEMES[currentTheme]) currentTheme = 'dark';

    function detectDeviceMode() {
        const w = (typeof window !== 'undefined') ? (window.innerWidth || document.documentElement.clientWidth || (screen && screen.width) || 1024) : 1024;
        const isTouch = (typeof navigator !== 'undefined' && (navigator.maxTouchPoints > 0 || 'ontouchstart' in window));
        const isMobile = w <= 640 || (w <= 768 && isTouch);
        const isTablet = !isMobile && (w <= 1024 || (w <= 1280 && isTouch && w > 640));

        const root = (typeof document !== 'undefined') ? document.documentElement : null;
        if (root) {
            root.classList.toggle('amaes-is-mobile', isMobile);
            root.classList.toggle('amaes-is-tablet', isTablet);
            root.classList.toggle('amaes-is-touch', isTouch);
            root.classList.toggle('amaes-is-desktop', !isMobile && !isTablet);
        }

        return { isMobile, isTablet, isTouch, width: w };
    }

    if (typeof window !== 'undefined') {
        detectDeviceMode();
        window.addEventListener('resize', detectDeviceMode, { passive: true });
        window.addEventListener('orientationchange', () => {
            setTimeout(detectDeviceMode, 150);
        }, { passive: true });
    }

    function applyTheme(themeKey) {
        const t = THEMES[themeKey] || THEMES.dark;
        currentTheme = themeKey;
        localStorage.setItem('amaes_toolkit_theme', themeKey);
        try { if (typeof toolkitStorage !== 'undefined') toolkitStorage.set('amaes_toolkit_theme', themeKey); } catch (_) {}

        let varSheet = document.getElementById('amaes-theme-variables');
        if (!varSheet) {
            varSheet = document.createElement('style');
            varSheet.id = 'amaes-theme-variables';
            (document.head || document.documentElement).appendChild(varSheet);
        }

        varSheet.textContent = `
            :root {
                --bg: ${t.bg} !important;
                --surface: ${t.surface} !important;
                --surface-subtle: ${t.surfaceSubtle} !important;
                --border: ${t.border} !important;
                --border-subtle: ${t.borderSubtle} !important;
                --text-primary: ${t.textPrimary} !important;
                --text-secondary: ${t.textSecondary} !important;
                --text-muted: ${t.textMuted} !important;
                --accent-blue: ${t.accentBlue} !important;
                --accent-blue-hover: ${t.accentBlueHover} !important;
                --accent-pink: ${t.accentPink} !important;
                --accent-pink-hover: ${t.accentPinkHover} !important;
                --accent-purple: ${t.accentPurple} !important;
                --accent-purple-hover: ${t.accentPurpleHover} !important;
                --accent-green: ${t.accentGreen} !important;
                --accent-green-hover: ${t.accentGreenHover} !important;
                --accent-amber: ${t.accentAmber} !important;
                --accent-gray: ${t.accentGray} !important;
                --shadow: ${t.shadow} !important;
                --status-bg: ${t.statusBg} !important;
                --amaes-embed-bg: #ffffff !important;
                --amaes-embed-surface: #f8fafc !important;
                --amaes-embed-surface-subtle: #f1f5f9 !important;
                --amaes-embed-border: #cbd5e1 !important;
                --amaes-embed-text: #0f172a !important;
                --amaes-embed-muted: #475569 !important;
                --amaes-embed-radius: 6px !important;
            }

            #amaes-toolkit-panel input[type="checkbox"],
            .amaes-modal-container input[type="checkbox"],
            #amaes-welcome-modal input[type="checkbox"] {
                accent-color: var(--accent-green) !important;
            }

            #page-mod-quiz-attempt #quiz-timer-wrapper,
            #page-mod-quiz-attempt #quiz-timer {
                position: static !important;
                float: none !important;
                display: flex !important;
                justify-content: flex-end !important;
                align-items: center !important;
                margin: 0 0 10px 0 !important;
                z-index: 10 !important;
            }
            #page-mod-quiz-attempt .amaes-answer-copy-card {
                position: relative !important;
                z-index: 25 !important;
                margin-top: 6px !important;
            }
            #page-mod-quiz-attempt .amaes-answer-copy-card .amaes-answer-copy-header,
            #page-mod-quiz-attempt .amaes-answer-copy-card .amaes-copy-ans-btn {
                position: relative !important;
                z-index: 26 !important;
            }
        `;

        if (document.documentElement) {
            document.documentElement.setAttribute('data-amaes-theme', themeKey);
        }

        if (typeof window !== 'undefined' && typeof window._amaesUpdatePanelTheme === 'function') {
            window._amaesUpdatePanelTheme(themeKey);
        }

        if (typeof ICONS !== 'undefined') {
            document.querySelectorAll('#amaes-theme-btn').forEach(btn => {
                btn.innerHTML = currentTheme === 'dark'
                    ? `${ICONS.sun} <span>Light Mode</span>`
                    : `${ICONS.moon} <span>Dark Mode</span>`;
            });
        }
    }

    // Apply active theme variables immediately
    applyTheme(currentTheme);

    let autoHighlightQuiz = localStorage.getItem('amaes_auto_highlight_quiz') !== 'false'; // default true
    let autoCopyQuizForAI = localStorage.getItem('amaes_auto_copy_ai') !== 'false'; // default true
    let autoQuizMode = localStorage.getItem('amaes_auto_quiz_mode') === 'true'; // default false (Master autonomous switch)
    let fastQuizMode = localStorage.getItem('amaes_fast_quiz_mode') !== 'false'; // default true (built-in fast answers & accelerated transitions)
    let autoPickQuiz = localStorage.getItem('amaes_auto_pick_quiz') !== 'false'; // default true: auto-select verified answers
    let autoNextVerified = localStorage.getItem('amaes_auto_next_verified') !== 'false'; // default true: auto-advance when solver answers verified question
    let autoPickStudyGuideFallback = localStorage.getItem('amaes_auto_pick_study_guide_fallback') !== 'false'; // default true: automatically use online study guides
    let autoNextQuiz = localStorage.getItem('amaes_auto_next_quiz') === 'true'; // default false: manual answers do NOT auto-advance by default (safe review)
    let adaptiveProbeQuiz = localStorage.getItem('amaes_adaptive_probe_quiz') !== 'false'; // default true: rotate choices across unreviewed attempts until 100%
    let adaptiveProbeBudget = parseInt(localStorage.getItem('amaes_adaptive_probe_budget') || '2', 10); // default: probe at most 2 unverified questions per attempt
    if (isNaN(adaptiveProbeBudget) || adaptiveProbeBudget < 1) adaptiveProbeBudget = 2;
    let isWaitingForUserAnswer = false; // session state: true when paused on an unknown question waiting for student input
    let autoSubmitQuiz = localStorage.getItem('amaes_auto_submit_quiz') === 'true'; // default false: safe manual review before final submission
    let autoSubmitDelay = parseInt(localStorage.getItem('amaes_auto_submit_delay') || '10', 10);
    if (isNaN(autoSubmitDelay) || autoSubmitDelay < 0) autoSubmitDelay = 10;
    let autoMarkDoneOn100 = localStorage.getItem('amaes_auto_mark_done_100') !== 'false'; // default true: auto-mark activity as done on 100% quiz score
    let autoNextTimer = null;
    let pageLoadSolverTimer = null;

    let sessionQuizzesSolved = parseInt(sessionStorage.getItem('amaes_session_quizzes_solved') || '0', 10);
    if (isNaN(sessionQuizzesSolved)) sessionQuizzesSolved = 0;

    function getAnonymousInstallId() {
        let anonId = localStorage.getItem('amaes_anon_install_id');
        if (!anonId || typeof anonId !== 'string' || anonId.length < 10) {
            try {
                anonId = (typeof crypto !== 'undefined' && crypto.randomUUID)
                    ? crypto.randomUUID()
                    : 'anon-' + Date.now().toString(36) + '-' + Math.random().toString(36).substring(2, 10);
            } catch (_) {
                anonId = 'anon-' + Date.now().toString(36) + '-' + Math.random().toString(36).substring(2, 10);
            }
            localStorage.setItem('amaes_anon_install_id', anonId);
        }
        return anonId;
    }
    let smartSkipQuiz = localStorage.getItem('amaes_smart_skip_quiz') !== 'false'; // default true: skip answered questions
    let autoCloudSync = localStorage.getItem('amaes_auto_cloud_sync') !== 'false'; // default true
    let autoScrapeAmauoed = localStorage.getItem('amaes_auto_scrape_amauoed') !== 'false'; // default true
    let autoHarvestGrades = localStorage.getItem('amaes_auto_harvest_grades') !== 'false'; // default true: auto-harvest past quizzes on course/grades open
    let storedCloudDbUrl = localStorage.getItem('amaes_cloud_db_url');
    if (storedCloudDbUrl && storedCloudDbUrl.includes('lms-study-hub')) {
        storedCloudDbUrl = storedCloudDbUrl.replace('lms-study-hub', 'Study-Tool');
        localStorage.setItem('amaes_cloud_db_url', storedCloudDbUrl);
    }
    let cloudDbBaseUrl = storedCloudDbUrl || 'https://raw.githubusercontent.com/Study-Tool/database/main/data/verified/';
    const communityDbBaseUrl = 'https://raw.githubusercontent.com/Study-Tool/database/main/data/community/';
    const CLOUD_DB_FALLBACK_URL = 'https://raw.githubusercontent.com/Study-Tool/database/main/data/';
    const CLOUD_DB_STUDY_GUIDES_URL = 'https://raw.githubusercontent.com/Study-Tool/database/main/data/study-guides/';
    const CLOUD_DB_ARCHIVE_URL = 'https://raw.githubusercontent.com/Study-Tool/database/main/data/archive/';
    const DEFAULT_COMMUNITY_RELAY_URL = COMMUNITY_RELAY_URL;
    let storedRelayUrl = localStorage.getItem('amaes_community_relay_url');
    if (storedRelayUrl && (!storedRelayUrl.includes('acads-tools.workers.dev') || storedRelayUrl === 'https://amaes-community-relay.workers.dev')) {
        localStorage.removeItem('amaes_community_relay_url');
        storedRelayUrl = null;
    }
    let communityRelayUrl = storedRelayUrl || DEFAULT_COMMUNITY_RELAY_URL;

    // A random, non-identifying installation token lets the relay deduplicate
    // retries and count distinct contributors without receiving account data.
    function getAnonymousContributorId() {
        let contributorId = localStorage.getItem(CONTRIBUTOR_ID_STORAGE_KEY);
        if (!contributorId) {
            contributorId = (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function')
                ? crypto.randomUUID()
                : `anon-${Date.now()}-${Math.random().toString(36).slice(2)}`;
            localStorage.setItem(CONTRIBUTOR_ID_STORAGE_KEY, contributorId);
        }
        return contributorId;
    }
    let aiPromptHint = localStorage.getItem('amaes_ai_prompt_hint') !== 'false'; // default true for clean a/b/c/d answers
    let copyIncludeConfidence = localStorage.getItem('amaes_copy_include_confidence') !== 'false'; // default true: include DB answer hints & confidence
    let showInQuestionAiBtns = localStorage.getItem('amaes_show_in_question_ai_btns') !== 'false'; // default true
    let enableKeyboardShortcuts = localStorage.getItem('amaes_enable_hotkeys') !== 'false'; // default true: N, Space, 1-4, C, P, H
    let autoCommunityShare = localStorage.getItem('amaes_auto_community_share') !== 'false'; // default true: auto-share on review / harvest
    let autoMinimizeQuiz = localStorage.getItem('amaes_auto_min_quiz') !== 'false'; // default true: smart pill in quiz
    let enableAudioAlerts = localStorage.getItem('amaes_enable_audio_alerts') !== 'false'; // default true: audio chime on quiz completion & intervention alert

    const GEMINI_API_KEY_STORAGE_KEY = 'amaes_gemini_api_key';
    const GEMINI_API_KEYS_STORAGE_KEY = 'amaes_gemini_api_keys';
    const AI_PROVIDER_STORAGE_KEY = 'amaes_ai_provider';
    const AI_KEYS_BY_PROVIDER_STORAGE_KEY = 'amaes_ai_keys_by_provider';
    const AI_MODEL_HINT_STORAGE_KEY = 'amaes_ai_model_hint';
    const AI_MODEL_HINTS_BY_PROVIDER_STORAGE_KEY = 'amaes_ai_model_hints_by_provider';
    const AI_BASE_URL_STORAGE_KEY = 'amaes_ai_base_url';
    const SUPPORTED_AI_PROVIDERS = ['gemini', 'anthropic', 'openai', 'openai_compatible'];
    const GEMINI_MODEL = 'gemini-1.5-flash';
    const GEMINI_TIMEOUT_MS = 8000;
    const SHARED_AI_FALLBACK_STORAGE_KEY = 'amaes_shared_ai_fallback_enabled';
    const CONTRIBUTOR_OPT_OUT_STORAGE_KEY = 'amaes_contributor_opt_out';
    const CONTRIBUTOR_KEY_ID_STORAGE_KEY = 'amaes_contributor_key_id';
    const CONTRIBUTOR_OWNER_TOKEN_STORAGE_KEY = 'amaes_contributor_owner_token';
    const CONTRIBUTOR_MODE_STORAGE_KEY = 'amaes_contributor_mode';
    const CONTRIBUTOR_KEY_FINGERPRINT_STORAGE_KEY = 'amaes_contributor_key_fingerprint';
    const CONTRIBUTOR_ACTIVITY_SENT_STORAGE_KEY = 'amaes_contributor_activity_sent';
    const CONTRIBUTOR_ACTIVITY_THROTTLE_MS = 60 * 1000;

    function normalizeAiProvider(provider) {
        const clean = String(provider || '').trim().toLowerCase();
        return SUPPORTED_AI_PROVIDERS.includes(clean) ? clean : 'gemini';
    }

    function getAiProvider() {
        return normalizeAiProvider(toolkitStorage.get(AI_PROVIDER_STORAGE_KEY) || 'gemini');
    }

    function setAiProvider(provider) {
        const clean = normalizeAiProvider(provider);
        toolkitStorage.set(AI_PROVIDER_STORAGE_KEY, clean);
        if (typeof updateAiAssistantUI === 'function') updateAiAssistantUI();
        return clean;
    }

    function normalizeModelHintForProvider(provider, modelHint) {
        const prov = normalizeAiProvider(provider);
        let clean = String(modelHint || '').trim();
        if (prov === 'gemini') {
            clean = clean.replace(/^(?:models\/)+/i, '').trim();
        }
        return clean;
    }

    function isModelHintCompatibleWithProvider(provider, modelHint) {
        const prov = normalizeAiProvider(provider);
        const clean = normalizeModelHintForProvider(prov, modelHint);
        if (!clean) return true;
        if (prov === 'gemini') return /^gemini-[A-Za-z0-9._-]+$/i.test(clean);
        if (prov === 'anthropic') return /^claude-[A-Za-z0-9._-]+$/i.test(clean);
        if (prov === 'openai') return /^(?:gpt-[A-Za-z0-9._-]+|o[1-9][A-Za-z0-9._-]*|chatgpt-[A-Za-z0-9._-]+)$/i.test(clean);
        if (prov === 'openai_compatible') return clean.length <= 128 && /^[A-Za-z0-9._:/-]+$/.test(clean);
        return false;
    }

    function getAllAiModelHintsByProvider() {
        try {
            const raw = toolkitStorage.get(AI_MODEL_HINTS_BY_PROVIDER_STORAGE_KEY);
            if (raw) {
                const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
                if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
            }
        } catch (_) {}
        return {};
    }

    function getAiModelHint(provider = getAiProvider()) {
        const prov = normalizeAiProvider(provider);
        const byProv = getAllAiModelHintsByProvider();
        if (Object.prototype.hasOwnProperty.call(byProv, prov)) {
            const normalized = normalizeModelHintForProvider(prov, byProv[prov]);
            return (normalized && isModelHintCompatibleWithProvider(prov, normalized)) ? normalized : '';
        }
        const legacyHint = normalizeModelHintForProvider(prov, toolkitStorage.get(AI_MODEL_HINT_STORAGE_KEY) || '');
        if (legacyHint && isModelHintCompatibleWithProvider(prov, legacyHint)) {
            return legacyHint;
        }
        return '';
    }

    function setAiModelHint(val, provider = getAiProvider()) {
        const prov = normalizeAiProvider(provider);
        const normalized = normalizeModelHintForProvider(prov, val);
        const clean = (normalized && isModelHintCompatibleWithProvider(prov, normalized)) ? normalized : '';
        const byProv = getAllAiModelHintsByProvider();
        if (clean) {
            byProv[prov] = clean;
        } else {
            delete byProv[prov];
        }
        try {
            if (Object.keys(byProv).length > 0) {
                toolkitStorage.set(AI_MODEL_HINTS_BY_PROVIDER_STORAGE_KEY, JSON.stringify(byProv));
            } else {
                toolkitStorage.remove(AI_MODEL_HINTS_BY_PROVIDER_STORAGE_KEY);
            }
        } catch (_) {}
        if (prov === getAiProvider()) {
            if (clean) toolkitStorage.set(AI_MODEL_HINT_STORAGE_KEY, clean);
            else toolkitStorage.remove(AI_MODEL_HINT_STORAGE_KEY);
        }
    }

    function getAiBaseUrl() {
        return String(toolkitStorage.get(AI_BASE_URL_STORAGE_KEY) || '').trim();
    }

    function setAiBaseUrl(val) {
        const clean = String(val || '').trim();
        if (clean) toolkitStorage.set(AI_BASE_URL_STORAGE_KEY, clean);
        else toolkitStorage.remove(AI_BASE_URL_STORAGE_KEY);
    }

    function getAllAiKeysByProvider() {
        try {
            const raw = toolkitStorage.get(AI_KEYS_BY_PROVIDER_STORAGE_KEY);
            if (raw) {
                const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
                if (parsed && typeof parsed === 'object') return parsed;
            }
        } catch (_) {}
        return {};
    }

    function getAiKeysForProvider(provider = getAiProvider()) {
        const prov = normalizeAiProvider(provider);
        const byProv = getAllAiKeysByProvider();
        const stored = Array.isArray(byProv[prov]) ? byProv[prov].map(k => String(k || '').trim()).filter(Boolean) : [];
        if (stored.length > 0) return stored;
        if (prov === 'gemini') return getGeminiApiKeys();
        return [];
    }

    function setAiKeysForProvider(provider, keys) {
        const prov = normalizeAiProvider(provider);
        const clean = Array.isArray(keys) ? keys.map(k => String(k || '').trim()).filter(Boolean) : [];
        const byProv = getAllAiKeysByProvider();
        if (clean.length > 0) {
            byProv[prov] = clean;
        } else {
            delete byProv[prov];
        }
        try {
            toolkitStorage.set(AI_KEYS_BY_PROVIDER_STORAGE_KEY, JSON.stringify(byProv));
        } catch (_) {}
        if (prov === 'gemini') {
            setGeminiApiKeys(clean);
        } else if (typeof updateAiAssistantUI === 'function') {
            updateAiAssistantUI();
        }
    }

    function isContributorOptedOut() {
        try {
            if (toolkitStorage.get(CONTRIBUTOR_OPT_OUT_STORAGE_KEY) === 'true') return true;
        } catch (_) {}
        try {
            if (typeof localStorage !== 'undefined' && localStorage.getItem(CONTRIBUTOR_OPT_OUT_STORAGE_KEY) === 'true') return true;
        } catch (_) {}
        return false;
    }

    function setContributorOptOut(optedOut) {
        toolkitStorage.set(CONTRIBUTOR_OPT_OUT_STORAGE_KEY, optedOut ? 'true' : 'false');
    }

    function getContributorValue(key) {
        try {
            if (typeof GM_getValue === 'function') return GM_getValue(key, '');
        } catch (_) {}
        return localStorage.getItem(key) || '';
    }

    function setContributorValue(key, value) {
        try {
            if (typeof GM_setValue === 'function') {
                GM_setValue(key, value);
                return;
            }
        } catch (_) {}
        localStorage.setItem(key, value);
    }

    function removeContributorValue(key) {
        try {
            if (typeof GM_deleteValue === 'function') {
                GM_deleteValue(key);
                return;
            }
        } catch (_) {}
        localStorage.removeItem(key);
    }

    function isContributorSharingEnabled() {
        return getContributorValue(CONTRIBUTOR_MODE_STORAGE_KEY) === 'contributor' &&
            Boolean(getContributorValue(CONTRIBUTOR_KEY_ID_STORAGE_KEY)) &&
            Boolean(getContributorValue(CONTRIBUTOR_OWNER_TOKEN_STORAGE_KEY));
    }

    function createContributorOwnerToken() {
        const bytes = crypto.getRandomValues(new Uint8Array(32));
        return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
    }

    async function contributorKeyFingerprint(value) {
        const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
        return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
    }

    async function deleteContributorKey() {
        const keyId = getContributorValue(CONTRIBUTOR_KEY_ID_STORAGE_KEY);
        const ownerToken = getContributorValue(CONTRIBUTOR_OWNER_TOKEN_STORAGE_KEY);
        if (!keyId || !ownerToken) return;
        try {
            await fetch(`${communityRelayUrl}/keys/delete`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-AMAES-Client-Version': CLIENT_VERSION,
                    'X-AMAES-Owner-Token': ownerToken
                },
                body: JSON.stringify({ keyId })
            });
        } catch (_) {
            // Local removal still prevents this installation from using the credential.
        }
        [CONTRIBUTOR_KEY_ID_STORAGE_KEY, CONTRIBUTOR_OWNER_TOKEN_STORAGE_KEY,
            CONTRIBUTOR_MODE_STORAGE_KEY, CONTRIBUTOR_KEY_FINGERPRINT_STORAGE_KEY,
            CONTRIBUTOR_ACTIVITY_SENT_STORAGE_KEY]
            .forEach(removeContributorValue);
    }

    async function revokeContributorKey() {
        const keyId = getContributorValue(CONTRIBUTOR_KEY_ID_STORAGE_KEY);
        const ownerToken = getContributorValue(CONTRIBUTOR_OWNER_TOKEN_STORAGE_KEY);
        if (!keyId || !ownerToken) return;
        try {
            await fetch(`${communityRelayUrl}/keys/revoke`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-AMAES-Client-Version': CLIENT_VERSION,
                    'X-AMAES-Owner-Token': ownerToken
                },
                body: JSON.stringify({ keyId })
            });
        } catch (_) {}
        [CONTRIBUTOR_KEY_ID_STORAGE_KEY, CONTRIBUTOR_OWNER_TOKEN_STORAGE_KEY,
            CONTRIBUTOR_MODE_STORAGE_KEY, CONTRIBUTOR_KEY_FINGERPRINT_STORAGE_KEY,
            CONTRIBUTOR_ACTIVITY_SENT_STORAGE_KEY]
            .forEach(removeContributorValue);
    }

    async function registerContributorKey(opts) {
        const config = typeof opts === 'string'
            ? { apiKey: opts, geminiKey: opts, provider: 'gemini', mode: 'contributor' }
            : (opts && typeof opts === 'object' ? opts : {});
        const rawKey = String(config.apiKey || config.geminiKey || '').trim();
        const provider = normalizeAiProvider(config.provider || 'gemini');
        const normalizedHint = normalizeModelHintForProvider(provider, config.modelHint || '');
        const modelHint = (normalizedHint && isModelHintCompatibleWithProvider(provider, normalizedHint)) ? normalizedHint : '';
        const baseUrl = String(config.baseUrl || '').trim();
        const mode = config.mode === 'private' ? 'private' : 'contributor';

        const priorKeyId = getContributorValue(CONTRIBUTOR_KEY_ID_STORAGE_KEY);
        if (priorKeyId) {
            await deleteContributorKey();
        }

        const ownerToken = createContributorOwnerToken();
        const payload = {
            apiKey: rawKey,
            ...(provider === 'gemini' ? { geminiKey: rawKey } : {}),
            provider,
            ...(modelHint ? { modelHint } : {}),
            ...(baseUrl ? { baseUrl } : {}),
            consent: true,
            mode
        };
        const response = await fetch(`${communityRelayUrl}/keys/register`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'X-AMAES-Client-Version': CLIENT_VERSION,
                'X-AMAES-Owner-Token': ownerToken
            },
            body: JSON.stringify(payload)
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data.keyId) {
            throw new Error(data.error || `Contributor registration failed (${response.status})`);
        }
        setContributorValue(CONTRIBUTOR_KEY_ID_STORAGE_KEY, data.keyId);
        setContributorValue(CONTRIBUTOR_OWNER_TOKEN_STORAGE_KEY, ownerToken);
        setContributorValue(CONTRIBUTOR_MODE_STORAGE_KEY, mode);
        setContributorValue(
            CONTRIBUTOR_KEY_FINGERPRINT_STORAGE_KEY,
            await contributorKeyFingerprint(`${provider}:${rawKey}:${modelHint}:${baseUrl}`)
        );
        setContributorValue(CONTRIBUTOR_ACTIVITY_SENT_STORAGE_KEY, String(Date.now()));
        return data;
    }

    async function noteContributorActivity(options = {}) {
        const keyId = getContributorValue(CONTRIBUTOR_KEY_ID_STORAGE_KEY);
        const ownerToken = getContributorValue(CONTRIBUTOR_OWNER_TOKEN_STORAGE_KEY);
        const mode = getContributorValue(CONTRIBUTOR_MODE_STORAGE_KEY);
        if (!keyId || !ownerToken || (mode !== 'contributor' && mode !== 'private')) return;

        const force = Boolean(options && options.force);
        const lastSent = Number(getContributorValue(CONTRIBUTOR_ACTIVITY_SENT_STORAGE_KEY) || 0);
        if (!force && Date.now() - lastSent < CONTRIBUTOR_ACTIVITY_THROTTLE_MS) return;

        const payload = {
            keyId,
            ...(options && typeof options.paused === 'boolean' ? { paused: options.paused } : {})
        };
        try {
            const response = await fetch(`${communityRelayUrl}/keys/activity`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-AMAES-Client-Version': CLIENT_VERSION,
                    'X-AMAES-Owner-Token': ownerToken
                },
                body: JSON.stringify(payload)
            });
            if (response.ok) setContributorValue(CONTRIBUTOR_ACTIVITY_SENT_STORAGE_KEY, String(Date.now()));
        } catch (_) {
            // A failed activity update never affects the local personal-key request.
        }
    }

    function isSharedAiFallbackEnabled() {
        return toolkitStorage.get(SHARED_AI_FALLBACK_STORAGE_KEY) !== 'false';
    }

    function setSharedAiFallbackEnabled(enabled) {
        toolkitStorage.set(SHARED_AI_FALLBACK_STORAGE_KEY, enabled ? 'true' : 'false');
    }

    function getGeminiApiKeys() {
        try {
            const raw = toolkitStorage.get(GEMINI_API_KEYS_STORAGE_KEY);
            if (raw) {
                const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
                if (Array.isArray(parsed)) {
                    const clean = parsed.map(k => (k || '').trim()).filter(Boolean);
                    if (clean.length > 0) return clean;
                }
            }
        } catch (_) {}
        const single = String(toolkitStorage.get(GEMINI_API_KEY_STORAGE_KEY) || '').trim();
        return single ? [single] : [];
    }

    function setGeminiApiKeys(keys) {
        const clean = Array.isArray(keys) ? keys.map(k => (k || '').trim()).filter(Boolean) : [];
        if (clean.length > 0) {
            try {
                toolkitStorage.set(GEMINI_API_KEYS_STORAGE_KEY, JSON.stringify(clean));
            } catch (_) {}
            toolkitStorage.set(GEMINI_API_KEY_STORAGE_KEY, clean[0]);
            geminiApiKey = clean[0];
        } else {
            toolkitStorage.remove(GEMINI_API_KEYS_STORAGE_KEY);
            toolkitStorage.remove(GEMINI_API_KEY_STORAGE_KEY);
            geminiApiKey = '';
        }
        updateAiAssistantUI();
    }

    let geminiApiKey = (getGeminiApiKeys()[0] || '');
    let aiQuizEnabled = toolkitStorage.get('amaes_ai_quiz_enabled') !== 'false'; // default true
    const rawAiAutoSelectSetting = toolkitStorage.get('amaes_ai_auto_select');
    let aiAutoSelect = rawAiAutoSelectSetting === 'true' || rawAiAutoSelectSetting === true; // default false: AI answers display-only unless opted in
    let aiRetryCount = parseInt(toolkitStorage.get('amaes_ai_retry_count') || '2', 10);
    if (isNaN(aiRetryCount) || aiRetryCount < 1) aiRetryCount = 2;
    let aiAutoCopyOnFail = toolkitStorage.get('amaes_ai_auto_copy_on_fail') !== 'false'; // default true: auto-copy on fail
    const aiAnswerSessionCache = new Map(); // In-memory session cache for instant reuse
    let activeAiAbortController = null;

    function getAiRetryCount() {
        const val = parseInt(toolkitStorage.get('amaes_ai_retry_count') || '2', 10);
        return (isNaN(val) || val < 1) ? 2 : Math.min(5, val);
    }

    function setAiRetryCount(val) {
        aiRetryCount = Math.max(1, Math.min(5, parseInt(val, 10) || 2));
        toolkitStorage.set('amaes_ai_retry_count', String(aiRetryCount));
    }

    function getAiAutoCopyOnFail() {
        return toolkitStorage.get('amaes_ai_auto_copy_on_fail') !== 'false';
    }

    function setAiAutoCopyOnFail(val) {
        aiAutoCopyOnFail = Boolean(val);
        toolkitStorage.set('amaes_ai_auto_copy_on_fail', aiAutoCopyOnFail ? 'true' : 'false');
    }

    let aiAutoNextOnAiAnswer = toolkitStorage.get('amaes_ai_auto_next_on_ai') !== 'false'; // default true
    function getAiAutoNextOnAiAnswer() { return toolkitStorage.get('amaes_ai_auto_next_on_ai') !== 'false'; }
    function setAiAutoNextOnAiAnswer(val) { aiAutoNextOnAiAnswer = Boolean(val); toolkitStorage.set('amaes_ai_auto_next_on_ai', aiAutoNextOnAiAnswer ? 'true' : 'false'); }

    const GEMINI_FREE_RPM = 15; // 15 requests per minute limit on Google AI Studio Free Tier
    let aiPlanTier = toolkitStorage.get('amaes_ai_plan_tier') || 'free'; // 'free' or 'paid'
    let aiRateLimitCooldownUntil = 0;
    try {
        const storedCooldown = parseInt(sessionStorage.getItem('amaes_ai_cooldown_until') || '0', 10);
        if (storedCooldown > Date.now()) aiRateLimitCooldownUntil = storedCooldown;
    } catch (_) {}
    let activeRateLimitTimerInterval = null;

    function getAiPlanTier() {
        return toolkitStorage.get('amaes_ai_plan_tier') || 'free';
    }

    function setAiPlanTier(tier) {
        aiPlanTier = tier === 'paid' ? 'paid' : 'free';
        toolkitStorage.set('amaes_ai_plan_tier', aiPlanTier);
    }

    function getAiKeyId(key) {
        if (!key) return 'primary';
        return key.length > 8 ? key.slice(-8) : key;
    }

    function getStoredRequestTimestamps() {
        const key = arguments[0] || null;
        try {
            const storageKey = key ? `amaes_ai_req_timestamps_${getAiKeyId(key)}` : 'amaes_ai_req_timestamps';
            const raw = sessionStorage.getItem(storageKey);
            if (raw) {
                const arr = JSON.parse(raw);
                if (Array.isArray(arr)) {
                    const cutoff = Date.now() - 60000;
                    return arr.filter(t => typeof t === 'number' && t > cutoff);
                }
            }
        } catch (_) {}
        return [];
    }

    function saveRequestTimestamps(arr, key = null) {
        try {
            const storageKey = key ? `amaes_ai_req_timestamps_${getAiKeyId(key)}` : 'amaes_ai_req_timestamps';
            sessionStorage.setItem(storageKey, JSON.stringify(arr));
        } catch (_) {}
    }

    function recordAiRequest() {
        const key = arguments[0] || null;
        const now = Date.now();
        const cutoff = now - 60000;
        
        // Always maintain global timestamps for backwards compatibility
        const currentGlobal = getStoredRequestTimestamps(null).filter(t => t > cutoff);
        currentGlobal.push(now);
        saveRequestTimestamps(currentGlobal, null);

        // Also record per-key if key provided
        if (key) {
            const currentPerKey = getStoredRequestTimestamps(key).filter(t => t > cutoff);
            currentPerKey.push(now);
            saveRequestTimestamps(currentPerKey, key);
        }
    }

    function triggerAiRateLimitCooldown(suggestedWaitSec = 20) {
        const key = arguments[1] || null;
        const waitSec = Math.max(5, Math.min(60, suggestedWaitSec));
        const cooldownUntil = Date.now() + (waitSec * 1000);
        aiRateLimitCooldownUntil = Math.max(aiRateLimitCooldownUntil, cooldownUntil);
        try {
            sessionStorage.setItem('amaes_ai_cooldown_until', String(aiRateLimitCooldownUntil));
            if (key) {
                sessionStorage.setItem(`amaes_ai_cooldown_${getAiKeyId(key)}`, String(cooldownUntil));
            }
        } catch (_) {}
        return Math.ceil((aiRateLimitCooldownUntil - Date.now()) / 1000);
    }

    function getKeyRateLimitStatus(key) {
        const now = Date.now();
        const keyId = getAiKeyId(key);
        let cooldownUntil = 0;
        try {
            const stored = parseInt(sessionStorage.getItem(`amaes_ai_cooldown_${keyId}`) || '0', 10);
            if (stored > now) cooldownUntil = stored;
        } catch (_) {}

        if (cooldownUntil > now) {
            const remainingSec = Math.max(1, Math.ceil((cooldownUntil - now) / 1000));
            return { isLimited: true, remainingSec, reason: 'cooldown', key };
        }

        if (getAiPlanTier() === 'free') {
            const timestamps = getStoredRequestTimestamps(key);
            if (timestamps.length >= GEMINI_FREE_RPM) {
                const oldest = timestamps[0];
                const remainingSec = Math.max(1, Math.ceil((oldest + 60000 - now) / 1000));
                return { isLimited: true, remainingSec, reason: 'rpm_cap', key };
            }
        }

        return { isLimited: false, remainingSec: 0, reason: null, key };
    }

    function getAiRateLimitStatus() {
        const now = Date.now();
        try {
            const storedCooldown = parseInt(sessionStorage.getItem('amaes_ai_cooldown_until') || '0', 10);
            if (storedCooldown > aiRateLimitCooldownUntil) aiRateLimitCooldownUntil = storedCooldown;
        } catch (_) {}

        const keys = typeof getGeminiApiKeys === 'function' ? getGeminiApiKeys() : [];

        // Single key or unconfigured: standard global behavior
        if (keys.length <= 1) {
            if (aiRateLimitCooldownUntil > now) {
                const remainingSec = Math.max(1, Math.ceil((aiRateLimitCooldownUntil - now) / 1000));
                return { isLimited: true, remainingSec, reason: 'cooldown', activeKey: keys[0] || null };
            }

            if (getAiPlanTier() === 'free') {
                const timestamps = getStoredRequestTimestamps();
                if (timestamps.length >= GEMINI_FREE_RPM) {
                    const oldest = timestamps[0];
                    const remainingSec = Math.max(1, Math.ceil((oldest + 60000 - now) / 1000));
                    return { isLimited: true, remainingSec, reason: 'rpm_cap', activeKey: keys[0] || null };
                }
            }

            return { isLimited: false, remainingSec: 0, reason: null, activeKey: keys[0] || null };
        }

        // Multiple keys: check each key individually
        const statuses = keys.map(k => getKeyRateLimitStatus(k));
        const available = statuses.filter(s => !s.isLimited);

        if (available.length > 0) {
            // Sort by request count in last 60s (least loaded key first for optimal load-balancing)
            available.sort((a, b) => {
                const countA = getStoredRequestTimestamps(a.key).length;
                const countB = getStoredRequestTimestamps(b.key).length;
                return countA - countB;
            });
            return {
                isLimited: false,
                remainingSec: 0,
                reason: null,
                activeKey: available[0].key,
                availableCount: available.length,
                totalKeys: keys.length
            };
        }

        // All keys limited: find soonest recovery time
        const minWait = Math.min(...statuses.map(s => s.remainingSec));
        return {
            isLimited: true,
            remainingSec: Math.max(1, minWait),
            reason: 'all_keys_limited',
            availableCount: 0,
            totalKeys: keys.length
        };
    }

    function getAvailableGeminiKey() {
        const keys = getGeminiApiKeys();
        if (keys.length === 0) return '';
        if (keys.length === 1) return keys[0];

        const status = getAiRateLimitStatus();
        if (!status.isLimited && status.activeKey) {
            return status.activeKey;
        }
        return keys[0];
    }

    function getAvailableAiKey(provider = getAiProvider()) {
        const prov = normalizeAiProvider(provider);
        if (prov === 'gemini') return getAvailableGeminiKey();
        const keys = getAiKeysForProvider(prov);
        return keys[0] || '';
    }

    function getAiSessionCacheStorageKey() {
        return `amaes_ai_session_cache_${getQuizSessionKey()}`;
    }

    function saveAiAnswerToCache(qData, matched) {
        if (!qData || !matched) return;
        const qKey = normalizeText(qData.qText || '');
        if (!qKey) return;
        const record = {
            choiceIndex: matched.choiceIndex,
            choiceText: matched.choiceText,
            timestamp: Date.now()
        };
        aiAnswerSessionCache.set(qKey, record);
        try {
            const raw = sessionStorage.getItem(getAiSessionCacheStorageKey());
            const cacheObj = raw ? JSON.parse(raw) : {};
            cacheObj[qKey] = record;
            sessionStorage.setItem(getAiSessionCacheStorageKey(), JSON.stringify(cacheObj));
        } catch (_) {}
    }

    function getCachedAiAnswer(qData) {
        if (!qData) return null;
        const qKey = normalizeText(qData.qText || '');
        if (!qKey) return null;
        if (aiAnswerSessionCache.has(qKey)) {
            return aiAnswerSessionCache.get(qKey);
        }
        try {
            const raw = sessionStorage.getItem(getAiSessionCacheStorageKey());
            if (raw) {
                const cacheObj = JSON.parse(raw);
                if (cacheObj && cacheObj[qKey]) {
                    aiAnswerSessionCache.set(qKey, cacheObj[qKey]);
                    return cacheObj[qKey];
                }
            }
        } catch (_) {}
        return null;
    }

    function clearCachedAiAnswer(qData) {
        if (!qData) return;
        const qKey = typeof normalizeText === 'function'
            ? normalizeText(qData.qText || '')
            : String(qData.qText || '').trim().toLowerCase();
        if (!qKey) return;
        aiAnswerSessionCache.delete(qKey);
        try {
            const storageKey = getAiSessionCacheStorageKey();
            const raw = sessionStorage.getItem(storageKey);
            if (raw) {
                const cacheObj = JSON.parse(raw);
                if (cacheObj && typeof cacheObj === 'object' && Object.prototype.hasOwnProperty.call(cacheObj, qKey)) {
                    delete cacheObj[qKey];
                    sessionStorage.setItem(storageKey, JSON.stringify(cacheObj));
                }
            }
        } catch (_) {}
    }

    function isChoiceRowEliminated(row) {
        if (!row) return false;
        if (row.classList && row.classList.contains('amaes-eliminated-choice')) return true;
        if (row.querySelector && row.querySelector('.amaes-eliminated-badge')) return true;
        const label = row.querySelector ? (row.querySelector('label') || row) : row;
        if (label && label.style && label.style.textDecoration && label.style.textDecoration.includes('line-through')) return true;
        if (typeof hasChoiceCross === 'function' && (hasChoiceCross(row) || hasChoiceCross(label))) return true;
        return false;
    }

    function getEliminatedChoicesForQuestion(que, qData, courseCode = '') {
        const eliminatedTexts = new Set();
        if (que && que.dataset && que.dataset.amaesBrokenKey === 'true') {
            return eliminatedTexts;
        }
        if (que) {
            const choiceRows = que.querySelectorAll('.answer > div, .answer div.r0, .answer div.r1, .answer li, .answer tr, .answer label');
            choiceRows.forEach(r => {
                if (isChoiceRowEliminated(r)) {
                    const lbl = r.querySelector('label') || r;
                    const txt = normalizeChoice(cleanDOMToAI(lbl));
                    if (txt) eliminatedTexts.add(txt);
                }
            });

            // Inspect que dataset for known wrong answers (essential for shortanswer / fill-in-the-blank)
            if (que.dataset && que.dataset.amaesKnownWrongAnswers) {
                try {
                    const parsed = JSON.parse(que.dataset.amaesKnownWrongAnswers);
                    if (Array.isArray(parsed)) {
                        parsed.forEach(item => {
                            const val = typeof item === 'string' ? item : (item.text || item.norm);
                            const n = normalizeChoice(val);
                            if (n) eliminatedTexts.add(n);
                        });
                    }
                } catch (_) {}
            }

            // Inspect live inputs with known-wrong markings or datasets
            que.querySelectorAll('.amaes-known-wrong-selection, [data-amaes-known-wrong-answers]').forEach(inp => {
                if (inp.dataset && inp.dataset.amaesKnownWrongAnswers) {
                    try {
                        const parsed = JSON.parse(inp.dataset.amaesKnownWrongAnswers);
                        if (Array.isArray(parsed)) {
                            parsed.forEach(item => {
                                const val = typeof item === 'string' ? item : (item.text || item.norm);
                                const n = normalizeChoice(val);
                                if (n) eliminatedTexts.add(n);
                            });
                        }
                    } catch (_) {}
                }
                const val = (inp.value || inp.getAttribute('value') || '').trim();
                const n = normalizeChoice(val);
                if (n) eliminatedTexts.add(n);
            });
        }
        const cCode = courseCode || (typeof detectCourseInfo === 'function' ? (detectCourseInfo().subjectCode || '') : '');
        if (cCode) {
            try {
                const cached = getCachedAnswers(cCode);
                if (Array.isArray(cached) && qData && qData.qText) {
                    const qNorm = normalizeText(qData.qText);
                    const candidates = cached.filter(item => questionTextMatches(item.qNorm || item.qRaw || item.question, qNorm));
                    candidates.forEach(cand => {
                        if (cand && cand.brokenKey === true) return;
                        if (Array.isArray(cand.wrongAnswers)) {
                            cand.wrongAnswers.forEach(w => {
                                const wNorm = typeof w === 'string' ? normalizeChoice(w) : (w.norm || normalizeChoice(w.text || ''));
                                if (wNorm) eliminatedTexts.add(wNorm);
                            });
                        }
                    });
                }
            } catch (_) {}
        }
        return eliminatedTexts;
    }

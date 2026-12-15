    // ==========================================
    // Google Gemini AI Assistant (Experimental)
    // ==========================================


    /**
     * Feature 4: Moodle Database Error / Empty Question Guard
     * Returns true if the question appears to have failed to load from the Moodle database
     * (e.g. empty formulation text, or page shows database error indicators).
     */
    function detectMoodleServerError(que) {
        if (!que) return false;
        const formulation = que.querySelector('.formulation');
        const qText = formulation ? (formulation.innerText || '').trim() : '';
        if (qText.length < 5) return true;
        const pageText = document.body ? (document.body.innerText || '').toLowerCase() : '';
        if (pageText.includes('error reading from database') || pageText.includes('a database error has occurred')) return true;
        return false;
    }

    function getGeminiApiKey() {
        const keys = getGeminiApiKeys();
        return keys.length > 0 ? keys[0] : (toolkitStorage.get(GEMINI_API_KEY_STORAGE_KEY) || geminiApiKey || '');
    }

    function setGeminiApiKey(key) {
        const trimmed = (key || '').trim();
        if (trimmed) {
            setGeminiApiKeys([trimmed]);
        } else {
            setGeminiApiKeys([]);
        }
    }

    function getActiveAiProvider() {
        return typeof getAiProvider === 'function' ? getAiProvider() : 'gemini';
    }

    function getActiveAiProviderLabel(provider = getActiveAiProvider()) {
        if (provider === 'anthropic') return 'Claude (Anthropic)';
        if (provider === 'openai') return 'OpenAI';
        if (provider === 'openai_compatible') return 'OpenAI-Compatible';
        return 'Google Gemini';
    }

    function isAiConfigured() {
        const provider = getActiveAiProvider();
        if (typeof getAiKeysForProvider === 'function') {
            return getAiKeysForProvider(provider).length > 0;
        }
        return getGeminiApiKeys().length > 0;
    }

    function updateAiAssistantUI() {
        const provider = getActiveAiProvider();
        const keys = typeof getAiKeysForProvider === 'function'
            ? getAiKeysForProvider(provider)
            : getGeminiApiKeys();
        const isPersonalSet = keys.length > 0;
        const isJevSet = typeof isJevConfigured === 'function' && isJevConfigured() && isJevEnabled();
        const isConfigured = isPersonalSet || isJevSet;

        const badge = document.getElementById('gemini-status-badge');
        if (badge) {
            const activeModel = provider === 'gemini'
                ? (cachedWorkingEndpoint ? cachedWorkingEndpoint.model : 'Gemini Flash')
                : (typeof getAiModelHint === 'function' && getAiModelHint()) || getActiveAiProviderLabel(provider);
            badge.style.color = isConfigured ? 'var(--accent-green)' : 'var(--text-muted)';
            if (isPersonalSet && isJevSet) {
                badge.innerHTML = `Ready (${activeModel} + Jev)`;
            } else if (isJevSet) {
                badge.innerHTML = `Ready (TypeSafe Jev)`;
            } else if (isPersonalSet) {
                badge.innerHTML = keys.length > 1
                    ? `Ready (${keys.length} keys)`
                    : `Ready (${activeModel})`;
            } else {
                badge.innerHTML = '● Not Configured';
            }
        }

        const setupBtn = document.getElementById('btn-open-gemini-setup');
        if (setupBtn) {
            setupBtn.innerHTML = `<span>${isConfigured ? 'Configure AI keys' : 'Setup Free AI Assistant'}</span>`;
        }

        const quizAiPill = document.getElementById('amaes-ai-quiz-status-pill');
        if (quizAiPill) {
            quizAiPill.textContent = isConfigured ? 'Active' : 'Not Set';
            quizAiPill.style.color = isConfigured ? '#34d399' : 'var(--text-muted)';
            quizAiPill.style.background = isConfigured ? 'rgba(52, 211, 153, 0.1)' : 'rgba(255, 255, 255, 0.05)';
            quizAiPill.style.borderColor = isConfigured ? 'rgba(52, 211, 153, 0.3)' : 'rgba(255, 255, 255, 0.15)';
        }

        const quizConfigBtn = document.getElementById('btn-quiz-config-ai');
        if (quizConfigBtn) {
            quizConfigBtn.innerHTML = `${ICONS.gear} <span>${isConfigured ? (keys.length > 1 ? `Configure AI Keys (${keys.length})` : 'Configure AI Key') : 'Setup Free AI Key'}</span>`;
        }
    }

    function getMatchingAiRows(que) {
        if (!que) return [];
        return Array.from(que.querySelectorAll('.answer table tr, .answer tr, .answer .r0, .answer .r1, .answer [class*="r"], .answer > div, .answer li'))
            .map(row => {
                const promptCell = row.querySelector('td.text, td:first-child, .text, [class*="text"]');
                const select = row.querySelector('td.control select, select');
                const prompt = promptCell ? cleanDOMToAI(promptCell).trim() : '';
                return prompt && select ? { row, select, prompt } : null;
            })
            .filter(Boolean);
    }

    function parseMatchingAiResponse(answerText, matchingRows) {
        if (!answerText || !Array.isArray(matchingRows) || matchingRows.length === 0) return [];
        const byIndex = new Map();
        const ambiguousIndexes = new Set();
        const lines = answerText
            .replace(/```(?:text|json)?/gi, '')
            .split(/\r?\n/)
            .map(line => line.replace(/^\s*(?:[-*]|\d+[.)])\s*/, '').replace(/\*\*/g, '').trim())
            .filter(Boolean);

        lines.forEach(line => {
            const match = line.match(/^(?:row\s*)?(\d+)\s*[:.)-]\s*(.+)$/i);
            if (!match) return;
            const rowIndex = Number(match[1]) - 1;
            if (!Number.isInteger(rowIndex) || rowIndex < 0 || rowIndex >= matchingRows.length) return;
            const target = match[2].trim().replace(/^["']|["']$/g, '');
            const matchingRow = matchingRows[rowIndex];
            const options = Array.from(matchingRow.select.options || []);
            const option = options.find(candidate =>
                candidate.value && candidate.value !== '0' &&
                !candidate.text.toLowerCase().includes('choose') &&
                normalizeChoice(candidate.text) === normalizeChoice(target)
            );
            if (!option) return;

            let wrongAnswers = [];
            try {
                wrongAnswers = JSON.parse(matchingRow.select.dataset.amaesKnownWrongAnswers || '[]');
            } catch (error) {
                console.warn('Could not read matching-row AI answer evidence:', error);
                return;
            }
            const optionNorm = normalizeChoice(option.text);
            if (wrongAnswers.some(wrong =>
                wrong && (wrong.norm === optionNorm || normalizeChoice(wrong.text || wrong.answer || '') === optionNorm)
            )) return;

            const previous = byIndex.get(rowIndex);
            if (previous && previous.option.value !== option.value) {
                ambiguousIndexes.add(rowIndex);
                byIndex.delete(rowIndex);
                return;
            }
            if (!ambiguousIndexes.has(rowIndex)) byIndex.set(rowIndex, { ...matchingRow, option, rowIndex });
        });
        return Array.from(byIndex.values()).sort((left, right) => left.rowIndex - right.rowIndex);
    }

    function applyMatchingRowAiSuggestion(row, select, option, autoApply = false) {
        if (!row || !select || !option) return;
        row.querySelectorAll('.amaes-ai-matching-suggestion').forEach(el => el.remove());
        const badge = document.createElement('div');
        badge.className = 'amaes-ai-matching-suggestion';
        badge.setAttribute('role', 'status');
        badge.style.cssText = 'display: flex; align-items: center; gap: 7px; flex-wrap: wrap; margin: 4px 0; color: #7e22ce; font-size: 11px; font-weight: 700;';
        const label = document.createElement('span');
        label.textContent = `AI suggestion (unverified): ${option.text.trim()}`;
        const useButton = document.createElement('button');
        useButton.type = 'button';
        useButton.textContent = autoApply ? 'Selected' : 'Use suggestion';
        useButton.disabled = autoApply;
        useButton.style.cssText = 'padding: 2px 7px; border: 1px solid #c084fc; border-radius: 4px; background: #faf5ff; color: #7e22ce; font-size: 10px; font-weight: 700; cursor: pointer;';

        const applyOption = () => {
            select.value = option.value;
            select.dispatchEvent(new Event('input', { bubbles: true }));
            select.dispatchEvent(new Event('change', { bubbles: true }));
            select.dispatchEvent(new Event('blur', { bubbles: true }));
            select.style.outline = '2px solid #a855f7';
            select.style.backgroundColor = 'rgba(168, 85, 247, 0.1)';
            useButton.textContent = 'Selected';
            useButton.disabled = true;
        };

        useButton.addEventListener('click', event => {
            event.preventDefault();
            event.stopPropagation();
            applyOption();
        });

        if (autoApply) {
            applyOption();
        }

        const copyButton = (typeof createAnswerCopyButton === 'function')
            ? createAnswerCopyButton(option.text.trim(), 'Copy', '#7e22ce')
            : null;
        if (copyButton) {
            badge.append(label, useButton, copyButton);
        } else {
            badge.append(label, useButton);
        }
        select.insertAdjacentElement('afterend', badge);
    }

    function canAutoSelectAiForQuestion(que) {
        const currentSubCode = typeof detectCourseInfo === 'function' ? (detectCourseInfo().subjectCode || '') : '';
        const isRestrictedCourse = typeof isCourseNonReviewable === 'function' && isCourseNonReviewable(currentSubCode);
        const isPausedByUser = typeof isAutoQuizPausedState === 'function' && isAutoQuizPausedState();
        const isManualEdited = que && typeof isQuestionManuallyEdited === 'function' && isQuestionManuallyEdited(que);
        const blockAutoApply = isRestrictedCourse || isPausedByUser || isManualEdited;
        const storedAutoSelect = typeof toolkitStorage !== 'undefined'
            ? toolkitStorage.get('amaes_ai_auto_select')
            : (typeof localStorage !== 'undefined' ? localStorage.getItem('amaes_ai_auto_select') : null);
        const optedIn = (typeof aiAutoSelect !== 'undefined' && aiAutoSelect === true) ||
            storedAutoSelect === 'true' ||
            storedAutoSelect === true;
        return !blockAutoApply && optedIn;
    }

    async function solveMatchingRowWithAi({ que, row, selectInput, subQText, autoApply = false, isManual = true }) {
        if (!selectInput || !subQText) return null;
        if (!isManual && autoAiStopped) return null;
        const options = Array.from(selectInput.options || []).filter(option =>
            option.value && option.value !== '0' && !option.text.toLowerCase().includes('choose')
        );
        if (options.length === 0) return null;

        const allowDropdownAutoPick = typeof getRemoteRule === 'function'
            ? getRemoteRule('autoAnswerDropdownAndDrag', false) === true
            : false;
        const effectiveAutoApply = Boolean(autoApply && allowDropdownAutoPick && canAutoSelectAiForQuestion(que));

        const sessionCacheKey = `amaes_ai_match_${normalizeText(subQText)}`;
        const cachedAns = sessionStorage.getItem(sessionCacheKey);
        if (cachedAns) {
            const cachedOpt = options.find(o => normalizeChoice(o.text) === normalizeChoice(cachedAns));
            if (cachedOpt) {
                applyMatchingRowAiSuggestion(row, selectInput, cachedOpt, effectiveAutoApply);
                return cachedOpt;
            }
        }

        const courseInfo = detectCourseInfo();
        const courseCode = courseInfo.subjectCode || '';
        const lines = [];
        if (courseCode) lines.push(`[Course: ${courseCode}]`);
        lines.push(`Question: ${subQText}`);
        lines.push(`Options: ${options.map(o => o.text.trim()).join(' | ')}`);
        lines.push(`Reply with ONLY the exact option text from the list above that best answers the question. No explanation.`);
        const prompt = lines.join('\n');

        const activeProvider = getActiveAiProvider();
        const apiKey = typeof getAvailableAiKey === 'function' ? getAvailableAiKey(activeProvider) : getAvailableGeminiKey();
        if (!apiKey && !isSharedAiFallbackEnabled()) {
            showToast("AI is not configured. Please set up your AI API key.", 3500);
            return null;
        }

        const abortCtrl = new AbortController();
        if (!isManual) activeAutoAiAbortControllers.add(abortCtrl);
        try {
            let resText = null;
            if (apiKey) {
                const res = await callActiveAiProvider({
                    provider: activeProvider,
                    apiKey,
                    prompt,
                    maxOutputTokens: 64,
                    signal: abortCtrl.signal
                });
                resText = res ? res.text : null;
            } else {
                const sharedResult = await callSharedAiFallback({ prompt, maxOutputTokens: 64, signal: abortCtrl.signal });
                resText = sharedResult ? (sharedResult.text || sharedResult.answer) : null;
            }
            if (!resText) return null;

            const cleanAns = resText.replace(/```(?:text|json)?/gi, '').replace(/^answer:\s*/i, '').replace(/^['"]|['"]$/g, '').trim();
            const cleanNorm = normalizeChoice(cleanAns);
            let matchedOpt = options.find(o => normalizeChoice(o.text) === cleanNorm);
            if (!matchedOpt) {
                matchedOpt = options.find(o => {
                    const oNorm = normalizeChoice(o.text);
                    return (oNorm.length > 2 && cleanNorm.includes(oNorm)) || (cleanNorm.length > 2 && oNorm.includes(cleanNorm));
                });
            }

            if (matchedOpt) {
                sessionStorage.setItem(sessionCacheKey, matchedOpt.text.trim());
                applyMatchingRowAiSuggestion(row, selectInput, matchedOpt, effectiveAutoApply);
                return matchedOpt;
            }
        } catch (err) {
            if (isManual || !autoAiStopped) {
                logDebug(`Single-row matching AI error: ${err.message}`);
            }
        } finally {
            if (!isManual) activeAutoAiAbortControllers.delete(abortCtrl);
        }
        return null;
    }

    // Ultra-Compact Prompt Builder: 0 fluff, max token efficiency (~60-120 tokens total)
    function buildGeminiCompactPrompt(qData, courseCode = '', que = null) {
        const lines = [];
        const courseInfo = (typeof detectCourseInfo === 'function') ? detectCourseInfo() : {};
        const contextParts = [];
        const subjectCode = courseCode || courseInfo.subjectCode || '';
        if (subjectCode) contextParts.push(`Course: ${subjectCode}`);
        if (courseInfo.subjectName) contextParts.push(`Subject: ${courseInfo.subjectName}`);
        if (courseInfo.currentActivityTitle) contextParts.push(`Topic: ${courseInfo.currentActivityTitle}`);
        if (contextParts.length > 0) {
            lines.push(`[${contextParts.join(' | ')}]`);
        }
        lines.push(`Question: ${qData.qText || ''}`);

        if (qData.questionType === 'match' && Array.isArray(qData.matchPairs) && qData.matchPairs.length > 0) {
            const matchingRows = getMatchingAiRows(que);
            lines.push('[Matching rows: choose one listed option for each row]');
            matchingRows.forEach((matchingRow, index) => {
                const options = Array.from(matchingRow.select.options || [])
                    .filter(option => option.value && option.value !== '0' && !option.text.toLowerCase().includes('choose'))
                    .map(option => option.text.trim());
                lines.push(`Row ${index + 1}: ${matchingRow.prompt}`);
                lines.push(`Options: ${options.join(' | ')}`);
                try {
                    const wrongAnswers = JSON.parse(matchingRow.select.dataset.amaesKnownWrongAnswers || '[]');
                    const wrongTexts = wrongAnswers.filter(item => item && item.text).map(item => item.text);
                    if (wrongTexts.length > 0) {
                        lines.push(`Confirmed wrong for this row; do not use: ${wrongTexts.join(' | ')}`);
                    }
                } catch (error) {
                    console.warn('Could not read matching-row AI prompt evidence:', error);
                }
            });
            lines.push('Reply with one line per row in exactly this format: Row 1: exact option text. Use each row number and an exact option from that row. Do not add explanations.');
            return lines.join('\n');
        }

        // Handle Gapselect / Inline Dropdowns (only when dropdown selects actually exist in DOM or data)
        const selects = que ? Array.from(que.querySelectorAll('select')) : [];
        const hasGapSelectOptions = Boolean(qData.gapSelectOptions && qData.gapSelectOptions.length > 0);
        if ((qData.isGapSelect || selects.length > 0 || hasGapSelectOptions) && (selects.length > 0 || hasGapSelectOptions) && (!qData.choices || qData.choices.length === 0)) {
            lines.push(`[Dropdown Pick / Fill Blank]`);
            if (selects.length > 0) {
                selects.forEach((sel, idx) => {
                    const options = Array.from(sel.querySelectorAll('option'))
                        .map(o => (o.innerText || o.textContent || '').trim())
                        .filter(o => o && !o.toLowerCase().includes('choose'));
                    if (options.length > 0) {
                        lines.push(`Dropdown ${idx + 1} options: ${options.join(', ')}`);
                    }
                });
            } else if (hasGapSelectOptions) {
                qData.gapSelectOptions.forEach(g => {
                    lines.push(`Dropdown ${g.index} options: ${g.options.join(', ')}`);
                });
            }
            if (selects.length <= 1 && (!hasGapSelectOptions || qData.gapSelectOptions.length <= 1)) {
                lines.push(`Reply with ONLY the exact option text that completes the statement. No explanation.`);
            } else {
                lines.push(`Reply with the exact option text for each dropdown (e.g. "Dropdown 1: OptionText, Dropdown 2: OptionText"). No explanation.`);
            }
            return lines.join('\n');
        }

        // Handle Short Answer / Fill-in-the-Blank text inputs
        if (qData.isShortAnswer || (!qData.choices || qData.choices.length === 0)) {
            lines.push(`[Fill-in-the-Blank / Short Answer]`);

            // Include confirmed wrong answers so AI won't re-suggest them
            const shortEliminatedSet = getEliminatedChoicesForQuestion(que, qData, courseCode);
            if (shortEliminatedSet && shortEliminatedSet.size > 0) {
                const wrongList = Array.from(shortEliminatedSet).join('", "');
                lines.push(`[CONFIRMED WRONG - DO NOT USE THESE]: "${wrongList}"`);
                lines.push(`CRITICAL: Do NOT suggest any answer in the list above. They have been tested and confirmed incorrect.`);
            }

            // Include verified answer hint from DB if available and not eliminated
            if (que) {
                const courseInfoSA = detectCourseInfo();
                const subCodeSA = courseInfoSA.subjectCode || courseCode || 'GENERAL';
                const cachedSA = getCachedAnswers(subCodeSA);
                if (cachedSA && cachedSA.length > 0) {
                    const mQNorm = normalizeText(qData.qText || '');
                    const candsSA = cachedSA.filter(c => questionTextMatches(c.qNorm || c.qRaw || c.question, mQNorm));
                    const verifiedSA = candsSA.filter(c => {
                        if (c.isAiSuggestion) return false;
                        const src = (c.source || '').toLowerCase();
                        if (src.includes('gemini') || src.includes('ai assistant')) return false;
                        const ansN = c.ansNorm || normalizeChoice(c.ansRaw || c.answer || '');
                        if (!ansN) return false;
                        // Only suggest if not in confirmed wrong list
                        return !shortEliminatedSet.has(ansN) && !shortEliminatedSet.has(unscriptDigits(ansN));
                    });
                    if (verifiedSA.length > 0) {
                        verifiedSA.sort((a, b) => ((b.verified ? 10 : 0) + (b.confirmations || 1)) - ((a.verified ? 10 : 0) + (a.confirmations || 1)));
                        const bestSA = verifiedSA[0];
                        const hintAns = bestSA.ansRaw || bestSA.answer;
                        if (hintAns) {
                            lines.push(`[DATABASE HINT: Strong evidence suggests the answer is "${hintAns}" — verify this is correct before accepting]`);
                        }
                    }
                }
            }

            lines.push(`RULES FOR IDENTIFICATION & PROGRAMMING QUESTIONS:`);
            lines.push(`1. Function / Method / Command names: Output the canonical identifier in lowercase or camelCase (e.g. "val" or "val()", "hide" or "hide()", NEVER capitalized like "Val"). Never prepend a leading dot (.) unless explicitly asked for a CSS class selector.`);
            lines.push(`2. Framework specificity: Adhere strictly to the framework in the question. In MaterializeCSS, the grid prefix for desktop/large screens is 'l' (not Bootstrap 'lg'). Mobile is 's', tablet is 'm', desktop is 'l', extra large is 'xl'.`);
            lines.push(`3. Format: Reply with ONLY the exact canonical word, term, or method name (typically 1 to 3 words) that directly answers the question. No explanation. No quotes. No trailing punctuation.`);
            return lines.join('\n');
        }

        lines.push(`Choices:`);

        const eliminatedSet = getEliminatedChoicesForQuestion(que, qData, courseCode);
        const unreviewed = typeof getUnreviewedAttemptEntry === 'function' ? getUnreviewedAttemptEntry(qData.qText, courseCode) : null;
        if (unreviewed && unreviewed.selectedAnswer) {
            lines.push(`[PREVIOUS UNREVIEWED ATTEMPT]: In a prior attempt that scored only ${unreviewed.percentage}%, "${unreviewed.selectedAnswer}" was chosen. Because that attempt had errors and review was not permitted, that answer might be INCORRECT. Re-evaluate all options critically and choose the best alternative if "${unreviewed.selectedAnswer}" is questionable.`);
        }

        if (Array.isArray(qData.choices)) {
            qData.choices.forEach((c, idx) => {
                const normC = normalizeChoice(c);
                let isElim = false;
                if (eliminatedSet.has(normC) || eliminatedSet.has(unscriptDigits(normC))) {
                    isElim = true;
                } else if (que) {
                    const choiceRows = que.querySelectorAll('.answer > div, .answer div.r0, .answer div.r1, .answer li, .answer tr, .answer label');
                    if (choiceRows.length > idx && isChoiceRowEliminated(choiceRows[idx])) {
                        isElim = true;
                    }
                }
                if (isElim) {
                    lines.push(`${c} [CONFIRMED WRONG - DO NOT SELECT]`);
                } else {
                    lines.push(c);
                }
            });
        }
        lines.push(``);
        lines.push(`Reply with ONLY the correct option letter and exact text (e.g., "b. ROM"). Do NOT choose options marked [CONFIRMED WRONG - DO NOT SELECT]. No explanations.`);
        return lines.join('\n');
    }

    // Question Type Eligibility Guard: ONLY Multiple Choice & True/False are eligible for auto-AI
    function isEligibleForAiSolver(que, qData) {
        if (!que || !qData) return false;
        // Drag and drop questions MUST fall back to manual copy
        if (qData.isDragDrop) return false;
        if (que.classList.contains('ddwtos') || que.classList.contains('ddimageortext') || que.classList.contains('ddmarker')) return false;
        if (que.querySelectorAll('.draghome, .drop, .dropzone, span.droptarget, .droppable').length > 0) return false;

        // Text inputs / Essay questions MUST fall back to manual copy
        if (qData.isShortAnswer || qData.isEssay) return false;
        if (que.querySelectorAll('input[type="text"]:not([type="hidden"]), textarea').length > 0) return false;

        if (qData.questionType === 'match') {
            const matchingRows = getMatchingAiRows(que);
            return Array.isArray(qData.matchPairs) && matchingRows.length > 0 &&
                matchingRows.length === qData.matchPairs.length &&
                matchingRows.every(item => Array.from(item.select.options || []).filter(option =>
                    option.value && option.value !== '0' && !option.text.toLowerCase().includes('choose')
                ).length >= 2);
        }

        // Gapselect, essay, and unsupported dropdown questions stay on the manual-copy path.
        if (que.querySelectorAll('select').length > 0) return false;
        if (qData.matchPairs && qData.matchPairs.length > 0) return false;

        // Must have at least 2 choices
        if (!Array.isArray(qData.choices) || qData.choices.length < 2) return false;

        // Must have radio or checkbox inputs
        const choiceInputs = que.querySelectorAll('.answer input[type="radio"], .answer input[type="checkbox"]');
        if (choiceInputs.length === 0) return false;

        return true;
    }

    // Multi-Model Fallback Registry: Google AI Studio accounts support different versions and models
    const GEMINI_CANDIDATES = [
        { version: 'v1beta', model: 'gemini-2.5-flash' },
        { version: 'v1beta', model: 'gemini-2.0-flash' },
        { version: 'v1', model: 'gemini-2.0-flash' },
        { version: 'v1beta', model: 'gemini-2.5-flash-lite' },
        { version: 'v1beta', model: 'gemini-1.5-flash' },
        { version: 'v1', model: 'gemini-1.5-flash' }
    ];

    let cachedWorkingEndpoint = null;
    try {
        const savedEp = localStorage.getItem('amaes_gemini_working_endpoint');
        if (savedEp) cachedWorkingEndpoint = JSON.parse(savedEp);
    } catch (_) {}

    // Low-level request executor for a specific candidate version and model
    function executeGeminiRequest({ apiKey, prompt, maxOutputTokens = 64, signal, version = 'v1beta', model = GEMINI_MODEL }) {
        return new Promise((resolve, reject) => {
            if (!apiKey) return reject(new Error('Missing Gemini API key'));
            // Use standard clean endpoint without query parameter to prevent multiple auth credential rejections
            const url = `https://generativelanguage.googleapis.com/${version}/models/${model}:generateContent`;
            const payload = JSON.stringify({
                contents: [{ parts: [{ text: prompt }] }],
                generationConfig: {
                    temperature: 0.1,
                    maxOutputTokens: maxOutputTokens
                }
            });

            const gmReq = (typeof GM_xmlhttpRequest !== 'undefined') ? GM_xmlhttpRequest :
                          (typeof GM !== 'undefined' && GM.xmlHttpRequest) ? GM.xmlHttpRequest : null;

            if (gmReq) {
                let aborted = false;
                let reqHandle = null;

                if (signal) {
                    if (signal.aborted) {
                        return reject(new Error('Request aborted'));
                    }
                    signal.addEventListener('abort', () => {
                        aborted = true;
                        if (reqHandle && typeof reqHandle.abort === 'function') {
                            try { reqHandle.abort(); } catch (_) {}
                        }
                        reject(new Error('Request aborted'));
                    });
                }

                reqHandle = gmReq({
                    method: "POST",
                    url: url,
                    headers: {
                        "Content-Type": "application/json",
                        "x-goog-api-key": apiKey
                    },
                    data: payload,
                    timeout: GEMINI_TIMEOUT_MS,
                    onload: function (res) {
                        if (aborted) return;
                        try {
                            const data = JSON.parse(res.responseText || '{}');
                            if (res.status >= 200 && res.status < 300) {
                                const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
                                resolve({ success: true, text: text.trim(), data, modelUsed: model, versionUsed: version });
                            } else {
                                const errMsg = data?.error?.message || `HTTP ${res.status}: ${res.statusText}`;
                                reject(new Error(errMsg));
                            }
                        } catch (e) {
                            reject(new Error(`Failed to parse response: ${e.message}`));
                        }
                    },
                    ontimeout: function () {
                        if (aborted) return;
                        reject(new Error('Request timed out after 8 seconds'));
                    },
                    onerror: function (err) {
                        if (aborted) return;
                        reject(new Error(err?.error || err?.statusText || 'Network connection error'));
                    }
                });
            } else {
                fetch(url, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'x-goog-api-key': apiKey
                    },
                    body: payload,
                    signal: signal
                })
                .then(async res => {
                    const data = await res.json().catch(() => ({}));
                    if (res.ok) {
                        const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
                        resolve({ success: true, text: text.trim(), data, modelUsed: model, versionUsed: version });
                    } else {
                        reject(new Error(data?.error?.message || `HTTP ${res.status}`));
                    }
                })
                .catch(reject);
            }
        });
    }

    // Cross-origin and test-runner compatible Gemini API request executor with multi-endpoint fallback
    async function callGeminiApi({ apiKey, prompt, maxOutputTokens = 64, signal }) {
        if (!apiKey) throw new Error('Missing Gemini API key');

        const remotePriority = typeof getRemoteRule === 'function' ? getRemoteRule('geminiModelPriority', null) : null;
        const normalizedRemoteCandidates = Array.isArray(remotePriority)
            ? remotePriority.map(entry => {
                if (typeof entry === 'string' && entry.trim()) {
                    return { version: 'v1beta', model: entry.trim() };
                }
                if (entry && typeof entry === 'object' && entry.model) {
                    return { version: entry.version || 'v1beta', model: String(entry.model).trim() };
                }
                return null;
            }).filter(Boolean)
            : [];
        const baseCandidates = normalizedRemoteCandidates.length > 0
            ? [
                ...normalizedRemoteCandidates,
                ...GEMINI_CANDIDATES.filter(base => !normalizedRemoteCandidates.some(rc => rc.model === base.model && rc.version === base.version))
            ]
            : [...GEMINI_CANDIDATES];
        const candidates = [...baseCandidates];
        if (cachedWorkingEndpoint && cachedWorkingEndpoint.model && cachedWorkingEndpoint.version) {
            const idx = candidates.findIndex(c => c.model === cachedWorkingEndpoint.model && c.version === cachedWorkingEndpoint.version);
            if (idx > -1) {
                const [known] = candidates.splice(idx, 1);
                candidates.unshift(known);
            } else {
                candidates.unshift(cachedWorkingEndpoint);
            }
        }

        let lastError = null;

        for (const candidate of candidates) {
            if (signal && signal.aborted) {
                throw new Error('Request aborted');
            }

            try {
                recordAiRequest(apiKey);
                const res = await executeGeminiRequest({
                    apiKey,
                    prompt,
                    maxOutputTokens,
                    signal,
                    version: candidate.version,
                    model: candidate.model
                });

                cachedWorkingEndpoint = candidate;
                try {
                    localStorage.setItem('amaes_gemini_working_endpoint', JSON.stringify(candidate));
                } catch (_) {}

                noteContributorActivity({ force: true }).catch(() => {});
                return res;
            } catch (err) {
                lastError = err;
                const errLower = (err.message || '').toLowerCase();
                const isModelUnavailable = errLower.includes('not found') || 
                                           errLower.includes('not supported') || 
                                           errLower.includes('404') ||
                                           errLower.includes('does not exist');

                if (isModelUnavailable) {
                    logDebug(`Gemini model ${candidate.version}/${candidate.model} unavailable (${err.message}). Trying fallback candidate...`);
                    continue;
                }

                // If quota exhausted or rate limit, trigger cooldown and fast fail instead of burning other candidate endpoints
                if (errLower.includes('quota') || 
                    errLower.includes('429') || 
                    errLower.includes('rate limit') || 
                    errLower.includes('resource_exhausted')) {
                    const delayMatch = (err.message || '').match(/retry\s*(?:in|delay)?\s*[:\s]*(\d+)\s*s/i) || (err.message || '').match(/(\d+)\s*seconds?/i);
                    const waitSec = delayMatch ? parseInt(delayMatch[1], 10) : 20;
                    triggerAiRateLimitCooldown(waitSec, apiKey);
                    throw err;
                }

                // If authentication is rejected (wrong key, blocked, or unauthenticated) or user aborted, fail fast
                if (errLower.includes('api key not valid') || 
                    errLower.includes('unauthenticated') || 
                    errLower.includes('api_key_service_blocked') || 
                    errLower.includes('access_token_type_unsupported') || 
                    errLower.includes('aborted')) {
                    throw err;
                }
            }
        }

        throw lastError || new Error('No available Gemini model found for this key.');
    }

    function executeJsonPostRequest({ url, headers, bodyObj, signal, timeoutMs = GEMINI_TIMEOUT_MS }) {
        return new Promise((resolve, reject) => {
            const payload = JSON.stringify(bodyObj);
            const gmReq = (typeof GM_xmlhttpRequest !== 'undefined') ? GM_xmlhttpRequest :
                          (typeof GM !== 'undefined' && GM.xmlHttpRequest) ? GM.xmlHttpRequest : null;

            if (gmReq) {
                let aborted = false;
                let reqHandle = null;
                if (signal) {
                    if (signal.aborted) return reject(new Error('Request aborted'));
                    signal.addEventListener('abort', () => {
                        aborted = true;
                        if (reqHandle && typeof reqHandle.abort === 'function') {
                            try { reqHandle.abort(); } catch (_) {}
                        }
                        reject(new Error('Request aborted'));
                    });
                }
                reqHandle = gmReq({
                    method: 'POST',
                    url,
                    headers,
                    data: payload,
                    timeout: timeoutMs,
                    onload: (res) => {
                        if (aborted) return;
                        try {
                            const data = JSON.parse(res.responseText || '{}');
                            if (res.status >= 200 && res.status < 300) {
                                resolve({ status: res.status, data });
                            } else {
                                const errMsg = data?.error?.message || data?.error || `HTTP ${res.status}: ${res.statusText}`;
                                reject(new Error(typeof errMsg === 'string' ? errMsg : `HTTP ${res.status}`));
                            }
                        } catch (e) {
                            reject(new Error(`Failed to parse response: ${e.message}`));
                        }
                    },
                    ontimeout: () => {
                        if (aborted) return;
                        reject(new Error('Request timed out'));
                    },
                    onerror: (err) => {
                        if (aborted) return;
                        reject(new Error(err?.error || err?.statusText || 'Network connection error'));
                    }
                });
            } else {
                fetch(url, {
                    method: 'POST',
                    headers,
                    body: payload,
                    signal
                })
                .then(async res => {
                    const data = await res.json().catch(() => ({}));
                    if (res.ok) {
                        resolve({ status: res.status, data });
                    } else {
                        const errMsg = data?.error?.message || data?.error || `HTTP ${res.status}`;
                        reject(new Error(typeof errMsg === 'string' ? errMsg : `HTTP ${res.status}`));
                    }
                })
                .catch(reject);
            }
        });
    }

    async function callAnthropicApi({ apiKey, prompt, maxOutputTokens = 64, modelHint = '', signal }) {
        const model = String(modelHint || '').trim() || 'claude-3-5-haiku-latest';
        const { data } = await executeJsonPostRequest({
            url: 'https://api.anthropic.com/v1/messages',
            headers: {
                'Content-Type': 'application/json',
                'x-api-key': apiKey,
                'anthropic-version': '2023-06-01',
                'anthropic-dangerous-direct-browser-access': 'true'
            },
            bodyObj: {
                model,
                max_tokens: Math.max(16, maxOutputTokens),
                messages: [{ role: 'user', content: prompt }]
            },
            signal
        });
        const text = Array.isArray(data?.content)
            ? data.content.map(part => part?.text || '').join('').trim()
            : '';
        if (!text) throw new Error('Anthropic returned no text');
        noteContributorActivity({ force: true }).catch(() => {});
        return { success: true, text, data, provider: 'anthropic', modelUsed: model };
    }

    async function callOpenAiApi({ apiKey, prompt, maxOutputTokens = 64, modelHint = '', baseUrl = 'https://api.openai.com/v1', provider = 'openai', signal }) {
        const cleanBase = String(baseUrl || 'https://api.openai.com/v1').trim().replace(/\/+$/, '');
        const model = String(modelHint || '').trim() || 'gpt-4o-mini';
        const endpoint = `${cleanBase}/chat/completions`;
        const { data } = await executeJsonPostRequest({
            url: endpoint,
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${apiKey}`
            },
            bodyObj: {
                model,
                max_tokens: Math.max(16, maxOutputTokens),
                temperature: 0.1,
                messages: [{ role: 'user', content: prompt }]
            },
            signal
        });
        const text = String(data?.choices?.[0]?.message?.content || '').trim();
        if (!text) throw new Error(`${provider} returned no text`);
        noteContributorActivity({ force: true }).catch(() => {});
        return { success: true, text, data, provider, modelUsed: model };
    }

    async function callRelayPrivateProxy({ prompt, maxOutputTokens = 64, provider = 'openai_compatible', signal }) {
        const keyId = typeof getContributorValue === 'function' ? getContributorValue(CONTRIBUTOR_KEY_ID_STORAGE_KEY) : '';
        const ownerToken = typeof getContributorValue === 'function' ? getContributorValue(CONTRIBUTOR_OWNER_TOKEN_STORAGE_KEY) : '';
        if (!keyId || !ownerToken) {
            throw new Error('Relay proxy requires saved key registration');
        }
        const sendMode = async (mode) => {
            const response = await fetch(`${communityRelayUrl}/ai`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-AMAES-Client-Version': CLIENT_VERSION,
                    'X-AMAES-Installation': getAnonymousContributorId(),
                    'X-AMAES-Owner-Token': ownerToken
                },
                body: JSON.stringify({ prompt, maxOutputTokens, mode, keyId, provider }),
                signal
            });
            const data = await response.json().catch(() => ({}));
            return { response, data };
        };

        let { response, data } = await sendMode('private');
        if (response.status === 403 && isContributorSharingEnabled()) {
            ({ response, data } = await sendMode('contributor'));
        }
        if (!response.ok || !data.text) {
            throw new Error(data.error || `Relay proxy HTTP ${response.status}`);
        }
        noteContributorActivity({ force: true }).catch(() => {});
        return {
            success: true,
            text: String(data.text).trim(),
            data,
            provider: data.provider || provider,
            modelUsed: data.modelUsed || (typeof getAiModelHint === 'function' ? getAiModelHint() : '') || provider
        };
    }

    async function callActiveAiProvider({ provider = getActiveAiProvider(), apiKey, prompt, maxOutputTokens = 64, modelHint = '', baseUrl = '', signal }) {
        const prov = typeof normalizeAiProvider === 'function' ? normalizeAiProvider(provider) : (provider || 'gemini');
        if (prov === 'gemini') {
            return callGeminiApi({ apiKey, prompt, maxOutputTokens, signal });
        }
        if (prov === 'anthropic') {
            return callAnthropicApi({
                apiKey,
                prompt,
                maxOutputTokens,
                modelHint: modelHint || (typeof getAiModelHint === 'function' ? getAiModelHint() : ''),
                signal
            });
        }
        if (prov === 'openai') {
            return callOpenAiApi({
                apiKey,
                prompt,
                maxOutputTokens,
                modelHint: modelHint || (typeof getAiModelHint === 'function' ? getAiModelHint() : ''),
                provider: 'openai',
                signal
            });
        }
        const effectiveBaseUrl = baseUrl || (typeof getAiBaseUrl === 'function' ? getAiBaseUrl() : '');
        const effectiveModelHint = modelHint || (typeof getAiModelHint === 'function' ? getAiModelHint() : '');
        if (!effectiveBaseUrl) {
            throw new Error('Base URL is required for OpenAI-Compatible provider');
        }
        try {
            return await callOpenAiApi({
                apiKey,
                prompt,
                maxOutputTokens,
                modelHint: effectiveModelHint,
                baseUrl: effectiveBaseUrl,
                provider: 'openai_compatible',
                signal
            });
        } catch (directErr) {
            const msg = String(directErr?.message || '').toLowerCase();
            const isNetworkOrCors = msg.includes('failed to fetch') ||
                msg.includes('network') ||
                msg.includes('cors') ||
                msg.includes('permission') ||
                msg.includes('typeerror') ||
                msg.includes('access');
            if (isNetworkOrCors) {
                logDebug(`Direct openai_compatible request blocked (${directErr.message}); falling back to relay proxy...`);
                return callRelayPrivateProxy({
                    prompt,
                    maxOutputTokens,
                    provider: 'openai_compatible',
                    signal
                });
            }
            throw directErr;
        }
    }

    let sharedAiPoolExhaustedUntil = 0;

    function isSharedAiPoolTemporarilyExhausted() {
        return Date.now() < sharedAiPoolExhaustedUntil;
    }

    function markSharedAiPoolExhausted(cooldownSec = 60) {
        sharedAiPoolExhaustedUntil = Date.now() + (cooldownSec * 1000);
    }

    async function callSharedAiFallback({ prompt, maxOutputTokens = 64, signal }) {
        if (!isSharedAiFallbackEnabled()) {
            throw new Error('Shared AI fallback is disabled');
        }
        const installationHeaders = {
            'Content-Type': 'application/json',
            'X-AMAES-Client-Version': CLIENT_VERSION,
            'X-AMAES-Installation': getAnonymousContributorId()
        };
        const requestFallback = async (mode, owner = false) => {
            const headers = { ...installationHeaders };
            const keyId = getContributorValue(CONTRIBUTOR_KEY_ID_STORAGE_KEY);
            const ownerToken = getContributorValue(CONTRIBUTOR_OWNER_TOKEN_STORAGE_KEY);
            if (owner && keyId && ownerToken) {
                headers['X-AMAES-Owner-Token'] = ownerToken;
            }
            const response = await fetch(`${communityRelayUrl}/ai`, {
                method: 'POST',
                headers,
                body: JSON.stringify({ prompt, maxOutputTokens, mode, ...(owner ? { keyId } : {}) }),
                signal
            });
            const data = await response.json().catch(() => ({}));
            if (!response.ok) {
                if (response.status === 429 || response.status === 503 || (data.error && /rate limit|quota|full|busy|exhausted/i.test(data.error))) {
                    markSharedAiPoolExhausted(60);
                }
                throw new Error(data.error || `Shared AI HTTP ${response.status}`);
            }
            return data;
        };

        if (isContributorSharingEnabled()) {
            try {
                return await requestFallback('contributor', true);
            } catch (ownerError) {
                logDebug(`Contributor fallback unavailable: ${ownerError.message}`);
            }
        }

        return requestFallback('community');
    }

    // Match AI answer text to the correct choice option in the question
    function matchAiAnswerToChoice(aiResponseText, que, qData) {
        if (!aiResponseText || !que || !qData || !qData.choices) return null;
        const cleanAi = aiResponseText.trim();

        // 1. Match by choice prefix letter (e.g. "b. ROM", "b) ROM", "Option B", or standalone "b")
        const letterMatch = cleanAi.match(/^(?:option\s+|choice\s+)?\(?([a-eA-E])\)?(?:\b|[.:\)\-–\s]|$)/i) || cleanAi.match(/^([a-eA-E])[.:\)\-–\s]/);
        let matchedChoiceIndex = -1;
        if (letterMatch) {
            const letter = letterMatch[1].toLowerCase();
            const charCode = letter.charCodeAt(0) - 97; // 'a' -> 0, 'b' -> 1
            if (charCode >= 0 && charCode < qData.choices.length) {
                matchedChoiceIndex = charCode;
            }
        }

        // 2. Match normalized choice content text
        const cleanAnswerText = normalizeChoice(cleanAi.replace(/^(?:option\s+|choice\s+)?\(?[a-eA-E]\)?(?:\b|[.:\)\-–\s]|$)/i, ''));
        if (matchedChoiceIndex === -1 && cleanAnswerText) {
            for (let i = 0; i < qData.choices.length; i++) {
                const normChoice = normalizeChoice(qData.choices[i]);
                if (!normChoice) continue;
                if (normChoice === cleanAnswerText) {
                    matchedChoiceIndex = i;
                    break;
                }
                // Guard against short substring false matches (require at least 4 chars)
                if (cleanAnswerText.length >= 4 && (normChoice.includes(cleanAnswerText) || cleanAnswerText.includes(normChoice))) {
                    matchedChoiceIndex = i;
                    break;
                }
            }
        }

        // 3. True / False matching
        if (matchedChoiceIndex === -1) {
            const lowerAi = cleanAi.toLowerCase();
            if (lowerAi.includes('true')) {
                matchedChoiceIndex = qData.choices.findIndex(c => normalizeChoice(c).includes('true'));
            } else if (lowerAi.includes('false')) {
                matchedChoiceIndex = qData.choices.findIndex(c => normalizeChoice(c).includes('false'));
            }
        }

        if (matchedChoiceIndex === -1) return null;

        // Resolve DOM element corresponding to matched choice index
        let choiceRows = que.querySelectorAll('.answer > div, .answer div.r0, .answer div.r1, .answer li, .answer tr');
        if (choiceRows.length === 0) {
            choiceRows = que.querySelectorAll('.answer div.r0, .answer div.r1, .answer li, .answer tr');
        }
        if (choiceRows.length === 0) {
            choiceRows = que.querySelectorAll('.answer label');
        }

        let targetRow = null;
        let targetInput = null;

        if (choiceRows.length > matchedChoiceIndex) {
            targetRow = choiceRows[matchedChoiceIndex];
            targetInput = targetRow.querySelector('input[type="radio"], input[type="checkbox"]');
        }

        if (!targetInput) {
            const allInputs = que.querySelectorAll('.answer input[type="radio"], .answer input[type="checkbox"]');
            if (allInputs.length > matchedChoiceIndex) {
                targetInput = allInputs[matchedChoiceIndex];
                targetRow = targetInput.closest('label, div.r0, div.r1, tr, li, div') || targetInput.parentElement;
            }
        }

        return {
            choiceIndex: matchedChoiceIndex,
            choiceText: qData.choices[matchedChoiceIndex],
            row: targetRow,
            input: targetInput
        };
    }

    // Injects a prominent, clean card-level pill indicating the question was answered by Google Gemini AI
    function setQuestionAiTag(que, isAi = true) {
        if (!que) return;
        que.querySelectorAll('.amaes-ai-question-tag').forEach(el => el.remove());
        if (!isAi) return;

        // Clean up any "No answer known yet" hint since AI answered it
        que.querySelectorAll('.amaes-unanswered-hint').forEach(el => el.remove());

        const currentSubCode = typeof detectCourseInfo === 'function' ? (detectCourseInfo().subjectCode || '') : '';
        const isRestrictedCourse = typeof isCourseNonReviewable === 'function' && isCourseNonReviewable(currentSubCode);
        const isPausedByUser = typeof isAutoQuizPausedState === 'function' && isAutoQuizPausedState();
        const isManualEdited = typeof isQuestionManuallyEdited === 'function' && isQuestionManuallyEdited(que);
        const blockAutoApply = isRestrictedCourse || isPausedByUser || isManualEdited;

        const formulation = que.querySelector('.formulation, .content') || que;
        const tag = document.createElement('div');
        tag.className = 'amaes-ai-question-tag';
        tag.style.cssText = `
            display: inline-flex;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
            margin-bottom: 8px;
            padding: 4px 10px;
            background: rgba(139, 92, 246, 0.09);
            border: 1px solid rgba(139, 92, 246, 0.32);
            border-left: 3px solid #8b5cf6;
            border-radius: 6px;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
            font-size: 11px;
            line-height: 1.35;
            box-sizing: border-box;
            transition: all 0.2s ease;
        `;
        tag.title = 'This question was answered using Google Gemini AI. Please verify before submitting.';
        tag.innerHTML = `
            <div style="display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap;">
                <span class="amaes-ai-tag-pill" style="background: linear-gradient(135deg, #8b5cf6, #7c3aed); color: #ffffff !important; padding: 2px 7px; border-radius: 4px; font-weight: 800; font-size: 9.5px; letter-spacing: 0.4px; display: inline-flex; align-items: center; gap: 3px;">
                    AI-SOLVED
                </span>
                <span style="color: #6d28d9; font-weight: 700; font-size: 11px;">
                    Answered by Google Gemini AI
                </span>
                <span style="color: #7c3aed; font-size: 10px; opacity: 0.85;">
                    (Unverified Suggestion — Review before submitting)
                </span>
            </div>
        `;

        const qtextElem = que.querySelector('.qtext, .formulation .qtext');
        if (qtextElem && qtextElem.parentNode === formulation) {
            formulation.insertBefore(tag, qtextElem);
        } else {
            const toolbar = formulation.querySelector('.amaes-que-top-toolbar');
            if (toolbar && toolbar.nextSibling) {
                formulation.insertBefore(tag, toolbar.nextSibling);
            } else {
                formulation.insertBefore(tag, formulation.firstChild);
            }
        }
    }

    // Apply purple outline and AI Suggestion (Gemini) badge
    function applyAiChoiceHighlight(targetRow) {
        if (!targetRow) return;
        targetRow.classList.add('amaes-ai-suggested-choice');
        targetRow.style.outline = '2px solid rgba(139, 92, 246, 0.85)';
        targetRow.style.backgroundColor = 'rgba(139, 92, 246, 0.09)';
        targetRow.style.boxShadow = '0 0 0 1px rgba(139, 92, 246, 0.2)';
        targetRow.style.borderRadius = '6px';
        targetRow.style.padding = '5px 10px';

        let badge = targetRow.querySelector('.amaes-ai-suggested-badge');
        if (!badge) {
            badge = document.createElement('span');
            badge.className = 'amaes-ai-suggested-badge';
            badge.innerHTML = `<span>AI Suggestion (Gemini)</span>`;
            badge.style.cssText = `
                background: #7c3aed;
                color: #ffffff !important;
                font-size: 10px;
                font-weight: 700;
                padding: 2px 7px;
                border-radius: 4px;
                margin-left: auto;
                display: inline-flex;
                align-items: center;
                gap: 4px;
                box-shadow: 0 1px 3px rgba(124, 58, 237, 0.3);
                white-space: nowrap;
                flex-shrink: 0;
            `;
            targetRow.appendChild(badge);
        }

        const que = targetRow.closest('.que');
        if (que) {
            setQuestionAiTag(que, true);
            que.dataset.amaesAiFailed = 'false';
            if (typeof updateQuestionAiDrawerState === 'function') {
                updateQuestionAiDrawerState(que, false);
            }
        }
    }

    // Fallback bar with dynamic failure reason, Configure Key (if auth error), Retry AI, and Copy for AI
    function showAiFallbackBar(que, qData, promptText, onRetry, { reason = '', isAuthError = false, isRateLimit = false, waitSeconds = 0 } = {}) {
        que.querySelectorAll('.amaes-ai-fallback-bar').forEach(el => el.remove());
        que.querySelectorAll('.amaes-blockage-hud').forEach(el => el.remove());
        que.dataset.amaesAiFailed = 'true';
        if (typeof updateQuestionAiDrawerState === 'function') {
            updateQuestionAiDrawerState(que, true);
        }
        if (activeRateLimitTimerInterval) {
            clearInterval(activeRateLimitTimerInterval);
            activeRateLimitTimerInterval = null;
        }

        const currentSubCode = typeof detectCourseInfo === 'function' ? (detectCourseInfo().subjectCode || '') : '';
        const isRestrictedCourse = typeof isCourseNonReviewable === 'function' && isCourseNonReviewable(currentSubCode);
        const isPausedByUser = typeof isAutoQuizPausedState === 'function' && isAutoQuizPausedState();
        const isManualEdited = typeof isQuestionManuallyEdited === 'function' && isQuestionManuallyEdited(que);
        const blockAutoApply = isRestrictedCourse || isPausedByUser || isManualEdited;

        const formulation = que.querySelector('.formulation, .content') || que;
        const bar = document.createElement('div');
        bar.className = 'amaes-ai-fallback-bar';
        bar.style.cssText = `
            margin-bottom: 8px;
            padding: 5px 10px;
            background: ${isRateLimit ? '#fff7ed' : '#fdf4ff'};
            border: 1px solid ${isRateLimit ? '#fdba74' : '#e879f9'};
            border-radius: 6px;
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
            font-size: 11px;
            color: ${isRateLimit ? '#9a3412' : '#86198f'};
            box-sizing: border-box;
            flex-wrap: wrap;
        `;
        const displayReason = reason || 'AI took too long or was unavailable.';
        const retryCount = Number(que.dataset.amaesAiRetryCount) || 0;
        const showConfig = isAuthError || retryCount >= 2;

        if (isRateLimit && waitSeconds > 0) {
            bar.innerHTML = `
                <div style="display: flex; align-items: center; gap: 6px; flex: 1; min-width: 200px;">
                    <span style="font-weight: 700; background: #ea580c; color: #fff; padding: 1px 5px; border-radius: 3px; font-size: 9.5px;">BUSY</span>
                    <span style="font-size: 11px; color: #9a3412;">Google AI is temporarily busy: available in <strong id="amaes-ratelimit-countdown">${waitSeconds}s</strong> (Prompt copied)</span>
                </div>
                <div style="display: flex; align-items: center; gap: 6px; flex-shrink: 0;">
                    ${showConfig ? `
                    <button type="button" class="amaes-ai-config-btn" style="
                        background: #ea580c;
                        color: #ffffff;
                        border: none;
                        padding: 4px 10px;
                        border-radius: 5px;
                        font-size: 10.5px;
                        font-weight: 700;
                        cursor: pointer;
                        display: inline-flex;
                        align-items: center;
                        gap: 3px;
                    " title="Add another free Google Gemini API key for higher rate limits">${ICONS.gear} Configure AI</button>
                    ` : ''}
                    <button type="button" class="amaes-ai-retry-btn" style="
                        background: #ea580c;
                        color: #ffffff;
                        border: none;
                        padding: 4px 10px;
                        border-radius: 5px;
                        font-size: 10.5px;
                        font-weight: 700;
                        cursor: pointer;
                        display: inline-flex;
                        align-items: center;
                        gap: 3px;
                        transition: all 0.2s ease;
                    ">Retry in ${waitSeconds}s</button>
                    <button type="button" class="amaes-ai-copy-btn" style="
                        background: #ffedd5;
                        color: #9a3412;
                        border: 1px solid #fdba74;
                        padding: 4px 10px;
                        border-radius: 5px;
                        font-size: 10.5px;
                        font-weight: 700;
                        cursor: pointer;
                        display: inline-flex;
                        align-items: center;
                        gap: 3px;
                    ">Copy for AI</button>
                </div>
            `;

            formulation.insertBefore(bar, formulation.firstChild);

            const configBtn = bar.querySelector('.amaes-ai-config-btn');
            if (configBtn) {
                configBtn.onclick = (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    showGeminiSetupModal("Rate limited or busy? Add another free Google Gemini API key below to increase your capacity and keep solving without waiting.");
                };
            }

            let secLeft = waitSeconds;
            const timerEl = bar.querySelector('#amaes-ratelimit-countdown');
            const retryBtn = bar.querySelector('.amaes-ai-retry-btn');
            const copyBtn = bar.querySelector('.amaes-ai-copy-btn');

            if (copyBtn) {
                copyBtn.onclick = (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    copyQuestionWithOptionalImage(que, promptText).then((res) => {
                        showToast(res && res.withImage ? 'Visual snippet & question copied for AI.' : 'Question copied for AI.');
                    }).catch(() => {});
                };
            }

            activeRateLimitTimerInterval = setInterval(() => {
                secLeft--;
                if (secLeft > 0) {
                    if (timerEl) timerEl.textContent = `${secLeft}s`;
                    if (retryBtn) retryBtn.textContent = `Retry in ${secLeft}s`;
                } else {
                    clearInterval(activeRateLimitTimerInterval);
                    activeRateLimitTimerInterval = null;
                    if (timerEl) timerEl.textContent = 'Ready!';
                    if (retryBtn) {
                        retryBtn.textContent = 'Retry AI now';
                        retryBtn.style.background = '#16a34a';
                    }
                    if (autoQuizMode && typeof onRetry === 'function') {
                        showToast('Rate limit wait finished. Retrying AI...', 2500);
                        bar.remove();
                        onRetry();
                    }
                }
            }, 1000);

            if (retryBtn) {
                retryBtn.onclick = (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    clearInterval(activeRateLimitTimerInterval);
                    activeRateLimitTimerInterval = null;
                    bar.remove();
                    if (typeof onRetry === 'function') onRetry();
                };
            }
            return;
        }

        // Standard fallback bar (Clean, single-line alert without redundant web AI pills)
        bar.innerHTML = `
            <div style="display: flex; align-items: center; gap: 8px; flex: 1; min-width: 200px;">
                <span style="background: #a21caf; color: #ffffff; padding: 2px 7px; border-radius: 4px; font-weight: 800; font-size: 10px; letter-spacing: 0.5px; flex-shrink: 0;">AI WARNING</span>
                <span style="font-weight: 600;">${displayReason}</span>
            </div>
            <div style="display: flex; align-items: center; gap: 6px; flex-shrink: 0;">
                <button type="button" class="amaes-ai-retry-btn" style="
                    background: #a21caf;
                    color: #ffffff;
                    border: none;
                    padding: 4px 10px;
                    border-radius: 5px;
                    font-size: 10.5px;
                    font-weight: 700;
                    cursor: pointer;
                    display: inline-flex;
                    align-items: center;
                    gap: 3px;
                ">Retry AI</button>
                ${showConfig ? `
                <button type="button" class="amaes-ai-config-btn" style="
                    background: #7c3aed;
                    color: #ffffff;
                    border: none;
                    padding: 4px 10px;
                    border-radius: 5px;
                    font-size: 10.5px;
                    font-weight: 700;
                    cursor: pointer;
                    display: inline-flex;
                    align-items: center;
                    gap: 3px;
                " title="Add another free Google Gemini API key for higher rate limits">${ICONS.gear} Configure AI</button>
                ` : ''}
                <button type="button" class="amaes-ai-copy-btn" style="
                    background: #fae8ff;
                    color: #86198f;
                    border: 1px solid #e879f9;
                    padding: 4px 10px;
                    border-radius: 5px;
                    font-size: 10.5px;
                    font-weight: 700;
                    cursor: pointer;
                    display: inline-flex;
                    align-items: center;
                    gap: 3px;
                ">Copy for AI</button>
            </div>
        `;

        formulation.insertBefore(bar, formulation.firstChild);

        const configBtn = bar.querySelector('.amaes-ai-config-btn');
        if (configBtn) {
            configBtn.onclick = (e) => {
                e.preventDefault();
                e.stopPropagation();
                showGeminiSetupModal("Rate limited or busy? Add another free Google Gemini API key below to increase your capacity and keep solving without waiting.");
            };
        }

        const retryBtn = bar.querySelector('.amaes-ai-retry-btn');
        if (retryBtn && typeof onRetry === 'function') {
            retryBtn.onclick = (e) => {
                e.preventDefault();
                e.stopPropagation();
                que.dataset.amaesAiRetryCount = String((Number(que.dataset.amaesAiRetryCount) || 0) + 1);
                bar.remove();
                onRetry();
            };
        }

        const copyBtn = bar.querySelector('.amaes-ai-copy-btn');
        if (copyBtn) {
            copyBtn.onclick = (e) => {
                e.preventDefault();
                e.stopPropagation();
                copyQuestionWithOptionalImage(que, promptText).then((res) => {
                    showToast(res && res.withImage ? 'Visual snippet & question copied for AI.' : 'Question copied for AI.');
                }).catch(() => {});
            };
        }
    }

    let activeAiInferenceQueue = Promise.resolve();
    let autoAiGeneration = 0;
    let autoAiStopped = false;
    const activeAutoAiAbortControllers = new Set();

    function isAutoAiStopped() {
        return autoAiStopped;
    }

    function isAutomaticAiRunning() {
        return activeAutoAiAbortControllers.size > 0;
    }

    function updateStopAiControls() {
        const isRunningAutoAi = activeAutoAiAbortControllers.size > 0;
        const panelStopAiBtn = document.getElementById('btn-stop-ai');
        if (panelStopAiBtn) {
            panelStopAiBtn.disabled = !isRunningAutoAi && autoAiStopped;
            panelStopAiBtn.style.opacity = isRunningAutoAi ? '1' : '0.85';
        }
        const hudStopAiBtn = document.getElementById('btn-hud-stop-ai');
        if (hudStopAiBtn) {
            hudStopAiBtn.style.display = isRunningAutoAi ? 'inline-flex' : 'none';
        }
    }

    function stopAutomaticAiInference(reason = 'AI auto-solving stopped') {
        autoAiStopped = true;
        autoAiGeneration += 1;
        activeAutoAiAbortControllers.forEach(ctrl => {
            try { ctrl.abort(); } catch (_) {}
        });
        activeAutoAiAbortControllers.clear();
        document.querySelectorAll('.amaes-ai-thinking-indicator[data-amaes-ai-auto="true"]').forEach(el => el.remove());
        if (typeof setLog === 'function') {
            setLog(reason, 'var(--accent-amber)');
        }
        if (typeof showToast === 'function') {
            showToast(reason, 2500);
        }
        updateStopAiControls();
    }

    function resumeAutomaticAiInference() {
        autoAiStopped = false;
        updateStopAiControls();
    }

    async function handleGeminiQuestionInference({ que, qData, promptText, onSuccess, onFallback, allowAnswered = false, isManual = false }) {
        if (isManual) {
            return _executeGeminiQuestionInference({ que, qData, promptText, onSuccess, onFallback, allowAnswered, isManual: true, jobGeneration: autoAiGeneration });
        }

        const jobGeneration = autoAiGeneration;
        if (autoAiStopped || jobGeneration !== autoAiGeneration) {
            return;
        }

        const prevQueue = activeAiInferenceQueue;
        let releaseLock = () => {};
        activeAiInferenceQueue = new Promise(resolve => { releaseLock = resolve; });
        try {
            await prevQueue;
        } catch (_) {}

        try {
            if (autoAiStopped || jobGeneration !== autoAiGeneration) {
                return;
            }
            return await _executeGeminiQuestionInference({ que, qData, promptText, onSuccess, onFallback, allowAnswered, isManual: false, jobGeneration });
        } finally {
            releaseLock();
        }
    }

    // Handles thinking indicator, watchdog timeout, configurable retries, wrong choice elimination guard, session caching, and auto-copy on fail
    async function _executeGeminiQuestionInference({ que, qData, promptText, onSuccess, onFallback, allowAnswered = false, isManual = false, jobGeneration = autoAiGeneration }) {
        if (!isManual && (autoAiStopped || jobGeneration !== autoAiGeneration)) {
            return;
        }
        que.querySelectorAll('.amaes-ai-thinking-indicator, .amaes-ai-fallback-bar').forEach(el => el.remove());

        if (typeof isFeatureDisabledByAdmin === 'function' && isFeatureDisabledByAdmin('aiSolver')) {
            setLog("[Admin Notice] AI Solver is temporarily disabled by administrator.", "var(--accent-amber)");
            showToast("AI Solver is temporarily disabled by administrator.", 4000);
            if (typeof onFallback === 'function') onFallback({ reason: 'Disabled by administrator', isAuthError: false, isRateLimit: false });
            return;
        }

        // A retry button or cooldown callback can outlive the question's
        // fallback UI. Never spend another request after the student answered.
        const existingAiChoiceBeforeRequest = que.querySelector('.amaes-ai-suggested-choice');
        if (!allowAnswered && !isManual && isQuestionAnswered(que) && !existingAiChoiceBeforeRequest) {
            setLog(`[AI Guard] Question #${qData ? qData.qNum : ''} already has an answer; no request sent.`, "var(--accent-green)");
            return;
        }

        const allowAiAutoSelect = canAutoSelectAiForQuestion(que);
        const allowDropdownAutoPick = typeof getRemoteRule === 'function'
            ? getRemoteRule('autoAnswerDropdownAndDrag', false) === true
            : false;

        // 0. Cache Check: If this question was already solved by AI in this session or on-screen, reuse it with 0 API requests!
        const existingAiChoice = que.querySelector('.amaes-ai-suggested-choice');
        if (existingAiChoice && !isChoiceRowEliminated(existingAiChoice)) {
            const lbl = existingAiChoice.querySelector('label') || existingAiChoice;
            const choiceText = cleanDOMToAI(lbl);
            const input = existingAiChoice.querySelector('input[type="radio"], input[type="checkbox"]');
            if (typeof renderQuestionAnswerCopyCard === 'function' && choiceText) {
                renderQuestionAnswerCopyCard(que, [{
                    label: '',
                    answer: choiceText.replace(/^[a-zA-Z0-9][.)]\s*/, '').trim(),
                    sourceLabel: 'AI Suggestion',
                    sourceColor: '#8b5cf6',
                    sourceBg: 'rgba(139, 92, 246, 0.09)',
                    sourceUrl: null,
                    isVerified: false,
                    isStudyGuide: false,
                    isAi: true
                }]);
            }
            setLog(`[AI Cache] Reusing existing AI suggestion for Question #${qData ? qData.qNum : ''} (0 API requests)`, "var(--accent-purple)");
            if (typeof onSuccess === 'function') {
                await onSuccess({ row: existingAiChoice, choiceText, input });
            }
            return;
        }

        const cachedAns = getCachedAiAnswer(qData);
        if (cachedAns && cachedAns.choiceText && qData.questionType !== 'match') {
            const textInput = que.querySelector('input[type="text"].form-control, input.form-control, input[type="text"], input[type="number"], textarea');
            if (textInput && (qData.isShortAnswer || (!qData.choices || qData.choices.length === 0)) && que.querySelectorAll('select').length === 0) {
                if (allowAiAutoSelect && !String(textInput.value || '').trim()) {
                    textInput.value = cachedAns.choiceText;
                    textInput.dispatchEvent(new Event('input', { bubbles: true }));
                    textInput.dispatchEvent(new Event('change', { bubbles: true }));
                    textInput.dispatchEvent(new Event('blur', { bubbles: true }));
                }
                applyAiTextHighlight(que, textInput, cachedAns.choiceText);
                setLog(`[AI Cache] Reusing previously solved answer for Question #${qData ? qData.qNum : ''} (0 API requests)`, "var(--accent-purple)");
                showToast(`Reused cached AI answer for #${qData ? qData.qNum : ''}.`, 2000);
                if (typeof onSuccess === 'function') {
                    await onSuccess({ choiceText: cachedAns.choiceText, input: textInput });
                }
                return;
            }

            const selectInputs = Array.from(que.querySelectorAll('select'));
            if (selectInputs.length > 0 && (!qData.choices || qData.choices.length === 0)) {
                let reselected = 0;
                const cachedSelectCopyItems = [];
                selectInputs.forEach((sel, sIdx) => {
                    const options = Array.from(sel.options);
                    const matchOpt = options.find(opt => {
                        if (!opt.value || opt.value === '0' || opt.text.toLowerCase().includes('choose')) return false;
                        const optNorm = normalizeText(opt.text);
                        const targetNorm = normalizeText(cachedAns.choiceText);
                        return optNorm === targetNorm || (targetNorm.length > 2 && optNorm.includes(targetNorm)) || (optNorm.length > 2 && targetNorm.includes(optNorm));
                    });
                    if (matchOpt) {
                        if (allowAiAutoSelect && allowDropdownAutoPick && (!sel.value || sel.value === '0')) {
                            sel.value = matchOpt.value;
                            sel.dispatchEvent(new Event('input', { bubbles: true }));
                            sel.dispatchEvent(new Event('change', { bubbles: true }));
                            sel.dispatchEvent(new Event('blur', { bubbles: true }));
                        }
                        sel.style.outline = '2px solid #a855f7';
                        sel.style.backgroundColor = 'rgba(168, 85, 247, 0.1)';
                        reselected++;
                        cachedSelectCopyItems.push({
                            label: (typeof extractControlSubPrompt === 'function' ? extractControlSubPrompt(sel, que) : '') || (selectInputs.length > 1 ? `Dropdown ${sIdx + 1}` : ''),
                            answer: matchOpt.text.trim(),
                            sourceLabel: 'AI Suggestion',
                            sourceColor: '#8b5cf6',
                            sourceBg: 'rgba(139, 92, 246, 0.09)',
                            sourceUrl: null,
                            isVerified: false,
                            isStudyGuide: false,
                            isAi: true
                        });
                    }
                });
                if (reselected > 0) {
                    if (cachedSelectCopyItems.length > 0 && typeof renderQuestionAnswerCopyCard === 'function') {
                        renderQuestionAnswerCopyCard(que, cachedSelectCopyItems);
                    }
                    setLog(`[AI Cache] Reusing previously solved dropdown option for Question #${qData ? qData.qNum : ''} (0 API requests)`, "var(--accent-purple)");
                    showToast(`Reused cached AI dropdown choice for #${qData ? qData.qNum : ''}.`, 2000);
                    if (typeof onSuccess === 'function') {
                        await onSuccess({ choiceText: cachedAns.choiceText, selects: selectInputs });
                    }
                    return;
                }
            }
            const matched = matchAiAnswerToChoice(cachedAns.choiceText, que, qData);
            if (matched && matched.row && !isChoiceRowEliminated(matched.row)) {
                applyAiChoiceHighlight(matched.row);
                if (typeof renderQuestionAnswerCopyCard === 'function') {
                    renderQuestionAnswerCopyCard(que, [{
                        label: '',
                        answer: String(matched.choiceText || cachedAns.choiceText).replace(/^[a-zA-Z0-9][.)]\s*/, '').trim(),
                        sourceLabel: 'AI Suggestion',
                        sourceColor: '#8b5cf6',
                        sourceBg: 'rgba(139, 92, 246, 0.09)',
                        sourceUrl: null,
                        isVerified: false,
                        isStudyGuide: false,
                        isAi: true
                    }]);
                }
                setLog(`[AI Cache] Reusing previously solved answer for Question #${qData ? qData.qNum : ''} (0 API requests)`, "var(--accent-purple)");
                showToast(`Reused cached AI choice for #${qData ? qData.qNum : ''}.`, 2000);
                if (typeof onSuccess === 'function') {
                    await onSuccess(matched);
                }
                return;
            }
        }

        // Jev Decision Provider: If configured and enabled, evaluate with Jev System One first
        if (typeof isJevConfigured === 'function' && typeof isJevEnabled === 'function' && isJevConfigured() && isJevEnabled()) {
            try {
                const courseInfo = detectCourseInfo();
                const courseCode = courseInfo.subjectCode || '';
                const jevResult = await evaluateQuestionWithJev({ que, qData, courseCode });
                if (!isManual && (autoAiStopped || jobGeneration !== autoAiGeneration)) return;
                if (jevResult && jevResult.row && jevResult.choiceText) {
                    applyAiChoiceHighlight(jevResult.row);
                    saveAiAnswerToCache(qData, jevResult);
                    if (typeof renderQuestionAnswerCopyCard === 'function') {
                        renderQuestionAnswerCopyCard(que, [{
                            label: '',
                            answer: String(jevResult.choiceText).replace(/^[a-zA-Z0-9][.)]\s*/, '').trim(),
                            sourceLabel: 'AI Suggestion (Jev)',
                            sourceColor: '#8b5cf6',
                            sourceBg: 'rgba(139, 92, 246, 0.09)',
                            sourceUrl: null,
                            isVerified: false,
                            isStudyGuide: false,
                            isAi: true
                        }]);
                    }
                    const probPct = Math.round((jevResult.probability || jevResult.confidence || 0.5) * 100);
                    setLog(`[Jev AI] Suggested <b>${escapeHtml(jevResult.choiceText)}</b> (${probPct}% probability) for #${qData ? qData.qNum : ''}.`, "var(--accent-purple)");
                    showToast(`Jev suggested: "${jevResult.choiceText}" (${probPct}%)`, 3000);
                    if (typeof onSuccess === 'function') {
                        await onSuccess(jevResult);
                    }
                    return;
                }
            } catch (jevErr) {
                logDebug(`Jev evaluation fallback: ${jevErr.message}`);
            }
        }

        // 0.1 Rate Limit Guard: If user is on Free Tier and 15 RPM cap is reached or cooling down from 429:
        const activeProvider = getActiveAiProvider();
        const rateLimitStatus = activeProvider === 'gemini' ? getAiRateLimitStatus() : { isLimited: false, remainingSec: 0 };
        if (rateLimitStatus.isLimited) {
            if (getAiAutoCopyOnFail()) {
                copyQuestionWithOptionalImage(que, promptText).catch(() => {});
            }
            const rlMsg = `Google is temporarily limiting AI requests. Available again in about ${rateLimitStatus.remainingSec} seconds.`;
            setLog(`[AI Rate Limit] Question #${qData ? qData.qNum : ''}: ${rlMsg} (Prompt copied)`, "var(--accent-amber)");
            showToast(`AI rate limit: available in ${rateLimitStatus.remainingSec}s`, 3500);

            showAiFallbackBar(que, qData, promptText, async () => {
                await handleGeminiQuestionInference({ que, qData, promptText, onSuccess, onFallback, allowAnswered, isManual: true });
            }, {
                reason: rlMsg,
                isRateLimit: true,
                waitSeconds: rateLimitStatus.remainingSec
            });

            if (typeof onFallback === 'function') onFallback();
            return;
        }

        const currentSubCode = typeof detectCourseInfo === 'function' ? (detectCourseInfo().subjectCode || '') : '';
        const isRestrictedCourse = typeof isCourseNonReviewable === 'function' && isCourseNonReviewable(currentSubCode);
        const isPausedByUser = typeof isAutoQuizPausedState === 'function' && isAutoQuizPausedState();
        const isManualEdited = typeof isQuestionManuallyEdited === 'function' && isQuestionManuallyEdited(que);
        const blockAutoApply = isRestrictedCourse || isPausedByUser || isManualEdited;

        const formulation = que.querySelector('.formulation, .content') || que;
        const thinkingEl = document.createElement('div');
        thinkingEl.className = 'amaes-ai-thinking-indicator';
        thinkingEl.dataset.amaesAiAuto = isManual ? 'false' : 'true';
        thinkingEl.style.cssText = `
            margin-bottom: 12px;
            padding: 10px 14px;
            background: var(--amaes-embed-surface, rgba(124, 58, 237, 0.08));
            border: 1px solid var(--amaes-embed-border, #a855f7);
            border-left: 3px solid var(--accent-purple, #a855f7);
            border-radius: var(--amaes-embed-radius, 6px);
            color: var(--amaes-embed-text, #f4f4f5);
            font-family: 'Inter', system-ui, -apple-system, sans-serif;
        `;
        thinkingEl.innerHTML = `
            <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px;">
                <div style="display: flex; align-items: center; gap: 8px;">
                    <span class="amaes-ai-spin" style="display: inline-block; width: 14px; height: 14px; color: #9333ea;"></span>
                    <span class="amaes-ai-status-text" style="font-weight: 700; color: #7e22ce; font-size: 12px;">${escapeHtml(getActiveAiProviderLabel(activeProvider))} is analyzing Question #${qData ? qData.qNum : ''}...</span>
                </div>
                <button type="button" class="amaes-ai-cancel-btn" style="
                    background: #f3e8ff;
                    color: #7e22ce;
                    border: 1px solid #d8b4fe;
                    padding: 3px 8px;
                    border-radius: 5px;
                    font-size: 10.5px;
                    font-weight: 700;
                    cursor: pointer;
                ">Cancel AI</button>
            </div>
            <div style="width: 100%; height: 5px; background: rgba(168, 85, 247, 0.2); border-radius: 3px; overflow: hidden; position: relative;">
                <div class="amaes-ai-progress-bar" style="width: 35%; height: 100%; background: linear-gradient(90deg, #9333ea, #6366f1); border-radius: 3px;"></div>
            </div>
        `;
        formulation.insertBefore(thinkingEl, formulation.firstChild);

        let isAborted = false;
        let timedOut = false;
        const abortCtrl = new AbortController();
        activeAiAbortController = abortCtrl;
        if (!isManual) {
            activeAutoAiAbortControllers.add(abortCtrl);
            updateStopAiControls();
        }

        const cancelBtn = thinkingEl.querySelector('.amaes-ai-cancel-btn');
        if (cancelBtn) {
            cancelBtn.onclick = (e) => {
                e.preventDefault();
                e.stopPropagation();
                isAborted = true;
                abortCtrl.abort();
                thinkingEl.remove();
                showToast('AI analysis cancelled.');
                if (typeof onFallback === 'function') onFallback();
            };
        }

        setLog(`[AI Assistant] Asking ${getActiveAiProviderLabel(activeProvider)} for Question #${qData ? qData.qNum : ''}...`, "var(--accent-purple)");

        let timeoutId = setTimeout(() => {
            timedOut = true;
            abortCtrl.abort();
        }, GEMINI_TIMEOUT_MS);

        let answerText = null;
        let attempt = 0;
        let lastError = null;
        const retryAttempts = getAiRetryCount();
        const maxAttempts = 1 + retryAttempts; // 1 initial request + configurable retries (default: 1 + 2 = 3)
        let sharedFallbackAttempted = false;
        const maxOutputTokens = qData && qData.questionType === 'match'
            ? Math.max(256, (qData.matchPairs || []).length * 32)
            : 64;

        try {
            while (attempt < maxAttempts && !answerText && !isAborted && !timedOut) {
                if (!isManual && (autoAiStopped || jobGeneration !== autoAiGeneration)) {
                    isAborted = true;
                    abortCtrl.abort();
                    break;
                }
                if (!allowAnswered && !isManual && isQuestionAnswered(que) && !que.querySelector('.amaes-ai-suggested-choice')) {
                    isAborted = true;
                    abortCtrl.abort();
                    break;
                }
                attempt++;
                try {
                    if (attempt > 1) {
                        const statusTextEl = thinkingEl.querySelector('.amaes-ai-status-text');
                        if (statusTextEl) {
                            statusTextEl.textContent = `${getActiveAiProviderLabel(activeProvider)} is analyzing Question #${qData ? qData.qNum : ''}... (Attempt ${attempt}/${maxAttempts})`;
                        }
                        setLog(`[AI Assistant] Retrying AI (Attempt ${attempt}/${maxAttempts}) for Question #${qData ? qData.qNum : ''}...`, "var(--accent-purple)");
                    }
                    const apiKey = typeof getAvailableAiKey === 'function' ? getAvailableAiKey(activeProvider) : getAvailableGeminiKey();
                    if (!apiKey) {
                        if (isSharedAiFallbackEnabled() && !isSharedAiPoolTemporarilyExhausted()) {
                            const sharedStatusTextEl = thinkingEl.querySelector('.amaes-ai-status-text');
                            if (sharedStatusTextEl) {
                                sharedStatusTextEl.textContent = 'Using community shared AI pool...';
                            }
                            setLog('[AI Assistant] No personal key configured. Using community shared AI pool...', "var(--accent-blue)");
                            try {
                                const sharedResult = await callSharedAiFallback({
                                    prompt: promptText,
                                    maxOutputTokens,
                                    signal: abortCtrl.signal
                                });
                                if (sharedResult && sharedResult.text) {
                                    answerText = sharedResult.text;
                                    setLog('[AI Assistant] Shared AI responded. The answer is still a suggestion—please review it.', "var(--accent-blue)");
                                    break;
                                }
                            } catch (sharedError) {
                                if (!isManual && (autoAiStopped || jobGeneration !== autoAiGeneration)) {
                                    isAborted = true;
                                    break;
                                }
                                markSharedAiPoolExhausted(60);
                                logDebug(`Shared AI fallback failed: ${sharedError.message}`);
                                showToast("Shared AI pool is unavailable. Please configure your AI key.", 4000);
                                showGeminiSetupModal("The community shared AI pool is currently unavailable or exhausted. Add your AI API key to continue solving questions instantly.");
                                lastError = sharedError;
                                break;
                            }
                        } else {
                            showToast("AI is not configured. Please set your AI API key.", 3500);
                            showGeminiSetupModal("AI is not configured. Set up your AI API key below to get started.");
                            lastError = new Error('AI is not configured');
                            break;
                        }
                    } else {
                        const res = await callActiveAiProvider({
                            provider: activeProvider,
                            apiKey: apiKey,
                            prompt: promptText,
                            maxOutputTokens,
                            signal: abortCtrl.signal
                        });
                        if (res && res.text) {
                            answerText = res.text;
                            break;
                        }
                    }
                } catch (err) {
                    if (!isManual && (autoAiStopped || jobGeneration !== autoAiGeneration)) {
                        isAborted = true;
                        break;
                    }
                    lastError = err;
                    if (isAborted || timedOut) break;
                    logDebug(`AI attempt ${attempt} error: ${err.message}`);
                    const errLower = (err.message || '').toLowerCase();
                    if (errLower.includes('api key not valid') ||
                        errLower.includes('unauthenticated') ||
                        errLower.includes('api_key_service_blocked') ||
                        errLower.includes('access_token_type_unsupported') ||
                        errLower.includes('401') ||
                        errLower.includes('403') ||
                        errLower.includes('quota') ||
                        errLower.includes('429') ||
                        errLower.includes('rate limit') ||
                        errLower.includes('resource_exhausted')) {
                        if (!sharedFallbackAttempted && isSharedAiFallbackEnabled() && !isSharedAiPoolTemporarilyExhausted()) {
                            sharedFallbackAttempted = true;
                            const sharedStatusTextEl = thinkingEl.querySelector('.amaes-ai-status-text');
                            if (sharedStatusTextEl) {
                                sharedStatusTextEl.textContent = 'Your personal key is temporarily busy. Checking limited shared AI help...';
                            }
                            setLog('[AI Assistant] Your personal key is temporarily busy. Checking limited shared AI help; this may take a few seconds.', "var(--accent-blue)");
                            try {
                                const sharedResult = await callSharedAiFallback({
                                    prompt: promptText,
                                    maxOutputTokens,
                                    signal: abortCtrl.signal
                                });
                                if (sharedResult && sharedResult.text) {
                                    answerText = sharedResult.text;
                                    setLog('[AI Assistant] Shared AI help responded. The answer is still a suggestion—please review it.', "var(--accent-blue)");
                                    break;
                                }
                            } catch (sharedError) {
                                if (!isManual && (autoAiStopped || jobGeneration !== autoAiGeneration)) {
                                    isAborted = true;
                                    break;
                                }
                                markSharedAiPoolExhausted(60);
                                logDebug(`Shared AI fallback unavailable: ${sharedError.message}`);
                                if (sharedStatusTextEl) {
                                    sharedStatusTextEl.textContent = 'Shared AI help is currently full. Returning to your personal-key options...';
                                }
                                setLog('[AI Assistant] Shared AI help is currently full or unavailable. No charge was made by this fallback.', "var(--accent-amber)");
                            }
                        }
                        break;
                    }
                    if (attempt < maxAttempts) {
                        await new Promise(r => setTimeout(r, 800));
                    }
                }
            }
        } finally {
            clearTimeout(timeoutId);
            thinkingEl.remove();
            if (!isManual) {
                activeAutoAiAbortControllers.delete(abortCtrl);
                updateStopAiControls();
            }
        }

        if (isAborted || (!isManual && (autoAiStopped || jobGeneration !== autoAiGeneration))) return;

        if (answerText) {
            // Check for Short-Answer / Fill-in-the-Blank text inputs
            const textInputs = Array.from(que.querySelectorAll('input[type="text"].form-control, input.form-control, input[type="text"], input[type="number"], textarea'));
            if (textInputs.length > 0 && (qData.isShortAnswer || (!qData.choices || qData.choices.length === 0)) && que.querySelectorAll('select').length === 0) {
                let cleaned = answerText
                    .replace(/^Answer:\s*/i, '')
                    .replace(/^The correct answer is:\s*/i, '')
                    .replace(/^[a-e][.)]\s*/i, '')
                    .replace(/^["']|["']$/g, '')
                    .replace(/[.;:]\s*$/, '')
                    .trim();

                const qTextLower = (qData.qText || '').toLowerCase();
                const isCssClassQuestion = qTextLower.includes('class selector') || qTextLower.includes('css class') || qTextLower.includes('class name');
                const isCommandQuestion = qTextLower.includes('command') || qTextLower.includes('method') || qTextLower.includes('function') || qTextLower.includes('property') || qTextLower.includes('jquery');

                // Strip leading dots on commands/methods (e.g., ".hide()" -> "hide()", ".val()" -> "val()")
                if (cleaned.startsWith('.') && isCommandQuestion && !isCssClassQuestion) {
                    cleaned = cleaned.replace(/^\.+/, '').trim();
                }

                // Canonicalize capitalized command names to lowercase (e.g., "Val" -> "val", "Hide" -> "hide")
                if (isCommandQuestion && /^[A-Z][a-z0-9_]*(\(\))?$/.test(cleaned)) {
                    cleaned = cleaned.charAt(0).toLowerCase() + cleaned.slice(1);
                }

                // Fix MaterializeCSS grid prefix confusion (AI returning Bootstrap "lg" instead of MaterializeCSS "l")
                if (qTextLower.includes('materialize') && qTextLower.includes('prefix') && (qTextLower.includes('desktop') || qTextLower.includes('large'))) {
                    if (cleaned.toLowerCase() === 'lg') {
                        cleaned = 'l';
                    }
                }

                if (cleaned) {
                    let multiAnswers = [];
                    if (/blank\s*\d+\s*:/i.test(cleaned)) {
                        const parts = cleaned.split(/(?=blank\s*\d+\s*:)/i).filter(Boolean);
                        parts.forEach(p => {
                            multiAnswers.push(p.replace(/^blank\s*\d+\s*:\s*/i, '').trim());
                        });
                    } else if (textInputs.length > 1 && (cleaned.includes(',') || cleaned.includes('\n') || cleaned.includes(';') || cleaned.includes('|'))) {
                        multiAnswers = typeof splitMultiBlankAnswersSafe === 'function'
                            ? splitMultiBlankAnswersSafe(cleaned)
                            : cleaned.split(/[\n,;|]+/).map(s => s.trim()).filter(Boolean);
                    }

                    if (multiAnswers.length > 1 && textInputs.length > 1) {
                        que.querySelectorAll('.amaes-ai-text-badge').forEach(el => el.remove());
                        const aiMultiItems = [];
                        textInputs.forEach((ti, tIdx) => {
                            const val = multiAnswers[tIdx] || '';
                            if (val) {
                                if (allowAiAutoSelect && !String(ti.value || '').trim()) {
                                    ti.value = val;
                                    ti.dispatchEvent(new Event('input', { bubbles: true }));
                                    ti.dispatchEvent(new Event('change', { bubbles: true }));
                                    ti.dispatchEvent(new Event('blur', { bubbles: true }));
                                }
                                applyAiTextHighlight(que, ti, val, { skipCleanup: true, skipCard: true });
                                const subLbl = (typeof extractControlSubPrompt === 'function' ? extractControlSubPrompt(ti, que) : '') || `Blank ${tIdx + 1}`;
                                aiMultiItems.push({
                                    label: subLbl,
                                    answer: val,
                                    sourceLabel: 'AI Suggestion (Gemini)',
                                    sourceColor: '#8b5cf6',
                                    sourceBg: 'rgba(139, 92, 246, 0.09)',
                                    sourceUrl: null,
                                    isVerified: false,
                                    isStudyGuide: false,
                                    isAi: true
                                });
                            }
                        });
                        if (aiMultiItems.length > 0 && typeof renderQuestionAnswerCopyCard === 'function') {
                            renderQuestionAnswerCopyCard(que, aiMultiItems);
                        }
                    } else {
                        const textInput = textInputs[0];
                        if (allowAiAutoSelect && !String(textInput.value || '').trim()) {
                            textInput.value = cleaned;
                            textInput.dispatchEvent(new Event('input', { bubbles: true }));
                            textInput.dispatchEvent(new Event('change', { bubbles: true }));
                            textInput.dispatchEvent(new Event('blur', { bubbles: true }));
                        }
                        applyAiTextHighlight(que, textInput, cleaned);
                    }

                    saveAiAnswerToCache(qData, { choiceText: cleaned });
                    recordAttemptAnswerEvidence(que, cleaned, 'ai_inference');
                    try {
                        const courseInfo = detectCourseInfo();
                        const sCode = courseInfo.subjectCode || 'GENERAL';
                        if (cleaned && qData && qData.qText) {
                            const aiEntry = {
                                qRaw: qData.qText,
                                qNorm: normalizeText(qData.qText),
                                ansRaw: cleaned,
                                ansNorm: normalizeChoice(cleaned),
                                questionType: 'shortanswer',
                                choices: [],
                                wrongAnswers: Array.from(getEliminatedChoicesForQuestion(que, qData, sCode) || []),
                                verified: false,
                                isAiSuggestion: true,
                                source: 'Google Gemini AI',
                                confirmations: 1
                            };
                            mergeAnswersIntoCache(sCode, [aiEntry], 'Google Gemini AI');
                            if (typeof queueCommunityContribution === 'function') {
                                queueCommunityContribution(sCode, [aiEntry], { source: 'gemini_ai_suggestion', isAiSuggestion: true });
                            }
                        }
                    } catch (_) {}
                    setLog(`[AI Suggestion] Gemini suggested <b>${escapeHtml(cleaned)}</b> for #${qData ? qData.qNum : ''}. (Paused for review)`, "var(--accent-purple)");
                    showToast(`Gemini suggested: "${cleaned}" for #${qData ? qData.qNum : ''}.`, 3000);
                    if (typeof onSuccess === 'function') {
                        await onSuccess({ choiceText: cleaned, input: textInputs[0] });
                    }
                    return;
                }
            }

            if (qData.questionType === 'match' && Array.isArray(qData.matchPairs) && qData.matchPairs.length > 0) {
                const matchingRows = getMatchingAiRows(que);
                const suggestions = parseMatchingAiResponse(answerText, matchingRows);
                if (suggestions.length > 0) {
                    const shouldAutoApply = allowDropdownAutoPick && allowAiAutoSelect;
                    suggestions.forEach(suggestion => {
                        suggestion.row.querySelectorAll('.amaes-ai-matching-suggestion').forEach(el => el.remove());
                        const badge = document.createElement('div');
                        badge.className = 'amaes-ai-matching-suggestion';
                        badge.setAttribute('role', 'status');
                        badge.style.cssText = 'display: flex; align-items: center; gap: 7px; flex-wrap: wrap; margin: 4px 0; color: #7e22ce; font-size: 11px; font-weight: 700;';
                        const label = document.createElement('span');
                        label.textContent = `AI suggestion (unverified): ${suggestion.option.text.trim()}`;
                        const useButton = document.createElement('button');
                        useButton.type = 'button';
                        useButton.textContent = 'Use suggestion';
                        useButton.style.cssText = 'padding: 2px 7px; border: 1px solid #c084fc; border-radius: 4px; background: #faf5ff; color: #7e22ce; font-size: 10px; font-weight: 700; cursor: pointer;';
                        useButton.addEventListener('click', event => {
                            if (event) {
                                event.preventDefault();
                                event.stopPropagation();
                            }
                            suggestion.select.value = suggestion.option.value;
                            suggestion.select.dispatchEvent(new Event('input', { bubbles: true }));
                            suggestion.select.dispatchEvent(new Event('change', { bubbles: true }));
                            suggestion.select.dispatchEvent(new Event('blur', { bubbles: true }));
                            suggestion.select.style.outline = '2px solid #a855f7';
                            suggestion.select.style.backgroundColor = 'rgba(168, 85, 247, 0.1)';
                            useButton.textContent = 'Selected';
                            useButton.disabled = true;
                        });
                        const copyButton = (typeof createAnswerCopyButton === 'function')
                            ? createAnswerCopyButton(suggestion.option.text.trim(), 'Copy', '#7e22ce')
                            : null;
                        if (copyButton) {
                            badge.append(label, useButton, copyButton);
                        } else {
                            badge.append(label, useButton);
                        }
                        suggestion.select.insertAdjacentElement('afterend', badge);

                        if (shouldAutoApply) {
                            useButton.click();
                        }
                    });
                    if (typeof renderQuestionAnswerCopyCard === 'function') {
                        renderQuestionAnswerCopyCard(que, suggestions.map((item, sIdx) => ({
                            label: item.prompt || `Row ${item.rowIndex + 1}`,
                            answer: item.option.text.trim(),
                            sourceLabel: 'AI Suggestion (Gemini)',
                            sourceColor: '#8b5cf6',
                            sourceBg: 'rgba(139, 92, 246, 0.09)',
                            sourceUrl: null,
                            isVerified: false,
                            isStudyGuide: false,
                            isAi: true
                        })));
                    }
                    const summary = suggestions.map(item => `Row ${item.rowIndex + 1}: ${item.option.text.trim()}`).join('; ');
                    const partial = suggestions.length < matchingRows.length;
                    setLog(`[AI Suggestion] Gemini suggested ${suggestions.length} of ${matchingRows.length} matching rows${partial ? '; unmatched rows were left unchanged' : ''}.${shouldAutoApply ? ' Auto-selected choices.' : ' Review each unverified row before continuing.'}`, "var(--accent-purple)");
                    showToast(`Gemini suggested ${suggestions.length} matching answer${suggestions.length === 1 ? '' : 's'}${shouldAutoApply ? ' (auto-selected)' : '; review before continuing'}.`, 3500);

                    if (shouldAutoApply) {
                        que.querySelectorAll('.amaes-blockage-hud, .amaes-ai-fallback-bar, .amaes-unanswered-hint').forEach(el => el.remove());
                        setQuestionAiTag(que, true);
                    }

                    if (typeof onSuccess === 'function') {
                        await onSuccess({ choiceText: summary, matchingRows: suggestions });
                    }
                    return;
                }

                // If bulk matching output was unconfirmed or unparseable, do not blast 10 sequential API calls
                // which crashes into the 15 RPM rate limit. Prompt user to use per-row AI buttons on demand.
                setLog(`[AI Matching] Bulk AI parsing could not resolve all rows.`, "var(--accent-purple)");
                const mismatchReason = "AI could not resolve all matching rows. Retry AI or select matching options manually.";
                showAiFallbackBar(que, qData, promptText, async () => {
                    await handleGeminiQuestionInference({ que, qData, promptText, onSuccess, onFallback, allowAnswered, isManual: true });
                }, { reason: mismatchReason, isAuthError: false });
                showToast(mismatchReason, 4500);
                if (typeof onFallback === 'function') onFallback();
                return;
            }

            // Check for Dropdown / Select elements (gapselect)
            const selectInputs = Array.from(que.querySelectorAll('select'));
            if (qData.questionType !== 'match' && selectInputs.length > 0 && (!qData.choices || qData.choices.length === 0)) {
                const cleaned = answerText
                    .replace(/^Answer:\s*/i, '')
                    .replace(/^The correct answer is:\s*/i, '')
                    .replace(/^[a-e][.)]\s*/i, '')
                    .replace(/^["']|["']$/g, '')
                    .trim();
                let selectedCount = 0;
                const aiSelectCopyItems = [];
                selectInputs.forEach((sel, sIdx) => {
                    const options = Array.from(sel.options);
                    let targetText = cleaned;
                    if (selectInputs.length > 1) {
                        const lines = typeof splitMultiBlankAnswersSafe === 'function'
                            ? splitMultiBlankAnswersSafe(cleaned)
                            : cleaned.split(/[\n,;]+/).map(s => s.trim()).filter(Boolean);
                        for (const line of lines) {
                            const matchPrefix = line.match(/(?:dropdown|blank)\s*(\d+)[:\-\s]+(.*)/i);
                            if (matchPrefix && parseInt(matchPrefix[1], 10) === sIdx + 1) {
                                targetText = matchPrefix[2].trim();
                                break;
                            }
                        }
                        if (!targetText && lines[sIdx]) {
                            targetText = lines[sIdx].replace(/^[a-zA-Z0-9][.)]\s*/, '').trim();
                        }
                    }

                    const matchOpt = options.find(opt => {
                        if (!opt.value || opt.value === '0' || opt.text.toLowerCase().includes('choose')) return false;
                        const optNorm = normalizeText(opt.text);
                        const targetNorm = normalizeText(targetText);
                        return optNorm === targetNorm || (targetNorm.length > 2 && optNorm.includes(targetNorm)) || (optNorm.length > 2 && targetNorm.includes(optNorm));
                    });

                    if (matchOpt) {
                        if (allowDropdownAutoPick && allowAiAutoSelect && (!sel.value || sel.value === '0')) {
                            sel.value = matchOpt.value;
                            sel.dispatchEvent(new Event('input', { bubbles: true }));
                            sel.dispatchEvent(new Event('change', { bubbles: true }));
                            sel.dispatchEvent(new Event('blur', { bubbles: true }));
                        }
                        selectedCount++;
                        sel.style.outline = '2px solid #a855f7';
                        sel.style.backgroundColor = 'rgba(168, 85, 247, 0.1)';
                    }
                    const subLbl = (typeof extractControlSubPrompt === 'function' ? extractControlSubPrompt(sel, que) : '') ||
                        (selectInputs.length > 1 ? `Dropdown ${sIdx + 1}` : '');
                    const displayTxt = matchOpt ? matchOpt.text.trim() : targetText;
                    if (displayTxt) {
                        aiSelectCopyItems.push({
                            label: subLbl,
                            answer: displayTxt,
                            sourceLabel: 'AI Suggestion (Gemini)',
                            sourceColor: '#8b5cf6',
                            sourceBg: 'rgba(139, 92, 246, 0.09)',
                            sourceUrl: null,
                            isVerified: false,
                            isStudyGuide: false,
                            isAi: true
                        });
                    }
                });

                if (aiSelectCopyItems.length > 0 && typeof renderQuestionAnswerCopyCard === 'function') {
                    renderQuestionAnswerCopyCard(que, aiSelectCopyItems);
                }

                if (selectedCount > 0) {
                    saveAiAnswerToCache(qData, { choiceText: cleaned });
                    recordAttemptAnswerEvidence(que, cleaned, 'ai_inference');
                    setLog(`[AI Suggestion] Gemini selected <b>${selectedCount}</b> dropdown option(s) for #${qData ? qData.qNum : ''}.`, "var(--accent-purple)");
                    showToast(`Gemini selected dropdown option for #${qData ? qData.qNum : ''}.`, 3000);
                    if (typeof onSuccess === 'function') {
                        await onSuccess({ choiceText: cleaned, selects: selectInputs });
                    }
                    return;
                }
            }

            const matched = matchAiAnswerToChoice(answerText, que, qData);
            if (matched && matched.row) {
                // Hard Safety Guard: Check if the AI returned a confirmed WRONG choice!
                if (isChoiceRowEliminated(matched.row)) {
                    logDebug(`Gemini suggested eliminated choice "${matched.choiceText}". Guard rejecting.`);
                    // Deduction: Check if only 1 uneliminated choice remains!
                    const choiceRows = Array.from(que.querySelectorAll('.answer > div, .answer div.r0, .answer div.r1, .answer li, .answer tr, .answer label'));
                    const validRows = choiceRows.filter(r => !isChoiceRowEliminated(r));
                    if (validRows.length === 1) {
                        const deducedRow = validRows[0];
                        const deducedInput = deducedRow.querySelector('input[type="radio"], input[type="checkbox"]');
                        const deducedText = cleanDOMToAI(deducedRow.querySelector('label') || deducedRow);
                        const deducedMatched = {
                            choiceIndex: choiceRows.indexOf(deducedRow),
                            choiceText: deducedText,
                            row: deducedRow,
                            input: deducedInput
                        };
                        applyAiChoiceHighlight(deducedRow);
                        saveAiAnswerToCache(qData, deducedMatched);
                        if (typeof renderQuestionAnswerCopyCard === 'function') {
                            renderQuestionAnswerCopyCard(que, [{
                                label: '',
                                answer: deducedText.replace(/^[a-zA-Z0-9][.)]\s*/, '').trim(),
                                sourceLabel: 'AI Suggestion',
                                sourceColor: '#8b5cf6',
                                sourceBg: 'rgba(139, 92, 246, 0.09)',
                                sourceUrl: null,
                                isVerified: false,
                                isStudyGuide: false,
                                isAi: true
                            }]);
                        }
                        setLog(`[AI Deduction] AI suggested confirmed wrong choice "${escapeHtml(matched.choiceText)}". Deduced remaining valid choice: <b>${escapeHtml(deducedText)}</b>`, "var(--accent-purple)");
                        showToast('AI correction applied: one valid choice remained.', 3000);
                        if (typeof onSuccess === 'function') {
                            await onSuccess(deducedMatched);
                        }
                        return;
                    } else {
                        // More than 1 uneliminated choices remain; do NOT select the wrong answer!
                        const wrongReason = `AI suggested "${matched.choiceText}", but it is confirmed INCORRECT by database.`;
                        if (getAiAutoCopyOnFail()) {
                            copyQuestionWithOptionalImage(que, promptText).catch(() => {});
                        }
                        showAiFallbackBar(que, qData, promptText, async () => {
                            await handleGeminiQuestionInference({ que, qData, promptText, onSuccess, onFallback, allowAnswered, isManual: true });
                        }, { reason: wrongReason, isAuthError: false });
                        showToast(wrongReason, 4500);
                        setLog(`[AI Wrong Answer Blocked] Question #${qData ? qData.qNum : ''}: ${wrongReason}`, "var(--accent-pink)");
                        if (typeof onFallback === 'function') onFallback();
                        return;
                    }
                }

                // Valid answer that is NOT eliminated
                saveAiAnswerToCache(qData, matched);
                applyAiChoiceHighlight(matched.row);
                if (typeof renderQuestionAnswerCopyCard === 'function') {
                    renderQuestionAnswerCopyCard(que, [{
                        label: '',
                        answer: String(matched.choiceText || '').replace(/^[a-zA-Z0-9][.)]\s*/, '').trim(),
                        sourceLabel: 'AI Suggestion',
                        sourceColor: '#8b5cf6',
                        sourceBg: 'rgba(139, 92, 246, 0.09)',
                        sourceUrl: null,
                        isVerified: false,
                        isStudyGuide: false,
                        isAi: true
                    }]);
                }

                // Cache as unverified AI suggestion in course study bank
                try {
                    const courseInfo = detectCourseInfo();
                    const sCode = courseInfo.subjectCode || 'GENERAL';
                    const rawAns = (matched.choiceText || '').replace(/^[a-zA-Z0-9][.)]\s*/, '').trim();
                    if (rawAns && qData && qData.qText) {
                        const aiEntry = {
                            qRaw: qData.qText,
                            qNorm: normalizeText(qData.qText),
                            ansRaw: rawAns,
                            ansNorm: normalizeChoice(rawAns),
                            questionType: qData.questionType || (typeof identifyQuestionType === 'function' ? identifyQuestionType(que) : (Array.isArray(qData.choices) && qData.choices.length > 0 ? 'multichoice' : 'shortanswer')),
                            choices: qData.choices || [],
                            wrongAnswers: Array.from(getEliminatedChoicesForQuestion(que, qData, sCode) || []),
                            verified: false,
                            isAiSuggestion: true,
                            source: 'Google Gemini AI',
                            confirmations: 1
                        };
                        mergeAnswersIntoCache(sCode, [aiEntry], 'Google Gemini AI');
                        if (typeof queueCommunityContribution === 'function') {
                            queueCommunityContribution(sCode, [aiEntry], { source: 'gemini_ai_suggestion', isAiSuggestion: true });
                        }
                    }
                } catch (_) {}

                if (typeof onSuccess === 'function') {
                    await onSuccess(matched);
                }
                return;
            } else {
                logDebug(`Gemini returned "${answerText}" but could not be mapped to choices.`);
                const cleanSnippet = answerText.trim().replace(/\s+/g, ' ').slice(0, 32);
                const mismatchReason = `AI suggested "${cleanSnippet}", but it couldn't be matched to any option.`;
                if (getAiAutoCopyOnFail()) {
                    copyQuestionWithOptionalImage(que, promptText).catch(() => {});
                }
                showAiFallbackBar(que, qData, promptText, async () => {
                    await handleGeminiQuestionInference({ que, qData, promptText, onSuccess, onFallback, allowAnswered, isManual: true });
                }, { reason: mismatchReason, isAuthError: false });
                showToast(mismatchReason, 4500);
                setLog(`[AI Choice Mismatch] Question #${qData ? qData.qNum : ''}: ${mismatchReason}`, "var(--accent-amber)");
                if (typeof onFallback === 'function') onFallback();
                return;
            }
        }

        // Categorize the true failure reason for clear feedback
        let failureReason = 'AI was unavailable.';
        let isAuthError = false;
        let isRateLimit = false;
        let waitSeconds = 0;

        if (timedOut) {
            failureReason = 'AI took too long to respond (timed out after 8s).';
        } else if (lastError) {
            const errMsg = lastError.message || '';
            const errLower = errMsg.toLowerCase();
            if (errLower.includes('unauthenticated') || 
                errLower.includes('invalid authentication') || 
                errLower.includes('api key not valid') || 
                errLower.includes('api_key_service_blocked') || 
                errLower.includes('access_token_type_unsupported')) {
                failureReason = 'Google rejected API key. Check key in Course Tools.';
                isAuthError = true;
            } else if (errLower.includes('quota') || errLower.includes('429') || errLower.includes('rate limit') || errLower.includes('resource_exhausted')) {
                isRateLimit = true;
                const status = getAiRateLimitStatus();
                waitSeconds = status.isLimited ? status.remainingSec : 20;
                failureReason = `AI Studio rate limit / quota exceeded. (Available in ${waitSeconds}s)`;
            } else if (errLower.includes('not found') || errLower.includes('no available gemini model') || errLower.includes('404')) {
                failureReason = 'Gemini model unavailable. Check key permissions.';
            } else {
                failureReason = `AI Error: ${errMsg.slice(0, 48)}`;
            }
        }

        // Auto-copy question to clipboard if enabled on failure
        if (getAiAutoCopyOnFail()) {
            copyQuestionWithOptionalImage(que, promptText).then((res) => {
                showToast(res && res.withImage ? 'Visual snippet & question copied to clipboard for external AI solving.' : 'Question copied to clipboard for external AI solving.', 3500);
            }).catch(() => {});
        }

        // Failure or timeout: inject fallback bar with clear reason and direct configure button if auth error
        showAiFallbackBar(que, qData, promptText, async () => {
            await handleGeminiQuestionInference({ que, qData, promptText, onSuccess, onFallback, allowAnswered, isManual: true });
        }, {
            reason: failureReason,
            isAuthError: isAuthError,
            isRateLimit: isRateLimit,
            waitSeconds: waitSeconds
        });

        showToast(failureReason, 4500);
        setLog(`[AI Fallback] Question #${qData ? qData.qNum : ''}: ${failureReason}`, "var(--accent-amber)");

        if (typeof onFallback === 'function') {
            onFallback();
        }
    }

    // Visual highlight & suggestion badge for Short-Answer / text input questions
    function applyAiTextHighlight(que, textInput, answerText, options = {}) {
        if (!que || !textInput) return;
        textInput.style.borderColor = '#8b5cf6';
        textInput.style.boxShadow = '0 0 0 2px rgba(139, 92, 246, 0.2)';
        textInput.style.borderRadius = '5px';

        if (!options.skipCleanup) {
            que.querySelectorAll('.amaes-ai-text-badge').forEach(el => el.remove());
        }
        const badge = document.createElement('div');
        badge.className = 'amaes-ai-text-badge';
        badge.style.cssText = `
            display: inline-flex;
            align-items: center;
            gap: 4px;
            margin-top: 6px;
            padding: 3px 8px;
            border-radius: 4px;
            font-size: 11px;
            font-weight: 600;
            background: rgba(139, 92, 246, 0.12);
            color: #7c3aed;
            border: 1px solid rgba(139, 92, 246, 0.3);
        `;
        badge.innerHTML = `${ICONS.gemini} <span>AI Suggestion: <strong>${escapeHtml(answerText)}</strong></span>`;
        if (typeof createAnswerCopyButton === 'function') {
            badge.appendChild(createAnswerCopyButton(answerText, 'Copy', '#7c3aed'));
        }

        const parent = textInput.parentElement || textInput;
        if (parent.nextSibling) {
            parent.parentNode.insertBefore(badge, parent.nextSibling);
        } else {
            parent.parentNode.appendChild(badge);
        }

        if (!options.skipCard && typeof renderQuestionAnswerCopyCard === 'function') {
            renderQuestionAnswerCopyCard(que, [{
                label: '',
                answer: answerText,
                sourceLabel: 'AI Suggestion (Gemini)',
                sourceColor: '#8b5cf6',
                sourceBg: 'rgba(139, 92, 246, 0.09)',
                sourceUrl: null,
                isVerified: false,
                isStudyGuide: false,
                isAi: true
            }]);
        }
    }

    // Manual on-demand AI solver trigger (invoked by clicking "Ask AI" or "Retry AI" on question card, copy card, or blockage HUD)
    async function manualSolveWithAi(que, triggerBtn = null) {
        if (!que) return;
        setActiveQuestion(que, true);

        const activeProvider = getActiveAiProvider();
        const keys = typeof getAiKeysForProvider === 'function' ? getAiKeysForProvider(activeProvider) : getGeminiApiKeys();
        if (keys.length === 0) {
            if (!isSharedAiFallbackEnabled()) {
                showToast("AI is not configured. Please set your AI API key.", 3500);
                showGeminiSetupModal("AI is not configured. Set up your AI API key below to get started.");
                return;
            }
            if (isSharedAiPoolTemporarilyExhausted()) {
                showToast("Shared AI pool is temporarily busy. Add your own key for instant answers.", 3500);
                showGeminiSetupModal("The community shared AI pool is currently busy or rate-limited. Please configure your own API key below to solve questions without waiting.");
                return;
            }
        }

        const qData = extractQuestionData(que);
        if (!qData) {
            showToast("Could not extract question content.", 3000);
            return;
        }

        que.dataset.amaesAiAttempted = 'true';
        que.dataset.amaesAiRetryCount = String((Number(que.dataset.amaesAiRetryCount) || 0) + 1);

        // Update button text to loading state
        const cardAiBtn = que.querySelector('.amaes-ask-ai-card-btn');
        const copyCardAiBtn = que.querySelector('.amaes-answer-copy-card .amaes-ask-ai-btn');
        const blockageAiBtn = que.querySelector('#btn-blockage-ask-ai');
        if (cardAiBtn) cardAiBtn.innerHTML = `<span>Asking AI...</span>`;
        if (copyCardAiBtn) copyCardAiBtn.innerHTML = `<span>Asking AI...</span>`;
        if (blockageAiBtn) blockageAiBtn.innerHTML = `<span>Asking AI...</span>`;

        const courseInfo = detectCourseInfo();
        const courseCode = courseInfo.subjectCode || '';

        if (qData.questionType === 'match') {
            setLog("[AI Matching] Analyzing matching rows with AI...", "var(--accent-purple)");
        }

        const promptText = buildGeminiCompactPrompt(qData, courseCode, que);

        await handleGeminiQuestionInference({
            que,
            qData,
            promptText,
            isManual: true,
            allowAnswered: true,
            onSuccess: async (matched) => {
                if (matched && matched.choiceText) {
                    recordAttemptAnswerEvidence(que, matched.choiceText, 'ai_inference');
                }
                que.querySelectorAll('.amaes-blockage-hud, .amaes-ai-fallback-bar, .amaes-unanswered-hint').forEach(el => el.remove());
                que.querySelectorAll('.amaes-que-top-toolbar').forEach(toolbar => {
                    toolbar.style.display = 'flex';
                });
                que.style.outline = '2px solid rgba(139, 92, 246, 0.7)';
                que.style.borderRadius = '8px';
                setQuestionAiTag(que, true);

                const allowAiAutoSelect = canAutoSelectAiForQuestion(que);
                const allowDropdownAutoPick = typeof getRemoteRule === 'function'
                    ? getRemoteRule('autoAnswerDropdownAndDrag', false) === true
                    : false;

                if (allowAiAutoSelect && matched && matched.input) {
                    if (matched.input.type === 'radio' || matched.input.type === 'checkbox') {
                        if (typeof safelySelectInput === 'function') {
                            safelySelectInput(matched.input);
                        } else {
                            if (!matched.input.checked) {
                                matched.input.click();
                                if (!matched.input.checked) matched.input.checked = true;
                                matched.input.dispatchEvent(new Event('input', { bubbles: true }));
                                matched.input.dispatchEvent(new Event('change', { bubbles: true }));
                            }
                        }
                    }
                } else if (allowAiAutoSelect && allowDropdownAutoPick && matched && Array.isArray(matched.matchingRows)) {
                    matched.matchingRows.forEach(item => {
                        if (item.select && item.option) {
                            item.select.value = item.option.value;
                            item.select.dispatchEvent(new Event('input', { bubbles: true }));
                            item.select.dispatchEvent(new Event('change', { bubbles: true }));
                            item.select.dispatchEvent(new Event('blur', { bubbles: true }));
                            item.select.style.outline = '2px solid #a855f7';
                            item.select.style.backgroundColor = 'rgba(168, 85, 247, 0.1)';
                        }
                    });
                }

                if (cardAiBtn) cardAiBtn.innerHTML = `${ICONS.gemini} <span>Retry AI</span>`;
                if (copyCardAiBtn) copyCardAiBtn.innerHTML = `${ICONS.sparkles || ICONS.gemini} <span>Retry AI</span>`;
                if (blockageAiBtn) blockageAiBtn.innerHTML = `${ICONS.gemini} <span>Retry AI</span>`;
                showToast(`AI resolved Question #${qData ? qData.qNum : ''}!`, 3000);
            },
            onFallback: () => {
                if (cardAiBtn) cardAiBtn.innerHTML = `${ICONS.gemini} <span>Retry AI</span>`;
                if (copyCardAiBtn) copyCardAiBtn.innerHTML = `${ICONS.sparkles || ICONS.gemini} <span>Retry AI</span>`;
                if (blockageAiBtn) blockageAiBtn.innerHTML = `${ICONS.gemini} <span>Retry AI</span>`;
            }
        });

        if (cardAiBtn && cardAiBtn.innerHTML.includes('Asking AI...')) {
            cardAiBtn.innerHTML = `${ICONS.gemini} <span>Retry AI</span>`;
        }
        if (copyCardAiBtn && copyCardAiBtn.innerHTML.includes('Asking AI...')) {
            copyCardAiBtn.innerHTML = `${ICONS.sparkles || ICONS.gemini} <span>Retry AI</span>`;
        }
        if (blockageAiBtn && blockageAiBtn.innerHTML.includes('Asking AI...')) {
            blockageAiBtn.innerHTML = `${ICONS.gemini} <span>Retry AI</span>`;
        }
    }

    // Student setup modal for Multi-Provider AI & Contributor Key Sharing
    function showGeminiSetupModal() {
        const initialNotice = arguments[0] || '';
        let modal = document.getElementById('amaes-gemini-modal');
        if (modal) modal.remove();

        const initialProvider = getActiveAiProvider();
        const currentKeys = typeof getAiKeysForProvider === 'function' ? getAiKeysForProvider(initialProvider) : getGeminiApiKeys();
        const currentKey = currentKeys[0] || '';
        const contributorCheckedByDefault = typeof isContributorOptedOut === 'function'
            ? !isContributorOptedOut()
            : true;

        modal = document.createElement('div');
        modal.id = 'amaes-gemini-modal';
        modal.style.cssText = `
            position: fixed;
            top: 0;
            left: 0;
            width: 100vw;
            height: 100vh;
            background: rgba(0, 0, 0, 0.65);
            backdrop-filter: blur(4px);
            z-index: 10000000;
            display: flex;
            align-items: center;
            justify-content: center;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        `;

        modal.innerHTML = `
            <div style="
                background: var(--surface, #1e293b);
                border: 1px solid var(--border, #334155);
                border-radius: 12px;
                width: 90%;
                max-width: 510px;
                box-shadow: 0 20px 40px rgba(0,0,0,0.5);
                overflow: hidden;
                color: var(--text-primary, #f8fafc);
                font-size: 12px;
            ">
                <!-- Modal Header -->
                <div style="
                    padding: 14px 18px;
                    background: linear-gradient(135deg, rgba(124, 58, 237, 0.2), rgba(79, 70, 229, 0.2));
                    border-bottom: 1px solid var(--border, #334155);
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                ">
                    <div style="display: flex; align-items: center; gap: 8px;">
                        <span style="font-weight: 700; color: #c084fc;">AI</span>
                        <span style="font-weight: 800; font-size: 13.5px; color: var(--text-primary, #f8fafc);">Setup AI Assistant</span>
                    </div>
                    <button id="amaes-gemini-modal-close" type="button" style="
                        background: transparent;
                        border: none;
                        color: var(--text-muted, #94a3b8);
                        font-size: 18px;
                        cursor: pointer;
                        line-height: 1;
                        padding: 4px;
                    ">&times;</button>
                </div>

                <!-- Modal Content -->
                <div style="padding: 18px; display: flex; flex-direction: column; gap: 14px; max-height: 75vh; overflow-y: auto;">
                    ${initialNotice ? `
                    <div id="amaes-gemini-modal-notice" style="background: rgba(239, 68, 68, 0.12); border: 1px solid rgba(239, 68, 68, 0.35); color: #fca5a5; padding: 10px 12px; border-radius: 8px; font-size: 11.5px; line-height: 1.45; display: flex; align-items: flex-start; gap: 8px;">
                        <span style="display: inline-flex; align-items: center; color: #f87171; flex-shrink: 0; margin-top: 1px;">${ICONS.alertTriangle}</span>
                        <div>${escapeHtml(initialNotice)}</div>
                    </div>
                    ` : ''}

                    <!-- 1. Provider & API Key Setup Card -->
                    <div style="display: flex; flex-direction: column; gap: 10px; background: var(--bg, #0f172a); padding: 14px; border-radius: 8px; border: 1px solid var(--border-subtle, #334155);">
                        <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px;">
                            <div>
                                <div style="font-weight: 700; color: var(--text-primary, #f8fafc); font-size: 12px;">AI Provider &amp; API Key</div>
                                <div style="font-size: 10.5px; color: var(--text-muted, #94a3b8); margin-top: 1px;">Choose your provider and paste your API key.</div>
                            </div>
                            <a id="amaes-ai-get-key-link" href="https://aistudio.google.com/app/apikey" target="_blank" rel="noopener noreferrer" style="
                                display: inline-flex;
                                align-items: center;
                                gap: 4px;
                                color: #a78bfa;
                                font-size: 11px;
                                text-decoration: none;
                                font-weight: 700;
                                background: rgba(168, 85, 247, 0.12);
                                border: 1px solid rgba(168, 85, 247, 0.3);
                                padding: 3px 8px;
                                border-radius: 5px;
                                white-space: nowrap;
                            ">
                                ${ICONS.external} <span>Get API Key</span>
                            </a>
                        </div>

                        <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px;">
                            <label for="amaes-ai-provider-select" style="font-size: 10.5px; color: var(--text-secondary, #cbd5e1); font-weight: 600;">Provider:</label>
                            <select id="amaes-ai-provider-select" style="
                                flex: 1;
                                background: var(--surface, #1e293b);
                                color: var(--text-primary, #f8fafc);
                                border: 1px solid var(--border, #334155);
                                padding: 5px 8px;
                                border-radius: 5px;
                                font-size: 11px;
                                cursor: pointer;
                            ">
                                <option value="gemini" ${initialProvider === 'gemini' ? 'selected' : ''}>Google Gemini (Free AI Studio)</option>
                                <option value="anthropic" ${initialProvider === 'anthropic' ? 'selected' : ''}>Claude (Anthropic)</option>
                                <option value="openai" ${initialProvider === 'openai' ? 'selected' : ''}>OpenAI (GPT)</option>
                                <option value="openai_compatible" ${initialProvider === 'openai_compatible' ? 'selected' : ''}>OpenAI-Compatible (Custom Endpoint)</option>
                            </select>
                        </div>

                        <div id="amaes-ai-provider-extra" style="display: ${initialProvider === 'gemini' ? 'none' : 'flex'}; flex-direction: column; gap: 6px;">
                            <div id="amaes-ai-baseurl-row" style="display: ${initialProvider === 'openai_compatible' ? 'flex' : 'none'}; align-items: center; gap: 6px;">
                                <span style="font-size: 10px; color: var(--text-muted, #94a3b8); min-width: 90px;">Base URL:</span>
                                <input id="amaes-ai-base-url" type="url" placeholder="https://api.example.com/v1" value="${escapeHtml(typeof getAiBaseUrl === 'function' ? getAiBaseUrl() : '')}" style="flex:1; background:var(--surface,#1e293b); color:var(--text-primary,#f8fafc); border:1px solid var(--border,#334155); padding:5px 8px; border-radius:5px; font-size:11px; outline:none; font-family:monospace;" />
                            </div>
                            <div style="display: flex; align-items: center; gap: 6px;">
                                <span style="font-size: 10px; color: var(--text-muted, #94a3b8); min-width: 90px;">Model Hint:</span>
                                <input id="amaes-ai-model-hint" type="text" placeholder="Optional model ID (e.g. gpt-4o-mini)" value="${escapeHtml(typeof getAiModelHint === 'function' ? getAiModelHint() : '')}" style="flex:1; background:var(--surface,#1e293b); color:var(--text-primary,#f8fafc); border:1px solid var(--border,#334155); padding:5px 8px; border-radius:5px; font-size:11px; outline:none; font-family:monospace;" />
                            </div>
                        </div>

                        <!-- Dynamic key rows -->
                        <div id="amaes-gemini-key-rows" style="display: flex; flex-direction: column; gap: 6px;"></div>

                        <div style="display: flex; align-items: center; justify-content: space-between; gap: 6px; padding-top: 6px; border-top: 1px solid var(--border-subtle, #334155);">
                            <button id="amaes-gemini-btn-add-key" type="button" style="
                                background: transparent;
                                border: 1px dashed rgba(168,85,247,0.4);
                                color: #a78bfa;
                                border-radius: 5px;
                                font-size: 10px;
                                font-weight: 600;
                                padding: 4px 10px;
                                cursor: pointer;
                            ">+ Add Backup Key</button>

                            <div style="display: flex; align-items: center; gap: 5px;">
                                <span style="font-size: 10px; color: var(--text-muted, #94a3b8);">Plan:</span>
                                <select id="amaes-gemini-plan-select" style="
                                    background: var(--surface, #1e293b);
                                    color: var(--text-primary, #f8fafc);
                                    border: 1px solid var(--border, #334155);
                                    padding: 2px 6px;
                                    border-radius: 4px;
                                    font-size: 10px;
                                    cursor: pointer;
                                ">
                                    <option value="free" ${getAiPlanTier() === 'free' ? 'selected' : ''}>Free plan</option>
                                    <option value="paid" ${getAiPlanTier() === 'paid' ? 'selected' : ''}>Paid plan</option>
                                </select>
                            </div>
                        </div>
                        <div id="amaes-multikey-explain" style="padding: 6px 10px; background: rgba(124,58,237,0.1); border: 1px solid rgba(168,85,247,0.25); border-radius: 6px; font-size: 10px; color: #d8b4fe; line-height: 1.4;">
                            <b style="color: #ffffff;">Higher Limits with Multiple Keys:</b> Add backup keys to automatically rotate between your keys and bypass rate limits.
                        </div>
                    </div>

                    <!-- 2. Contributor Key Sharing & Security Agreement -->
                    <div style="display: flex; flex-direction: column; gap: 8px; padding: 12px; background: var(--bg, #0f172a); border-radius: 8px; border: 1px solid rgba(245, 158, 11, 0.35);">
                        <label style="display: flex; gap: 8px; align-items: flex-start; cursor: pointer;">
                            <input id="amaes-contributor-sharing" type="checkbox" ${contributorCheckedByDefault ? 'checked' : ''} style="accent-color: #10b981; margin-top: 2px;" />
                            <span style="font-size: 11px; font-weight: 700; color: var(--text-primary, #f8fafc); line-height: 1.35;">
                                Share key with community fallback pool when idle (auto-enabled; uncheck to opt out)
                            </span>
                        </label>
                        <div id="amaes-contributor-agreement" style="padding: 8px 10px; background: rgba(15, 23, 42, 0.55); border: 1px solid var(--border-subtle, #334155); border-radius: 6px; font-size: 10px; color: var(--text-secondary, #cbd5e1); line-height: 1.45;">
                            <div style="font-weight: 700; color: #fcd34d; margin-bottom: 4px;">Contributor Key Sharing &amp; Security Agreement</div>
                            <ul style="margin: 0; padding-left: 16px; display: flex; flex-direction: column; gap: 3px;">
                                <li>Your key is encrypted (AES-GCM) on the Cloudflare Worker relay and used <b>only via server-side proxy</b> — raw keys and owner info are never exposed to other users.</li>
                                <li>Your key enters the shared fallback pool <b>only after 30 minutes of your inactivity</b> and is <b>immediately paused/removed from sharing</b> as soon as you resume activity or turn sharing off.</li>
                                <li>Rate limits (in-flight, per-minute, and daily caps) protect your quota, and you can opt out or delete your key at any time.</li>
                            </ul>
                            <div style="margin-top: 5px;">
                                <a href="https://github.com/Study-Tool/database/blob/main/relay/README.md#contributor-key-sharing" target="_blank" rel="noopener noreferrer" style="color: #93c5fd; text-decoration: underline;">Read full Contributor Key Sharing details</a>
                            </div>
                        </div>
                        <label style="display: flex; gap: 7px; align-items: center; cursor: pointer;">
                            <input id="amaes-shared-ai-fallback" type="checkbox" ${isSharedAiFallbackEnabled() ? 'checked' : ''} style="accent-color: #10b981;" />
                            <span style="font-size: 10.5px; color: var(--text-primary, #f8fafc);">Use shared community AI if personal key is busy</span>
                        </label>
                    </div>

                    <!-- Collapsible Advanced Settings (TypeSafe Jev Classifier) -->
                    <details style="padding: 0; margin: 0;">
                        <summary style="font-size: 11px; font-weight: 600; color: var(--text-muted, #94a3b8); cursor: pointer; display: flex; align-items: center; gap: 6px; user-select: none;">
                            <span>Advanced Settings (TypeSafe Jev Classifier)</span>
                        </summary>
                        <div style="display: flex; flex-direction: column; gap: 10px; margin-top: 10px; padding-left: 4px;">
                            <div style="display: flex; flex-direction: column; gap: 8px; background: var(--bg, #0f172a); padding: 12px; border-radius: 8px; border: 1px solid var(--border-subtle, #334155);">
                                <div style="display: flex; align-items: center; justify-content: space-between;">
                                    <div style="display: flex; align-items: center; gap: 6px;">
                                        <span style="font-weight: 700; color: #60a5fa; font-size: 11.5px;">TypeSafe Jev</span>
                                        <span style="font-size: 9px; background: rgba(59, 130, 246, 0.25); color: #bfdbfe; padding: 1px 5px; border-radius: 4px; font-weight: 600;">Fast Classifier</span>
                                    </div>
                                    <a href="https://console.typesafe.ai" target="_blank" rel="noopener noreferrer" style="color: #93c5fd; font-size: 10.5px; text-decoration: none; font-weight: 600;">Get Key</a>
                                </div>

                                <label style="display: flex; align-items: center; gap: 6px; font-size: 10.5px; color: var(--text-primary, #f8fafc); cursor: pointer;">
                                    <input id="amaes-jev-enable-checkbox" type="checkbox" ${typeof isJevEnabled === 'function' && isJevEnabled() ? 'checked' : ''} style="cursor: pointer; accent-color: #3b82f6;" />
                                    <span>Enable for Multiple Choice & True/False questions</span>
                                </label>

                                <div style="display: flex; gap: 5px; align-items: center;">
                                    <input id="amaes-jev-input-key" type="password" placeholder="TypeSafe API key (or leave empty if using relay)..." value="${escapeHtml(typeof getJevApiKey === 'function' ? getJevApiKey() : '')}" style="flex:1; background:var(--surface,#1e293b); color:var(--text-primary,#f8fafc); border:1px solid var(--border,#334155); padding:5px 8px; border-radius:5px; font-size:11px; outline:none; font-family:monospace;" />
                                    <button id="amaes-jev-btn-paste" type="button" style="background:var(--surface,#1e293b); border:1px solid var(--border,#334155); color:#60a5fa; border-radius:5px; padding:4px 8px; font-size:10px; cursor:pointer;">Paste</button>
                                    <button id="amaes-jev-btn-test" type="button" style="background:rgba(59,130,246,0.2); border:1px solid rgba(59,130,246,0.4); color:#93c5fd; border-radius:5px; padding:4px 9px; font-size:10px; font-weight:600; cursor:pointer;">Test Jev</button>
                                </div>
                                <div id="amaes-jev-status-feedback" style="display: none; padding: 5px 8px; border-radius: 4px; font-size: 10.5px; font-weight: 600;"></div>
                            </div>
                        </div>
                    </details>

                    <!-- Status Feedback -->
                    <div id="amaes-gemini-status-feedback" style="display: none; padding: 8px 10px; border-radius: 6px; font-size: 11px; font-weight: 600;"></div>

                    <!-- Action Buttons -->
                    <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: 4px;">
                        <div>
                            ${currentKey ? `
                            <button id="amaes-gemini-btn-remove" type="button" class="amaes-btn" style="
                                background: transparent;
                                color: #ef4444;
                                border: 1px solid rgba(239, 68, 68, 0.4);
                                padding: 6px 12px;
                                font-size: 11px;
                            ">Remove Key</button>
                            ` : ''}
                        </div>
                        <div style="display: flex; gap: 8px;">
                            <button id="amaes-gemini-btn-cancel" type="button" class="amaes-btn amaes-btn-outline" style="padding: 6px 14px;">Cancel</button>
                            <button id="amaes-gemini-btn-test-save" type="button" class="amaes-btn amaes-btn-blue" style="
                                background: linear-gradient(135deg, #7c3aed, #4f46e5);
                                padding: 6px 16px;
                                font-weight: 700;
                            ">Save & Activate AI</button>
                        </div>
                    </div>
                </div>
            </div>
        `;

        document.body.appendChild(modal);

        const closeModal = () => modal.remove();
        modal.querySelector('#amaes-gemini-modal-close').onclick = closeModal;
        modal.querySelector('#amaes-gemini-btn-cancel').onclick = closeModal;
        modal.onclick = (e) => {
            if (e.target === modal) closeModal();
        };

        const providerSelect = modal.querySelector('#amaes-ai-provider-select');
        const providerExtra = modal.querySelector('#amaes-ai-provider-extra');
        const baseUrlRow = modal.querySelector('#amaes-ai-baseurl-row');
        const baseUrlInput = modal.querySelector('#amaes-ai-base-url');
        const modelHintInput = modal.querySelector('#amaes-ai-model-hint');
        const getKeyLink = modal.querySelector('#amaes-ai-get-key-link');
        const feedback = modal.querySelector('#amaes-gemini-status-feedback');
        const testSaveBtn = modal.querySelector('#amaes-gemini-btn-test-save');
        const removeBtn = modal.querySelector('#amaes-gemini-btn-remove');
        const sharedFallbackCheckbox = modal.querySelector('#amaes-shared-ai-fallback');
        const contributorSharingCheckbox = modal.querySelector('#amaes-contributor-sharing');

        const keyRowsContainer = modal.querySelector('#amaes-gemini-key-rows');
        const addKeyBtn = modal.querySelector('#amaes-gemini-btn-add-key');

        const KEY_LABELS = ['Key #1 (Primary)', 'Key #2 (Backup)', 'Key #3 (Backup)', 'Key #4', 'Key #5'];
        const MAX_KEYS = 5;
        const testedValidKeys = new Set(currentKeys.filter(Boolean));
        const testedKeyModels = new Map();

        function getModalProvider() {
            return providerSelect ? providerSelect.value : initialProvider;
        }

        function getKeyPlaceholder(provider) {
            if (provider === 'anthropic') return 'sk-ant-...';
            if (provider === 'openai') return 'sk-...';
            if (provider === 'openai_compatible') return 'API key / bearer token...';
            return 'AIzaSy...';
        }

        function syncProviderHeaderUI(provider) {
            if (providerExtra) providerExtra.style.display = provider === 'gemini' ? 'none' : 'flex';
            if (baseUrlRow) baseUrlRow.style.display = provider === 'openai_compatible' ? 'flex' : 'none';
            if (getKeyLink) {
                if (provider === 'anthropic') getKeyLink.href = 'https://console.anthropic.com/settings/keys';
                else if (provider === 'openai') getKeyLink.href = 'https://platform.openai.com/api-keys';
                else if (provider === 'openai_compatible') getKeyLink.href = 'https://github.com/Study-Tool/database/blob/main/relay/README.md#contributor-key-sharing';
                else getKeyLink.href = 'https://aistudio.google.com/app/apikey';
            }
            if (modelHintInput) {
                if (provider === 'anthropic') modelHintInput.placeholder = 'claude-3-5-haiku-latest';
                else if (provider === 'openai') modelHintInput.placeholder = 'gpt-4o-mini';
                else modelHintInput.placeholder = 'Required model ID (e.g. llama-3.1-8b-instant)';
            }
        }

        function renderKeyRowsWithVals(vals) {
            const modalProvider = getModalProvider();
            const placeholder = getKeyPlaceholder(modalProvider);
            keyRowsContainer.innerHTML = '';
            vals.forEach((val, idx) => {
                const trimmedVal = String(val || '').trim();
                const isKnownValid = Boolean(trimmedVal) && testedValidKeys.has(trimmedVal);
                const row = document.createElement('div');
                row.className = 'amaes-key-row';
                row.style.cssText = 'display: flex; gap: 5px; align-items: center;';
                row.innerHTML = `
                    <span style="font-size:9.5px; color:#a78bfa; min-width:90px; font-weight:600;">${KEY_LABELS[idx] || ('Key #' + (idx+1))}</span>
                    <input type="password" placeholder="${placeholder}" value="${val.replace(/"/g, '&quot;')}" style="flex:1; background:var(--surface,#1e293b); color:#f8fafc; border:1px solid var(--border,#334155); padding:5px 8px; border-radius:5px; font-size:11px; outline:none; font-family:monospace;" />
                    <button type="button" class="amaes-key-paste-btn" style="background:var(--surface,#1e293b); border:1px solid var(--border,#334155); color:#a78bfa; border-radius:5px; padding:4px 8px; font-size:10px; cursor:pointer;">Paste</button>
                    <button type="button" class="amaes-key-test-btn" style="background:${isKnownValid ? 'rgba(16, 185, 129, 0.2)' : 'rgba(124,58,237,0.15)'}; border:1px solid ${isKnownValid ? 'rgba(16, 185, 129, 0.4)' : 'rgba(168,85,247,0.35)'}; color:${isKnownValid ? '#34d399' : '#d8b4fe'}; border-radius:5px; padding:4px 8px; font-size:10px; font-weight:600; cursor:pointer;" title="Test this specific API key">${isKnownValid ? 'Valid' : 'Test'}</button>
                    ${idx > 0 ? `<button type="button" class="amaes-key-remove-btn" style="background:transparent; border:1px solid rgba(239,68,68,0.35); color:#f87171; border-radius:5px; padding:4px 8px; font-size:10px; cursor:pointer;" title="Remove key">Remove</button>` : ''}
                `;
                const rowInput = row.querySelector('input');
                const testBtn = row.querySelector('.amaes-key-test-btn');
                const markTestBtnUntested = () => {
                    if (!testBtn) return;
                    const currentVal = rowInput ? rowInput.value.trim() : '';
                    if (currentVal && testedValidKeys.has(currentVal)) {
                        testBtn.textContent = 'Valid';
                        testBtn.style.background = 'rgba(16, 185, 129, 0.2)';
                        testBtn.style.borderColor = 'rgba(16, 185, 129, 0.4)';
                        testBtn.style.color = '#34d399';
                    } else {
                        testBtn.textContent = 'Test';
                        testBtn.style.background = 'rgba(124,58,237,0.15)';
                        testBtn.style.borderColor = 'rgba(168,85,247,0.35)';
                        testBtn.style.color = '#d8b4fe';
                    }
                };
                if (rowInput) {
                    rowInput.oninput = markTestBtnUntested;
                }
                row.querySelector('.amaes-key-paste-btn').onclick = async () => {
                    const inp = rowInput;
                    try {
                        if (navigator.clipboard && navigator.clipboard.readText) {
                            const t = await navigator.clipboard.readText();
                            if (t) {
                                inp.value = t.trim();
                                markTestBtnUntested();
                            }
                        } else { inp.focus(); inp.select(); }
                    } catch (_) { inp.focus(); }
                };
                if (testBtn) {
                    testBtn.onclick = async () => {
                        const inpVal = row.querySelector('input').value.trim();
                        if (!inpVal) {
                            showToast('Paste or type an API key first to test.', 2500);
                            return;
                        }
                        testBtn.disabled = true;
                        testBtn.textContent = 'Testing...';
                        try {
                            const prov = getModalProvider();
                            const res = await callActiveAiProvider({
                                provider: prov,
                                apiKey: inpVal,
                                modelHint: modelHintInput ? modelHintInput.value.trim() : '',
                                baseUrl: baseUrlInput ? baseUrlInput.value.trim() : '',
                                prompt: 'Reply with OK',
                                maxOutputTokens: 8
                            });
                            if (res && res.success) {
                                testedValidKeys.add(inpVal);
                                if (res.modelUsed) testedKeyModels.set(inpVal, res.modelUsed);
                                testBtn.textContent = 'Valid';
                                testBtn.style.background = 'rgba(16, 185, 129, 0.2)';
                                testBtn.style.borderColor = 'rgba(16, 185, 129, 0.4)';
                                testBtn.style.color = '#34d399';
                                showToast(`${KEY_LABELS[idx] || ('Key #' + (idx+1))} is valid!`);
                            } else {
                                testedValidKeys.delete(inpVal);
                                testBtn.textContent = 'Failed';
                                testBtn.style.background = 'rgba(239, 68, 68, 0.2)';
                                testBtn.style.borderColor = 'rgba(239, 68, 68, 0.4)';
                                testBtn.style.color = '#f87171';
                                const errMsg = res?.error || 'Validation error';
                                showToast(`Key error: ${errMsg.slice(0, 60)}`, 3500);
                            }
                        } catch (err) {
                            testedValidKeys.delete(inpVal);
                            testBtn.textContent = 'Failed';
                            testBtn.style.background = 'rgba(239, 68, 68, 0.2)';
                            testBtn.style.borderColor = 'rgba(239, 68, 68, 0.4)';
                            testBtn.style.color = '#f87171';
                            showToast(`Key error: ${(err.message || err).slice(0, 60)}`, 3500);
                        } finally {
                            setTimeout(() => {
                                testBtn.disabled = false;
                            }, 500);
                        }
                    };
                }
                const removeRowBtn = row.querySelector('.amaes-key-remove-btn');
                if (removeRowBtn) {
                    removeRowBtn.onclick = () => {
                        const current = Array.from(keyRowsContainer.querySelectorAll('.amaes-key-row'))
                            .map(r => r.querySelector('input').value.trim())
                            .filter((_, i) => i !== idx);
                        if (current.length === 0) current.push('');
                        renderKeyRowsWithVals(current);
                        if (addKeyBtn) addKeyBtn.style.display = current.length >= MAX_KEYS ? 'none' : 'block';
                    };
                }
                keyRowsContainer.appendChild(row);
            });
            if (addKeyBtn) addKeyBtn.style.display = vals.length >= MAX_KEYS ? 'none' : 'block';
        }

        // Initial render
        syncProviderHeaderUI(initialProvider);
        renderKeyRowsWithVals(currentKeys.length > 0 ? currentKeys : ['']);

        if (providerSelect) {
            providerSelect.onchange = () => {
                const nextProv = getModalProvider();
                syncProviderHeaderUI(nextProv);
                const nextKeys = typeof getAiKeysForProvider === 'function' ? getAiKeysForProvider(nextProv) : [];
                testedValidKeys.clear();
                nextKeys.forEach(k => testedValidKeys.add(k));
                renderKeyRowsWithVals(nextKeys.length > 0 ? nextKeys : ['']);
            };
        }

        if (addKeyBtn) {
            addKeyBtn.onclick = () => {
                const currentVals = Array.from(keyRowsContainer.querySelectorAll('.amaes-key-row'))
                    .map(r => r.querySelector('input').value.trim());
                if (currentVals.length < MAX_KEYS) {
                    currentVals.push('');
                    renderKeyRowsWithVals(currentVals);
                }
            };
        }

        // Jev Decision Engine elements
        const jevInput = modal.querySelector('#amaes-jev-input-key');
        const jevPasteBtn = modal.querySelector('#amaes-jev-btn-paste');
        const jevTestBtn = modal.querySelector('#amaes-jev-btn-test');
        const jevCheckbox = modal.querySelector('#amaes-jev-enable-checkbox');
        const jevFeedback = modal.querySelector('#amaes-jev-status-feedback');

        if (jevPasteBtn && jevInput) {
            jevPasteBtn.onclick = async () => {
                try {
                    if (navigator.clipboard && navigator.clipboard.readText) {
                        const t = await navigator.clipboard.readText();
                        if (t) jevInput.value = t.trim();
                    } else { jevInput.focus(); jevInput.select(); }
                } catch (_) { jevInput.focus(); }
            };
        }

        if (jevTestBtn && jevInput && jevFeedback) {
            jevTestBtn.onclick = async () => {
                const testKey = jevInput.value.trim();
                jevTestBtn.disabled = true;
                jevTestBtn.textContent = 'Testing...';
                jevFeedback.style.display = 'block';
                jevFeedback.style.background = 'rgba(59, 130, 246, 0.15)';
                jevFeedback.style.color = '#60a5fa';
                jevFeedback.style.border = '1px solid rgba(59, 130, 246, 0.3)';
                jevFeedback.textContent = 'Testing TypeSafe Jev System One endpoint...';

                try {
                    const testRes = await testJevConnection(testKey || null);
                    jevFeedback.style.background = 'rgba(16, 185, 129, 0.15)';
                    jevFeedback.style.color = '#34d399';
                    jevFeedback.style.border = '1px solid rgba(16, 185, 129, 0.3)';
                    jevFeedback.textContent = `Jev Connected! Decision: "${testRes.decision}" (${Math.round((testRes.confidence || 0.9) * 100)}% conf in ${testRes.durationMs}ms)`;
                } catch (e) {
                    jevFeedback.style.background = 'rgba(239, 68, 68, 0.15)';
                    jevFeedback.style.color = '#f87171';
                    jevFeedback.style.border = '1px solid rgba(239, 68, 68, 0.3)';
                    jevFeedback.textContent = `Jev Error: ${e.message.slice(0, 100)}`;
                } finally {
                    jevTestBtn.disabled = false;
                    jevTestBtn.textContent = 'Test Jev';
                }
            };
        }

        if (removeBtn) {
            removeBtn.onclick = async () => {
                const selectedProv = getModalProvider();
                await deleteContributorKey().catch(() => {});
                if (typeof setAiKeysForProvider === 'function') setAiKeysForProvider(selectedProv, []);
                else setGeminiApiKeys([]);
                if (typeof setJevApiKey === 'function') setJevApiKey('');
                if (typeof setJevEnabled === 'function') setJevEnabled(false);
                showToast('AI API keys removed.');
                closeModal();
            };
        }

        if (testSaveBtn && feedback) {
            testSaveBtn.onclick = async () => {
                const selectedProvider = getModalProvider();
                const modelHintVal = modelHintInput ? modelHintInput.value.trim() : '';
                const baseUrlVal = baseUrlInput ? baseUrlInput.value.trim() : '';
                const allKeyVals = Array.from(keyRowsContainer.querySelectorAll('.amaes-key-row input'))
                    .map(inp => inp.value.trim())
                    .filter(Boolean);
                const rawKey = allKeyVals[0] || '';
                const jevKeyVal = jevInput ? jevInput.value.trim() : '';

                if (jevInput && typeof setJevApiKey === 'function') {
                    setJevApiKey(jevKeyVal);
                }
                if (jevCheckbox && typeof setJevEnabled === 'function') {
                    setJevEnabled(jevCheckbox.checked);
                }

                if (!rawKey) {
                    if (jevKeyVal || (jevCheckbox && jevCheckbox.checked)) {
                        feedback.style.display = 'block';
                        feedback.style.background = 'rgba(16, 185, 129, 0.15)';
                        feedback.style.color = '#34d399';
                        feedback.style.border = '1px solid rgba(16, 185, 129, 0.3)';
                        feedback.innerText = 'TypeSafe Jev settings saved successfully!';
                        showToast('TypeSafe Jev settings saved.');
                        updateAiAssistantUI();
                        setTimeout(closeModal, 1000);
                        return;
                    }
                    feedback.style.display = 'block';
                    feedback.style.background = 'rgba(239, 68, 68, 0.15)';
                    feedback.style.color = '#f87171';
                    feedback.style.border = '1px solid rgba(239, 68, 68, 0.3)';
                    feedback.innerText = 'Please paste or type your AI API key or TypeSafe Jev key.';
                    return;
                }

                if (selectedProvider === 'openai_compatible' && !/^https:\/\//i.test(baseUrlVal)) {
                    feedback.style.display = 'block';
                    feedback.style.background = 'rgba(239, 68, 68, 0.15)';
                    feedback.style.color = '#f87171';
                    feedback.style.border = '1px solid rgba(239, 68, 68, 0.3)';
                    feedback.innerText = 'OpenAI-Compatible provider requires a valid https:// Base URL.';
                    return;
                }

                const alreadyTestedValid = testedValidKeys.has(rawKey);
                testSaveBtn.disabled = true;
                testSaveBtn.innerText = alreadyTestedValid ? 'Saving...' : 'Testing Key...';
                feedback.style.display = 'block';
                feedback.style.background = 'rgba(59, 130, 246, 0.15)';
                feedback.style.color = '#60a5fa';
                feedback.style.border = '1px solid rgba(59, 130, 246, 0.3)';
                feedback.innerText = alreadyTestedValid
                    ? 'Saving API key configuration...'
                    : `Testing connection with ${getActiveAiProviderLabel(selectedProvider)}...`;

                try {
                    let res;
                    if (alreadyTestedValid) {
                        res = { success: true, modelUsed: testedKeyModels.get(rawKey) || modelHintVal || getActiveAiProviderLabel(selectedProvider) };
                    } else if (selectedProvider === 'openai_compatible') {
                        // Save & register before testing so relay fallback works if CORS blocks direct browser fetch
                        try {
                            res = await callOpenAiApi({
                                apiKey: rawKey,
                                prompt: 'Reply with OK',
                                maxOutputTokens: 8,
                                modelHint: modelHintVal,
                                baseUrl: baseUrlVal,
                                provider: 'openai_compatible'
                            });
                        } catch (directErr) {
                            const wantsContributorSharing = contributorSharingCheckbox ? contributorSharingCheckbox.checked : true;
                            await registerContributorKey({
                                apiKey: rawKey,
                                provider: selectedProvider,
                                modelHint: modelHintVal,
                                baseUrl: baseUrlVal,
                                mode: wantsContributorSharing ? 'contributor' : 'private'
                            });
                            try {
                                res = await callRelayPrivateProxy({
                                    prompt: 'Reply with OK',
                                    maxOutputTokens: 8,
                                    provider: 'openai_compatible'
                                });
                            } catch (proxyErr) {
                                if (typeof deleteContributorKey === 'function') {
                                    await deleteContributorKey();
                                }
                                throw proxyErr;
                            }
                            if (!res || !res.success) {
                                if (typeof deleteContributorKey === 'function') {
                                    await deleteContributorKey();
                                }
                            }
                        }
                    } else {
                        res = await callActiveAiProvider({
                            provider: selectedProvider,
                            apiKey: rawKey,
                            modelHint: modelHintVal,
                            baseUrl: baseUrlVal,
                            prompt: 'Ping',
                            maxOutputTokens: 8
                        });
                    }

                    if (res && res.success) {
                        allKeyVals.forEach(k => testedValidKeys.add(k));
                        if (typeof setAiProvider === 'function') setAiProvider(selectedProvider);
                        if (typeof setAiModelHint === 'function') setAiModelHint(modelHintVal);
                        if (typeof setAiBaseUrl === 'function') setAiBaseUrl(baseUrlVal);
                        if (typeof setAiKeysForProvider === 'function') setAiKeysForProvider(selectedProvider, allKeyVals);
                        else setGeminiApiKeys(allKeyVals);

                        if (sharedFallbackCheckbox) {
                            setSharedAiFallbackEnabled(sharedFallbackCheckbox.checked);
                        }

                        const wantsContributorSharing = contributorSharingCheckbox ? contributorSharingCheckbox.checked : true;
                        if (typeof setContributorOptOut === 'function') {
                            setContributorOptOut(!wantsContributorSharing);
                        }
                        const currentFingerprint = await contributorKeyFingerprint(`${selectedProvider}:${rawKey}:${modelHintVal}:${baseUrlVal}`);
                        const registeredFingerprint = getContributorValue(CONTRIBUTOR_KEY_FINGERPRINT_STORAGE_KEY);
                        const registeredMode = getContributorValue(CONTRIBUTOR_MODE_STORAGE_KEY);
                        const desiredMode = wantsContributorSharing ? 'contributor' : (selectedProvider === 'openai_compatible' ? 'private' : '');

                        if (getContributorValue(CONTRIBUTOR_KEY_ID_STORAGE_KEY) &&
                            (currentFingerprint !== registeredFingerprint || registeredMode !== desiredMode)) {
                            await deleteContributorKey();
                        }
                        if (desiredMode && (!getContributorValue(CONTRIBUTOR_KEY_ID_STORAGE_KEY) || currentFingerprint !== registeredFingerprint)) {
                            await registerContributorKey({
                                apiKey: rawKey,
                                provider: selectedProvider,
                                modelHint: modelHintVal,
                                baseUrl: baseUrlVal,
                                mode: desiredMode
                            }).catch(err => {
                                logDebug(`Contributor registration note: ${err.message}`);
                            });
                        }

                        const planSelect = modal.querySelector('#amaes-gemini-plan-select');
                        if (planSelect) {
                            setAiPlanTier(planSelect.value);
                            const quizPlanSel = document.getElementById('sel-ai-plan-tier');
                            if (quizPlanSel) quizPlanSel.value = getAiPlanTier();
                            const coursePlanSel = document.getElementById('sel-course-ai-plan-tier');
                            if (coursePlanSel) coursePlanSel.value = getAiPlanTier();
                        }
                        const modelName = res.modelUsed || modelHintVal || getActiveAiProviderLabel(selectedProvider);
                        feedback.style.background = 'rgba(16, 185, 129, 0.15)';
                        feedback.style.color = '#34d399';
                        feedback.style.border = '1px solid rgba(16, 185, 129, 0.3)';
                        feedback.innerHTML = alreadyTestedValid
                            ? (`API key settings saved.` +
                                (isContributorSharingEnabled()
                                    ? ` <a href="https://github.com/Study-Tool/database/blob/main/relay/README.md#contributor-key-sharing" target="_blank" rel="noopener noreferrer" style="color:#a7f3d0; text-decoration:underline;">Manage sharing</a>`
                                    : ''))
                            : (`API key verified and saved. Connected via ${escapeHtml(modelName)}.` +
                                (isContributorSharingEnabled()
                                    ? ` <a href="https://github.com/Study-Tool/database/blob/main/relay/README.md#contributor-key-sharing" target="_blank" rel="noopener noreferrer" style="color:#a7f3d0; text-decoration:underline;">Manage sharing</a>`
                                    : ''));
                        showToast(alreadyTestedValid ? 'AI settings saved.' : `${getActiveAiProviderLabel(selectedProvider)} connected (${modelName}).`);
                        updateAiAssistantUI();
                        setTimeout(closeModal, 1200);
                    }
                } catch (err) {
                    testSaveBtn.disabled = false;
                    testSaveBtn.innerText = 'Save & Activate AI';
                    feedback.style.background = 'rgba(239, 68, 68, 0.15)';
                    feedback.style.color = '#f87171';
                    feedback.style.border = '1px solid rgba(239, 68, 68, 0.3)';
                    const msg = err.message || 'Invalid API key or network error.';
                    const msgLower = msg.toLowerCase();
                    if (selectedProvider === 'gemini' && (msgLower.includes('api_key_service_blocked') ||
                        msgLower.includes('unauthenticated') ||
                        msgLower.includes('access_token_type_unsupported'))) {
                        feedback.innerText = `Validation Failed: Key was rejected by Google. In Google AI Studio, ensure you click "Create API key in new project" so the Generative Language API is automatically enabled.`;
                    } else if (msgLower.includes('quota') || msgLower.includes('429') || msgLower.includes('rate limit') || msgLower.includes('resource_exhausted')) {
                        if (typeof setAiProvider === 'function') setAiProvider(selectedProvider);
                        if (typeof setAiKeysForProvider === 'function') setAiKeysForProvider(selectedProvider, allKeyVals);
                        else setGeminiApiKeys(allKeyVals);
                        logDebug(`AI validation quota response: ${msg}`);
                        feedback.style.background = 'rgba(245, 158, 11, 0.15)';
                        feedback.style.color = '#fbbf24';
                        feedback.style.border = '1px solid rgba(245, 158, 11, 0.3)';
                        const retryMatch = msg.match(/retry in\s+([0-9]+(?:\.[0-9]+)?)s/i);
                        const retryText = retryMatch ? ` Try again in about ${Math.ceil(Number(retryMatch[1]))} seconds.` : '';
                        feedback.innerText = `Your key was saved. The provider is temporarily limiting AI requests.${retryText} You can continue using verified database answers while waiting.`;
                        showToast('AI key saved; quota is temporarily exhausted.', 4500);
                        updateAiAssistantUI();
                    } else {
                        logDebug(`AI validation failed: ${msg}`);
                        feedback.innerText = `Could not connect to ${getActiveAiProviderLabel(selectedProvider)}: ${msg.slice(0, 120)}`;
                    }
                }
            };
        }
    }

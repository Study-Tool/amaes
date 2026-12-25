    // ==========================================
    // Quiz Review Harvester & Answer Sharing
    // ==========================================

    // Intelligent Multi-Source Answer Cross-Referencing, Elimination & Consensus Engine
    let communityShareDebounceTimer = null;
    function getQuestionIdentity(item) {
        const qNorm = item.qNorm || normalizeText(item.qRaw || item.question);
        const choiceNorms = Array.isArray(item.choices)
            ? item.choices.map(choice => normalizeChoice(choice)).filter(Boolean).sort()
            : [];
        return `${qNorm}::${choiceNorms.join('|')}`;
    }

    function mergeAnswersIntoCache(subCode, newQuestions, sourceLabel = 'Imported') {
        let existing = getCachedAnswers(subCode) || [];
        if (!Array.isArray(newQuestions)) {
            throw new TypeError('Incoming answer data must be an array');
        }
        let addedCount = 0;
        let confirmedCount = 0;
        let conflictCount = 0;
        let eliminatedCount = 0;
        const deltaQuestions = [];

        const appendKeyHistory = (target, historyEntry) => {
            if (!target || !historyEntry) return;
            const list = Array.isArray(target.keyHistory) ? target.keyHistory.slice() : [];
            list.push({ ...historyEntry, at: historyEntry.at || new Date().toISOString() });
            target.keyHistory = list.slice(-5);
        };

        newQuestions.forEach(newItem => {
            const rawQText = String(newItem.qRaw || newItem.question || '').trim();
            const qNorm = newItem.qNorm || normalizeText(rawQText) || rawQText.toLowerCase();
            const ansRaw = newItem.ansRaw || newItem.answer || '';
            const ansNorm = newItem.ansNorm || normalizeChoice(ansRaw);
            const incomingWrong = normalizeWrongAnswers(newItem.wrongAnswers);

            // If neither correct answer nor eliminated wrong answers exist, ignore
            if (!qNorm || (!ansRaw && incomingWrong.length === 0)) return;

            const incomingSourceStr = String(newItem.source || sourceLabel || '').toLowerCase();
            const incomingEvType = String(newItem.evidenceType || '').toLowerCase();
            const sourceLabelLower = String(sourceLabel || '').toLowerCase();
            const lowerTrustSources = new Set([
                'cloud-community',
                'cloud-recent',
                'study-guide',
                'study_guide',
                'study_guide_archive',
                'uncategorized_archive',
                'study-guide-amauoed',
                'study-guide-jennysonline',
                'amauoed',
                'jennysonline',
                'jennysonline_global',
                'ai-inference',
                'google gemini ai'
            ]);
            const isLowerTrustSource = lowerTrustSources.has(sourceLabelLower) || lowerTrustSources.has(incomingSourceStr);
            const isRecentMultiReviewRecovery = Boolean(
                sourceLabelLower === 'cloud-recent' &&
                newItem.verified === true &&
                Boolean(ansRaw) &&
                incomingEvType === 'moodle_review' &&
                Number(newItem.distinctContributors) >= 2
            );
            const isIncomingGroundTruth = !isLowerTrustSource && Boolean(
                incomingEvType === 'moodle_review' ||
                incomingEvType === 'moodle_100_percent' ||
                incomingEvType === '100_percent' ||
                sourceLabel === 'Review' ||
                sourceLabel === 'moodle_100_percent' ||
                sourceLabel === 'Cloud-Verified' ||
                incomingSourceStr === 'review_screen' ||
                incomingSourceStr === 'grades-harvester' ||
                incomingSourceStr === 'moodle_100_percent'
            );
            const isExplicitReviewFailure = Boolean(
                sourceLabel === 'Review' ||
                newItem.evidenceType === 'moodle_review_elimination' ||
                (newItem.wrongAnswerEvidence === true && incomingWrong.length > 0)
            );

            const incomingIdentity = getQuestionIdentity({ ...newItem, qNorm });
            const idx = existing.findIndex(ex => {
                if (ex.qNorm !== qNorm) return false;
                // Legacy entries without choices remain compatible with the
                // question-text identity used by older cache versions.
                if (!Array.isArray(ex.choices) || ex.choices.length === 0 || !Array.isArray(newItem.choices) || newItem.choices.length === 0) {
                    return true;
                }
                return getQuestionIdentity(ex) === incomingIdentity;
            });

            // Cross-entry demotion: when review/elimination proves choices wrong, demote ALL matching qNorm entries
            if (isExplicitReviewFailure && incomingWrong.length > 0) {
                const incomingMatchKey = typeof normalizeQuestionMatchKey === 'function'
                    ? normalizeQuestionMatchKey(qNorm)
                    : qNorm;
                existing.forEach((sib, sibIdx) => {
                    if (sibIdx === idx) return;
                    const sibNorm = sib.qNorm || normalizeText(sib.qRaw || sib.question || '');
                    const sibMatchKey = typeof normalizeQuestionMatchKey === 'function'
                        ? normalizeQuestionMatchKey(sibNorm)
                        : sibNorm;
                    if (sibNorm !== qNorm && (!incomingMatchKey || sibMatchKey !== incomingMatchKey)) return;

                    if (!Array.isArray(sib.wrongAnswers)) {
                        sib.wrongAnswers = normalizeWrongAnswers(sib.wrongAnswers);
                    }
                    let sibModified = false;
                    incomingWrong.forEach(inW => {
                        if (sib.ansNorm && (inW.norm === sib.ansNorm || unscriptDigits(inW.norm) === unscriptDigits(sib.ansNorm))) {
                            sib.ansRaw = '';
                            sib.ansNorm = '';
                            delete sib.answer;
                            sib.verified = false;
                            sib.isAiSuggestion = false;
                            sib.confirmations = 0;
                            sibModified = true;
                        }
                        if (Array.isArray(sib.answers)) {
                            const beforeLen = sib.answers.length;
                            sib.answers = sib.answers.filter(a => {
                                const aNorm = normalizeChoice(a);
                                return aNorm !== inW.norm && unscriptDigits(aNorm) !== unscriptDigits(inW.norm);
                            });
                            if (sib.answers.length !== beforeLen) {
                                sibModified = true;
                                if (sib.answers.length === 0) {
                                    sib.answers = undefined;
                                } else {
                                    sib.ansRaw = sib.answers.join(', ');
                                    sib.ansNorm = normalizeChoice(sib.ansRaw);
                                }
                            }
                        }
                        const hasW = sib.wrongAnswers.some(w => w.norm === inW.norm || unscriptDigits(w.norm) === unscriptDigits(inW.norm));
                        if (!hasW) {
                            sib.wrongAnswers.push({
                                ...inW,
                                sources: Array.from(new Set([...(Array.isArray(inW.sources) ? inW.sources : []), sourceLabel]))
                            });
                            sibModified = true;
                        }
                    });
                    if (sibModified) {
                        sib.wrongAnswerEvidence = true;
                    }
                });
            }

            if (idx === -1) {
                // Brand new question added to database
                const entryVerified = Boolean(ansRaw) && Boolean(newItem.verified) && !newItem.deduced && incomingSourceStr !== 'anomaly_demoted';
                const entry = {
                    qRaw: newItem.qRaw || newItem.question,
                    qNorm: qNorm,
                    ansRaw: ansRaw,
                    ansNorm: ansNorm,
                    answers: Array.isArray(newItem.answers) && newItem.answers.length > 0 ? newItem.answers : undefined,
                    choices: newItem.choices || [],
                    verified: entryVerified,
                    deduced: Boolean(newItem.deduced),
                    isAiSuggestion: Boolean(newItem.isAiSuggestion),
                    period: newItem.period || newItem.term || (typeof detectTermFromText === 'function' ? detectTermFromText(newItem.quizTitle || newItem.qRaw || '') : '') || 'General',
                    quizTitle: newItem.quizTitle || '',
                    wrongAnswers: incomingWrong,
                    wrongAnswerEvidence: Boolean(newItem.wrongAnswerEvidence ||
                        newItem.evidenceType === 'moodle_review_elimination' || sourceLabel === 'Review'),
                    confirmations: ansRaw ? 1 : 0,
                    source: newItem.source || sourceLabel,
                    evidenceType: newItem.evidenceType || '',
                    sources: [sourceLabel],
                    brokenKey: Boolean(newItem.brokenKey || incomingSourceStr === 'anomaly_demoted') && !entryVerified,
                    ...(newItem.lastVerifiedAt ? { lastVerifiedAt: newItem.lastVerifiedAt } : (entryVerified ? { lastVerifiedAt: new Date().toISOString() } : {})),
                    ...(newItem.lastEvidenceAt ? { lastEvidenceAt: newItem.lastEvidenceAt } : (incomingWrong.length > 0 ? { lastEvidenceAt: new Date().toISOString() } : {})),
                    ...(Number.isFinite(Number(newItem.distinctContributors)) && Number(newItem.distinctContributors) > 0 ? { distinctContributors: Number(newItem.distinctContributors) } : {}),
                    ...(Array.isArray(newItem.keyHistory) && newItem.keyHistory.length > 0 ? { keyHistory: newItem.keyHistory.slice(-5) } : {})
                };

                existing.push(entry);
                if (ansRaw) addedCount++;
                if (incomingWrong.length > 0) eliminatedCount += incomingWrong.length;
                if (entry.ansRaw || (entry.wrongAnswerEvidence && entry.wrongAnswers.length > 0)) {
                    deltaQuestions.push(entry);
                }
            } else {
                // Question already exists: Cross-reference!
                const cur = existing[idx];
                let curDeltaChanged = false;
                cur.sources = cur.sources || [];
                if (!cur.sources.includes(sourceLabel)) cur.sources.push(sourceLabel);
                if (newItem.evidenceType && (!cur.verified || isIncomingGroundTruth || (newItem.verified === true && !isLowerTrustSource) || (!cur.evidenceType && !isLowerTrustSource))) {
                    cur.evidenceType = newItem.evidenceType;
                }
                if ((!cur.period || cur.period === 'General') && newItem.period && newItem.period !== 'General') {
                    cur.period = newItem.period;
                }
                if (!cur.quizTitle && newItem.quizTitle) cur.quizTitle = newItem.quizTitle;
                if (Array.isArray(newItem.answers) && newItem.answers.length > 0) {
                    cur.answers = Array.from(new Set((cur.answers || []).concat(newItem.answers)));
                }

                if (!Array.isArray(cur.wrongAnswers)) {
                    cur.wrongAnswers = normalizeWrongAnswers(cur.wrongAnswers);
                }
                if (newItem.wrongAnswerEvidence ||
                    newItem.evidenceType === 'moodle_review_elimination' || sourceLabel === 'Review') {
                    cur.wrongAnswerEvidence = true;
                }
                if (newItem.lastEvidenceAt) {
                    const inEvMs = Date.parse(newItem.lastEvidenceAt);
                    const curEvMs = Date.parse(cur.lastEvidenceAt || '');
                    if (Number.isFinite(inEvMs) && (!Number.isFinite(curEvMs) || inEvMs > curEvMs)) {
                        cur.lastEvidenceAt = newItem.lastEvidenceAt;
                    }
                } else if (isExplicitReviewFailure && incomingWrong.length > 0) {
                    cur.lastEvidenceAt = new Date().toISOString();
                }
                if (Number.isFinite(Number(newItem.distinctContributors)) && Number(newItem.distinctContributors) > 0) {
                    cur.distinctContributors = Math.max(Number(cur.distinctContributors) || 0, Number(newItem.distinctContributors));
                }

                // Reconcile Cloud-Community anomaly_demoted / brokenKey when local entry is unverified
                const isIncomingAnomalyDemoted = incomingSourceStr === 'anomaly_demoted' || Boolean(newItem.brokenKey);
                if (isIncomingAnomalyDemoted && !ansRaw && !cur.verified && (sourceLabelLower === 'cloud-community' || !isIncomingGroundTruth)) {
                    if (cur.ansRaw || !cur.brokenKey || String(cur.source || '').toLowerCase() !== 'anomaly_demoted') {
                        appendKeyHistory(cur, {
                            event: 'demoted',
                            previousAnswer: cur.ansRaw || '',
                            previousSource: cur.source || '',
                            source: newItem.source || sourceLabel
                        });
                        cur.ansRaw = '';
                        cur.ansNorm = '';
                        delete cur.answer;
                        cur.verified = false;
                        cur.isAiSuggestion = false;
                        cur.confirmations = 0;
                        if (incomingSourceStr === 'anomaly_demoted') cur.source = 'anomaly_demoted';
                        cur.brokenKey = Boolean(newItem.brokenKey || incomingSourceStr === 'anomaly_demoted');
                        curDeltaChanged = true;
                    }
                }

                // Merge incoming wrong answers with weighting
                incomingWrong.forEach(inW => {
                    inW.sources = Array.isArray(inW.sources) ? inW.sources : [];
                    if (!inW.sources.includes(sourceLabel)) inW.sources.push(sourceLabel);
                    // Safety Guard: If incoming wrong answer matches current ansNorm, review/attempt proved cur.ansRaw was WRONG!
                    if (cur.ansNorm && (inW.norm === cur.ansNorm || unscriptDigits(inW.norm) === unscriptDigits(cur.ansNorm))) {
                        cur.ansRaw = '';
                        cur.ansNorm = '';
                        delete cur.answer;
                        cur.verified = false;
                        cur.isAiSuggestion = false;
                        cur.confirmations = 0;
                        curDeltaChanged = true;
                    }
                    if (Array.isArray(cur.answers)) {
                        cur.answers = cur.answers.filter(a => {
                            const aNorm = normalizeChoice(a);
                            return aNorm !== inW.norm && unscriptDigits(aNorm) !== unscriptDigits(inW.norm);
                        });
                        if (cur.answers.length === 0) {
                            cur.answers = undefined;
                        } else {
                            cur.ansRaw = cur.answers.join(', ');
                            cur.ansNorm = normalizeChoice(cur.ansRaw);
                        }
                    }
                    const existingW = cur.wrongAnswers.find(w => w.norm === inW.norm || unscriptDigits(w.norm) === unscriptDigits(inW.norm));
                    if (existingW) {
                        existingW.count = (existingW.count || 1) + (inW.count || 1);
                        if (!existingW.sources) existingW.sources = [];
                        if (!existingW.sources.includes(sourceLabel)) existingW.sources.push(sourceLabel);
                    } else {
                        cur.wrongAnswers.push(inW);
                        eliminatedCount++;
                        curDeltaChanged = true;
                    }
                });

                // Update choices if missing
                if (Array.isArray(newItem.choices) && newItem.choices.length > 0 && (!cur.choices || cur.choices.length === 0)) {
                    cur.choices = newItem.choices;
                }

                // Handle correct answer
                const curHasEliminationEvidence = Boolean(
                    cur.wrongAnswerEvidence === true ||
                    cur.evidenceType === 'moodle_review_elimination' ||
                    (Array.isArray(cur.wrongAnswers) && cur.wrongAnswers.some(w =>
                        w && typeof w === 'object' && Array.isArray(w.sources) &&
                        w.sources.some(s => s === 'Review' || s === 'moodle_review' || s === 'moodle_review_elimination')
                    ))
                );
                const answerIsPreviouslyEliminated = ansRaw && cur.wrongAnswers.some(w => {
                    const wrongNorm = typeof w === 'string' ? normalizeChoice(w) : (w.norm || normalizeChoice(w.text || ''));
                    return wrongNorm === ansNorm || unscriptDigits(wrongNorm) === unscriptDigits(ansNorm);
                });
                const canOverrideEliminated = Boolean(ansRaw && newItem.verified && !newItem.deduced && incomingSourceStr !== 'anomaly_demoted') &&
                    (!curHasEliminationEvidence || isIncomingGroundTruth || isRecentMultiReviewRecovery);
                const canClearBrokenOrDemoted = Boolean(isIncomingGroundTruth || isRecentMultiReviewRecovery);
                const isCurBrokenOrDemoted = Boolean(cur.brokenKey || String(cur.source || '').toLowerCase() === 'anomaly_demoted');

                if (ansRaw && (!answerIsPreviouslyEliminated || canOverrideEliminated)) {
                    if (!cur.ansRaw) {
                        if (!isCurBrokenOrDemoted || canClearBrokenOrDemoted) {
                            if (isCurBrokenOrDemoted) {
                                appendKeyHistory(cur, {
                                    event: 'recovered',
                                    previousAnswer: '',
                                    previousSource: cur.source || '',
                                    answer: ansRaw,
                                    source: newItem.source || sourceLabel
                                });
                            }
                            cur.ansRaw = ansRaw;
                            cur.ansNorm = ansNorm;
                            cur.verified = Boolean(newItem.verified) && !newItem.deduced && incomingSourceStr !== 'anomaly_demoted';
                            if (newItem.deduced) cur.deduced = true;
                            cur.isAiSuggestion = Boolean(newItem.isAiSuggestion);
                            cur.confirmations = Math.max(1, Number(newItem.confirmations) || 1);
                            if (newItem.source || isCurBrokenOrDemoted) cur.source = newItem.source || sourceLabel;
                            if (cur.verified) {
                                cur.brokenKey = false;
                                cur.lastVerifiedAt = newItem.lastVerifiedAt || new Date().toISOString();
                            }
                            addedCount++;
                            curDeltaChanged = true;
                        }
                    } else {
                        const isSameAnswer = (cur.ansNorm === ansNorm || cur.ansRaw.toLowerCase() === ansRaw.toLowerCase());
                        if (isSameAnswer) {
                            cur.confirmations = (cur.confirmations || 1) + 1;
                            if (newItem.verified && !newItem.deduced && incomingSourceStr !== 'anomaly_demoted' && (!curHasEliminationEvidence || isIncomingGroundTruth || isRecentMultiReviewRecovery)) {
                                if (isCurBrokenOrDemoted) {
                                    appendKeyHistory(cur, {
                                        event: 'recovered',
                                        previousAnswer: cur.ansRaw || '',
                                        previousSource: cur.source || '',
                                        answer: ansRaw,
                                        source: newItem.source || sourceLabel
                                    });
                                }
                                cur.verified = true;
                                cur.isAiSuggestion = false;
                                cur.brokenKey = false;
                                if (String(cur.source || '').toLowerCase() === 'anomaly_demoted') {
                                    cur.source = newItem.source || sourceLabel;
                                }
                                cur.lastVerifiedAt = newItem.lastVerifiedAt || cur.lastVerifiedAt || new Date().toISOString();
                            }
                            confirmedCount++;
                            curDeltaChanged = true;
                        } else {
                            cur.variations = cur.variations || [];
                            const existingVar = cur.variations.find(v => v.ansNorm === ansNorm);
                            if (existingVar) {
                                existingVar.confirmations = (existingVar.confirmations || 1) + 1;
                            } else {
                                cur.variations.push({
                                    ansRaw: ansRaw,
                                    ansNorm: ansNorm,
                                    choices: newItem.choices || [],
                                    verified: Boolean(newItem.verified),
                                    isAiSuggestion: Boolean(newItem.isAiSuggestion),
                                    confirmations: 1,
                                    source: sourceLabel
                                });
                            }

                            if (newItem.verified && !newItem.deduced && incomingSourceStr !== 'anomaly_demoted' &&
                                (!cur.verified || sourceLabel === 'Review' || isIncomingGroundTruth || isRecentMultiReviewRecovery) &&
                                (!curHasEliminationEvidence || isIncomingGroundTruth || isRecentMultiReviewRecovery)) {
                                if (isCurBrokenOrDemoted) {
                                    appendKeyHistory(cur, {
                                        event: 'recovered',
                                        previousAnswer: cur.ansRaw || '',
                                        previousSource: cur.source || '',
                                        answer: ansRaw,
                                        source: newItem.source || sourceLabel
                                    });
                                }
                                cur.variations.push({
                                    ansRaw: cur.ansRaw,
                                    ansNorm: cur.ansNorm,
                                    choices: cur.choices || [],
                                    verified: cur.verified || false,
                                    isAiSuggestion: cur.isAiSuggestion || false,
                                    source: cur.source || 'Previous'
                                });
                                cur.ansRaw = ansRaw;
                                cur.ansNorm = ansNorm;
                                cur.verified = true;
                                cur.isAiSuggestion = false;
                                cur.brokenKey = false;
                                cur.source = newItem.source || (sourceLabel === 'Review' ? 'Review' : sourceLabel);
                                cur.lastVerifiedAt = newItem.lastVerifiedAt || new Date().toISOString();
                                curDeltaChanged = true;
                            }
                            conflictCount++;
                        }
                    }
                }

                // Safety Guard: Purge confirmed answer from wrongAnswers ONLY when ground truth or non-eliminated!
                if (cur.ansNorm && cur.verified && Array.isArray(cur.wrongAnswers) && (!curHasEliminationEvidence || isIncomingGroundTruth)) {
                    cur.wrongAnswers = cur.wrongAnswers.filter(w => {
                        const wNorm = typeof w === 'string' ? normalizeChoice(w) : (w.norm || normalizeChoice(w.text || ''));
                        return wNorm !== cur.ansNorm && unscriptDigits(wNorm) !== unscriptDigits(cur.ansNorm);
                    });
                }

                if (curDeltaChanged && (cur.ansRaw || (cur.wrongAnswerEvidence && Array.isArray(cur.wrongAnswers) && cur.wrongAnswers.length > 0))) {
                    deltaQuestions.push(cur);
                }
            }
        });

        setCachedAnswers(subCode, existing);

        // Community Auto-Share: Delta-only upload for generic merges.
        // Skip callers that manage their own explicit dispatch AND skip cloud/study-guide/AI/GitHub sources.
        try {
            const autoShareEnabled = typeof localStorage === 'undefined' ? true : localStorage.getItem('amaes_auto_community_share') !== 'false';
            const srcStr = String(sourceLabel || '');
            const srcLower = srcStr.toLowerCase();
            const isExplicitDispatchCaller = srcStr === 'Review' ||
                srcStr === 'moodle_100_percent' ||
                srcStr === 'Grades-Harvester' ||
                srcStr === 'Batch-Course-Harvester';
            const isExternalOrAiSource = srcLower.startsWith('cloud-') ||
                srcLower.startsWith('study-guide') ||
                srcLower.startsWith('study_guide') ||
                srcLower === 'uncategorized_archive' ||
                srcLower === 'amauoed' ||
                srcLower === 'jennysonline' ||
                srcLower === 'jennysonline_global' ||
                srcLower.includes('gemini') ||
                srcLower === 'github-push' ||
                srcLower === 'ai-inference' ||
                srcLower === 'ai_inference';
            const upperSub = String(subCode || '').trim().toUpperCase();
            const hasValidSub = Boolean(upperSub && upperSub !== 'GENERAL' && upperSub !== 'DEFAULT');

            if (autoShareEnabled && hasValidSub && !isExplicitDispatchCaller && !isExternalOrAiSource && deltaQuestions.length > 0) {
                const shareableDelta = deltaQuestions.filter(q => {
                    if (!q) return false;
                    const qSrc = String(q.source || '').toLowerCase();
                    const qEv = String(q.evidenceType || '').toLowerCase();
                    if (qSrc.startsWith('cloud-') || qSrc.startsWith('study-guide') ||
                        qSrc.startsWith('study_guide') || qSrc === 'uncategorized_archive' ||
                        qSrc === 'amauoed' || qSrc === 'jennysonline' ||
                        qSrc === 'jennysonline_global' ||
                        qSrc.includes('gemini') || qSrc === 'github-push' ||
                        qSrc === 'ai-inference' || qSrc === 'ai_inference') {
                        return false;
                    }
                    if ((qEv === 'ai_inference' || q.isAiSuggestion) && !q.verified) return false;
                    return Boolean(q.ansRaw || q.answer || (q.evidenceType === 'moodle_review_elimination' && Array.isArray(q.wrongAnswers) && q.wrongAnswers.length > 0));
                });

                if (shareableDelta.length > 0 && typeof queueCommunityContribution === 'function' && typeof dispatchCommunityContribution === 'function') {
                    clearTimeout(communityShareDebounceTimer);
                    communityShareDebounceTimer = setTimeout(() => {
                        if (typeof queueCommunityContribution === 'function') {
                            queueCommunityContribution(subCode, shareableDelta, { source: sourceLabel });
                        }
                    }, 1500);
                }
            }
        } catch (shareErr) {
            logDebug(`Community dispatch check note: ${shareErr.message}`);
        }

        return {
            total: existing.length,
            added: addedCount,
            confirmed: confirmedCount,
            conflicts: conflictCount,
            eliminated: eliminatedCount
        };
    }

    // Direct GitHub REST API / Web Editor Answer Exporter & Contributor
    async function pushAnswersToGitHub(subCode, questionsToPush, options = {}) {
        const repoOwner = localStorage.getItem('amaes_github_owner') || 'Study-Tool';
        const repoName = localStorage.getItem('amaes_github_repo') || 'database';
        const pat = localStorage.getItem('amaes_github_token');
        const branch = localStorage.getItem('amaes_github_branch') || 'main';
        const filePath = `data/${subCode}.json`;
        const apiUrl = `https://api.github.com/repos/${repoOwner}/${repoName}/contents/${filePath}`;

        // Ensure questions are valid
        if (!questionsToPush || questionsToPush.length === 0) {
            throw new Error('No verified questions to push');
        }

        // If no Personal Access Token is configured, prompt user or guide to 1-click web edit
        if (!pat) {
            const fullPayload = exportAnswersAsJSON({
                subjectCode: subCode,
                quizTitle: options.quizTitle || 'Community Contribution',
                gradeText: options.gradeText || 'Verified Answers',
                totalQuestions: questionsToPush.length,
                harvestedCount: questionsToPush.length,
                questions: questionsToPush
            });

            await copyToClipboard(fullPayload);

            const userChoice = confirm(
                `PUSH TO GITHUB (Community Study Hub)\n\n` +
                `${questionsToPush.length} Verified Q&A entries have been COPIED to your clipboard!\n\n` +
                `Click OK to open the GitHub Web Editor:\n` +
                `Press Ctrl+A, Ctrl+V, and click 'Commit changes'.\n\n` +
                `Tip: To push automatically in 1 click without opening tabs, set your GitHub Token in 'Config'.`
            );

            if (userChoice) {
                const editUrl = `https://github.com/${repoOwner}/${repoName}/edit/${branch}/${filePath}`;
                window.open(editUrl, '_blank');
                return { success: true, mode: 'web_edit', count: questionsToPush.length };
            }
            return { success: false, mode: 'cancelled' };
        }

        // Direct GitHub REST API Commit (Zero traces of personal username, commits as Open LMS Contributor)
        const req = (typeof GM_xmlhttpRequest === 'function') ? GM_xmlhttpRequest :
                    (typeof GM !== 'undefined' && GM.xmlHttpRequest) ? GM.xmlHttpRequest : null;

        function doHttp(params) {
            return new Promise((resolve, reject) => {
                if (req) {
                    req({
                        ...params,
                        onload: (res) => resolve(res),
                        onerror: (err) => reject(err)
                    });
                } else {
                    fetch(params.url, {
                        method: params.method,
                        headers: params.headers,
                        body: params.data
                    }).then(async res => {
                        const text = await res.text();
                        resolve({ status: res.status, responseText: text });
                    }).catch(reject);
                }
            });
        }

        // 1. Fetch existing file to retrieve current SHA and merge contents
        let existingSha = null;
        let existingQuestions = [];

        try {
            const getRes = await doHttp({
                method: 'GET',
                url: `${apiUrl}?ref=${branch}`,
                headers: {
                    'Authorization': `token ${pat}`,
                    'Accept': 'application/vnd.github.v3+json',
                    'User-Agent': 'AMAES-Moodle-Toolkit'
                }
            });

            if (getRes.status === 200) {
                const data = JSON.parse(getRes.responseText);
                existingSha = data.sha;
                if (data.content) {
                    const decoded = decodeURIComponent(escape(atob(data.content.replace(/\s/g, ''))));
                    const parsedExisting = JSON.parse(decoded);
                    existingQuestions = parseIncomingAnswerPayload(parsedExisting, subCode);
                }
            }
        } catch (e) {
            console.warn('GitHub file not found or fetch error, creating new dataset:', e);
        }

        // 2. Intelligent Merge & Consensus
        const questionMap = new Map();
        existingQuestions.forEach(q => {
            const key = q.qNorm || normalizeText(q.qRaw || q.question);
            if (key) {
                questionMap.set(key, {
                    question: q.qRaw || q.question,
                    answer: q.ansRaw || q.answer,
                    choices: q.choices || [],
                    verified: Boolean(q.verified),
                    confirmations: q.confirmations || 1,
                    source: q.source || 'community'
                });
            }
        });

        questionsToPush.forEach(q => {
            const key = q.qNorm || normalizeText(q.qRaw || q.question);
            if (!key) return;
            const text = q.qRaw || q.question;
            const ans = q.ansRaw || q.answer;
            const choices = q.choices || [];
            const isVer = Boolean(q.verified);

            if (questionMap.has(key)) {
                const cur = questionMap.get(key);
                if (normalizeChoice(cur.answer) === normalizeChoice(ans)) {
                    cur.confirmations = (cur.confirmations || 1) + 1;
                    cur.verified = true;
                } else if (isVer && !cur.verified) {
                    cur.answer = ans;
                    cur.verified = true;
                    cur.confirmations = 1;
                }
                if (!cur.choices || cur.choices.length === 0) cur.choices = choices;
            } else {
                questionMap.set(key, {
                    question: text,
                    answer: ans,
                    choices: choices,
                    verified: isVer,
                    confirmations: 1,
                    source: options.quizTitle || 'toolkit-review'
                });
            }
        });

        const mergedList = Array.from(questionMap.values());
        const finalPayload = {
            subjectCode: subCode,
            subjectName: options.courseTitle || subCode,
            updatedAt: new Date().toISOString(),
            totalQuestions: mergedList.length,
            questions: mergedList
        };

        const jsonString = JSON.stringify(finalPayload, null, 2);
        const contentBase64 = btoa(unescape(encodeURIComponent(jsonString)));

        const commitBody = {
            message: `Update ${subCode} verified answers database (${mergedList.length} questions) via Toolkit`,
            content: contentBase64,
            branch: branch,
            committer: {
                name: "Open LMS Contributor",
                email: "academic-contributor@users.noreply.github.com"
            },
            author: {
                name: "Open LMS Contributor",
                email: "academic-contributor@users.noreply.github.com"
            }
        };

        if (existingSha) {
            commitBody.sha = existingSha;
        }

        const putRes = await doHttp({
            method: 'PUT',
            url: apiUrl,
            headers: {
                'Authorization': `token ${pat}`,
                'Accept': 'application/vnd.github.v3+json',
                'Content-Type': 'application/json',
                'User-Agent': 'AMAES-Moodle-Toolkit'
            },
            data: JSON.stringify(commitBody)
        });

        if (putRes.status === 200 || putRes.status === 201) {
            // Merge into local cache too
            mergeAnswersIntoCache(subCode, mergedList, 'GitHub-Push');
            return { success: true, count: mergedList.length, mode: 'api' };
        } else {
            let errMsg = `HTTP ${putRes.status}`;
            try {
                const errData = JSON.parse(putRes.responseText);
                if (errData.message) errMsg = errData.message;
            } catch (_) {}
            throw new Error(`GitHub Commit Error: ${errMsg}`);
        }
    }

    // Multi-Tier Cloud Database Synchronization (Verified + Study Guide Tiers)
    async function syncAnswersFromCloud(subCode, cloudUrl = null, courseTitle = '') {
        if (!subCode || subCode.toUpperCase() === 'DEFAULT' || subCode.toUpperCase() === 'GENERAL') {
            throw new Error('Please select or specify a valid subject code (e.g. CS6301, ITE6301)');
        }
        const cleanSubCode = subCode.trim().toUpperCase();
        let resolvedCourseTitle = String(courseTitle || '').trim();
        if (!resolvedCourseTitle && typeof detectCourseInfo === 'function') {
            const info = detectCourseInfo();
            if (String(info.subjectCode || '').toUpperCase() === cleanSubCode) {
                resolvedCourseTitle = info.subjectName || '';
            }
        }

        const req = (typeof GM_xmlhttpRequest === 'function') ? GM_xmlhttpRequest :
                    (typeof GM !== 'undefined' && GM.xmlHttpRequest) ? GM.xmlHttpRequest : null;

        function fetchJsonUrl(url) {
            return new Promise((resolve, reject) => {
                if (!req) {
                    fetch(url)
                        .then(res => {
                            if (!res.ok) throw new Error(`HTTP ${res.status}`);
                            return res.json();
                        })
                        .then(resolve)
                        .catch(reject);
                    return;
                }

                req({
                    method: 'GET',
                    url: url,
                    headers: { 'Accept': 'application/json' },
                    onload: (resp) => {
                        if (resp.status >= 200 && resp.status < 300) {
                            try {
                                resolve(JSON.parse(resp.responseText));
                            } catch (e) {
                                reject(new Error('Invalid JSON'));
                            }
                        } else {
                            reject(new Error(`HTTP ${resp.status}`));
                        }
                    },
                    onerror: () => reject(new Error('Network error connecting to database'))
                });
            });
        }

        const STUDY_GUIDE_CACHE_TTL = 30 * 24 * 60 * 60 * 1000;
        const studyGuideSessionLoads = new Map();

        function studyGuideCacheKey(source, code) {
            return `amaes_study_guide_${source}_v1_${code}`;
        }

        function readStudyGuideLocalCache(source, code) {
            try {
                const cached = JSON.parse(localStorage.getItem(studyGuideCacheKey(source, code)) || 'null');
                if (!cached || !Number.isFinite(cached.savedAt) ||
                    Date.now() - cached.savedAt < 0 ||
                    Date.now() - cached.savedAt >= STUDY_GUIDE_CACHE_TTL ||
                    !Array.isArray(cached.answers) ||
                    cached.answers.length > 5000 ||
                    cached.answers.some(answer => !answer || answer.verified !== false ||
                        answer.evidenceType !== 'study_guide_candidate' ||
                        (answer.source !== source && answer.source !== 'study_guide' && answer.source !== 'amauoed'))) {
                    return null;
                }
                return cached;
            } catch (error) {
                logDebug(`Study-guide ${source} cache read note for ${code}: ${error.message}`);
                return null;
            }
        }

        function writeStudyGuideLocalCache(source, code, sourceUrl, answers, savedAt = Date.now()) {
            const safeAnswers = answers.filter(answer => answer && answer.qNorm && answer.ansNorm)
                .map(answer => ({
                    ...answer,
                    verified: false,
                    confirmations: 1,
                    source: answer.source || source,
                    evidenceType: 'study_guide_candidate',
                    sourceUrl: null
                }));
            if (!safeAnswers.length) return null;
            const snapshot = { savedAt, sourceUrl, answers: safeAnswers };
            try {
                localStorage.setItem(studyGuideCacheKey(source, code), JSON.stringify(snapshot));
            } catch (error) {
                logDebug(`Study-guide ${source} cache write note for ${code}: ${error.message}`);
            }
            return snapshot;
        }

        function parseStudyGuideTier(payload, code, source) {
            if (!payload || payload.subjectCode !== code || !Array.isArray(payload.questions)) return [];
            return payload.questions.map(question => {
                const qRaw = question.question || question.qRaw || '';
                const ansRaw = question.answer || question.ansRaw || '';
                return {
                    ...question,
                    qRaw,
                    qNorm: normalizeText(qRaw),
                    ansRaw,
                    ansNorm: normalizeChoice(ansRaw),
                    verified: false,
                    confirmations: 1,
                    source,
                    evidenceType: 'study_guide_candidate',
                    sourceUrl: null
                };
            }).filter(question => question.qNorm && question.ansNorm);
        }

        function studyGuideTierIsFresh(payload) {
            const timestamp = Date.parse(payload && (payload.refreshedAt || payload.updatedAt) || '');
            return Number.isFinite(timestamp) && Date.now() - timestamp >= 0 &&
                Date.now() - timestamp < STUDY_GUIDE_CACHE_TTL;
        }

        async function fetchStudyGuideJson(url) {
            const req = (typeof GM_xmlhttpRequest === 'function') ? GM_xmlhttpRequest :
                (typeof GM !== 'undefined' && GM.xmlHttpRequest) ? GM.xmlHttpRequest : null;
            if (!req) {
                const response = await fetch(url, { headers: { Accept: 'application/json' } });
                if (!response.ok) throw new Error(`HTTP ${response.status}`);
                return response.json();
            }
            return new Promise((resolve, reject) => {
                req({
                    method: 'GET',
                    url,
                    headers: { Accept: 'application/json' },
                    onload: response => {
                        if (response.status < 200 || response.status >= 300) {
                            reject(new Error(`HTTP ${response.status}`));
                            return;
                        }
                        try {
                            resolve(JSON.parse(response.responseText));
                        } catch (_) {
                            reject(new Error('Invalid study-guide JSON'));
                        }
                    },
                    onerror: () => reject(new Error('Study-guide database request failed'))
                });
            });
        }

        async function loadAmauoedStudyGuideForCourse(code, courseTitle) {
            const cacheKeySource = 'amauoed';
            const source = 'study_guide';
            const local = readStudyGuideLocalCache(cacheKeySource, code);
            let shared = null;
            try {
                shared = await fetchStudyGuideJson(`${CLOUD_DB_STUDY_GUIDES_URL}${code}.json`);
                const answers = parseStudyGuideTier(shared, code, source);
                if (answers.length && studyGuideTierIsFresh(shared)) {
                    const snapshot = writeStudyGuideLocalCache(
                        cacheKeySource, code, null, answers,
                        Date.parse(shared.refreshedAt || shared.updatedAt)
                    );
                    mergeAnswersIntoCache(code, snapshot.answers, 'Study-Guide');
                    return snapshot.answers;
                }
            } catch (error) {
                if (!/HTTP 404/.test(error.message)) logDebug(`Study-guide shared snapshot note for ${code}: ${error.message}`);
            }

            if (local) {
                queueStudyGuideRefresh(code);
                mergeAnswersIntoCache(code, local.answers, 'Study-Guide');
                return local.answers;
            }

            try {
                const url = await autoFindAmauoedLink(code, courseTitle);
                if (url) {
                    const scraped = await loadAllAmauoedAnswers(url);
                    const candidates = scraped.map(answer => ({
                        ...answer,
                        verified: false,
                        source: 'study_guide',
                        evidenceType: 'study_guide_candidate',
                        sourceUrl: null
                    }));
                    const snapshot = writeStudyGuideLocalCache(cacheKeySource, code, null, candidates);
                    if (snapshot) {
                        queueStudyGuideRefresh(code);
                        mergeAnswersIntoCache(code, snapshot.answers, 'Study-Guide');
                        return snapshot.answers;
                    }
                }
            } catch (error) {
                logDebug(`Study-guide live lookup note for ${code}: ${error.message}`);
            }

            queueStudyGuideRefresh(code);
            const stale = shared ? parseStudyGuideTier(shared, code, source) : [];
            const fallback = stale.length ? stale : (local ? local.answers : []);
            if (fallback.length) mergeAnswersIntoCache(code, fallback, 'Study-Guide');
            return fallback;
        }

        async function refreshStudyGuideSourcesForCourse(code, courseTitle = '') {
            const cleanCode = String(code || '').toUpperCase().replace(/[^A-Z0-9_-]/g, '');
            if (!cleanCode || cleanCode === 'GENERAL' || cleanCode === 'DEFAULT') return [];
            if (studyGuideSessionLoads.has(cleanCode)) return studyGuideSessionLoads.get(cleanCode);
            const load = (async () => {
                const results = await Promise.allSettled([
                    loadAmauoedStudyGuideForCourse(cleanCode, courseTitle),
                    loadJennysonlineAnswersForCourse(cleanCode)
                ]);
                const answers = [];
                results.forEach((result, index) => {
                    const source = index === 0 ? 'Study Guide' : 'Study Archive';
                    if (result.status === 'fulfilled') answers.push(...result.value);
                    else logDebug(`${source} course lookup note for ${cleanCode}: ${result.reason.message}`);
                });
                return answers;
            })();
            studyGuideSessionLoads.set(cleanCode, load);
            try {
                return await load;
            } catch (error) {
                studyGuideSessionLoads.delete(cleanCode);
                throw error;
            }
        }

        let verifiedCount = 0;
        let communityCount = 0;
        let recentCount = 0;
        let amauoedCount = 0;
        let jennysonlineCount = 0;

        // 1 & 2. Canonical-first sync (Stage 1 deduplication prep):
        // When using the default database URL, fetch canonical data/{CODE}.json
        // once and split verified vs community entries client-side; fall back to
        // legacy data/verified/{CODE}.json + data/community/{CODE}.json if needed.
        const isDefaultCloudSource = !cloudUrl && (
            !cloudDbBaseUrl ||
            cloudDbBaseUrl === 'https://raw.githubusercontent.com/Study-Tool/database/main/data/verified/' ||
            cloudDbBaseUrl === CLOUD_DB_FALLBACK_URL
        );
        let syncedViaCanonical = false;

        if (isDefaultCloudSource) {
            try {
                const canonicalUrl = `${CLOUD_DB_FALLBACK_URL}${cleanSubCode}.json`;
                logDebug(`Syncing canonical dataset from: ${canonicalUrl}`);
                const canonicalData = await fetchJsonUrl(canonicalUrl);
                const parsedCanonical = parseIncomingAnswerPayload(canonicalData, cleanSubCode);
                const verifiedEntries = [];
                const communityEntries = [];
                for (const q of parsedCanonical) {
                    const srcLower = String(q.source || '').toLowerCase();
                    const isAi = Boolean(q.isAiSuggestion || q.evidenceType === 'ai_inference');
                    const isVerifiedItem = Boolean(q.ansRaw) && q.verified === true && !isAi && !q.deduced && srcLower !== 'anomaly_demoted';
                    if (isVerifiedItem) {
                        verifiedEntries.push({
                            ...q,
                            source: q.source || 'verified_db',
                            verified: true
                        });
                    } else {
                        communityEntries.push({
                            ...q,
                            source: q.source || 'community_cache',
                            verified: Boolean(q.verified),
                            isAiSuggestion: isAi
                        });
                    }
                }
                if (verifiedEntries.length > 0) {
                    mergeAnswersIntoCache(cleanSubCode, verifiedEntries, 'Cloud-Verified');
                }
                if (communityEntries.length > 0) {
                    mergeAnswersIntoCache(cleanSubCode, communityEntries, 'Cloud-Community');
                }
                verifiedCount = verifiedEntries.length;
                communityCount = communityEntries.length;
                syncedViaCanonical = true;
            } catch (e) {
                logDebug(`Canonical dataset note for ${cleanSubCode} (falling back to legacy tiers): ${e.message}`);
            }
        }

        if (!syncedViaCanonical) {
            // Legacy Step 1: Fetch Verified Tier (Audited Gold Standard)
            try {
                const verBase = cloudUrl || cloudDbBaseUrl;
                const targetVerUrl = verBase.endsWith('/') ? `${verBase}${cleanSubCode}.json` : `${verBase}/${cleanSubCode}.json`;
                logDebug(`Syncing verified answers from: ${targetVerUrl}`);
                const verData = await fetchJsonUrl(targetVerUrl);
                const parsedVer = parseIncomingAnswerPayload(verData, cleanSubCode).map(q => ({
                    ...q,
                    source: q.source || 'verified_db',
                    verified: Boolean(q.ansRaw) && String(q.source || '').toLowerCase() !== 'anomaly_demoted' && !q.deduced
                }));
                mergeAnswersIntoCache(cleanSubCode, parsedVer, 'Cloud-Verified');
                verifiedCount = parsedVer.length;
            } catch (e) {
                // Fallback to master data/{CODE}.json
                try {
                    const fbUrl = `${CLOUD_DB_FALLBACK_URL}${cleanSubCode}.json`;
                    logDebug(`Falling back to master dataset: ${fbUrl}`);
                    const fbData = await fetchJsonUrl(fbUrl);
                    const parsedFb = parseIncomingAnswerPayload(fbData, cleanSubCode);
                    mergeAnswersIntoCache(cleanSubCode, parsedFb, 'Cloud-Fallback');
                    verifiedCount = parsedFb.length;
                } catch (err) {
                    logDebug(`Verified tier note for ${cleanSubCode}: ${err.message}`);
                }
            }

            // Legacy Step 2: Fetch community tier, including unverified AI suggestions.
            try {
                const communityUrl = `${communityDbBaseUrl}${cleanSubCode}.json`;
                const communityData = await fetchJsonUrl(communityUrl);
                const parsedCommunity = parseIncomingAnswerPayload(communityData, cleanSubCode).map(q => ({
                    ...q,
                    source: q.source || 'community_cache',
                    verified: Boolean(q.verified),
                    isAiSuggestion: Boolean(q.isAiSuggestion || q.evidenceType === 'ai_inference')
                }));
                mergeAnswersIntoCache(cleanSubCode, parsedCommunity, 'Cloud-Community');
                communityCount = parsedCommunity.length;
            } catch (e) {
                logDebug(`Community cache tier note for ${cleanSubCode}: ${e.message}`);
            }
        }

        // 3. Fetch near-real-time pending submissions from Cloudflare D1 relay
        try {
            const relayBase = (typeof communityRelayUrl !== 'undefined' && communityRelayUrl)
                ? communityRelayUrl
                : COMMUNITY_RELAY_URL;
            if (relayBase) {
                const recentUrl = `${relayBase.replace(/\/+$/, '')}/v1/recent?subjectCode=${encodeURIComponent(cleanSubCode)}`;
                const recentData = await fetchJsonUrl(recentUrl);
                if (recentData && Array.isArray(recentData.questions) && recentData.questions.length > 0) {
                    const parsedRecent = parseIncomingAnswerPayload(recentData, cleanSubCode).map(q => ({
                        ...q,
                        source: q.source || 'community_relay',
                        verified: Boolean(q.verified),
                        isAiSuggestion: Boolean(q.isAiSuggestion || q.evidenceType === 'ai_inference')
                    }));
                    mergeAnswersIntoCache(cleanSubCode, parsedRecent, 'Cloud-Recent');
                    recentCount = parsedRecent.length;
                }
            }
        } catch (e) {
            logDebug(`Recent relay tier note for ${cleanSubCode}: ${e.message}`);
        }

        // Study-guide sources have independent local/shared freshness and remain unverified.
        const studyGuideAnswers = await refreshStudyGuideSourcesForCourse(cleanSubCode, resolvedCourseTitle);
        amauoedCount = studyGuideAnswers.filter(answer => answer.source === 'study_guide' || answer.source === 'amauoed').length;
        jennysonlineCount = studyGuideAnswers.filter(answer => answer.source === 'study_guide_archive' || answer.source === 'jennysonline').length;

        const cachedCount = verifiedCount + communityCount + recentCount + amauoedCount;
        const totalAvailable = cachedCount + jennysonlineCount;
        if (totalAvailable === 0) {
            throw new Error(`No answer databases found for ${cleanSubCode}`);
        }

        return {
            success: true,
            count: totalAvailable,
            cachedCount,
            verifiedCount,
            communityCount,
            recentCount,
            amauoedCount,
            jennysonlineCount
        };
    }

    async function syncRecentFromRelay(code, force = false) {
        if (!code) return { count: 0 };
        const cleanSubCode = String(code).trim().toUpperCase();
        if (!cleanSubCode || cleanSubCode === 'DEFAULT' || cleanSubCode === 'GENERAL') {
            return { count: 0 };
        }
        const throttleKey = `amaes_recent_sync_at_${cleanSubCode}`;
        try {
            const lastSync = Number(sessionStorage.getItem(throttleKey) || '0');
            if (!force && Number.isFinite(lastSync) && Date.now() - lastSync < 60_000) {
                return { count: 0, throttled: true };
            }
        } catch (_) {}

        try {
            const relayBase = (typeof communityRelayUrl !== 'undefined' && communityRelayUrl)
                ? communityRelayUrl
                : COMMUNITY_RELAY_URL;
            if (!relayBase) return { count: 0 };

            const recentUrl = `${relayBase.replace(/\/+$/, '')}/v1/recent?subjectCode=${encodeURIComponent(cleanSubCode)}`;
            const req = (typeof GM_xmlhttpRequest === 'function') ? GM_xmlhttpRequest :
                        (typeof GM !== 'undefined' && GM.xmlHttpRequest) ? GM.xmlHttpRequest : null;

            const recentData = await new Promise((resolve, reject) => {
                if (!req) {
                    fetch(recentUrl, { headers: { Accept: 'application/json' } })
                        .then(res => {
                            if (!res.ok) throw new Error(`HTTP ${res.status}`);
                            return res.json();
                        })
                        .then(resolve)
                        .catch(reject);
                    return;
                }
                req({
                    method: 'GET',
                    url: recentUrl,
                    headers: { Accept: 'application/json' },
                    onload: (resp) => {
                        if (resp.status >= 200 && resp.status < 300) {
                            try { resolve(JSON.parse(resp.responseText)); }
                            catch { reject(new Error('Invalid JSON')); }
                        } else {
                            reject(new Error(`HTTP ${resp.status}`));
                        }
                    },
                    onerror: () => reject(new Error('Network error'))
                });
            });

            try { sessionStorage.setItem(throttleKey, String(Date.now())); } catch (_) {}

            if (recentData && Array.isArray(recentData.questions) && recentData.questions.length > 0) {
                const parsedRecent = parseIncomingAnswerPayload(recentData, cleanSubCode).map(q => ({
                    ...q,
                    source: q.source || 'community_relay',
                    verified: Boolean(q.verified),
                    isAiSuggestion: Boolean(q.isAiSuggestion || q.evidenceType === 'ai_inference')
                }));
                mergeAnswersIntoCache(cleanSubCode, parsedRecent, 'Cloud-Recent');
                return { count: parsedRecent.length };
            }
        } catch (e) {
            logDebug(`Recent relay refresh note for ${cleanSubCode}: ${e.message}`);
        }
        return { count: 0 };
    }

    async function autoFetchCloudAnswersIfMissing(code) {
        if (!code || code === 'DEFAULT' || code === 'GENERAL') return false;
        try {
            const courseInfo = typeof detectCourseInfo === 'function' ? detectCourseInfo() : null;
            const courseTitle = courseInfo && String(courseInfo.subjectCode || '').toUpperCase() === String(code).toUpperCase()
                ? courseInfo.subjectName || ''
                : '';
            // 1. Check local cache: If answers already exist locally, avoid unnecessary study-guide or network calls
            const existing = getCachedAnswers(code) || [];
            if (existing.length > 0) {
                try {
                    await syncAnswersFromCloud(code, null, courseTitle);
                } catch (error) {
                    logDebug(`Study-guide freshness check note for ${code}: ${error.message}`);
                }
                return true;
            }

            // 2. Fetch from Cloud / GitHub community database
            const res = await syncAnswersFromCloud(code, null, courseTitle);
            if (res && res.count > 0) {
                return true;
            }

            return false;
        } catch (e) {
            logDebug(`autoFetchCloudAnswersIfMissing note for ${code}: ${e.message}`);
            return false;
        }
    }

    function parseIncomingAnswerPayload(payload, defaultSubCode) {
        const incomingSchema = Number(payload && !Array.isArray(payload)
            ? payload.databaseSchema || payload.schemaVersion || 1
            : 1);
        if (Number.isFinite(incomingSchema) && incomingSchema > ANSWER_DB_SCHEMA_VERSION) {
            throw new Error(`Unsupported answer database schema ${incomingSchema}; this toolkit supports schema ${ANSWER_DB_SCHEMA_VERSION}.`);
        }
        let list = [];
        if (Array.isArray(payload)) {
            list = payload;
        } else if (payload && Array.isArray(payload.questions)) {
            list = payload.questions;
        }
        return list.map(q => {
            const ansRaw = q.answer || q.ansRaw || '';
            const sourceStr = q.source || 'db';
            const isDeduced = Boolean(q.deduced);
            return {
                qRaw: q.question || q.qRaw,
                qNorm: normalizeText(q.question || q.qRaw),
                ansRaw,
                ansNorm: normalizeChoice(ansRaw),
                answers: Array.isArray(q.answers) && q.answers.length > 0 ? q.answers : undefined,
                questionType: q.questionType || undefined,
                wrongAnswers: Array.isArray(q.wrongAnswers) ? q.wrongAnswers : [],
                wrongAnswerEvidence: Boolean(q.wrongAnswerEvidence || q.evidenceType === 'moodle_review_elimination'),
                choices: q.choices || [],
                verified: Boolean(ansRaw) && q.verified !== false && String(sourceStr).toLowerCase() !== 'anomaly_demoted' && !isDeduced,
                deduced: isDeduced,
                isAiSuggestion: Boolean(q.isAiSuggestion || q.evidenceType === 'ai_inference'),
                evidenceType: q.evidenceType || '',
                originLabel: q.originLabel || '',
                confirmations: Number(q.confirmations) || 1,
                source: sourceStr,
                brokenKey: Boolean(q.brokenKey || String(sourceStr).toLowerCase() === 'anomaly_demoted'),
                ...(q.lastVerifiedAt ? { lastVerifiedAt: q.lastVerifiedAt } : {}),
                ...(q.lastEvidenceAt ? { lastEvidenceAt: q.lastEvidenceAt } : {}),
                ...(Array.isArray(q.keyHistory) && q.keyHistory.length > 0 ? { keyHistory: q.keyHistory.slice(-5) } : {}),
                ...(Number.isFinite(Number(q.distinctContributors)) && Number(q.distinctContributors) > 0 ? { distinctContributors: Number(q.distinctContributors) } : {})
            };
        });
    }

    // Parse Moodle question grade accurately for arbitrary numbers and decimals (e.g. 1.00 out of 1.00, 3.40 out of 5.00, 2.10 out of 3.00, 0.00 out of 2.00, or 1.00 / 1.00)
    function parseMoodleQuestionGrade(que) {
        let earned = null;
        let max = null;
        const gradeElem = que.querySelector('.info .grade');
        if (gradeElem) {
            const gradeText = gradeElem.innerText || gradeElem.textContent || '';
            const match = gradeText.match(/([0-9]+(?:\.[0-9]+)?)\s*(?:out of|\/)\s*([0-9]+(?:\.[0-9]+)?)/i);
            if (match) {
                earned = parseFloat(match[1]);
                max = parseFloat(match[2]);
            }
        }

        const hasCorrectClass = que.classList.contains('correct');
        const hasIncorrectClass = que.classList.contains('incorrect');
        const hasPartialClass = que.classList.contains('partiallycorrect');

        const isFullMark = Boolean(
            (max !== null && max > 0 && Math.abs(earned - max) < 0.001) ||
            (hasCorrectClass && !hasPartialClass && !hasIncorrectClass)
        );

        const isZeroMark = Boolean(
            (earned !== null && earned === 0) ||
            (hasIncorrectClass && !hasPartialClass && !hasCorrectClass)
        );

        const isPartialMark = Boolean(
            hasPartialClass ||
            (earned !== null && max !== null && earned > 0 && earned < max && Math.abs(earned - max) >= 0.001)
        );

        return { earned, max, isFullMark, isZeroMark, isPartialMark };
    }

    function hasChoiceCheckmark(elem) {
        if (!elem) return false;
        // Priority guard: If choice has an explicit Moodle cross / incorrect marker, it is never a checkmark!
        if (hasChoiceCross(elem)) return false;
        if (elem.classList && (elem.classList.contains('correct') || elem.classList.contains('text-success'))) return true;

        // Clone and strip any toolkit-injected badges so toolkit's own check icons don't trigger false positives
        const clone = elem.cloneNode(true);
        clone.querySelectorAll('[class*="amaes-"], .amaes-verified-badge, .amaes-eliminated-badge, .amaes-active-focus-badge, .amaes-review-status-pill, .amaes-review-outcome-banner, .amaes-matching-row-badge, .amaes-card-btn-container, .amaes-card-ai-drawer, .amaes-web-ai-row, .amaes-que-top-toolbar, .amaes-probability-hint, .amaes-shortans-hint, .amaes-select-hint, .amaes-drag-hint, .amaes-answer-copy-card, .amaes-unanswered-hint, .amaes-broken-key-warning, .amaes-ai-suggested-badge, .amaes-ai-text-badge, .amaes-ai-question-tag').forEach(el => el.remove());

        if (clone.querySelector('.correct, .text-success, .fa-check, .fa-check-circle, .feedbackimage[alt="Correct" i], .feedbackimage[title="Correct" i], img[alt="Correct" i], img[title="Correct" i], img[src*="tick" i], img[src*="correct" i]:not([src*="incorrect" i]), img[src*="check" i], [title="Correct" i], [aria-label="Correct" i], svg[class*="check" i], svg[data-icon="check"], i[data-icon="check"]')) return true;

        const text = (clone.innerText || clone.textContent || '');
        if (/[✓✔]/.test(text)) return true;
        const html = clone.innerHTML || '';
        return /fa-check|alt="Correct"|title="Correct"|aria-label="Correct"|correct\.svg|tick\.svg/i.test(html);
    }

    function hasChoiceCross(elem) {
        if (!elem) return false;
        if (elem.classList && (elem.classList.contains('incorrect') || elem.classList.contains('text-danger'))) return true;

        // Clone and strip any toolkit-injected badges
        const clone = elem.cloneNode(true);
        clone.querySelectorAll('[class*="amaes-"], .amaes-verified-badge, .amaes-eliminated-badge, .amaes-active-focus-badge, .amaes-review-status-pill, .amaes-review-outcome-banner, .amaes-matching-row-badge, .amaes-card-btn-container, .amaes-card-ai-drawer, .amaes-web-ai-row, .amaes-que-top-toolbar, .amaes-probability-hint, .amaes-shortans-hint, .amaes-select-hint, .amaes-drag-hint, .amaes-answer-copy-card, .amaes-unanswered-hint, .amaes-broken-key-warning, .amaes-ai-suggested-badge, .amaes-ai-text-badge, .amaes-ai-question-tag').forEach(el => el.remove());

        if (clone.querySelector('.incorrect, .text-danger, .fa-remove, .fa-times, .fa-close, .fa-times-circle, .feedbackimage[alt*="Incorrect" i], .feedbackimage[title*="Incorrect" i], img[alt*="Incorrect" i], img[title*="Incorrect" i], img[src*="cross" i], img[src*="incorrect" i], [title="Incorrect" i], [aria-label="Incorrect" i], svg[class*="times" i], svg[class*="cross" i], svg[data-icon="times"], i[data-icon="times"]')) return true;

        const text = (clone.innerText || clone.textContent || '');
        if (/[✗✘✕✖]/.test(text)) return true;
        const html = clone.innerHTML || '';
        return /fa-remove|fa-times|fa-close|alt="Incorrect"|title="Incorrect"|aria-label="Incorrect"|incorrect\.svg|cross\.svg/i.test(html);
    }

    function evaluateReviewPageReviewability(rootDoc = document) {
        if (!rootDoc) return { isReviewable: false, reason: 'no_document' };
        const bodyText = (rootDoc.body ? rootDoc.body.innerText : (rootDoc.innerText || '')).toLowerCase();
        if (bodyText.includes('you cannot review this attempt') ||
            bodyText.includes('review is not permitted') ||
            bodyText.includes('review of this attempt is not allowed')) {
            return { isReviewable: false, reason: 'moodle_explicit_restriction' };
        }

        const queList = rootDoc.querySelectorAll('.que');
        if (queList.length === 0) {
            return { isReviewable: false, reason: 'no_questions' };
        }

        let hasGroundTruth = false;
        for (const que of queList) {
            if (que.querySelector('.rightanswer, .outcome .rightanswer')) {
                hasGroundTruth = true;
                break;
            }
            if (hasChoiceCheckmark(que) || hasChoiceCross(que)) {
                hasGroundTruth = true;
                break;
            }
            const gradeInfo = parseMoodleQuestionGrade(que);
            if (gradeInfo.earned !== null && gradeInfo.max !== null && (gradeInfo.isFullMark || gradeInfo.isZeroMark || gradeInfo.isPartialMark)) {
                hasGroundTruth = true;
                break;
            }
        }

        return {
            isReviewable: hasGroundTruth,
            reason: hasGroundTruth ? 'ground_truth_present' : 'feedback_hidden'
        };
    }

    function unwrapSentenceWrappedAnswer(rawAns, questionText = '') {
        const ans = String(rawAns || '').trim();
        if (!ans || ans.length <= 45 || !/\[[^\[\]]+\]/.test(ans)) return ans;
        if (/Array\s*\(\s*\[\d+\]\s*=>/i.test(ans)) return ans;

        const tokens = [];
        const bracketRegex = /\[([^\[\]]+)\]/g;
        let match;
        while ((match = bracketRegex.exec(ans)) !== null) {
            const inner = String(match[1] || '').trim();
            if (!inner) continue;
            if (/^(?:moodle-asset:|image:|dropdown\b|blank\b|___+)/i.test(inner)) continue;
            tokens.push(inner);
        }
        if (tokens.length === 0) return ans;

        const qStr = String(questionText || '');
        const hasBlankMarker = /\[(?:Dropdown|Blank|____)[^\]]*\]|_{3,}/i.test(qStr);
        let overlap = 0;
        if (qStr) {
            const stemWords = ans
                .replace(/\[[^\[\]]+\]/g, ' ')
                .toLowerCase()
                .replace(/[^a-z0-9\s]/g, ' ')
                .split(/\s+/)
                .filter(w => w.length >= 2);
            const qWords = new Set(
                qStr
                    .replace(/\[[^\[\]]+\]|_{2,}/g, ' ')
                    .toLowerCase()
                    .replace(/[^a-z0-9\s]/g, ' ')
                    .split(/\s+/)
                    .filter(w => w.length >= 2)
            );
            if (stemWords.length > 0 && qWords.size > 0) {
                const hits = stemWords.filter(w => qWords.has(w)).length;
                overlap = hits / Math.max(stemWords.length, qWords.size);
            }
        }

        if (hasBlankMarker || overlap >= 0.60) {
            return tokens.join(', ');
        }
        return ans;
    }

    function harvestFromReviewDOM(rootDoc, subCode, quizTitle, courseTitle = '') {
        const queList = rootDoc.querySelectorAll('.que');
        if (queList.length === 0) return { success: false, error: 'No questions found on review page', questions: [] };

        // Reviewability Safety Guard: If feedback and marks are hidden, disable collection!
        const reviewability = evaluateReviewPageReviewability(rootDoc);
        if (!reviewability.isReviewable) {
            return {
                success: false,
                unreviewable: true,
                reason: reviewability.reason,
                error: 'Moodle has hidden answer feedback and marks for this assessment. Answer capture is safely paused.',
                questions: []
            };
        }

        let gradeText = '';
        const gradeRow = rootDoc.querySelector('.quizreviewsummary tr:last-child, .quizreviewsummary .grade');
        if (gradeRow) {
            gradeText = gradeRow.innerText.replace(/\s+/g, ' ').trim();
        }

        const harvested = [];
        let correctCount = 0;
        let eliminatedTotal = 0;

        queList.forEach((que, idx) => {
            const qData = extractQuestionData(que);
            if (!qData || !qData.qText) return;
            const matchingRows = Array.from(que.querySelectorAll('.answer table tr, .answer tr')).filter(row =>
                row.querySelector('select') && row.querySelector('td.text, td:first-child')
            );
            const isMatchingQuestion = matchingRows.length > 0 || qData.questionType === 'match';

            let rightAnswer = '';
            let isVerified = false;
            const wrongAnswers = [];

            // 1. Check for explicit Moodle .rightanswer box (handles both singular and plural answers)
            const rightElem = que.querySelector('.rightanswer, .outcome .rightanswer');
            if (rightElem && !isMatchingQuestion) {
                let raw = cleanDOMToAI(rightElem);
                raw = raw.replace(/^The correct answers? (is|are):?\s*['"]?/i, '').replace(/['"]?\s*$/i, '').trim();
                raw = unwrapSentenceWrappedAnswer(raw, qData.qText);
                if (raw) {
                    rightAnswer = raw;
                    isVerified = true;
                }
            }

            // 2. Extract choices from all input formats (Radio, Checkbox, Text input, Dropdown, Drag & Drop)
            const checkedInputs = que.querySelectorAll('input[type="radio"]:checked, input[type="checkbox"]:checked, input[checked], [aria-checked="true"]');
            const checkedTexts = [];
            checkedInputs.forEach(inp => {
                const row = inp.closest('.answer > div, .answer div.r0, .answer div.r1, .answer fieldset > div, .answer li, .answer tr') || inp.closest('div.r0, div.r1, li, tr');
                const label = (row && row.querySelector('[data-region="answer-label"], label')) || inp.closest('label') || row || inp.parentElement;
                let text = cleanDOMToAI(label);
                text = text.replace(/^[a-zA-Z0-9][.)]\s*/, '').trim();
                if (text && !checkedTexts.some(c => normalizeChoice(c) === normalizeChoice(text))) checkedTexts.push(text);
            });
            if (checkedTexts.length === 0) {
                const selectedRows = que.querySelectorAll('.answer div.correct, .answer div.selected, .answer label.correct, .answer label.selected');
                selectedRows.forEach(row => {
                    const label = row.querySelector('[data-region="answer-label"], label') || row;
                    let text = cleanDOMToAI(label).replace(/^[a-zA-Z0-9][.)]\s*/, '').trim();
                    if (text && !checkedTexts.some(c => normalizeChoice(c) === normalizeChoice(text))) checkedTexts.push(text);
                });
            }

            // Text inputs & textareas (e.g. cloze sentences, short answers)
            const textInputs = que.querySelectorAll('input[type="text"], textarea, input.form-control, input[type="number"], input:not([type="hidden"]):not([type="radio"]):not([type="checkbox"]):not([type="submit"]):not([type="button"]):not([type="reset"])');
            const filledInputTexts = [];
            textInputs.forEach(inp => {
                const val = (inp.value || inp.getAttribute('value') || '').trim();
                if (val) filledInputTexts.push(val);
            });

            // Dropdowns (select elements in matching tables & gapselects)
            const selects = que.querySelectorAll('select');
            const selectedDropdownTexts = [];
            selects.forEach(sel => {
                const opt = sel.options[sel.selectedIndex];
                const optText = (opt && opt.value) ? (opt.text || opt.innerText).trim() : '';
                if (optText && optText !== 'Choose...') {
                    selectedDropdownTexts.push(optText);
                }
            });

            // Drag and drop words into text (ddwtos, ddimageortext, ddmarker)
            const dropZones = que.querySelectorAll('.drop, .dropzone, span.droptarget');
            const placedDropTexts = [];
            dropZones.forEach(dz => {
                const rawDropText = cleanDOMToAI(dz).trim();
                const blankColonMatch = rawDropText.match(/^\[Blank\s*\d+:\s*([^\]]+)\]$/i);
                const placedText = (blankColonMatch ? blankColonMatch[1] : rawDropText.replace(/^\[Blank\s*\d+\]$/i, '')).trim();
                if (placedText && !/^\[Blank/i.test(placedText)) {
                    placedDropTexts.push(placedText);
                }
            });

            // Parse decimal and arbitrary score (1.00 out of 1.00, 3.40 out of 5.00, 2.10 out of 3.00, 0.00 out of 2.00)
            const gradeInfo = parseMoodleQuestionGrade(que);
            const isFullMark = gradeInfo.isFullMark;
            const isZeroMark = gradeInfo.isZeroMark;
            const isPartialMark = gradeInfo.isPartialMark;
            const matchingEvidence = [];

            if (isMatchingQuestion) {
                // Collect all matching option texts from the dropdowns
                const allMatchingOptions = new Set();
                matchingRows.forEach(row => {
                    const select = row.querySelector('select');
                    if (select) {
                        Array.from(select.options || []).forEach(opt => {
                            const optText = (opt.text || opt.innerText || '').trim();
                            if (optText && opt.value && !optText.toLowerCase().includes('choose')) {
                                allMatchingOptions.add(optText);
                            }
                        });
                    }
                });

                // First pass: identify per-row checkmarks, crosses, and full mark states
                const rowAnalyses = [];
                matchingRows.forEach((row, rIdx) => {
                    const promptCell = row.querySelector('td.text, td:first-child');
                    const select = row.querySelector('select');
                    const selectedOption = select && select.selectedIndex >= 0 ? select.options[select.selectedIndex] : null;
                    const selectedAnswer = selectedOption && selectedOption.value && !selectedOption.text.toLowerCase().includes('choose')
                        ? String(selectedOption.text || selectedOption.innerText || '').trim()
                        : '';
                    const prompt = promptCell ? cleanDOMToAI(promptCell).trim() : '';
                    if (!prompt) return;

                    const rowIsWrong = hasChoiceCross(row) || row.classList.contains('incorrect') ||
                        Boolean(row.querySelector('.text-danger, .incorrect'));
                    const rowIsCorrect = !rowIsWrong && (
                        hasChoiceCheckmark(row) || row.classList.contains('correct') ||
                        Boolean(row.querySelector('.text-success, .correct')) || isFullMark
                    );

                    rowAnalyses.push({
                        row,
                        index: idx + 1,
                        rIdx,
                        prompt,
                        selectedAnswer,
                        rowIsCorrect,
                        rowIsWrong,
                        wrongAnswers: rowIsWrong && selectedAnswer ? [selectedAnswer] : [],
                        ansRaw: rowIsCorrect ? selectedAnswer : '',
                        verified: rowIsCorrect
                    });
                });

                // Emit matchingEvidence ONLY for rows explicitly confirmed by Moodle checkmark/full-mark or explicitly marked wrong.
                // Multi-row permutation deduction stays visual-only on the review DOM and is never persisted as verified.
                rowAnalyses.forEach(analysis => {
                    if (!analysis.verified && analysis.wrongAnswers.length === 0) return;
                    const isRowWrong = analysis.rowIsWrong && !analysis.verified;
                    matchingEvidence.push({
                        index: analysis.index,
                        qRaw: analysis.prompt,
                        qNorm: normalizeText(analysis.prompt),
                        ansRaw: analysis.verified ? analysis.ansRaw : '',
                        ansNorm: analysis.verified ? normalizeChoice(analysis.ansRaw) : '',
                        questionType: 'shortanswer',
                        wrongAnswers: normalizeWrongAnswers(analysis.wrongAnswers),
                        choices: Array.from(allMatchingOptions),
                        verified: analysis.verified,
                        deduced: false,
                        evidenceType: isRowWrong ? 'moodle_review_elimination' : 'moodle_review',
                        wrongAnswerEvidence: analysis.wrongAnswers.length > 0,
                        period: (typeof detectTermFromText === 'function' ? detectTermFromText(quizTitle) : '') || 'General',
                        quizTitle,
                        originType: (typeof detectAssessmentOrigin === 'function') ? detectAssessmentOrigin().originType : 'quiz',
                        originLabel: (typeof detectAssessmentOrigin === 'function') ? detectAssessmentOrigin().originLabel : (quizTitle || 'Quiz')
                    });
                });

                matchingEvidence.forEach(item => {
                    if (item.ansRaw) correctCount++;
                    eliminatedTotal += item.wrongAnswers.length;
                    harvested.push(item);
                });
            }

            // Direct per-choice checkmark and cross detection (supports nested fieldsets and all Moodle themes)
            const choiceRows = que.querySelectorAll('.answer > div, .answer div.r0, .answer div.r1, .answer fieldset > div, .answer li, .answer tr, .answer > label');
            const checkmarkedTexts = [];
            const crossedTexts = [];
            choiceRows.forEach(row => {
                if (isMatchingQuestion) return;
                if (row.matches && row.matches('.specificfeedback, .generalfeedback, .numpartscorrect, [class*="amaes-"]')) return;
                if (row.querySelector('.drop, .dropzone, span.droptarget, input[type="text"], select') && !row.querySelector('input[type="radio"], input[type="checkbox"]')) return;
                const label = row.querySelector('[data-region="answer-label"], label') || row;
                let text = cleanDOMToAI(label).replace(/^[a-zA-Z0-9][.)]\s*/, '').trim();
                if (!text) return;
                if (hasChoiceCheckmark(row) || hasChoiceCheckmark(label)) {
                    if (!checkmarkedTexts.some(c => normalizeChoice(c) === normalizeChoice(text))) {
                        checkmarkedTexts.push(text);
                    }
                } else if (hasChoiceCross(row) || hasChoiceCross(label)) {
                    if (!crossedTexts.some(c => normalizeChoice(c) === normalizeChoice(text))) {
                        crossedTexts.push(text);
                    }
                }
            });

            // If checkmarked choices exist and .rightanswer did not already provide the complete key, harvest checkmarked choices as verified
            if (!rightAnswer && checkmarkedTexts.length > 0) {
                rightAnswer = checkmarkedTexts.join(', ');
                isVerified = true;
            }

            // If user got full mark, the selected/entered choice(s) are verified correct!
            let explicitMultiAnswers = null;
            if (!rightAnswer && isFullMark) {
                if (checkedTexts.length > 0) {
                    rightAnswer = checkedTexts.length === 1 ? checkedTexts[0] : checkedTexts.join(', ');
                    if (checkedTexts.length > 1) explicitMultiAnswers = checkedTexts.slice();
                    isVerified = true;
                } else if (filledInputTexts.length >= 1) {
                    rightAnswer = filledInputTexts.length === 1 ? filledInputTexts[0] : filledInputTexts.join(', ');
                    if (filledInputTexts.length > 1) explicitMultiAnswers = filledInputTexts.slice();
                    isVerified = true;
                } else if (selectedDropdownTexts.length >= 1 && !isMatchingQuestion) {
                    rightAnswer = selectedDropdownTexts.length === 1 ? selectedDropdownTexts[0] : selectedDropdownTexts.join(', ');
                    if (selectedDropdownTexts.length > 1) explicitMultiAnswers = selectedDropdownTexts.slice();
                    isVerified = true;
                } else if (placedDropTexts.length >= 1) {
                    rightAnswer = placedDropTexts.length === 1 ? placedDropTexts[0] : placedDropTexts.join(', ');
                    if (placedDropTexts.length > 1) explicitMultiAnswers = placedDropTexts.slice();
                    isVerified = true;
                }
            }

            // Confirmed wrong choices:
            // 1. Explicit red cross choices are always confirmed wrong
            crossedTexts.forEach(txt => {
                const norm = normalizeChoice(txt);
                if (norm && !wrongAnswers.some(w => normalizeChoice(w) === norm)) {
                    wrongAnswers.push(txt);
                }
            });

            // 2. If question was marked INCORRECT (0 marks): the checked/entered choice(s) are confirmed WRONG!
            if (isZeroMark && !isMatchingQuestion) {
                const submittedAnswers = [...checkedTexts, ...filledInputTexts, ...selectedDropdownTexts, ...placedDropTexts];
                submittedAnswers.forEach(txt => {
                    const norm = normalizeChoice(txt);
                    if (norm && !wrongAnswers.some(w => normalizeChoice(w) === norm)) {
                        wrongAnswers.push(txt);
                    }
                });

                // Auto-detect and report anomaly if student failed despite matching a verified candidate or if answer oscillates
                if (typeof detectAndReportQuestionAnomaly === 'function' && submittedAnswers.length > 0) {
                    try {
                        const cachedDb = typeof getCachedAnswers === 'function' ? getCachedAnswers(subCode) : [];
                        const qNorm = normalizeText(qData.qText);
                        const candidate = (cachedDb || []).find(c => {
                            const cText = c.qText || c.question || c.qRaw || '';
                            if (typeof questionTextMatches === 'function') {
                                return questionTextMatches(qData.qText, cText);
                            }
                            const cNorm = normalizeText(cText);
                            return cNorm === qNorm || (cNorm.length > 25 && (cNorm.includes(qNorm) || qNorm.includes(cNorm)));
                        });

                        if (candidate) {
                            const candAns = candidate.answer || candidate.ansRaw || candidate.ansNorm || '';
                            const candNorm = candidate.ansNorm || normalizeChoice(candAns);
                            const candVerified = Boolean(candidate.verified);
                            const matchesSubmitted = submittedAnswers.some(s => {
                                const sNorm = normalizeChoice(s);
                                return sNorm === candNorm || unscriptDigits(sNorm) === unscriptDigits(candNorm);
                            });

                            if (candVerified && matchesSubmitted) {
                                detectAndReportQuestionAnomaly({
                                    anomalyType: 'VERIFIED_ANSWER_FAILED',
                                    subjectCode: subCode,
                                    activityTitle: quizTitle,
                                    questionRaw: qData.qText,
                                    questionNorm: qNorm,
                                    domType: qData.questionType || (typeof identifyQuestionType === 'function' ? identifyQuestionType(que) : 'unknown'),
                                    submittedAnswer: submittedAnswers.join(', '),
                                    markScored: gradeInfo.earned ?? 0,
                                    maxMark: gradeInfo.max ?? 1,
                                    attemptHistory: [...(candidate.wrongAnswers || []), ...wrongAnswers],
                                    dbCandidate: {
                                        answer: candAns,
                                        questionType: candidate.questionType,
                                        verified: candidate.verified,
                                        wrongAnswers: candidate.wrongAnswers || []
                                    }
                                });
                            } else if (Array.isArray(candidate.wrongAnswers) && candidate.wrongAnswers.length > 0) {
                                detectAndReportQuestionAnomaly({
                                    anomalyType: 'ANSWER_OSCILLATION',
                                    subjectCode: subCode,
                                    activityTitle: quizTitle,
                                    questionRaw: qData.qText,
                                    questionNorm: qNorm,
                                    domType: qData.questionType || (typeof identifyQuestionType === 'function' ? identifyQuestionType(que) : 'unknown'),
                                    submittedAnswer: submittedAnswers.join(', '),
                                    markScored: gradeInfo.earned ?? 0,
                                    maxMark: gradeInfo.max ?? 1,
                                    attemptHistory: [...(candidate.wrongAnswers || []), ...wrongAnswers],
                                    dbCandidate: {
                                        answer: candAns,
                                        questionType: candidate.questionType,
                                        verified: candidate.verified,
                                        wrongAnswers: candidate.wrongAnswers || []
                                    }
                                });
                            } else if (matchesSubmitted) {
                                detectAndReportQuestionAnomaly({
                                    anomalyType: 'UNVERIFIED_CHOICE_FAILED',
                                    subjectCode: subCode,
                                    activityTitle: quizTitle,
                                    questionRaw: qData.qText,
                                    questionNorm: qNorm,
                                    domType: qData.questionType || (typeof identifyQuestionType === 'function' ? identifyQuestionType(que) : 'unknown'),
                                    submittedAnswer: submittedAnswers.join(', '),
                                    markScored: gradeInfo.earned ?? 0,
                                    maxMark: gradeInfo.max ?? 1,
                                    attemptHistory: [...(candidate.wrongAnswers || []), ...wrongAnswers],
                                    dbCandidate: {
                                        answer: candAns,
                                        questionType: candidate.questionType,
                                        verified: candidate.verified,
                                        wrongAnswers: candidate.wrongAnswers || []
                                    }
                                });
                            }
                        } else if (submittedAnswers.length > 0) {
                            detectAndReportQuestionAnomaly({
                                anomalyType: 'UNINDEXED_QUESTION_FAILED',
                                subjectCode: subCode,
                                activityTitle: quizTitle,
                                questionRaw: qData.qText,
                                questionNorm: qNorm,
                                domType: qData.questionType || (typeof identifyQuestionType === 'function' ? identifyQuestionType(que) : 'unknown'),
                                submittedAnswer: submittedAnswers.join(', '),
                                markScored: gradeInfo.earned ?? 0,
                                maxMark: gradeInfo.max ?? 1,
                                attemptHistory: wrongAnswers,
                                dbCandidate: null
                            });
                        }
                    } catch (err) {
                        if (typeof logDebug === 'function') logDebug('Review anomaly detection note:', err.message);
                    }
                }
            }

            // Also check Moodle's per-choice incorrect indicators on non-standard containers
            const incorrectChoiceElems = que.querySelectorAll('.answer div.incorrect, .answer tr.incorrect, .answer li.incorrect, .answer .fa-remove, .answer .fa-times, .drop.incorrect');
            incorrectChoiceElems.forEach(el => {
                if (isMatchingQuestion) return;
                let text = '';
                if (el.matches && el.matches('.drop, .dropzone, span.droptarget')) {
                    const rawDropText = cleanDOMToAI(el).trim();
                    const blankColonMatch = rawDropText.match(/^\[Blank\s*\d+:\s*([^\]]+)\]$/i);
                    text = (blankColonMatch ? blankColonMatch[1] : rawDropText.replace(/^\[Blank\s*\d+\]$/i, '')).replace(/^[a-zA-Z0-9][.)]\s*/, '').trim();
                    if (!text) text = String(el.innerText || el.textContent || '').trim();
                } else {
                    const row = el.closest('div.r0, div.r1, tr, li') || el;
                    const label = row.querySelector('[data-region="answer-label"], label') || row;
                    text = cleanDOMToAI(label).replace(/^[a-zA-Z0-9][.)]\s*/, '').trim();
                }
                const norm = normalizeChoice(text);
                if (norm && !wrongAnswers.some(w => normalizeChoice(w) === norm)) {
                    wrongAnswers.push(text);
                }
            });

            // Safety guard: Any verified rightAnswer or checkmarked choice can NEVER be in wrongAnswers!
            const splitSafeRightAnswers = (ansText, isMulti) => {
                const rawStr = String(ansText || '').trim();
                if (!rawStr) return [];
                const parts = typeof splitMultiBlankAnswersSafe === 'function'
                    ? splitMultiBlankAnswersSafe(rawStr)
                    : rawStr.split(/[\n,;|]+/).map(s => s.trim()).filter(Boolean);
                if (isMulti && parts.length === 1 && /\s+and\s+/i.test(rawStr)) {
                    return rawStr.split(/\s+and\s+/i).map(s => s.trim()).filter(Boolean);
                }
                return parts;
            };
            const verifiedSet = new Set(checkmarkedTexts.map(c => normalizeChoice(c)));
            if (rightAnswer) {
                verifiedSet.add(normalizeChoice(rightAnswer));
                splitSafeRightAnswers(rightAnswer, Boolean(qData.isMultiChoice)).forEach(s => verifiedSet.add(normalizeChoice(s)));
            }
            for (let i = wrongAnswers.length - 1; i >= 0; i--) {
                const wNorm = normalizeChoice(wrongAnswers[i]);
                if (verifiedSet.has(wNorm) || verifiedSet.has(unscriptDigits(wNorm))) {
                    wrongAnswers.splice(i, 1);
                }
            }

            if (!isMatchingQuestion && (rightAnswer || wrongAnswers.length > 0)) {
                if (rightAnswer) correctCount++;
                eliminatedTotal += wrongAnswers.length;
                const detectedPeriod = (typeof detectTermFromText === 'function' ? detectTermFromText(quizTitle) : '') || 'General';
                const rightAnswersList = explicitMultiAnswers && explicitMultiAnswers.length > 1
                    ? explicitMultiAnswers
                    : (rightAnswer ? splitSafeRightAnswers(rightAnswer, Boolean(qData.isMultiChoice)) : []);
                harvested.push({
                    index: idx + 1,
                    qRaw: qData.qText,
                    qNorm: normalizeText(qData.qText),
                    ansRaw: rightAnswer,
                    ansNorm: normalizeChoice(rightAnswer),
                    answers: rightAnswersList.length > 1 ? rightAnswersList : undefined,
                    isMultiChoice: Boolean(qData.isMultiChoice),
                    questionType: qData.questionType || (typeof identifyQuestionType === 'function' ? identifyQuestionType(que) : (Array.isArray(qData.choices) && qData.choices.length > 0 ? 'multichoice' : 'shortanswer')),
                    wrongAnswers: normalizeWrongAnswers(wrongAnswers),
                    choices: qData.choices,
                    verified: isVerified,
                    deduced: false,
                    evidenceType: isVerified ? 'moodle_review' :
                        (wrongAnswers.length > 0 ? 'moodle_review_elimination' : 'community_report'),
                    wrongAnswerEvidence: wrongAnswers.length > 0,
                    period: detectedPeriod,
                    quizTitle: quizTitle,
                    originType: (typeof detectAssessmentOrigin === 'function') ? detectAssessmentOrigin().originType : 'quiz',
                    originLabel: (typeof detectAssessmentOrigin === 'function') ? detectAssessmentOrigin().originLabel : (quizTitle || 'Quiz')
                });
            }
        });

        return {
            success: true,
            course: courseTitle || subCode,
            subjectCode: subCode,
            quizTitle,
            gradeText,
            totalQuestions: queList.length,
            harvestedCount: correctCount,
            eliminatedCount: eliminatedTotal,
            questions: harvested
        };
    }

    function harvestReviewAnswers() {
        const courseInfo = detectCourseInfo();
        const subCode = courseInfo.subjectCode || 'GENERAL';
        let quizTitle = courseInfo.currentActivityTitle || 'Quiz Review';
        return harvestFromReviewDOM(document, subCode, quizTitle, courseInfo.fullTitle || subCode);
    }

    function exportAnswersAsJSON(data) {
        const payload = {
            tool: "AMAES Moodle Toolkit",
            version: SCRIPT_VERSION,
            exportedAt: new Date().toISOString(),
            subjectCode: data.subjectCode,
            quizTitle: data.quizTitle,
            grade: data.gradeText,
            totalQuestions: data.totalQuestions,
            answerCount: data.harvestedCount,
            eliminatedCount: data.eliminatedCount || 0,
            questions: data.questions.map(q => ({
                question: q.qRaw,
                answer: q.ansRaw,
                choices: q.choices,
                wrongAnswers: Array.isArray(q.wrongAnswers) ? q.wrongAnswers.map(w => typeof w === 'string' ? w : w.text) : []
            }))
        };
        return JSON.stringify(payload, null, 2);
    }

    // Durable Community Contribution Outbox & Immediate Dispatch
    const RELAY_OUTBOX_STORAGE_KEY = 'amaes_pending_relay_outbox_v1';
    const RELAY_OUTBOX_MAX_BATCHES = 20;
    const RELAY_OUTBOX_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
    const pendingContributionBatches = {};
    const pendingContributionTimers = {};
    const pendingContributionOptions = {};
    const pendingReviewShares = new Set();
    const inFlightOutboxIds = new Set();

    function isAutoCommunityShareEnabled() {
        try {
            return typeof localStorage === 'undefined' ? true : localStorage.getItem('amaes_auto_community_share') !== 'false';
        } catch (_) {
            return true;
        }
    }

    function isValidCommunitySubjectCode(subCode) {
        const clean = String(subCode || '').trim().toUpperCase();
        return Boolean(clean && clean !== 'GENERAL' && clean !== 'DEFAULT' && /^[A-Z0-9_-]{2,16}$/.test(clean));
    }

    function createShortContributionHash(input) {
        const str = String(input || '');
        let hash = 2166136261;
        for (let i = 0; i < str.length; i += 1) {
            hash ^= str.charCodeAt(i);
            hash = Math.imul(hash, 16777619);
        }
        return (hash >>> 0).toString(36);
    }

    function buildCompactContributionId(prefix, seed) {
        const safePrefix = String(prefix || 'contrib').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || 'contrib';
        const hash = createShortContributionHash(seed || `${safePrefix}-${Date.now()}-${Math.random()}`);
        return `${safePrefix}-${hash}`.slice(0, 96);
    }

    function filterShareableQuestions(questions) {
        if (!Array.isArray(questions) || questions.length === 0) return [];
        return questions.filter(q => {
            if (!q) return false;
            const raw = String(q.ansRaw || q.answer || q.correctAnswer || '').trim();
            const hasReviewElimination = q.evidenceType === 'moodle_review_elimination' &&
                Array.isArray(q.wrongAnswers) && q.wrongAnswers.length > 0;
            if (!raw) return hasReviewElimination;
            // Guard: Never contribute composite comma-separated answers or unmapped match parent questions
            if (q.questionType === 'match' && raw.includes(',')) return false;
            // Proven Wrong Guard: If answer was confirmed wrong/eliminated, NEVER share it!
            const norm = normalizeChoice(raw);
            const wrongList = Array.isArray(q.wrongAnswers) ? q.wrongAnswers : [];
            const isProvenWrong = wrongList.some(w => {
                const wNorm = typeof w === 'string' ? normalizeChoice(w) : (w.norm || normalizeChoice(w.text || ''));
                return wNorm === norm || unscriptDigits(wNorm) === unscriptDigits(norm);
            });
            return !isProvenWrong;
        });
    }

    function markReviewShareKeysAccepted(shareKey, shareKeys) {
        if (!shareKey || !Array.isArray(shareKeys) || shareKeys.length === 0) return;
        try {
            let acceptedKeys = [];
            try {
                const raw = (typeof localStorage !== 'undefined' && localStorage.getItem(shareKey)) ||
                    (typeof sessionStorage !== 'undefined' && sessionStorage.getItem(shareKey)) || '[]';
                acceptedKeys = JSON.parse(raw);
                if (!Array.isArray(acceptedKeys)) acceptedKeys = [];
            } catch (_) {
                acceptedKeys = [];
            }
            const acceptedSet = new Set(acceptedKeys);
            shareKeys.forEach(k => acceptedSet.add(k));
            const serializedKeys = JSON.stringify(Array.from(acceptedSet));
            if (typeof localStorage !== 'undefined') localStorage.setItem(shareKey, serializedKeys);
            if (typeof sessionStorage !== 'undefined') sessionStorage.setItem(shareKey, serializedKeys);
        } catch (_) {}
    }

    function cacheCourseRelayRestriction(subCode) {
        const normCode = String(subCode || '').toUpperCase().replace(/[^A-Z0-9_-]/g, '');
        if (!normCode || normCode === 'GENERAL' || normCode === 'DEFAULT') return;
        try {
            if (typeof window !== 'undefined') {
                window.__amaesCourseReviewabilityShared = window.__amaesCourseReviewabilityShared || {};
                window.__amaesCourseReviewabilityShared[normCode] = true;
            }
            if (typeof localStorage !== 'undefined') {
                localStorage.setItem(`amaes_course_reviewability_${normCode}`, JSON.stringify({
                    status: 'restricted-reported',
                    source: 'relay_403',
                    observedAt: Date.now()
                }));
                localStorage.setItem(`amaes_course_reviewability_shared_${normCode}`, JSON.stringify({
                    status: 'restricted-reported',
                    fetchedAt: Date.now()
                }));
                localStorage.setItem(`amaes_relay_share_blocked_${normCode}`, String(Date.now()));
            }
        } catch (_) {}
    }

    function isCourseRelayShareBlocked(subCode) {
        const normCode = String(subCode || '').toUpperCase().replace(/[^A-Z0-9_-]/g, '');
        if (!normCode) return false;
        try {
            if (typeof localStorage !== 'undefined') {
                const blockedAt = Number(localStorage.getItem(`amaes_relay_share_blocked_${normCode}`) || '0');
                if (blockedAt > 0 && Date.now() - blockedAt < 24 * 60 * 60 * 1000) return true;
            }
        } catch (_) {}
        return false;
    }

    function readRelayOutbox() {
        try {
            if (typeof localStorage === 'undefined') return [];
            const raw = localStorage.getItem(RELAY_OUTBOX_STORAGE_KEY);
            if (!raw) return [];
            const parsed = JSON.parse(raw);
            if (!Array.isArray(parsed)) return [];
            const now = Date.now();
            return parsed
                .filter(item => item && item.id && item.subCode && Array.isArray(item.questions) && item.questions.length > 0 &&
                    (!item.createdAt || (now - item.createdAt) < RELAY_OUTBOX_MAX_AGE_MS))
                .slice(-RELAY_OUTBOX_MAX_BATCHES);
        } catch (_) {
            return [];
        }
    }

    function writeRelayOutbox(entries) {
        try {
            if (typeof localStorage === 'undefined') return;
            const now = Date.now();
            const safe = (Array.isArray(entries) ? entries : [])
                .filter(item => item && item.id && item.subCode && Array.isArray(item.questions) && item.questions.length > 0 &&
                    (!item.createdAt || (now - item.createdAt) < RELAY_OUTBOX_MAX_AGE_MS))
                .slice(-RELAY_OUTBOX_MAX_BATCHES);
            if (safe.length === 0) {
                localStorage.removeItem(RELAY_OUTBOX_STORAGE_KEY);
            } else {
                localStorage.setItem(RELAY_OUTBOX_STORAGE_KEY, JSON.stringify(safe));
            }
        } catch (_) {}
    }

    function upsertRelayOutboxEntry(entry) {
        if (!entry || !entry.id) return;
        const list = readRelayOutbox().filter(item => item.id !== entry.id);
        list.push(entry);
        writeRelayOutbox(list);
    }

    function removeRelayOutboxEntry(contributionId) {
        if (!contributionId) return;
        const list = readRelayOutbox().filter(item => item.id !== contributionId);
        writeRelayOutbox(list);
    }

    async function submitCommunityContributionNow(subCode, questions, options = {}) {
        if (!isAutoCommunityShareEnabled()) return { success: false, skipped: 'opt_out' };
        if (!isValidCommunitySubjectCode(subCode)) return { success: false, skipped: 'invalid_subject' };
        if (isCourseRelayShareBlocked(subCode)) return { success: false, skipped: 'course_restricted' };

        const validQuestions = filterShareableQuestions(questions);
        if (validQuestions.length === 0) return { success: false, skipped: 'empty' };

        const seed = `${subCode}:${options.source || 'auto'}:${validQuestions.length}:${validQuestions[0]?.qNorm || validQuestions[0]?.qRaw || ''}`;
        const contributionId = options.contributionId
            ? String(options.contributionId).slice(0, 96)
            : buildCompactContributionId(`${options.source || 'contrib'}-${subCode}`, seed);

        const entryOptions = {
            source: options.source || 'auto_harvester',
            evidenceType: options.evidenceType || (options.source === 'review_screen' ? 'moodle_review' : 'community_report'),
            subjectName: options.subjectName || undefined,
            shareKey: options.shareKey || undefined,
            shareKeys: Array.isArray(options.shareKeys) ? options.shareKeys : undefined
        };

        upsertRelayOutboxEntry({
            id: contributionId,
            subCode: String(subCode).trim().toUpperCase(),
            questions: validQuestions,
            options: entryOptions,
            createdAt: Date.now(),
            attempts: 0,
            lastAttemptAt: 0
        });

        if (inFlightOutboxIds.has(contributionId)) {
            return { success: false, inFlight: true, contributionId };
        }
        inFlightOutboxIds.add(contributionId);
        try {
            const result = await dispatchCommunityContribution(subCode, validQuestions, {
                ...options,
                ...entryOptions,
                contributionId
            });
            if (result && result.success && String(result.mode).startsWith('relay')) {
                removeRelayOutboxEntry(contributionId);
                markReviewShareKeysAccepted(entryOptions.shareKey, entryOptions.shareKeys);
            }
            return result;
        } catch (err) {
            if (err && err.nonRetryable) {
                removeRelayOutboxEntry(contributionId);
            } else {
                const list = readRelayOutbox().map(item =>
                    item.id === contributionId
                        ? { ...item, attempts: (item.attempts || 0) + 1, lastAttemptAt: Date.now() }
                        : item
                );
                writeRelayOutbox(list);
            }
            throw err;
        } finally {
            inFlightOutboxIds.delete(contributionId);
        }
    }

    async function flushRelayOutbox(opts = {}) {
        if (!isAutoCommunityShareEnabled()) return { flushed: 0, skipped: 'opt_out' };

        // Move any pending debounced in-memory batches into durable outbox before flushing
        Object.keys(pendingContributionBatches).forEach(code => {
            if (pendingContributionTimers[code]) {
                clearTimeout(pendingContributionTimers[code]);
                delete pendingContributionTimers[code];
            }
            const batchMap = pendingContributionBatches[code];
            const batchOpts = pendingContributionOptions[code] || {};
            delete pendingContributionBatches[code];
            delete pendingContributionOptions[code];
            if (!batchMap || batchMap.size === 0 || !isValidCommunitySubjectCode(code)) return;
            const qs = filterShareableQuestions(Array.from(batchMap.values()));
            if (qs.length === 0) return;
            const cid = buildCompactContributionId(`${batchOpts.source || 'batch'}-${code}`, `${code}:${qs.length}:${qs[0]?.qNorm || ''}`);
            upsertRelayOutboxEntry({
                id: cid,
                subCode: String(code).trim().toUpperCase(),
                questions: qs,
                options: {
                    source: batchOpts.source || 'auto_harvester',
                    evidenceType: batchOpts.evidenceType || (batchOpts.source === 'review_screen' ? 'moodle_review' : 'community_report'),
                    subjectName: batchOpts.subjectName || undefined
                },
                createdAt: Date.now(),
                attempts: 0,
                lastAttemptAt: 0
            });
        });

        const entries = readRelayOutbox();
        if (entries.length === 0) return { flushed: 0 };

        let flushedCount = 0;
        for (const entry of entries) {
            if (!isAutoCommunityShareEnabled()) break;
            if (!isValidCommunitySubjectCode(entry.subCode) || isCourseRelayShareBlocked(entry.subCode)) {
                removeRelayOutboxEntry(entry.id);
                continue;
            }
            if (inFlightOutboxIds.has(entry.id)) continue;
            inFlightOutboxIds.add(entry.id);
            try {
                const res = await dispatchCommunityContribution(entry.subCode, entry.questions, {
                    ...(entry.options || {}),
                    contributionId: entry.id,
                    isUnload: Boolean(opts.isUnload)
                });
                if (res && res.success && String(res.mode).startsWith('relay')) {
                    removeRelayOutboxEntry(entry.id);
                    markReviewShareKeysAccepted(entry.options?.shareKey, entry.options?.shareKeys);
                    flushedCount += 1;
                }
            } catch (err) {
                if (err && err.nonRetryable) {
                    removeRelayOutboxEntry(entry.id);
                } else {
                    const updated = readRelayOutbox().map(item =>
                        item.id === entry.id
                            ? { ...item, attempts: (item.attempts || 0) + 1, lastAttemptAt: Date.now() }
                            : item
                    );
                    writeRelayOutbox(updated);
                }
            } finally {
                inFlightOutboxIds.delete(entry.id);
            }
        }
        return { flushed: flushedCount };
    }

    function bindRelayFlushLifecycle() {
        if (typeof window === 'undefined' || window.__amaesRelayLifecycleBound) return;
        window.__amaesRelayLifecycleBound = true;
        window.addEventListener('pagehide', () => {
            if (isAutoCommunityShareEnabled()) {
                flushRelayOutbox({ isUnload: true }).catch(() => {});
            }
        });
        if (typeof document !== 'undefined') {
            document.addEventListener('visibilitychange', () => {
                if (document.visibilityState === 'hidden' && isAutoCommunityShareEnabled()) {
                    flushRelayOutbox({ isUnload: true }).catch(() => {});
                }
            });
        }
    }

    function queueCommunityContribution(subCode, questions, options = {}) {
        bindRelayFlushLifecycle();
        if (!isAutoCommunityShareEnabled()) return;
        if (!isValidCommunitySubjectCode(subCode)) return;
        const validQuestions = filterShareableQuestions(questions);
        if (validQuestions.length === 0) return;

        if (!pendingContributionBatches[subCode]) {
            pendingContributionBatches[subCode] = new Map();
        }
        pendingContributionOptions[subCode] = { ...(pendingContributionOptions[subCode] || {}), ...options };

        validQuestions.forEach(q => {
            const key = (typeof getQuestionIdentity === 'function' ? getQuestionIdentity(q) : null) ||
                        normalizeText(q.qRaw || q.question || "");
            if (key) {
                pendingContributionBatches[subCode].set(key, q);
            }
        });

        if (pendingContributionTimers[subCode]) {
            clearTimeout(pendingContributionTimers[subCode]);
        }

        if (options.immediate) {
            flushCommunityContributions(subCode, options)
                .catch(error => logDebug(`Community contribution flush note: ${error.message}`));
            return;
        }

        // Fast 2-second debounce for background deltas; pagehide/visibilitychange flushes immediately if navigating
        pendingContributionTimers[subCode] = setTimeout(() => {
            flushCommunityContributions(subCode, options)
                .catch(error => logDebug(`Community contribution queue note: ${error.message}`));
        }, 2000);
    }

    async function flushCommunityContributions(subCode, options = {}) {
        if (pendingContributionTimers[subCode]) {
            clearTimeout(pendingContributionTimers[subCode]);
            delete pendingContributionTimers[subCode];
        }
        const batchMap = pendingContributionBatches[subCode];
        const savedOpts = pendingContributionOptions[subCode] || {};
        delete pendingContributionBatches[subCode];
        delete pendingContributionOptions[subCode];
        if (!isAutoCommunityShareEnabled() || !isValidCommunitySubjectCode(subCode)) return;
        if (!batchMap || batchMap.size === 0) return;
        const questionsToFlush = Array.from(batchMap.values());
        return submitCommunityContributionNow(subCode, questionsToFlush, { ...savedOpts, ...options });
    }

    // Dispatch Community Contribution silently in background
    async function dispatchCommunityContribution(subCode, questions, options = {}) {
        if (!isAutoCommunityShareEnabled()) return { success: false, skipped: 'opt_out' };
        if (!isValidCommunitySubjectCode(subCode)) return { success: false, skipped: 'invalid_subject' };
        if (!questions || questions.length === 0) return;
        const validQuestions = filterShareableQuestions(questions);
        if (validQuestions.length === 0) return;
        const rawCid = options.contributionId || buildCompactContributionId(`${options.source || 'contrib'}-${subCode}`, `${Date.now()}-${Math.random()}`);
        const contributionId = String(rawCid).slice(0, 96);
        const evidenceType = options.evidenceType || (options.source === 'review_screen' ? 'moodle_review' : 'community_report');

        const detectedCourse = (typeof detectCourseInfo === 'function') ? detectCourseInfo() : null;
        const resolvedName = options.subjectName ||
            (detectedCourse && (detectedCourse.subjectCode === subCode || detectedCourse.code === subCode) && detectedCourse.subjectName) ||
            resolveKnownCourseName(subCode) ||
            subCode;

        const payload = {
            subjectCode: subCode,
            subjectName: resolvedName,
            clientVersion: SCRIPT_VERSION.replace(/^v/i, ''),
            databaseSchema: ANSWER_DB_SCHEMA_VERSION,
            totalQuestions: validQuestions.length,
            source: options.source || "auto_harvester",
            evidenceType,
            contributionId,
            contributorId: getAnonymousContributorId(),
            submittedAt: new Date().toISOString(),
            questions: validQuestions.map(q => ({
                question: q.qRaw || q.question || "",
                answer: q.ansRaw || q.answer || "",
                ...(Array.isArray(q.answers) && q.answers.length > 0 ? { answers: q.answers } : {}),
                ...(typeof q.isMultiChoice === 'boolean' ? { isMultiChoice: q.isMultiChoice } : {}),
                choices: q.choices || [],
                wrongAnswers: Array.isArray(q.wrongAnswers) ? q.wrongAnswers.map(w => typeof w === 'string' ? w : w.text) : [],
                wrongAnswerEvidence: Boolean(q.wrongAnswerEvidence || q.evidenceType === 'moodle_review_elimination'),
                verified: Boolean(q.verified),
                isAiSuggestion: Boolean(q.isAiSuggestion || (q.source && String(q.source).toLowerCase().includes('gemini'))),
                source: q.source || options.source || "auto_harvester",
                evidenceType: q.evidenceType || (q.isAiSuggestion || (q.source && String(q.source).toLowerCase().includes('gemini')) ? 'ai_inference' : evidenceType),
                originType: q.originType || (typeof detectAssessmentOrigin === 'function' ? detectAssessmentOrigin().originType : 'quiz'),
                originLabel: q.originLabel || q.quizTitle || (typeof detectAssessmentOrigin === 'function' ? detectAssessmentOrigin().originLabel : 'Quiz')
            }))
        };

        logDebug(`Dispatching ${validQuestions.length} answer/evidence records to community relay...`);

        function buildRelayError(status, rawText) {
            let parsed = {};
            try {
                parsed = JSON.parse(rawText || '{}') || {};
            } catch (_) {}

            if (status === 426) {
                const reqVer = parsed.minimumVersion || parsed.minVersion || 'the latest version';
                showToast(`Update AMAES Toolkit to v${reqVer} to share answers.`, 7000);
                setLog(`Toolkit update required before community sharing. <a href="${SCRIPT_RAW_URL}" target="_blank">Install update</a>.`, "var(--accent-amber)");
                const err = new Error('Update required before community sharing.');
                err.status = 426;
                return err;
            }
            if (status === 403 && parsed.code === 'course_reviewability_restricted') {
                cacheCourseRelayRestriction(subCode);
                const err = new Error(parsed.error || `Answer sharing is restricted for ${subCode}.`);
                err.status = 403;
                err.code = 'course_reviewability_restricted';
                err.nonRetryable = true;
                return err;
            }
            if (status === 400) {
                const err = new Error(parsed.error || 'Community relay rejected malformed submission (400).');
                err.status = 400;
                err.nonRetryable = true;
                return err;
            }
            const err = new Error(parsed.error || `Community relay rejected the submission (${status}).`);
            err.status = status;
            return err;
        }

        if (communityRelayUrl) {
            const gmReq = (typeof GM_xmlhttpRequest !== 'undefined') ? GM_xmlhttpRequest :
                          (typeof GM !== 'undefined' && GM.xmlHttpRequest) ? GM.xmlHttpRequest : null;
            const serializedBody = JSON.stringify(payload);

            if (gmReq) {
                return new Promise((resolve, reject) => {
                    gmReq({
                        method: 'POST',
                        url: communityRelayUrl,
                        timeout: 15_000,
                        headers: {
                            'Content-Type': 'application/json',
                            'X-AMAES-Client-Version': SCRIPT_VERSION.replace(/^v/i, '')
                        },
                        data: serializedBody,
                        onload: (res) => {
                            if (res.status >= 200 && res.status < 300) {
                                showToast(`Auto-shared ${validQuestions.length} answer/evidence records to Global Database!`);
                                setLog(`Shared <b>${validQuestions.length}</b> evidence records to Global Database via relay.`, "var(--accent-green)");
                                resolve({ success: true, mode: 'relay_gm', count: validQuestions.length, contributionId });
                            } else {
                                reject(buildRelayError(res.status, res.responseText || ''));
                            }
                        },
                        onerror: (err) => {
                            reject(new Error(`Community relay request failed: ${err && err.error ? err.error : 'network error'}.`));
                        },
                        ontimeout: () => {
                            reject(new Error('Community relay request timed out.'));
                        }
                    });
                });
            } else {
                const bodyBytes = typeof TextEncoder !== 'undefined'
                    ? new TextEncoder().encode(serializedBody).length
                    : serializedBody.length;
                const fetchInit = {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'X-AMAES-Client-Version': SCRIPT_VERSION.replace(/^v/i, '')
                    },
                    body: serializedBody
                };
                if (bodyBytes < 60 * 1024) {
                    fetchInit.keepalive = true;
                }
                const resp = await fetch(communityRelayUrl, fetchInit);
                if (!resp.ok) {
                    const errText = await resp.text().catch(() => '');
                    throw buildRelayError(resp.status, errText);
                }
                showToast(`Auto-shared ${validQuestions.length} answer/evidence records to Global Database!`);
                setLog(`Shared <b>${validQuestions.length}</b> evidence records to Global Database via relay.`, "var(--accent-green)");
                return { success: true, mode: 'relay', count: validQuestions.length, contributionId };
            }
        }

        throw new Error('Community relay is not configured; the review remains saved only in local storage.');
    }

    // Background Grades Report Answer Harvester
    let isHarvestingInProgress = false;

    async function harvestQuizzesFromGradesDoc(gradesDoc, targetSubCode, courseTitle, statusCallback) {
        let subCode = targetSubCode;

        const table = gradesDoc.querySelector('.user-grade, table[summary="User report"], .generaltable');
        if (!table) {
            return { success: false, error: 'No grade table found', count: 0 };
        }

        if (!subCode || subCode === 'DEFAULT' || subCode === 'GENERAL') {
            const catHeaders = table.querySelectorAll('th.category, tr.category, h2, h3, .cat_1');
            for (const h of catHeaders) {
                const m = (h.innerText || '').match(/(?:UGRD-|UGRD_)?([A-Z]{2,6}\d{3,4}[A-Z]?)/i);
                if (m) {
                    subCode = m[1].toUpperCase();
                    break;
                }
            }
        }
        if (!subCode || subCode === 'DEFAULT') {
            subCode = 'GENERAL';
        }

        // Scan all candidate rows across document or tables
        const candidateRows = Array.from(gradesDoc.querySelectorAll('.user-grade tr, .generaltable tr, table.table tr, tr'));
        const completedQuizzes = [];
        const seenUrls = new Set();

        candidateRows.forEach(r => {
            const quizLink = r.querySelector('a[href*="/mod/quiz/"], a[href*="quiz"], a.gradeitemheader')
                          || r.querySelector('.column-itemname a, th a, td:first-child a');
            if (!quizLink) return;

            const href = quizLink.getAttribute('href') || quizLink.href || '';
            const rawTitle = quizLink.innerText.trim();
            if (!rawTitle || (!href.includes('quiz') && !r.innerText.toLowerCase().includes('quiz'))) return;

            // Prevent empty or unattempted rows
            const rowText = r.innerText || '';
            if (rowText.includes('( Empty )') || rowText.includes('(Empty)') || rowText.includes('( empty )')) return;

            let fullQuizUrl = '';
            try {
                fullQuizUrl = new URL(href, window.location.origin).href;
            } catch (e) {
                fullQuizUrl = href;
            }
            if (!fullQuizUrl || seenUrls.has(fullQuizUrl)) return;

            // Determine if the quiz has a completed grade
            const gradeCell = r.querySelector('.column-grade, [headers*="grade"], td.grade');
            const pctCell = r.querySelector('.column-percentage, [headers*="percentage"]');

            let hasGrade = false;
            let gradeStr = '';

            if (gradeCell) {
                const gText = gradeCell.innerText.trim();
                if (gText && gText !== '-' && gText !== '–' && /\d/.test(gText)) {
                    hasGrade = true;
                    gradeStr = gText;
                }
            }

            if (!hasGrade && pctCell) {
                const pText = pctCell.innerText.trim();
                if (pText && pText !== '-' && pText !== '–' && !pText.includes('0.00') && /\d/.test(pText)) {
                    hasGrade = true;
                    gradeStr = pText;
                }
            }

            if (!hasGrade) {
                const cells = Array.from(r.querySelectorAll('td, th'));
                for (const c of cells) {
                    if (c.contains(quizLink)) continue;
                    const txt = c.innerText.trim();
                    if (txt && txt !== '-' && txt !== '–' && !txt.includes('( Empty )') && !txt.includes('0.00 %') && !txt.startsWith('0-') && !txt.startsWith('0–') && /\b\d+(\.\d+)?\b/.test(txt)) {
                        hasGrade = true;
                        gradeStr = txt;
                        break;
                    }
                }
            }

            if (hasGrade) {
                seenUrls.add(fullQuizUrl);
                const cleanTitle = rawTitle.replace(/^QUIZ\s+/i, '').replace(/\s+/g, ' ').trim();
                completedQuizzes.push({
                    title: cleanTitle || rawTitle,
                    url: fullQuizUrl,
                    grade: gradeStr
                });
            }
        });

        if (completedQuizzes.length === 0) {
            return { success: false, count: 0, quizzes: 0, subCode };
        }

        let totalHarvested = 0;
        let allQuestions = [];

        for (let i = 0; i < completedQuizzes.length; i++) {
            const qz = completedQuizzes[i];
            if (statusCallback) statusCallback(i + 1, completedQuizzes.length, qz.title);
            setLog(`[${i + 1}/${completedQuizzes.length}] Opening <b>${qz.title}</b> (${subCode} Score: ${qz.grade})...`, "var(--accent-cyan)", `Harvesting verified answer key`);

            try {
                const viewResp = await fetch(qz.url);
                if (!viewResp.ok) continue;
                const viewHtml = await viewResp.text();
                const viewDoc = new DOMParser().parseFromString(viewHtml, 'text/html');

                const reviewLinks = Array.from(viewDoc.querySelectorAll(
                    'a[href*="review.php"], a[href*="/mod/quiz/review.php"], a[href*="/mod/quiz/attempt.php"][href*="review"]'
                ));
                // Some Moodle themes put the review URL directly in the grade row.
                if (reviewLinks.length === 0 && /\/mod\/quiz\/review\.php/i.test(qz.url)) {
                    reviewLinks.push({ getAttribute: () => qz.url, href: qz.url });
                }
                if (reviewLinks.length === 0) continue;

                const seenReviewUrls = new Set();
                const reviewQueue = reviewLinks.map(rLink => {
                    const raw = rLink.getAttribute('href') || rLink.href;
                    return raw ? new URL(raw, qz.url).href : '';
                }).filter(Boolean);

                // Some Moodle themes ignore showall=1, so keep a queue for
                // pagination links discovered in each fetched review page.
                for (let queueIndex = 0; queueIndex < reviewQueue.length; queueIndex++) {
                    const queuedUrl = reviewQueue[queueIndex];
                    const rLink = { getAttribute: () => queuedUrl, href: queuedUrl };
                    const rawHref = rLink.getAttribute('href') || rLink.href;
                    if (!rawHref) continue;

                    let reviewUrl = '';
                    try {
                        reviewUrl = new URL(rawHref, qz.url).href;
                    } catch (e) {
                        reviewUrl = rawHref;
                    }

                    const reviewUrlObj = new URL(reviewUrl, qz.url);
                    reviewUrlObj.searchParams.set('showall', '1');
                    reviewUrl = reviewUrlObj.href;

                    if (seenReviewUrls.has(reviewUrl)) continue;
                    seenReviewUrls.add(reviewUrl);

                    const reviewResp = await fetch(reviewUrl);
                    if (!reviewResp.ok) continue;
                    const reviewHtml = await reviewResp.text();
                    const reviewDoc = new DOMParser().parseFromString(reviewHtml, 'text/html');

                    const res = harvestFromReviewDOM(reviewDoc, subCode, qz.title, courseTitle || subCode);
                    if (res.success && res.questions.length > 0) {
                        const knownQuestionKeys = new Set(allQuestions.map(getQuestionIdentity));
                        res.questions.forEach(question => {
                            if (!question.qNorm) return;
                            const questionKey = getQuestionIdentity(question);
                            if (knownQuestionKeys.has(questionKey)) return;
                            knownQuestionKeys.add(questionKey);
                            allQuestions.push(question);
                            totalHarvested += question.ansRaw ? 1 : 0;
                        });
                    }

                    // If showall is ignored, enqueue every review page link
                    // found in the fetched document.
                    reviewDoc.querySelectorAll('a[href*="review.php"], a[href*="/mod/quiz/review.php"]').forEach(pageLink => {
                        const href = pageLink.getAttribute('href') || pageLink.href;
                        if (!href) return;
                        const pageUrl = new URL(href, qz.url);
                        pageUrl.searchParams.delete('showall');
                        const pageHref = pageUrl.href;
                        if (!reviewQueue.includes(pageHref)) reviewQueue.push(pageHref);
                    });
                }
            } catch (err) {
                console.warn(`Error harvesting ${qz.title}:`, err);
            }
        }

        if (allQuestions.length > 0) {
            mergeAnswersIntoCache(subCode, allQuestions, 'Grades-Harvester');
            if (isAutoCommunityShareEnabled() && isValidCommunitySubjectCode(subCode)) {
                submitCommunityContributionNow(subCode, allQuestions, {
                    source: 'review_screen',
                    evidenceType: 'moodle_review'
                }).catch(() => {});
            }
            return { success: true, count: totalHarvested, quizzes: completedQuizzes.length, subCode };
        }

        return { success: false, count: 0, quizzes: completedQuizzes.length, subCode };
    }

    async function batchHarvestCourseReviews(targetCourseId, targetSubCode, statusCallback, isBackground = true) {
        if (isHarvestingInProgress) {
            if (!isBackground) showToast("Answer collection is already running in background...", 2500);
            return { success: false, inProgress: true };
        }
        isHarvestingInProgress = true;

        try {
            const courseInfo = typeof detectCourseInfo === 'function' ? detectCourseInfo() : {};
            const subCode = targetSubCode || courseInfo.subjectCode || 'GENERAL';
            const courseId = targetCourseId || courseInfo.courseId || new URLSearchParams(window.location.search).get('id') || '';

            setLog(`<b>Auto-Harvest:</b> Background review scanner inspecting <b>${escapeHtml(subCode)}</b>...`, "var(--accent-blue)");
            if (!isBackground) showToast(`Scanning reviews for ${subCode}...`, 2500);

            // 1. Gather all quiz links from course page DOM and/or grade report
            const quizLinksMap = new Map();
            document.querySelectorAll('a[href*="/mod/quiz/view.php"], a[href*="/mod/quiz/"]').forEach(a => {
                const href = a.getAttribute('href') || a.href;
                if (!href || href.includes('attempt.php')) return;
                try {
                    const fullUrl = new URL(href, window.location.origin).href;
                    const title = (a.innerText || '').trim() || 'Quiz';
                    if (!quizLinksMap.has(fullUrl)) quizLinksMap.set(fullUrl, title);
                } catch (_) {}
            });

            // Fallback/enrichment: also scan Grade Report if available
            let singleGradesUrl = null;
            const gradesLink = document.querySelector('a[href*="/grade/report/user/index.php"]');
            if (gradesLink && gradesLink.href) {
                singleGradesUrl = gradesLink.href;
            } else if (courseId) {
                singleGradesUrl = `${window.location.origin}${getSemesterBasePath()}grade/report/user/index.php?id=${courseId}`;
            }

            if (singleGradesUrl) {
                try {
                    const gResp = await fetch(singleGradesUrl);
                    if (gResp.ok) {
                        const gHtml = await gResp.text();
                        const gDoc = new DOMParser().parseFromString(gHtml, 'text/html');
                        gDoc.querySelectorAll('a[href*="/mod/quiz/view.php"], a[href*="/mod/quiz/"]').forEach(a => {
                            const href = a.getAttribute('href') || a.href;
                            if (!href || href.includes('attempt.php')) return;
                            try {
                                const fullUrl = new URL(href, window.location.origin).href;
                                const title = (a.innerText || '').trim() || 'Quiz';
                                if (!quizLinksMap.has(fullUrl)) quizLinksMap.set(fullUrl, title);
                            } catch (_) {}
                        });
                    }
                } catch (_) {}
            }

            const quizList = Array.from(quizLinksMap.entries()).map(([url, title]) => ({ url, title }));
            if (quizList.length === 0) {
                if (!isBackground) showToast(`No quiz links found for ${subCode}.`);
                setLog(`Auto-Harvest: No quiz links found for <b>${escapeHtml(subCode)}</b>.`, "var(--accent-amber)");
                return { success: false, count: 0, quizzes: 0 };
            }

            // 2. Discover review links for each quiz
            const reviewUrlsToHarvest = [];
            const seenReviewUrls = new Set();

            for (let i = 0; i < quizList.length; i++) {
                const qz = quizList[i];
                if (statusCallback) statusCallback(i + 1, quizList.length, `Checking ${qz.title}`);

                try {
                    const qResp = await fetch(qz.url);
                    if (!qResp.ok) continue;
                    const qHtml = await qResp.text();
                    const qDoc = new DOMParser().parseFromString(qHtml, 'text/html');

                    qDoc.querySelectorAll('a[href*="review.php"], a[href*="/mod/quiz/review.php"]').forEach(rLink => {
                        const raw = rLink.getAttribute('href') || rLink.href;
                        if (!raw) return;
                        try {
                            const rUrl = new URL(raw, qz.url);
                            rUrl.searchParams.set('showall', '1');
                            const finalUrl = rUrl.href;
                            if (!seenReviewUrls.has(finalUrl)) {
                                seenReviewUrls.add(finalUrl);
                                reviewUrlsToHarvest.push({ url: finalUrl, title: qz.title });
                            }
                        } catch (_) {}
                    });
                } catch (err) {
                    console.warn(`Error inspecting quiz landing ${qz.url}:`, err);
                }
            }

            if (reviewUrlsToHarvest.length === 0) {
                if (!isBackground) showToast("No completed review attempts available for this course.");
                setLog(`Auto-Harvest: No completed review attempts available for <b>${escapeHtml(subCode)}</b>.`, "var(--accent-amber)");
                return { success: false, count: 0, reviews: 0 };
            }

            setLog(`Auto-Harvest: Found <b>${reviewUrlsToHarvest.length} review attempt(s)</b>. Extracting verified answers in background...`, "var(--accent-cyan)");
            if (!isBackground) showToast(`Harvesting ${reviewUrlsToHarvest.length} review attempt(s)...`, 3000);

            // 3. Fetch each review page and extract answers
            let totalHarvested = 0;
            const allQuestions = [];
            const knownQuestionKeys = new Set();

            for (let rIdx = 0; rIdx < reviewUrlsToHarvest.length; rIdx++) {
                const rev = reviewUrlsToHarvest[rIdx];
                if (statusCallback) statusCallback(rIdx + 1, reviewUrlsToHarvest.length, `Harvesting: ${rev.title}`);
                setLog(`[${rIdx + 1}/${reviewUrlsToHarvest.length}] Harvesting <b>${escapeHtml(rev.title)}</b>...`, "var(--accent-cyan)");

                try {
                    const revResp = await fetch(rev.url);
                    if (!revResp.ok) continue;
                    const revHtml = await revResp.text();
                    const revDoc = new DOMParser().parseFromString(revHtml, 'text/html');

                    const res = harvestFromReviewDOM(revDoc, subCode, rev.title, courseInfo.fullTitle || subCode);
                    if (res.success && res.questions && res.questions.length > 0) {
                        res.questions.forEach(q => {
                            if (!q.qNorm) return;
                            const qKey = getQuestionIdentity(q);
                            if (knownQuestionKeys.has(qKey)) return;
                            knownQuestionKeys.add(qKey);
                            allQuestions.push(q);
                            totalHarvested += q.ansRaw ? 1 : 0;
                        });
                    }
                } catch (err) {
                    console.warn(`Error harvesting review ${rev.url}:`, err);
                }
            }

            if (allQuestions.length > 0) {
                mergeAnswersIntoCache(subCode, allQuestions, 'Batch-Course-Harvester');
                if (isAutoCommunityShareEnabled() && isValidCommunitySubjectCode(subCode)) {
                    submitCommunityContributionNow(subCode, allQuestions, {
                        source: 'review_screen',
                        evidenceType: 'moodle_review'
                    }).catch(() => {});
                }
                setLog(`Auto-Harvest Complete: Saved <b>${totalHarvested} verified answers</b> from ${reviewUrlsToHarvest.length} review(s) into <b>${escapeHtml(subCode)}</b>.`, "var(--accent-green)");
                showToast(`Auto-Harvest: Saved ${totalHarvested} verified answers into ${subCode} database!`, 4000);

                if (typeof injectCourseConfidenceCard === 'function') {
                    injectCourseConfidenceCard();
                }
                if (typeof syncAutoQuizUI === 'function') {
                    syncAutoQuizUI();
                }
                return { success: true, count: totalHarvested, reviews: reviewUrlsToHarvest.length, subCode };
            } else {
                setLog(`Auto-Harvest finished. No new verified answers found in <b>${reviewUrlsToHarvest.length} review(s)</b>.`, "var(--accent-amber)");
                if (!isBackground) showToast("All reviews checked, no new answers to harvest.");
                return { success: false, count: 0, reviews: reviewUrlsToHarvest.length, subCode };
            }
        } catch (e) {
            setLog(`Auto-Harvest error: ${e.message}`, "var(--accent-pink)");
            if (!isBackground) showToast("Batch harvest failed: " + e.message);
            return { success: false, error: e.message };
        } finally {
            isHarvestingInProgress = false;
        }
    }

    async function executeGradesHarvester(statusCallback) {
        if (isHarvestingInProgress) {
            showToast("Answer collection is already running in background...", 2500);
            return { success: false, inProgress: true };
        }
        isHarvestingInProgress = true;

        try {
            const isDirectGradesPage = window.location.pathname.includes('/grade/report/user/index.php');
            const isDashboard = window.location.pathname.includes('/my/') || window.location.pathname.includes('courses.php');
            const courseInfo = detectCourseInfo();

            // Scenario 1: Directly on a Grade Report page
            if (isDirectGradesPage) {
                setLog("Scanning current Grade Report for completed quizzes...", "var(--accent-blue)", "Analyzing grade items");
                const res = await harvestQuizzesFromGradesDoc(document, courseInfo.subjectCode, courseInfo.fullTitle, statusCallback);
                if (res.success && res.count > 0) {
                    setLog(`Collection Complete! Loaded <b>${res.count}</b> verified answers into <b>${res.subCode}</b> DB.`, "var(--accent-green)", "Saved to local database");
                    showToast(`Collected ${res.count} verified answers! Saved to database.`, 4000);
                    syncAutoQuizUI();
                    return res;
                } else {
                    setLog("Grade report scan finished. No accessible reviews found or already cached.", "var(--accent-amber)", "Reviews may be restricted by instructor");
                    showToast("No new answers collected from this grade report.");
                    return res;
                }
            }

            // Scenario 2: Inside a specific course or quiz page (courseId is known)
            let singleGradesUrl = null;
            const gradesLink = document.querySelector('a[href*="/grade/report/user/index.php"]');
            if (gradesLink && gradesLink.href) {
                singleGradesUrl = gradesLink.href;
            } else if (courseInfo.courseId) {
                const semPath = getSemesterBasePath();
                singleGradesUrl = `${window.location.origin}${semPath}grade/report/user/index.php?id=${courseInfo.courseId}`;
            }

            if (singleGradesUrl && !isDashboard) {
                setLog(`Fetching course Grade Report for <b>${courseInfo.subjectCode || 'course'}</b>...`, "var(--accent-blue)", "Accessing grade history");
                showToast("Fetching course Grade Report in background...", 2500);

                try {
                    const resp = await fetch(singleGradesUrl);
                    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
                    const html = await resp.text();
                    const gradesDoc = new DOMParser().parseFromString(html, 'text/html');

                    const res = await harvestQuizzesFromGradesDoc(gradesDoc, courseInfo.subjectCode, courseInfo.fullTitle, statusCallback);
                    if (res.success && res.count > 0) {
                        setLog(`Collection Complete! Loaded <b>${res.count}</b> verified answers into <b>${res.subCode}</b> DB.`, "var(--accent-green)", "Saved to local database");
                        showToast(`Collected ${res.count} verified answers! Saved to database.`, 4000);
                        syncAutoQuizUI();
                        return res;
                    } else {
                        setLog("Grade report scan complete. No new accessible reviews found.", "var(--accent-amber)", "Quizzes may not have review attempts available");
                        showToast("No accessible quiz reviews found to collect for this course.");
                        return res;
                    }
                } catch (e) {
                    showToast("Could not fetch Grade Report: " + e.message);
                    setLog(`Grade Report fetch error: ${e.message}`, "var(--accent-pink)", "Check course permissions");
                    return { success: false, error: e.message };
                }
            }

            // Scenario 3: On Dashboard or Multi-Course View
            const dashCourses = detectDashboardCourses().filter(c => c.courseId || c.gradesUrl);
            if (dashCourses.length > 0) {
                setLog(`Scanning Grade Reports for <b>${dashCourses.length} enrolled courses</b>...`, "var(--accent-blue)", "Batch collecting past semester quizzes");
                showToast(`Scanning grade reports for ${dashCourses.length} enrolled courses...`, 3000);

                let totalHarvested = 0;
                let totalQuizzes = 0;

                for (let i = 0; i < dashCourses.length; i++) {
                    const c = dashCourses[i];
                    const gradesUrl = c.gradesUrl || `${window.location.origin}${getSemesterBasePath()}grade/report/user/index.php?id=${c.courseId}`;
                    if (statusCallback) statusCallback(i + 1, dashCourses.length, `Course: ${c.code}`);
                    setLog(`[${i + 1}/${dashCourses.length}] Scanning <b>${c.code}</b> Grade Report...`, "var(--accent-cyan)", `Checking completed quizzes for ${c.code}`);

                    try {
                        const resp = await fetch(gradesUrl);
                        if (!resp.ok) continue;
                        const html = await resp.text();
                        const gDoc = new DOMParser().parseFromString(html, 'text/html');
                        const res = await harvestQuizzesFromGradesDoc(gDoc, c.code, c.title, (curQ, totQ, qTitle) => {
                            if (statusCallback) statusCallback(i + 1, dashCourses.length, `[${curQ}/${totQ}] ${qTitle}`);
                        });
                        if (res.success && res.count > 0) {
                            totalHarvested += res.count;
                            totalQuizzes += res.quizzes || 0;
                        }
                    } catch (err) {
                        logDebug(`Error scanning grades for ${c.code}: ${err.message}`);
                    }
                }

                if (totalHarvested > 0) {
                    setLog(`Collection Complete! Loaded <b>${totalHarvested}</b> verified answers across ${dashCourses.length} courses.`, "var(--accent-green)", "All enrolled subjects updated in database");
                    showToast(`Collection complete! Loaded ${totalHarvested} verified answers across ${dashCourses.length} courses!`, 4500);
                    injectDashboardCourseBadges();
                    syncAutoQuizUI();
                    return { success: true, count: totalHarvested, quizzes: totalQuizzes, courses: dashCourses.length };
                } else {
                    setLog(`Scanned ${dashCourses.length} courses. All available answers already cached or reviews restricted.`, "var(--accent-cyan)", "Answers ready in local database");
                    showToast(`Scan complete for ${dashCourses.length} courses. All up to date!`, 3500);
                    injectDashboardCourseBadges();
                    return { success: true, count: 0, courses: dashCourses.length };
                }
            }

            // Fallback: If no course can be identified
            showToast("Open a course or your Dashboard first to scan completed quizzes!", 3500);
            setLog("<b>Collection Unavailable:</b> Open a course or your Dashboard first.", "var(--accent-pink)", "Plan: Go to Dashboard or Course page to collect answers");
            return { success: false, error: 'No course or dashboard found' };

        } catch (e) {
            showToast("Collection error: " + e.message);
            setLog(`Collection error: ${e.message}`, "var(--accent-pink)", "Check network or permissions");
            return { success: false, error: e.message };
        } finally {
            isHarvestingInProgress = false;
        }
    }



    function escapeHtml(str) {
        return String(str || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    }

    function injectReviewQuestionMarkers(harvestedData = null) {
        if (!checkIsReviewPage()) return;
        const queList = document.querySelectorAll('.que');
        if (queList.length === 0) return;

        const courseInfo = detectCourseInfo();
        const subCode = (harvestedData && harvestedData.subjectCode) ? harvestedData.subjectCode : (courseInfo.subjectCode || 'GENERAL');
        const cachedDb = getCachedAnswers(subCode);
        const autoShareEnabled = localStorage.getItem('amaes_auto_community_share') !== 'false';
        const autoPushEnabled = localStorage.getItem('amaes_auto_push_github') === 'true' && Boolean(localStorage.getItem('amaes_github_token'));
        const isCloudSharingOn = autoShareEnabled || autoPushEnabled;

        queList.forEach((que) => {
            const qData = extractQuestionData(que);
            if (!qData || !qData.qText) return;
            const qNorm = normalizeText(qData.qText);

            const isMatch = typeof identifyQuestionType === 'function' && identifyQuestionType(que) === 'match';
            // Find matching item in harvested list or cached DB
            const isGenericMatchingHeader = isMatch && (qNorm.includes('matching type') || qNorm.includes('choose the correct answer'));
            const harvestedItem = (isGenericMatchingHeader) ? null : (harvestedData && harvestedData.questions ?
                harvestedData.questions.find(q => q.qNorm === qNorm || (qData.qText && qData.qText.includes(q.qRaw))) : null);
            const dbEntry = (isGenericMatchingHeader) ? null : cachedDb.find(q => {
                const normQ = normalizeText(q.qRaw || q.question || '');
                if (normQ.includes('matching type') && (q.ansRaw || q.answer || '').includes(',')) return false;
                return q.qNorm === qNorm || (qData.qText && qData.qText.includes(q.qRaw));
            });

            const gradeInfo = parseMoodleQuestionGrade(que);
            const isFullMark = gradeInfo.isFullMark;
            const isZeroMark = gradeInfo.isZeroMark;
            const isPartialMark = gradeInfo.isPartialMark;

            const rightElem = que.querySelector('.rightanswer, .outcome .rightanswer');
            const hasExplicitRightElem = Boolean(rightElem && rightElem.innerText.trim());

            // Dedicated Matching Question Handling in Review Screen
            const matchingRows = Array.from(que.querySelectorAll('.answer table tr, .answer tr')).filter(row =>
                row.querySelector('select') && row.querySelector('td.text, td:first-child')
            );
            const isMatchQuestion = matchingRows.length > 0 || isMatch;

            if (isMatchQuestion && matchingRows.length > 0) {
                const infoCol = que.querySelector('.info');
                let pill = que.querySelector('.amaes-review-status-pill');
                if (!pill) {
                    pill = document.createElement('div');
                    pill.className = 'amaes-review-status-pill';
                    const flagBox = que.querySelector('.info .questionflag, .info .state');
                    if (flagBox) {
                        flagBox.parentNode.insertBefore(pill, flagBox.nextSibling);
                    } else if (infoCol) {
                        infoCol.appendChild(pill);
                    }
                }

                let outcomeBox = que.querySelector('.outcome');
                if (!outcomeBox) {
                    const formulationBox = que.querySelector('.formulation, .content');
                    if (formulationBox) {
                        outcomeBox = document.createElement('div');
                        outcomeBox.className = 'outcome clearfix amaes-review-outcome-box';
                        formulationBox.appendChild(outcomeBox);
                    }
                }

                let verifiedRowCount = 0;
                let deducedRowCount = 0;
                let eliminatedRowCount = 0;
                const totalMatchingRows = matchingRows.length;

                const allMatchingOptions = new Set();
                matchingRows.forEach(row => {
                    const select = row.querySelector('select');
                    if (select) {
                        Array.from(select.options || []).forEach(opt => {
                            const optText = (opt.text || opt.innerText || '').trim();
                            if (optText && opt.value && !optText.toLowerCase().includes('choose')) {
                                allMatchingOptions.add(optText);
                            }
                        });
                    }
                });

                const visualRows = matchingRows.map((row) => {
                    const promptCell = row.querySelector('td.text, td:first-child');
                    const prompt = promptCell ? cleanDOMToAI(promptCell).trim() : '';
                    const promptNorm = normalizeText(prompt);
                    const select = row.querySelector('select');
                    const selectedOption = select && select.selectedIndex >= 0 ? select.options[select.selectedIndex] : null;
                    const selectedAnswer = selectedOption && selectedOption.value && !selectedOption.text.toLowerCase().includes('choose')
                        ? String(selectedOption.text || selectedOption.innerText || '').trim()
                        : '';

                    // Match against harvestedData or cachedDb
                    const mHarvested = (harvestedData && harvestedData.questions)
                        ? harvestedData.questions.find(q => q.qNorm === promptNorm)
                        : null;
                    const mCached = cachedDb.find(q => (q.qNorm || normalizeText(q.qRaw || q.question || '')) === promptNorm);

                    const isRowVerified = Boolean(!hasChoiceCross(row) && ((mHarvested && mHarvested.verified) || (mCached && mCached.verified) || isFullMark || hasChoiceCheckmark(row)));
                    const resolvedAnswer = (mHarvested && mHarvested.ansRaw) || (mCached && (mCached.ansRaw || mCached.answer)) || (isRowVerified ? selectedAnswer : '');
                    const rowWrongList = [];
                    if (!isRowVerified && hasChoiceCross(row) && selectedAnswer) rowWrongList.push(selectedAnswer);
                    [mHarvested && mHarvested.wrongAnswers, mCached && mCached.wrongAnswers].forEach(list => {
                        if (Array.isArray(list)) {
                            list.forEach(w => {
                                const wTxt = typeof w === 'string' ? w : (w && (w.text || w.norm) || '');
                                if (wTxt && !rowWrongList.some(x => normalizeChoice(x) === normalizeChoice(wTxt))) {
                                    rowWrongList.push(wTxt);
                                }
                            });
                        }
                    });
                    const isRowWrong = Boolean(!isRowVerified && (hasChoiceCross(row) || rowWrongList.length > 0));

                    return {
                        row,
                        selectedAnswer,
                        isRowVerified,
                        isRowWrong,
                        resolvedAnswer,
                        wrongAnswers: rowWrongList,
                        visualDeduced: false,
                        visualDeducedAnswer: ''
                    };
                });

                // Visual-only permutation deduction on review DOM (never persisted to cache/database)
                const verifiedVisualNorms = new Set(
                    visualRows.filter(r => r.isRowVerified && r.resolvedAnswer).map(r => normalizeChoice(r.resolvedAnswer))
                );
                let remainingVisualChoices = Array.from(allMatchingOptions).filter(
                    opt => !verifiedVisualNorms.has(normalizeChoice(opt))
                );
                let visualDeductionMade = true;
                while (visualDeductionMade) {
                    visualDeductionMade = false;
                    const unverifiedVisual = visualRows.filter(r => !r.isRowVerified && !r.visualDeduced);
                    if (unverifiedVisual.length === 0 || remainingVisualChoices.length === 0) break;

                    if (unverifiedVisual.length === 2 && remainingVisualChoices.length === 2) {
                        const r1 = unverifiedVisual[0];
                        const r2 = unverifiedVisual[1];
                        const r1WrongNorms = r1.wrongAnswers.map(w => normalizeChoice(w));
                        const r2WrongNorms = r2.wrongAnswers.map(w => normalizeChoice(w));
                        const c1 = remainingVisualChoices[0];
                        const c2 = remainingVisualChoices[1];
                        const c1Norm = normalizeChoice(c1);
                        const c2Norm = normalizeChoice(c2);
                        if (r1WrongNorms.includes(c1Norm) && r2WrongNorms.includes(c2Norm)) {
                            r1.visualDeduced = true; r1.visualDeducedAnswer = c2;
                            r2.visualDeduced = true; r2.visualDeducedAnswer = c1;
                            remainingVisualChoices = [];
                            visualDeductionMade = true;
                            break;
                        } else if (r1WrongNorms.includes(c2Norm) && r2WrongNorms.includes(c1Norm)) {
                            r1.visualDeduced = true; r1.visualDeducedAnswer = c1;
                            r2.visualDeduced = true; r2.visualDeducedAnswer = c2;
                            remainingVisualChoices = [];
                            visualDeductionMade = true;
                            break;
                        }
                    }

                    for (const uRow of unverifiedVisual) {
                        const uWrongNorms = new Set(uRow.wrongAnswers.map(w => normalizeChoice(w)));
                        const possible = remainingVisualChoices.filter(c => !uWrongNorms.has(normalizeChoice(c)));
                        if (possible.length === 1) {
                            uRow.visualDeduced = true;
                            uRow.visualDeducedAnswer = possible[0];
                            remainingVisualChoices = remainingVisualChoices.filter(c => normalizeChoice(c) !== normalizeChoice(possible[0]));
                            visualDeductionMade = true;
                            break;
                        }
                    }
                }

                visualRows.forEach((vRow) => {
                    const { row, selectedAnswer, isRowVerified, isRowWrong, resolvedAnswer, visualDeduced, visualDeducedAnswer } = vRow;
                    if (isRowVerified && resolvedAnswer) {
                        verifiedRowCount++;
                    } else {
                        if (visualDeduced && visualDeducedAnswer) deducedRowCount++;
                        if (isRowWrong) eliminatedRowCount++;
                    }

                    // Per-row visual badge injection
                    const controlCell = row.querySelector('td.control, td:last-child');
                    if (controlCell) {
                        controlCell.querySelectorAll('.amaes-matching-row-badge').forEach(b => b.remove());
                        const rowBadge = document.createElement('div');
                        rowBadge.className = 'amaes-matching-row-badge';
                        rowBadge.style.cssText = 'display: inline-flex; align-items: center; gap: 4px; margin-top: 5px; padding: 2px 7px; border-radius: 4px; font-size: 11px; font-weight: 600; line-height: 1.3; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;';
                        if (isRowVerified && resolvedAnswer) {
                            rowBadge.style.background = 'rgba(16, 185, 129, 0.12)';
                            rowBadge.style.border = '1px solid rgba(16, 185, 129, 0.35)';
                            rowBadge.style.color = '#059669';
                            rowBadge.innerHTML = `<span style="font-weight:700;">Verified:</span> <span>${escapeHtml(resolvedAnswer)}</span>`;
                            controlCell.appendChild(rowBadge);
                        } else if (visualDeduced && visualDeducedAnswer) {
                            rowBadge.style.background = 'rgba(6, 182, 212, 0.12)';
                            rowBadge.style.border = '1px solid rgba(6, 182, 212, 0.35)';
                            rowBadge.style.color = '#0e7490';
                            rowBadge.innerHTML = `<span style="font-weight:700;">Visual Hint:</span> <span>${escapeHtml(visualDeducedAnswer)}</span> <span style="font-size:10px; opacity:0.85;">(Unverified)</span>`;
                            controlCell.appendChild(rowBadge);
                        } else if (isRowWrong && selectedAnswer) {
                            rowBadge.style.background = 'rgba(239, 68, 68, 0.12)';
                            rowBadge.style.border = '1px solid rgba(239, 68, 68, 0.35)';
                            rowBadge.style.color = '#b91c1c';
                            rowBadge.innerHTML = `<span style="font-weight:700;">Eliminated:</span> <span>${escapeHtml(selectedAnswer)}</span>`;
                            controlCell.appendChild(rowBadge);
                        }
                    }
                });

                const earnedStr = gradeInfo.earned !== null ? gradeInfo.earned : '';
                const maxStr = gradeInfo.max !== null ? gradeInfo.max : '';

                if (verifiedRowCount === totalMatchingRows && totalMatchingRows > 0) {
                    pill.style.cssText = `
                        display: inline-flex;
                        align-items: center;
                        gap: 5px;
                        padding: 4px 8px;
                        margin-top: 6px;
                        border-radius: 6px;
                        font-size: 11px;
                        font-weight: 700;
                        line-height: 1.25;
                        background: ${isCloudSharingOn ? 'rgba(16, 185, 129, 0.14)' : 'rgba(59, 130, 246, 0.14)'};
                        color: ${isCloudSharingOn ? '#059669' : '#2563eb'};
                        border: 1px solid ${isCloudSharingOn ? 'rgba(16, 185, 129, 0.4)' : 'rgba(59, 130, 246, 0.4)'};
                        box-shadow: 0 1px 3px rgba(0,0,0,0.04);
                        cursor: default;
                    `;
                    const labelText = 'Saved to Study Bank';
                    pill.title = `All ${totalMatchingRows} matching items verified and saved to study database.`;
                    pill.innerHTML = `${isCloudSharingOn ? (ICONS.cloudUpload || ICONS.cloud) : ICONS.database} <span>${labelText}</span>`;

                    if (outcomeBox && !outcomeBox.querySelector('.amaes-review-outcome-banner')) {
                        const banner = document.createElement('div');
                        banner.className = 'amaes-review-outcome-banner';
                        banner.style.cssText = 'margin-top: 8px; padding: 7px 12px; border-radius: 6px; font-size: 11.5px; font-weight: 600; background: rgba(16, 185, 129, 0.1); border: 1px solid rgba(16, 185, 129, 0.35); color: #065f46; display: flex; align-items: center; gap: 7px;';
                        banner.innerHTML = `<span style="display:inline-flex;">${ICONS.check}</span> <span>All ${totalMatchingRows} matching items verified directly and cataloged into study bank.</span>`;
                        outcomeBox.appendChild(banner);
                    }
                } else if (verifiedRowCount > 0) {
                    pill.style.cssText = `
                        display: inline-flex;
                        align-items: center;
                        gap: 5px;
                        padding: 4px 8px;
                        margin-top: 6px;
                        border-radius: 6px;
                        font-size: 11px;
                        font-weight: 700;
                        line-height: 1.25;
                        background: rgba(16, 185, 129, 0.12);
                        color: #047857;
                        border: 1px solid rgba(16, 185, 129, 0.35);
                        box-shadow: 0 1px 3px rgba(0,0,0,0.04);
                        cursor: default;
                    `;
                    pill.title = `${verifiedRowCount} verified row(s) saved to study bank, ${eliminatedRowCount} incorrect choice(s) eliminated.`;
                    pill.innerHTML = `${ICONS.check} <span>Partially Harvested (${verifiedRowCount} Verified, ${eliminatedRowCount} Eliminated)</span>`;

                    if (outcomeBox && !outcomeBox.querySelector('.amaes-review-matching-notice')) {
                        const notice = document.createElement('div');
                        notice.className = 'amaes-review-matching-notice';
                        notice.style.cssText = 'margin-top: 8px; padding: 7px 12px; border-radius: 6px; font-size: 11.5px; font-weight: 600; background: rgba(16, 185, 129, 0.08); border: 1px solid rgba(16, 185, 129, 0.3); color: #065f46;';
                        notice.textContent = `Partial Score (${earnedStr}/${maxStr}): ${verifiedRowCount} of ${totalMatchingRows} matching rows verified correct and saved to study bank. ${eliminatedRowCount} wrong choice(s) recorded as eliminated.`;
                        outcomeBox.appendChild(notice);
                    }
                } else if (eliminatedRowCount > 0) {
                    pill.style.cssText = `
                        display: inline-flex;
                        align-items: center;
                        gap: 5px;
                        padding: 4px 8px;
                        margin-top: 6px;
                        border-radius: 6px;
                        font-size: 11px;
                        font-weight: 700;
                        line-height: 1.25;
                        background: rgba(239, 68, 68, 0.12);
                        color: #b91c1c;
                        border: 1px solid rgba(239, 68, 68, 0.35);
                        box-shadow: 0 1px 3px rgba(0,0,0,0.04);
                        cursor: default;
                    `;
                    pill.title = `${eliminatedRowCount} incorrect choices eliminated from future attempts.`;
                    pill.innerHTML = `${ICONS.xCircle || ICONS.alertTriangle} <span>${eliminatedRowCount} Choices Eliminated</span>`;
                } else {
                    pill.style.cssText = `
                        display: inline-flex;
                        align-items: center;
                        gap: 5px;
                        padding: 4px 8px;
                        margin-top: 6px;
                        border-radius: 6px;
                        font-size: 11px;
                        font-weight: 700;
                        line-height: 1.25;
                        background: rgba(245, 158, 11, 0.14);
                        color: #b45309;
                        border: 1px solid rgba(245, 158, 11, 0.4);
                        box-shadow: 0 1px 3px rgba(0,0,0,0.04);
                        cursor: default;
                    `;
                    pill.title = `Partial score (${earnedStr}/${maxStr}): Moodle does not specify which individual rows were correct or incorrect, so this matching question is not auto-harvested.`;
                    pill.innerHTML = `${ICONS.alertTriangle || ICONS.help} <span>Unconfirmed (Not Harvested)</span>`;

                    if (outcomeBox && !outcomeBox.querySelector('.amaes-review-matching-notice')) {
                        const notice = document.createElement('div');
                        notice.className = 'amaes-review-matching-notice';
                        notice.style.cssText = 'margin-top: 8px; padding: 6px 12px; border-radius: 6px; font-size: 11.5px; font-weight: 600; background: rgba(245, 158, 11, 0.1); border: 1px solid rgba(245, 158, 11, 0.35); color: #92400e;';
                        notice.textContent = `Partial Score (${earnedStr}/${maxStr}): Moodle does not provide row-by-row correctness indicators for this matching question. Rows remain unconfirmed and are not saved to the study bank.`;
                        outcomeBox.appendChild(notice);
                    }
                }
                return;
            }

            let ansText = (harvestedItem && harvestedItem.ansRaw) || (dbEntry && (dbEntry.ansRaw || dbEntry.answer)) || '';

            // Check choice rows directly for checkmarks (Moodle review ground truth!)
            const choiceRows = que.querySelectorAll('.answer > div, .answer div.r0, .answer div.r1, .answer fieldset > div, .answer li, .answer tr, .answer > label');
            const checkmarkedTexts = [];
            choiceRows.forEach(row => {
                if (row.matches && row.matches('.specificfeedback, .generalfeedback, .numpartscorrect, [class*="amaes-"]')) return;
                if (row.querySelector('.drop, .dropzone, span.droptarget, input[type="text"], select') && !row.querySelector('input[type="radio"], input[type="checkbox"]')) return;
                const label = row.querySelector('[data-region="answer-label"], label') || row;
                let text = cleanDOMToAI(label).replace(/^[a-zA-Z0-9][.)]\s*/, '').trim();
                if (!text) return;
                if (hasChoiceCheckmark(row) || hasChoiceCheckmark(label)) {
                    if (!checkmarkedTexts.some(c => normalizeChoice(c) === normalizeChoice(text))) {
                        checkmarkedTexts.push(text);
                    }
                }
            });

            // Extract explicit right answer from outcome first so complete .rightanswer keys take precedence over partial checkmarks
            let explicitRightText = '';
            if (rightElem) {
                let raw = cleanDOMToAI(rightElem);
                raw = raw.replace(/^The correct answers? (is|are):?\s*['"]?/i, '').replace(/['"]?\s*$/i, '').trim();
                if (raw && typeof unwrapSentenceWrappedAnswer === 'function') {
                    raw = unwrapSentenceWrappedAnswer(raw, qData.qText);
                }
                if (raw) {
                    explicitRightText = raw;
                }
            }

            if (explicitRightText) {
                ansText = explicitRightText;
            } else if (checkmarkedTexts.length > 0) {
                const existingParts = ansText
                    ? (typeof splitMultiBlankAnswersSafe === 'function' ? splitMultiBlankAnswersSafe(ansText) : ansText.split(/[\n,;]+/)).map(p => normalizeChoice(p)).filter(Boolean)
                    : [];
                const allCheckmarkedPresent = existingParts.length > checkmarkedTexts.length &&
                    checkmarkedTexts.every(c => existingParts.includes(normalizeChoice(c)));
                if (!allCheckmarkedPresent) {
                    ansText = checkmarkedTexts.join(', ');
                }
            }

            // If question scored full marks but ansText wasn't in cache, extract directly from live DOM!
            if (!ansText && isFullMark) {
                const textInputs = Array.from(que.querySelectorAll('input[type="text"], textarea, input.form-control')).map(i => (i.value || i.getAttribute('value') || '').trim()).filter(Boolean);
                if (textInputs.length > 0) {
                    ansText = textInputs.length === 1 ? textInputs[0] : textInputs.join(', ');
                }
                const checkedList = Array.from(que.querySelectorAll('input[type="radio"]:checked, input[type="checkbox"]:checked, input[checked], [aria-checked="true"], .answer div.selected, .answer div.correct, .answer [class*="selected"], .answer [class*="checked"]'));
                if (!ansText && checkedList.length > 0) {
                    const resolved = checkedList.map(checked => {
                        const row = checked.closest('.answer > div, .answer div.r0, .answer div.r1, .answer fieldset > div, .answer li, .answer tr') || checked.closest('div.r0, div.r1, li, tr');
                        const lbl = (row && row.querySelector('[data-region="answer-label"], label')) || checked.closest('label') || row || checked.parentElement;
                        return lbl ? cleanDOMToAI(lbl).replace(/^[a-zA-Z0-9][.)]\s*/, '').trim() : '';
                    }).filter(Boolean);
                    if (resolved.length > 0) ansText = Array.from(new Set(resolved)).join(', ');
                }
                const selectValues = Array.from(que.querySelectorAll('select')).map(sel => {
                    const opt = sel.selectedIndex >= 0 ? sel.options[sel.selectedIndex] : null;
                    return (opt && opt.value && !opt.text.toLowerCase().includes('choose')) ? opt.text.trim() : '';
                }).filter(Boolean);
                if (!ansText && selectValues.length > 0) {
                    ansText = selectValues.length === 1 ? selectValues[0] : selectValues.join(', ');
                }
                const placedDrops = Array.from(que.querySelectorAll('.drop, .dropzone, span.droptarget')).map(dz => {
                    const rawDrop = cleanDOMToAI(dz).trim();
                    const blankColon = rawDrop.match(/^\[Blank\s*\d+:\s*([^\]]+)\]$/i);
                    const cleaned = (blankColon ? blankColon[1] : rawDrop.replace(/^\[Blank\s*\d+\]$/i, '')).trim();
                    return (cleaned && !/^\[Blank/i.test(cleaned)) ? cleaned : '';
                }).filter(Boolean);
                if (!ansText && placedDrops.length > 0) {
                    ansText = placedDrops.length === 1 ? placedDrops[0] : placedDrops.join(', ');
                }
            }

            const wrongList = (harvestedItem && harvestedItem.wrongAnswers) || (dbEntry && dbEntry.wrongAnswers) || [];
            const wrongNorms = wrongList.map(w => typeof w === 'string' ? normalizeChoice(w) : (w.norm || normalizeChoice(w.text || '')));

            // Detect any selected choice that was marked wrong (red cross or zero mark)
            const crossedTexts = [];
            choiceRows.forEach(row => {
                if (row.matches && row.matches('.specificfeedback, .generalfeedback, .numpartscorrect, [class*="amaes-"]')) return;
                if (row.querySelector('.drop, .dropzone, span.droptarget, input[type="text"], select') && !row.querySelector('input[type="radio"], input[type="checkbox"]')) return;
                const label = row.querySelector('[data-region="answer-label"], label') || row;
                let text = cleanDOMToAI(label).replace(/^[a-zA-Z0-9][.)]\s*/, '').trim();
                if (!text) return;
                if (hasChoiceCross(row) || hasChoiceCross(label)) {
                    if (!crossedTexts.some(c => normalizeChoice(c) === normalizeChoice(text))) {
                        crossedTexts.push(text);
                    }
                }
            });
            if (isZeroMark) {
                const checkedInputs = que.querySelectorAll('input[type="radio"]:checked, input[type="checkbox"]:checked, input[checked], [aria-checked="true"], .answer div.selected, .answer label.selected');
                checkedInputs.forEach(inp => {
                    const row = inp.closest('.answer > div, .answer div.r0, .answer div.r1, .answer fieldset > div, .answer li, .answer tr') || inp.closest('div.r0, div.r1, li, tr');
                    const label = (row && row.querySelector('[data-region="answer-label"], label')) || inp.closest('label') || row || inp.parentElement;
                    let text = cleanDOMToAI(label).replace(/^[a-zA-Z0-9][.)]\s*/, '').trim();
                    if (text && !crossedTexts.some(c => normalizeChoice(c) === normalizeChoice(text))) {
                        crossedTexts.push(text);
                    }
                });
            }
            crossedTexts.forEach(txt => {
                const norm = normalizeChoice(txt);
                if (norm && !wrongNorms.includes(norm)) {
                    wrongList.push(txt);
                    wrongNorms.push(norm);
                }
            });

            const ansNorm = normalizeChoice(ansText);
            const isConfirmedByMoodle = Boolean(isFullMark || hasExplicitRightElem || checkmarkedTexts.length > 0);

            let isDebunked = false;
            if (isConfirmedByMoodle && ansNorm) {
                isDebunked = false;
                // Moodle's grade / checkmark is absolute supreme truth!
                // Purge any contradictory wrongAnswer distractor from wrongList and cache!
                const verifiedNormsList = checkmarkedTexts.map(c => normalizeChoice(c));
                verifiedNormsList.push(ansNorm);
                const splitRightAnswers = typeof splitMultiBlankAnswersSafe === 'function'
                    ? splitMultiBlankAnswersSafe(ansText)
                    : ansText.split(/[\n,;]+/);
                splitRightAnswers.forEach(s => verifiedNormsList.push(normalizeChoice(s)));

                for (let i = wrongList.length - 1; i >= 0; i--) {
                    const wNorm = typeof wrongList[i] === 'string' ? normalizeChoice(wrongList[i]) : (wrongList[i].norm || normalizeChoice(wrongList[i].text || ''));
                    if (verifiedNormsList.some(v => v === wNorm || unscriptDigits(v) === unscriptDigits(wNorm))) {
                        wrongList.splice(i, 1);
                    }
                }
                if (harvestedItem && Array.isArray(harvestedItem.wrongAnswers)) {
                    harvestedItem.wrongAnswers = harvestedItem.wrongAnswers.filter(w => {
                        const wNorm = typeof w === 'string' ? normalizeChoice(w) : (w.norm || normalizeChoice(w.text || ''));
                        return !verifiedNormsList.some(v => v === wNorm || unscriptDigits(v) === unscriptDigits(wNorm));
                    });
                    harvestedItem.ansRaw = ansText;
                    harvestedItem.ansNorm = ansNorm;
                    harvestedItem.verified = true;
                }
                if (dbEntry) {
                    if (Array.isArray(dbEntry.wrongAnswers)) {
                        dbEntry.wrongAnswers = dbEntry.wrongAnswers.filter(w => {
                            const wNorm = typeof w === 'string' ? normalizeChoice(w) : (w.norm || normalizeChoice(w.text || ''));
                            return !verifiedNormsList.some(v => v === wNorm || unscriptDigits(v) === unscriptDigits(wNorm));
                        });
                    }
                    dbEntry.ansRaw = ansText;
                    dbEntry.ansNorm = ansNorm;
                    dbEntry.verified = true;
                    if (cachedDb && cachedDb.length > 0) {
                        setCachedAnswers(subCode, cachedDb);
                    }
                }
            } else if (ansNorm && wrongNorms.some(w => w === ansNorm || unscriptDigits(w) === unscriptDigits(ansNorm))) {
                isDebunked = true;
                ansText = '';
                if (dbEntry) {
                    dbEntry.ansRaw = '';
                    dbEntry.ansNorm = '';
                    dbEntry.verified = false;
                    dbEntry.wrongAnswers = wrongList;
                    if (cachedDb && cachedDb.length > 0) {
                        setCachedAnswers(subCode, cachedDb);
                    }
                }
                if (harvestedItem) {
                    harvestedItem.ansRaw = '';
                    harvestedItem.ansNorm = '';
                    harvestedItem.verified = false;
                    harvestedItem.wrongAnswers = wrongList;
                }
            }

            // Ground-truth debunking: If question scored zero mark and Moodle revealed neither checkmarks nor right answer:
            if (isZeroMark && !isFullMark && checkmarkedTexts.length === 0 && !hasExplicitRightElem) {
                // If ansText matches any crossed choice or was the submitted choice, it is completely debunked
                if (ansNorm && (wrongNorms.some(w => w === ansNorm || unscriptDigits(w) === unscriptDigits(ansNorm)) || crossedTexts.some(c => normalizeChoice(c) === ansNorm))) {
                    isDebunked = true;
                    ansText = '';
                    if (dbEntry) {
                        dbEntry.ansRaw = '';
                        dbEntry.ansNorm = '';
                        dbEntry.verified = false;
                        dbEntry.wrongAnswers = wrongList;
                        if (cachedDb && cachedDb.length > 0) {
                            setCachedAnswers(subCode, cachedDb);
                        }
                    }
                    if (harvestedItem) {
                        harvestedItem.ansRaw = '';
                        harvestedItem.ansNorm = '';
                        harvestedItem.verified = false;
                        harvestedItem.wrongAnswers = wrongList;
                    }
                }
            }

            const hasMoodleProof = isConfirmedByMoodle;
            const isVerified = Boolean(!isDebunked && ansText && (hasMoodleProof || (!isZeroMark && ((harvestedItem && harvestedItem.verified) || (dbEntry && dbEntry.verified)))));

            const infoCol = que.querySelector('.info');
            const contentCol = que.querySelector('.content');

            // 1. Sidebar Info Badge (Left box under Grade / Flag question)
            let pill = que.querySelector('.amaes-review-status-pill');
            if (!pill) {
                pill = document.createElement('div');
                pill.className = 'amaes-review-status-pill';
                const flagBox = que.querySelector('.info .questionflag, .info .state');
                if (flagBox) {
                    flagBox.parentNode.insertBefore(pill, flagBox.nextSibling);
                } else if (infoCol) {
                    infoCol.appendChild(pill);
                }
            }

            if (isVerified && ansText) {
                if (isCloudSharingOn) {
                    pill.style.cssText = `
                        display: inline-flex;
                        align-items: center;
                        gap: 5px;
                        padding: 4px 8px;
                        margin-top: 6px;
                        border-radius: 6px;
                        font-size: 11px;
                        font-weight: 700;
                        line-height: 1.25;
                        background: rgba(16, 185, 129, 0.14);
                        color: #059669;
                        border: 1px solid rgba(16, 185, 129, 0.4);
                        box-shadow: 0 1px 3px rgba(0,0,0,0.04);
                        cursor: default;
                    `;
                    pill.title = `Correct answer "${ansText}" saved to Study Bank for your next attempt and classmates!`;
                    pill.innerHTML = `${ICONS.cloudUpload || ICONS.cloud} <span>Saved to Study Bank</span>`;
                } else {
                    pill.style.cssText = `
                        display: inline-flex;
                        align-items: center;
                        gap: 5px;
                        padding: 4px 8px;
                        margin-top: 6px;
                        border-radius: 6px;
                        font-size: 11px;
                        font-weight: 700;
                        line-height: 1.25;
                        background: rgba(59, 130, 246, 0.14);
                        color: #2563eb;
                        border: 1px solid rgba(59, 130, 246, 0.4);
                        box-shadow: 0 1px 3px rgba(0,0,0,0.04);
                        cursor: default;
                    `;
                    pill.title = `Correct answer "${ansText}" saved locally (Community sharing toggle is OFF)`;
                    pill.innerHTML = `${ICONS.database} <span>Saved Locally</span>`;
                }

                // 2. In-Question Outcome Banner
                let outcomeBox = que.querySelector('.outcome');
                if (!outcomeBox) {
                    const formulationBox = que.querySelector('.formulation, .content');
                    if (formulationBox) {
                        outcomeBox = document.createElement('div');
                        outcomeBox.className = 'outcome clearfix amaes-review-outcome-box';
                        formulationBox.appendChild(outcomeBox);
                    }
                }
                if (outcomeBox) {
                    if (outcomeBox.classList && !outcomeBox.classList.contains('amaes-review-outcome-box')) {
                        outcomeBox.classList.add('amaes-review-outcome-box');
                    }
                    let banner = outcomeBox.querySelector('.amaes-review-outcome-banner');
                    if (!banner) {
                        banner = document.createElement('div');
                        banner.className = 'amaes-review-outcome-banner';
                        outcomeBox.appendChild(banner);
                    }
                    banner.style.cssText = `
                        display: flex;
                        align-items: center;
                        justify-content: space-between;
                        gap: 8px;
                        margin-top: 8px;
                        padding: 6px 12px;
                        border-radius: 6px;
                        font-size: 11.5px;
                        font-weight: 600;
                        background: ${isCloudSharingOn ? 'rgba(16, 185, 129, 0.12)' : 'rgba(59, 130, 246, 0.12)'};
                        border: 1px solid ${isCloudSharingOn ? 'rgba(16, 185, 129, 0.35)' : 'rgba(59, 130, 246, 0.35)'};
                        color: ${isCloudSharingOn ? '#065f46' : '#1e40af'};
                    `;
                    banner.innerHTML = `
                        <div style="display: flex; align-items: center; gap: 6px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">
                            ${isCloudSharingOn ? (ICONS.cloudUpload || ICONS.cloud) : ICONS.database}
                            <span><b>Verified Answer${checkmarkedTexts.length > 1 ? 's' : ''}:</b> &ldquo;${escapeHtml(ansText)}&rdquo;${(isPartialMark && gradeInfo.earned !== null && gradeInfo.max !== null) ? ` (Partial: ${gradeInfo.earned}/${gradeInfo.max})` : ''}</span>
                        </div>
                        <span style="font-size: 10px; padding: 2px 7px; border-radius: 4px; font-weight: 700; white-space: nowrap; background: ${isCloudSharingOn ? 'rgba(16, 185, 129, 0.25)' : 'rgba(59, 130, 246, 0.25)'};">
                            ${isCloudSharingOn ? 'Saved to Study Bank' : 'Saved Locally'}
                        </span>
                    `;
                }
            } else if (isZeroMark && !isFullMark && checkmarkedTexts.length === 0) {
                pill.style.cssText = `
                    display: inline-flex;
                    align-items: center;
                    gap: 5px;
                    padding: 4px 8px;
                    margin-top: 6px;
                    border-radius: 6px;
                    font-size: 11px;
                    font-weight: 700;
                    line-height: 1.25;
                    background: rgba(239, 68, 68, 0.14);
                    color: #dc2626;
                    border: 1px solid rgba(239, 68, 68, 0.4);
                    box-shadow: 0 1px 3px rgba(0,0,0,0.04);
                    cursor: default;
                `;
                const wrongText = wrongList.map(w => typeof w === 'string' ? w : w.text).filter(Boolean).join(', ');
                const isEmptyAnswer = !wrongText; // e.g. user cleared a fill-in-the-blank field
                const pillLabel = isEmptyAnswer ? 'No Answer / Incorrect' : 'Past response eliminated';
                pill.title = isEmptyAnswer
                    ? 'No answer was submitted or the answer field was cleared. Check the verified answer below.'
                    : `Moodle keeps this submitted answer in the completed-attempt history. The toolkit saved "${wrongText}" as incorrect and excludes it from future suggestions on this browser.`;
                pill.innerHTML = `${ICONS.xCircle} <span>${pillLabel}</span>`;

                // Try to get the correct answer from the .rightanswer element for display
                const rightAnswerForDisplay = (() => {
                    const re = que.querySelector('.rightanswer, .outcome .rightanswer');
                    if (!re) return '';
                    let cleanRight = cleanDOMToAI(re).replace(/^The correct answers? (is|are):?\s*['"]/i, '').replace(/['"]?\s*$/i, '').trim();
                    if (cleanRight && typeof unwrapSentenceWrappedAnswer === 'function') {
                        cleanRight = unwrapSentenceWrappedAnswer(cleanRight, qData && qData.qText ? qData.qText : '');
                    }
                    return cleanRight;
                })();

                let outcomeBox = que.querySelector('.outcome');
                if (!outcomeBox) {
                    const formulationBox = que.querySelector('.formulation, .content');
                    if (formulationBox) {
                        outcomeBox = document.createElement('div');
                        outcomeBox.className = 'outcome clearfix amaes-review-outcome-box';
                        formulationBox.appendChild(outcomeBox);
                    }
                }
                if (outcomeBox) {
                    if (outcomeBox.classList && !outcomeBox.classList.contains('amaes-review-outcome-box')) {
                        outcomeBox.classList.add('amaes-review-outcome-box');
                    }
                    let banner = outcomeBox.querySelector('.amaes-review-outcome-banner');
                    if (!banner) {
                        banner = document.createElement('div');
                        banner.className = 'amaes-review-outcome-banner';
                        outcomeBox.appendChild(banner);
                    }
                    banner.style.cssText = `
                        display: flex;
                        align-items: center;
                        justify-content: space-between;
                        gap: 8px;
                        margin-top: 8px;
                        padding: 6px 12px;
                        border-radius: 6px;
                        font-size: 11.5px;
                        font-weight: 600;
                        background: rgba(239, 68, 68, 0.12);
                        border: 1px solid rgba(239, 68, 68, 0.35);
                        color: #991b1b;
                    `;
                    if (isEmptyAnswer) {
                        banner.innerHTML = `
                            <div style="display: flex; align-items: center; gap: 6px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">
                                ${ICONS.xCircle}
                                <span><b>Incorrect / No Answer Submitted</b>${rightAnswerForDisplay ? ` — Correct: &ldquo;${escapeHtml(rightAnswerForDisplay)}&rdquo;` : ''}</span>
                            </div>
                            <span style="font-size: 10px; padding: 2px 7px; border-radius: 4px; font-weight: 700; white-space: nowrap; background: rgba(239, 68, 68, 0.25);">
                                Incorrect
                            </span>
                        `;
                    } else {
                        banner.innerHTML = `
                            <div style="display: flex; align-items: center; gap: 6px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">
                                ${ICONS.xCircle}
                                <span><b>Eliminated Choice:</b> &ldquo;${escapeHtml(wrongText)}&rdquo; (Confirmed Incorrect)${rightAnswerForDisplay ? ` — Correct: &ldquo;${escapeHtml(rightAnswerForDisplay)}&rdquo;` : ''}</span>
                            </div>
                            <span style="font-size: 10px; padding: 2px 7px; border-radius: 4px; font-weight: 700; white-space: nowrap; background: rgba(239, 68, 68, 0.25);">
                                Eliminated
                            </span>
                        `;
                    }
                }

                // Highlight the eliminated choice row on the question card with badge & tint
                if (wrongList.length > 0) {
                    const choiceRows = que.querySelectorAll('.answer > div, .answer > tr, .answer li');
                    choiceRows.forEach(row => {
                        const label = row.querySelector('[data-region="answer-label"], label') || row;
                        const rowText = normalizeChoice(cleanDOMToAI(label).replace(/^[a-zA-Z0-9][.)]\s*/, '').trim());
                        const isThisWrong = wrongList.some(w => {
                            const wText = typeof w === 'string' ? normalizeChoice(w) : normalizeChoice(w.text || '');
                            return wText && (rowText === wText || rowText.includes(wText) || wText.includes(rowText));
                        });
                        if (isThisWrong && !row.querySelector('.amaes-eliminated-badge')) {
                            row.style.background = 'rgba(239, 68, 68, 0.08)';
                            row.style.borderRadius = '5px';
                            const elimBadge = document.createElement('span');
                            elimBadge.className = 'amaes-eliminated-badge';
                            elimBadge.style.cssText = `
                                font-size: 9.5px;
                                font-weight: 700;
                                padding: 2px 6px;
                                border-radius: 4px;
                                margin-left: 8px;
                                background: rgba(239, 68, 68, 0.18);
                                color: #dc2626;
                                border: 1px solid rgba(239, 68, 68, 0.35);
                                display: inline-flex;
                                align-items: center;
                                gap: 3px;
                            `;
                            elimBadge.innerHTML = `${ICONS.xCircle} Eliminated`;
                            label.appendChild(elimBadge);
                        }
                    });
                }
            }

            // ── Review Card Border Highlight ──────────────────────────────────────
            // Visually highlight the entire question card so users instantly see
            // which questions were wrong (red), partial (orange), or correct (green).
            // This prevents confusion especially for fill-in-the-blank where students
            // may have cleared their answer and can't see what they entered.
            que.style.transition = 'border-left 0.3s ease';
            if (isFullMark) {
                que.style.borderLeft = '4px solid rgba(16, 185, 129, 0.75)';
                que.style.borderRadius = '0 6px 6px 0';
            } else if (isPartialMark) {
                que.style.borderLeft = '4px solid rgba(245, 158, 11, 0.85)';
                que.style.borderRadius = '0 6px 6px 0';
            } else if (isZeroMark) {
                que.style.borderLeft = '4px solid rgba(239, 68, 68, 0.8)';
                que.style.borderRadius = '0 6px 6px 0';
            }
        });
    }

    let lastProcessedReviewAttempt = null;
    function getReviewQuestionStateSignature(que) {
        const qData = extractQuestionData(que);
        const qText = normalizeText(qData ? qData.qText : '');
        // Extract native Moodle feedback, excluding toolkit's own injected banners/pills
        const feedbackEls = que.querySelectorAll('.info, .outcome, .rightanswer, .feedback');
        const feedbackTexts = [];
        feedbackEls.forEach(el => {
            const clone = el.cloneNode(true);
            clone.querySelectorAll('[class*="amaes-"]').forEach(inj => inj.remove());
            feedbackTexts.push(clone.innerText || '');
        });
        const feedback = normalizeText(feedbackTexts.join('|'));
        const inputs = Array.from(que.querySelectorAll('input, select, textarea')).map(input => {
            const selected = input.type === 'checkbox' || input.type === 'radio'
                ? (input.checked ? 'checked' : '')
                : input.value || '';
            return `${input.type || input.tagName}:${selected}`;
        }).join('|');
        const markedChoices = Array.from(que.querySelectorAll('.answer [class*="correct" i], .answer [class*="incorrect" i], .answer .fa-check, .answer .fa-times'))
            .filter(el => !el.closest('[class*="amaes-"]') && !(el.className && typeof el.className === 'string' && el.className.includes('amaes-')))
            .map(el => {
                const clone = el.cloneNode(true);
                clone.querySelectorAll('[class*="amaes-"]').forEach(inj => inj.remove());
                const cleanCls = String(el.className || '').split(/\s+/).filter(c => c && !c.includes('amaes-')).join(' ');
                return `${cleanCls}:${normalizeText(clone.innerText || clone.textContent || '')}`;
            })
            .join('|');
        return `${qText}::${feedback}::${inputs}::${markedChoices}`;
    }

    function getReviewShareKey(question) {
        const wrong = normalizeWrongAnswers(question.wrongAnswers)
            .map(item => item.norm)
            .sort()
            .join('|');
        return `${getQuestionIdentity(question)}::${normalizeChoice(question.ansRaw || question.answer || '')}::${wrong}`;
    }

    function handleQuizReviewPageLoad() {
        if (!checkIsReviewPage()) return;

        const urlParams = new URLSearchParams(window.location.search);
        const attemptId = urlParams.get('attempt') || urlParams.get('id') || urlParams.get('cmid') || window.location.search || window.location.pathname;

        if (!sessionStorage.getItem(`amaes_review_ding_${attemptId}`)) {
            sessionStorage.setItem(`amaes_review_ding_${attemptId}`, '1');
            playToolkitSound('quest_done');
            if (typeof recordSessionQuizCompleted === 'function') {
                recordSessionQuizCompleted();
            }
        }

        // Check for multi-page review pagination: expand to show all questions on one page if available
        const showAllLink = document.querySelector('a[href*="review.php"][href*="showall=1"], a[href*="showall=true"]');
        if (showAllLink && !window.location.search.includes('showall=1') && !sessionStorage.getItem(`amaes_expanded_review_${attemptId}`)) {
            sessionStorage.setItem(`amaes_expanded_review_${attemptId}`, '1');
            setLog("<b>Multi-page Review:</b> Expanding full quiz to review and harvest all questions on one page...", "var(--accent-blue)");
            showToast("Expanding full quiz review for complete answer harvest...", 2000);
            window.location.href = showAllLink.href;
            return;
        }

        // Compute question signature BEFORE harvesting/marking so unchanged DOM short-circuits immediately
        const questionSignature = Array.from(document.querySelectorAll('.que'))
            .map(getReviewQuestionStateSignature)
            .filter(Boolean)
            .join('|');
        const processingKey = `${attemptId}:${questionSignature}`;
        if (lastProcessedReviewAttempt === processingKey) return;

        const harvested = harvestReviewAnswers();

        // Non-Reviewable Assessment Guard: If feedback and marks are hidden, pause auto-harvesting
        if (harvested && harvested.unreviewable) {
            lastProcessedReviewAttempt = processingKey;
            let banner = document.getElementById('amaes-unreviewable-page-banner');
            if (!banner) {
                banner = document.createElement('div');
                banner.id = 'amaes-unreviewable-page-banner';
                banner.style.cssText = 'display:flex; align-items:center; gap:10px; margin:14px 0; padding:12px 16px; border:2px solid #f59e0b; border-radius:10px; background:#fffbeb; color:#78350f; font-family:-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; box-shadow:0 4px 12px rgba(245,158,11,0.15);';
                banner.innerHTML = `
                    <span style="display:inline-flex; align-items:center; color:#92400e;">${ICONS.lock}</span>
                    <div>
                        <div style="font-weight:800; font-size:13px; color:#92400e;">Non-Reviewable Assessment — Auto-Harvesting Paused</div>
                        <div style="font-size:11.5px; color:#b45309; margin-top:2px;">Moodle has hidden answer feedback and marks for this assessment. Answer capture is safely disabled to prevent unverified data pollution.</div>
                    </div>
                `;
                const mainArea = document.querySelector('#region-main, main, [role="main"]') || document.body;
                mainArea.prepend(banner);
            }
            setLog("<b>Non-Reviewable Assessment:</b> Answer feedback and marks are hidden by Moodle for this attempt. Answer capture safely paused.", "var(--accent-amber)");
            showToast("Non-reviewable assessment: answer capture safely paused.", 4000);
            return;
        }

        if (!harvested || !harvested.success ||
            (harvested.harvestedCount === 0 && (harvested.eliminatedCount || 0) === 0)) {
            injectReviewQuestionMarkers(harvested);
            const retryKey = `amaes_review_retry_${attemptId}`;
            const retryCount = Number(sessionStorage.getItem(retryKey) || '0');
            if (retryCount < 5) {
                sessionStorage.setItem(retryKey, String(retryCount + 1));
                setTimeout(() => {
                    if (checkIsReviewPage()) handleQuizReviewPageLoad();
                }, 700);
            } else {
                sessionStorage.removeItem(retryKey);
            }
            return;
        }
        sessionStorage.removeItem(`amaes_review_retry_${attemptId}`);
        lastProcessedReviewAttempt = processingKey;

        // Inject Reviewable Assessment Status Badge
        let reviewBadge = document.getElementById('amaes-reviewable-page-badge');
        if (!reviewBadge) {
            const summaryTable = document.querySelector('.quizreviewsummary, table.quizreviewsummary, #region-main, main') || document.body;
            reviewBadge = document.createElement('div');
            reviewBadge.id = 'amaes-reviewable-page-badge';
            reviewBadge.style.cssText = 'display:inline-flex; align-items:center; gap:6px; margin:8px 0; padding:5px 12px; background:rgba(16,185,129,0.12); border:1px solid rgba(16,185,129,0.35); border-radius:6px; color:#059669; font-size:11.5px; font-weight:700; font-family:-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;';
            reviewBadge.innerHTML = `<span style="display:inline-flex; align-items:center;">${ICONS.check}</span> <span>Reviewable Assessment: Ground truth available (${harvested.harvestedCount} verified answers, ${harvested.eliminatedCount || 0} wrong choices harvested)</span>`;
            if (summaryTable.parentNode) {
                summaryTable.parentNode.insertBefore(reviewBadge, summaryTable);
            }
        }

        // Mount top quiz mover navigation right after review badge so user can immediately cycle to next quiz
        if (typeof injectQuizBottomNavigation === 'function') {
            injectQuizBottomNavigation();
        }
        const topNav = document.getElementById('amaes-quiz-top-nav');
        if (reviewBadge && reviewBadge.parentNode && topNav && topNav.previousElementSibling !== reviewBadge) {
            reviewBadge.parentNode.insertBefore(topNav, reviewBadge.nextSibling);
        }

        // Check for 100% score and trigger auto-mark activity as Done if enabled
        if (typeof checkQuizAttemptIs100Percent === 'function' && checkQuizAttemptIs100Percent(harvested, document)) {
            const urlParams = new URLSearchParams(window.location.search);
            let cmid = urlParams.get('cmid') || urlParams.get('id') || '';
            if (!cmid) {
                const idInput = document.querySelector('input[name="cmid"], input[name="id"]');
                if (idInput && idInput.value) cmid = idInput.value.trim();
            }
            if (!cmid) {
                const mBody = (document.body?.className || '').match(/\bcmid-(\d+)\b/);
                if (mBody) cmid = mBody[1];
            }
            if (!cmid) {
                const viewLinks = document.querySelectorAll('a[href*="/mod/quiz/view.php?id="], a[href*="/mod/quiz/view.php?cmid="], .breadcrumb a[href*="id="], .breadcrumb-item a[href*="id="]');
                for (const l of viewLinks) {
                    const m = (l.getAttribute('href') || l.href || '').match(/[?&](?:id|cmid)=(\d+)/);
                    if (m) {
                        cmid = m[1];
                        break;
                    }
                }
            }

            let rawTitle = (harvested && harvested.quizTitle) || '';
            if (!rawTitle) {
                const h = document.querySelector('.page-header-headings h1, #region-main h2, h2, h3, .breadcrumb-item:last-child');
                if (h) rawTitle = h.innerText.trim();
            }
            if (!rawTitle && typeof detectCourseInfo === 'function') {
                rawTitle = detectCourseInfo().currentActivityTitle || '';
            }
            const normTitle = rawTitle.toLowerCase().replace(/[^a-z0-9]/g, '');

            if (!cmid && normTitle && typeof getCourseQuizzesList === 'function') {
                const qList = getCourseQuizzesList();
                const m = qList.find(q => {
                    const qNorm = (q.title || '').toLowerCase().replace(/[^a-z0-9]/g, '');
                    return qNorm && (qNorm === normTitle || normTitle.includes(qNorm) || qNorm.includes(normTitle));
                });
                if (m && m.cmid) cmid = m.cmid;
            }

            if (cmid) {
                localStorage.setItem(`amaes_quiz_100_cmid_${cmid}`, 'true');
            }
            if (normTitle) {
                localStorage.setItem(`amaes_quiz_100_title_${normTitle}`, 'true');
            }

            // Immediately update and invalidate course grades cache with 100% passable score
            const courseInfo = typeof detectCourseInfo === 'function' ? detectCourseInfo() : {};
            const courseId = courseInfo && courseInfo.courseId ? courseInfo.courseId : '';
            if (courseId) {
                try {
                    const cachedRaw = localStorage.getItem(`amaes_course_grades_cache_${courseId}`);
                    const map = cachedRaw ? JSON.parse(cachedRaw) : {};
                    const gradeEntry = {
                        title: rawTitle,
                        normTitle: normTitle,
                        cmid: cmid,
                        hasGrade: true,
                        percentage: 100,
                        gradeStr: '100%',
                        isPassable: true,
                        source: 'review-100'
                    };
                    if (normTitle) map[normTitle] = gradeEntry;
                    if (cmid) map[`cmid_${cmid}`] = gradeEntry;
                    localStorage.setItem(`amaes_course_grades_cache_${courseId}`, JSON.stringify(map));
                    localStorage.setItem(`amaes_course_grades_cache_time_${courseId}`, String(Date.now()));
                    if (typeof window !== 'undefined') {
                        window.__amaesCourseGradesCache = map;
                        window.__amaesCourseGradesCacheTime = Date.now();
                    }
                } catch (_) {}
            }

            const autoMark100 = (typeof localStorage !== 'undefined' ? localStorage.getItem('amaes_auto_mark_done_100') !== 'false' : true);
            if (autoMark100 && typeof triggerManualCompletionOnPage === 'function') {
                triggerManualCompletionOnPage();
            }
        }

        // Auto-save verified answers and eliminated wrong choices to local subject cache
        const cacheRes = mergeAnswersIntoCache(harvested.subjectCode, harvested.questions, 'Review');

        // Re-highlight choices so newly deduced or eliminated choices display updated badges
        highlightQuizAnswers(getCachedAnswers(harvested.subjectCode), false);

        // Single-pass marker injection with fresh cache state
        injectReviewQuestionMarkers(harvested);

        const autoShareEnabled = isAutoCommunityShareEnabled();
        const canShareSubject = isValidCommunitySubjectCode(harvested.subjectCode);
        const hasNewDiscoveries = Boolean(cacheRes && (cacheRes.added > 0 || cacheRes.confirmed > 0 || cacheRes.eliminated > 0 || cacheRes.conflicts > 0));

        if (hasNewDiscoveries) {
            const newTotal = (cacheRes.added || 0) + (cacheRes.confirmed || 0);
            if (autoShareEnabled && canShareSubject) {
                setLog(`<b>Quiz Review Checked:</b> Extracted <b>${harvested.harvestedCount}</b> verified answers (${newTotal} updated) & <b>${harvested.eliminatedCount || 0}</b> wrong choices for <b>${harvested.subjectCode}</b>. Sharing immediately.`, "var(--accent-green)");
                showToast(`Review Checked: ${newTotal > 0 ? `Collected ${newTotal} verified answer${newTotal > 1 ? 's' : ''}` : `${cacheRes.eliminated} wrong choice${cacheRes.eliminated > 1 ? 's' : ''} eliminated`}; sharing now.`, 4000);
            } else {
                setLog(`<b>Quiz Review Checked:</b> Extracted <b>${harvested.harvestedCount}</b> verified answers (${newTotal} updated) for <b>${harvested.subjectCode}</b> (Saved to Local DB, sharing is OFF).`, "var(--accent-blue)");
                showToast(`Review Checked: ${newTotal > 0 ? `Collected ${newTotal} verified answer${newTotal > 1 ? 's' : ''}` : `${cacheRes.eliminated} wrong choice${cacheRes.eliminated > 1 ? 's' : ''} eliminated`} & saved locally!`, 4000);
            }
        } else {
            // Already cataloged: quiet debug log, no repetitive popup toast when reviewing past attempts
            logDebug(`Quiz Review: All ${harvested.harvestedCount} verified answers for ${harvested.subjectCode} are already cataloged.`);
        }

        const autoPushEnabled = localStorage.getItem('amaes_auto_push_github') === 'true';
        const hasGithubToken = Boolean(localStorage.getItem('amaes_github_token'));

        // Prevent repeated auto-actions on refresh using sessionStorage attempt keys
        const pushKey = `amaes_autopush_${attemptId}`;
        const shareKey = `amaes_autoshare_${attemptId}_${harvested.subjectCode}`;

        // 2. Auto-Push to GitHub if configured
        if (autoPushEnabled && hasGithubToken && !sessionStorage.getItem(pushKey)) {
            sessionStorage.setItem(pushKey, '1');
            setTimeout(async () => {
                try {
                    const res = await pushAnswersToGitHub(harvested.subjectCode, harvested.questions, {
                        quizTitle: harvested.quizTitle,
                        gradeText: harvested.gradeText,
                        courseTitle: harvested.course
                    });
                    if (res && res.success && res.mode === 'api') {
                        showToast(`Auto-pushed ${harvested.harvestedCount} answers directly to GitHub database!`);
                    }
                } catch (e) {
                    console.error('Auto-push to GitHub failed:', e);
                }
            }, 1000);
        }

        // 3. Auto-share review evidence immediately via durable outbox (no 1200ms timer delay).
        if (autoShareEnabled && canShareSubject && (harvested.harvestedCount > 0 || (harvested.eliminatedCount || 0) > 0)) {
            let sharedKeys = [];
            try {
                sharedKeys = JSON.parse(localStorage.getItem(shareKey) || sessionStorage.getItem(shareKey) || '[]');
                if (!Array.isArray(sharedKeys)) sharedKeys = [];
            } catch (e) {
                sharedKeys = [];
            }
            const sharedSet = new Set(sharedKeys);
            const pendingQuestions = harvested.questions.filter(question => {
                if (!question.ansRaw && !(question.evidenceType === 'moodle_review_elimination' &&
                    Array.isArray(question.wrongAnswers) && question.wrongAnswers.length > 0)) return false;
                const key = getReviewShareKey(question);
                if (sharedSet.has(key) || pendingReviewShares.has(key)) return false;
                return true;
            });
            if (pendingQuestions.length > 0) {
                const pendingKeys = pendingQuestions.map(getReviewShareKey);
                pendingKeys.forEach(key => pendingReviewShares.add(key));
                const compactCid = buildCompactContributionId(`review-${attemptId}`, processingKey);
                submitCommunityContributionNow(harvested.subjectCode, pendingQuestions, {
                    source: 'review_screen',
                    evidenceType: 'moodle_review',
                    contributionId: compactCid,
                    shareKey,
                    shareKeys: pendingKeys
                }).then((result) => {
                    if (!result || (!result.success && !result.inFlight && !result.skipped)) {
                        throw new Error('The relay did not confirm receipt.');
                    }
                }).catch((err) => {
                    logDebug(`Review community share failed; queued in outbox for retry: ${err.message}`);
                    setLog(`Review evidence was saved locally and queued in outbox for relay confirmation: ${err.message}`, "var(--accent-amber)");
                }).finally(() => {
                    pendingKeys.forEach(key => pendingReviewShares.delete(key));
                });
            }
        }
    }
    const injectReviewScreenBanner = handleQuizReviewPageLoad;

    // Helper to retrieve all locally cached subject databases
    function getAllSavedSubjectDatabases() {
        const dbs = {};
        for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (key && key.startsWith('amaes_amauoed_cache_')) {
                const code = key.replace('amaes_amauoed_cache_', '').toUpperCase();
                try {
                    const data = JSON.parse(localStorage.getItem(key));
                    if (Array.isArray(data) && data.length > 0) {
                        dbs[code] = data;
                    }
                } catch (e) {}
            }
        }
        return dbs;
    }

    // Community Database Contribution & Anti-Sabotage Submission Modal
    function showCommunityContributionModal(initialSubCode) {
        const existing = document.getElementById('amaes-contribute-modal');
        if (existing) existing.remove();

        const allDbs = getAllSavedSubjectDatabases();
        const availableCodes = Object.keys(allDbs);
        // Sort availableCodes by question count descending
        availableCodes.sort((a, b) => (allDbs[b]?.length || 0) - (allDbs[a]?.length || 0));

        let targetCode = (initialSubCode && allDbs[initialSubCode.toUpperCase()]) ?
            initialSubCode.toUpperCase() :
            (availableCodes[0] || (initialSubCode ? initialSubCode.toUpperCase() : 'GENERAL'));

        const modal = document.createElement('div');
        modal.id = 'amaes-contribute-modal';
        modal.style.cssText = `
            position: fixed;
            top: 0; left: 0; width: 100vw; height: 100vh;
            background: rgba(0, 0, 0, 0.75);
            backdrop-filter: blur(4px);
            z-index: 100003;
            display: flex;
            align-items: center;
            justify-content: center;
            padding: 16px;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
            box-sizing: border-box;
        `;

        function generatePayload(code, qList) {
            // Export questions that have a verified/candidate answer OR confirmed wrong-answer elimination evidence
            const validQuestions = qList.filter(q => Boolean(
                q.ansRaw || q.answer || q.correctAnswer ||
                (Array.isArray(q.wrongAnswers) && q.wrongAnswers.length > 0)
            ));
            const cInfo = (typeof courseInfo !== 'undefined' && courseInfo) ? courseInfo :
                          (typeof detectedCourseInfo !== 'undefined' && detectedCourseInfo) ? detectedCourseInfo :
                          (typeof detectCourseInfo === 'function' ? detectCourseInfo() : null);
            const resolvedName = (cInfo && (cInfo.subjectCode === code || cInfo.code === code) && cInfo.subjectName) ?
                cInfo.subjectName : resolveKnownCourseName(code);

            return {
                subjectCode: code,
                subjectName: resolvedName || code,
                contributor: "community",
                timestamp: new Date().toISOString(),
                totalQuestions: validQuestions.length,
                questions: validQuestions.map(q => {
                    const ans = q.ansRaw || q.answer || q.correctAnswer || "";
                    const wrongList = Array.isArray(q.wrongAnswers) ? q.wrongAnswers.map(w => typeof w === 'string' ? w : (w && w.text ? w.text : w)) : [];
                    return {
                        question: q.qRaw || q.question || q.qText || "",
                        answer: ans,
                        choices: q.choices || [],
                        wrongAnswers: wrongList,
                        ...(wrongList.length > 0 && !ans ? {
                            wrongAnswerEvidence: true,
                            evidenceType: q.evidenceType || 'moodle_review_elimination'
                        } : {}),
                        confidence: typeof q.confidence === 'number' ? q.confidence : 1.0,
                        period: q.period || q.term || 'General',
                        quizTitle: q.quizTitle || '',
                        source: q.source || "community_contribute"
                    };
                })
            };
        }

        function renderModal() {
            const questions = allDbs[targetCode] || [];
            const payload = generatePayload(targetCode, questions);
            const payloadStr = JSON.stringify(payload, null, 2);
            const verifiedCount = questions.filter(q => q.ansRaw || q.answer || q.correctAnswer).length;
            const eliminatedCount = questions.reduce((acc, q) => acc + (Array.isArray(q.wrongAnswers) ? q.wrongAnswers.length : 0), 0);
            const hasPatToken = Boolean(localStorage.getItem('amaes_github_token'));

            modal.innerHTML = `
                <div style="
                    background: var(--surface, #1e293b);
                    border: 1px solid var(--border, #334155);
                    border-radius: 14px;
                    max-width: 580px;
                    width: 100%;
                    box-shadow: 0 20px 40px rgba(0,0,0,0.6);
                    overflow: hidden;
                    color: var(--text-primary, #f8fafc);
                    display: flex;
                    flex-direction: column;
                    max-height: 86vh;
                ">
                    <!-- Header with Motto -->
                    <div style="
                        padding: 12px 18px;
                        background: linear-gradient(135deg, #10b981, #047857);
                        color: #ffffff;
                        display: flex;
                        align-items: center;
                        justify-content: space-between;
                    ">
                        <div>
                            <div style="display: flex; align-items: center; gap: 8px;">
                                ${ICONS.upload}
                                <span style="font-weight: 800; font-size: 14px;">Share Database to Community Hub</span>
                            </div>
                            <div style="font-size: 10px; color: #d1fae5; margin-top: 2px; font-style: italic;">
                                "Solve once, share together, never guess twice."
                            </div>
                        </div>
                        <button id="amaes-contribute-close-btn" style="
                            background: rgba(255,255,255,0.2);
                            border: none;
                            color: #fff;
                            width: 26px; height: 26px;
                            border-radius: 50%;
                            cursor: pointer;
                            display: flex; align-items: center; justify-content: center;
                            font-size: 15px; font-weight: bold;
                        ">&times;</button>
                    </div>

                    <!-- Body Content -->
                    <div style="padding: 14px 18px; overflow-y: auto; flex: 1; display: flex; flex-direction: column; gap: 10px; font-size: 12px; line-height: 1.5;">
                        <!-- Motto Callout & Anti-Sabotage Notice -->
                        <div style="background: rgba(16, 185, 129, 0.1); border: 1px solid rgba(16, 185, 129, 0.3); border-radius: 8px; padding: 10px 12px;">
                            <div style="font-weight: 700; color: #34d399; margin-bottom: 2px; display: flex; align-items: center; gap: 6px;">
                                ${ICONS.shieldCheck} <span>A community where each student answers what's missing</span>
                            </div>
                            <div style="color: var(--text-secondary, #cbd5e1); font-size: 11px;">
                                Submissions are processed automatically by GitHub Actions CI. Teacher keys and consensus answers are strictly protected from overwrites. Zero tokens or accounts required!
                            </div>
                        </div>

                        ${availableCodes.length === 0 ? `
                            <!-- Empty Local Storage State -->
                            <div style="background: rgba(239, 68, 68, 0.1); border: 1px solid rgba(239, 68, 68, 0.3); border-radius: 8px; padding: 14px; text-align: center;">
                                <div style="font-weight: 700; color: var(--accent-pink, #f43f5e); font-size: 13px; margin-bottom: 4px;">No Saved Answers in Local Storage Yet</div>
                                <div style="font-size: 11px; color: var(--text-secondary, #cbd5e1); line-height: 1.5;">
                                    Complete or review a quiz in Moodle to collect verified answers, or sync community study guides. Once answers are saved in your local storage, you can share them here with 1 click!
                                </div>
                            </div>
                        ` : `
                            <!-- Subject Selection -->
                            <div style="display: flex; align-items: center; justify-content: space-between; gap: 10px; background: var(--surface-subtle, #0f172a); padding: 8px 12px; border-radius: 8px; border: 1px solid var(--border-subtle, #334155);">
                                <div>
                                    <span style="font-weight: 700;">Subject Database:</span>
                                    ${availableCodes.length > 1 ? `
                                        <select id="amaes-contribute-sub-select" style="margin-left: 6px; background: var(--surface, #1e293b); color: var(--text-primary, #f8fafc); border: 1px solid var(--border, #334155); border-radius: 4px; padding: 3px 6px; font-weight: 600;">
                                            ${availableCodes.map(c => `<option value="${c}" ${c === targetCode ? 'selected' : ''}>${c} (${allDbs[c].length} Qs)</option>`).join('')}
                                        </select>
                                    ` : `<b style="color: var(--accent-blue, #38bdf8); margin-left: 4px;">${targetCode}</b>`}
                                </div>
                                <span style="background: ${questions.length > 0 ? '#10b981' : '#f43f5e'}; color: #fff; padding: 2px 8px; border-radius: 12px; font-weight: 700; font-size: 10px;">
                                    ${verifiedCount} Verified • ${eliminatedCount} Eliminated
                                </span>
                            </div>

                            <!-- Payload Preview -->
                            <div>
                                <div style="font-weight: 600; margin-bottom: 4px; color: var(--text-secondary, #94a3b8); font-size: 11px;">Contribution Payload Preview (${questions.length} questions):</div>
                                <pre style="background: #020617; color: #a5f3fc; padding: 8px; border-radius: 6px; font-size: 10px; font-family: monospace; max-height: 120px; overflow: auto; border: 1px solid #1e293b; white-space: pre-wrap; word-break: break-all;">${payloadStr.length > 1000 ? payloadStr.slice(0, 1000) + '\n... (truncated for display)' : payloadStr}</pre>
                            </div>

                            <!-- Guide Steps -->
                            <div style="font-size: 11px; color: var(--text-secondary, #94a3b8);">
                                <b>How it works:</b> Clicking <b>"Submit via 1-Click Issue"</b> opens a pre-filled GitHub issue in the open community repository. Click "Submit new issue" on GitHub and the automated merger bot incorporates the new questions within 60 seconds!
                            </div>

                            <!-- Dynamic Feedback Area -->
                            <div id="amaes-contribute-feedback-area" style="display: none;"></div>
                        `}
                    </div>

                    <!-- Footer Actions -->
                    <div style="
                        padding: 10px 18px;
                        background: var(--surface-subtle, #0f172a);
                        border-top: 1px solid var(--border, #334155);
                        display: flex;
                        gap: 8px;
                        justify-content: flex-end;
                        flex-wrap: wrap;
                        align-items: center;
                    ">
                        <button id="amaes-contribute-copy-btn" class="amaes-btn amaes-btn-outline" style="padding: 5px 10px; font-size: 10.5px; cursor: pointer;">
                            ${ICONS.copy} <span>Copy JSON</span>
                        </button>
                        ${hasPatToken ? `
                            <button id="amaes-contribute-token-push-btn" class="amaes-btn amaes-btn-blue" style="padding: 5px 12px; font-size: 10.5px; font-weight: 700; cursor: pointer; border-radius: 6px;" ${questions.length === 0 ? 'disabled' : ''}>
                                ${ICONS.github} <span>Direct Push (via Token)</span>
                            </button>
                        ` : ''}
                        <button id="amaes-contribute-submit-btn" class="amaes-btn" style="padding: 5px 14px; background: linear-gradient(135deg, #10b981, #047857); color: #fff; border: none; font-weight: 700; font-size: 11px; cursor: pointer; border-radius: 6px;" ${questions.length === 0 ? 'disabled' : ''}>
                            ${ICONS.upload} <span>Submit via 1-Click Issue</span>
                        </button>
                    </div>
                </div>
            `;

            const closeBtn = modal.querySelector('#amaes-contribute-close-btn');
            if (closeBtn) closeBtn.onclick = () => modal.remove();

            const selectEl = modal.querySelector('#amaes-contribute-sub-select');
            if (selectEl) {
                selectEl.onchange = (e) => {
                    targetCode = e.target.value;
                    renderModal();
                };
            }

            const copyBtn = modal.querySelector('#amaes-contribute-copy-btn');
            if (copyBtn) {
                copyBtn.onclick = () => {
                    copyToClipboard(payloadStr).then(() => {
                        showToast("Payload JSON copied to clipboard!");
                        copyBtn.innerHTML = `${ICONS.check} <span>Copied!</span>`;
                        setTimeout(() => {
                            copyBtn.innerHTML = `${ICONS.copy} <span>Copy JSON</span>`;
                        }, 2000);
                    }).catch(() => {
                        showToast("Failed to copy JSON");
                    });
                };
            }

            const tokenPushBtn = modal.querySelector('#amaes-contribute-token-push-btn');
            if (tokenPushBtn) {
                tokenPushBtn.onclick = async () => {
                    tokenPushBtn.disabled = true;
                    tokenPushBtn.innerHTML = `${ICONS.rotateCcw} <span>Pushing...</span>`;
                    try {
                        await pushAnswersToGitHub(targetCode, questions, {
                            quizTitle: 'Community Contribution'
                        });
                        showToast(`Successfully pushed ${questions.length} answers directly to GitHub!`);
                        setLog(`Successfully pushed <b>${questions.length}</b> answers directly to GitHub for <b>${targetCode}</b>!`, "var(--accent-green)");
                        const feedbackContainer = modal.querySelector('#amaes-contribute-feedback-area');
                        if (feedbackContainer) {
                            feedbackContainer.style.display = 'block';
                            feedbackContainer.innerHTML = `
                                <div style="background: rgba(16, 185, 129, 0.2); border: 1.5px solid #10b981; border-radius: 8px; padding: 10px 12px; margin-top: 6px;">
                                    <div style="font-weight: 700; color: #34d399; font-size: 12px; display: flex; align-items: center; gap: 6px;">
                                        ${ICONS.checkCircle} <span>Successfully Pushed to Cloud Database!</span>
                                    </div>
                                    <div style="font-size: 11px; color: #e2e8f0; margin-top: 4px;">
                                        <b>${questions.length}</b> answers were committed directly to the official community repository.
                                    </div>
                                </div>
                            `;
                        }
                    } catch (err) {
                        alert(`Push failed: ${err.message}`);
                        tokenPushBtn.disabled = false;
                        tokenPushBtn.innerHTML = `${ICONS.github} <span>Direct Push (via Token)</span>`;
                    }
                };
            }

            const submitBtn = modal.querySelector('#amaes-contribute-submit-btn');
            if (submitBtn) {
                submitBtn.onclick = () => {
                    if (!questions || questions.length === 0) {
                        alert("No questions found for this subject to submit.");
                        return;
                    }

                    const issueTitle = `[Contribution] ${targetCode} (${questions.length} questions)`;
                    let issueBody = `### Community Answer Contribution\n\n**Subject**: ${targetCode}\n**Total Questions**: ${questions.length}\n**Submitted At**: ${new Date().toISOString()}\n\n\`\`\`json\n${payloadStr}\n\`\`\`\n`;
                    let autoCopied = false;

                    // If URL query string exceeds safe browser/HTTP limits (~3500 chars), auto-copy full JSON and provide clean paste prompt
                    if (encodeURIComponent(issueBody).length > 3500) {
                        copyToClipboard(payloadStr);
                        autoCopied = true;
                        issueBody = `### Community Answer Contribution\n\n**Subject**: ${targetCode}\n**Total Questions**: ${questions.length}\n**Submitted At**: ${new Date().toISOString()}\n\n> [!NOTE]\n> The JSON payload (${questions.length} questions) was automatically copied to your clipboard!\n> Simply press **Ctrl + V** (or Cmd + V) below inside this text box to paste it, then click **"Submit new issue"**.\n\n\`\`\`json\nPASTE_HERE\n\`\`\`\n`;
                    }

                    const ghUrl = `https://github.com/Study-Tool/database/issues/new?title=${encodeURIComponent(issueTitle)}&body=${encodeURIComponent(issueBody)}&labels=community-contribution`;
                    
                    window.open(ghUrl, '_blank');

                    // Provide immediate, unmissable in-modal feedback
                    const feedbackContainer = modal.querySelector('#amaes-contribute-feedback-area');
                    if (feedbackContainer) {
                        feedbackContainer.style.display = 'block';
                        feedbackContainer.innerHTML = `
                            <div style="background: rgba(16, 185, 129, 0.15); border: 1.5px solid var(--accent-green, #10b981); border-radius: 8px; padding: 10px 12px; margin-top: 6px;">
                                <div style="font-weight: 700; color: #34d399; font-size: 12px; display: flex; align-items: center; gap: 6px;">
                                    ${ICONS.checkCircle} <span>Submission Page Opened in New Tab!</span>
                                </div>
                                <div style="font-size: 11px; color: #e2e8f0; margin-top: 4px; line-height: 1.45;">
                                    ${autoCopied ? `<b>Payload Copied!</b> Your ${questions.length} questions were auto-copied to your clipboard. Go to the new GitHub tab, press <b>Ctrl + V</b> in the box, and click <b>"Submit new issue"</b>!` : `<b>Final Step:</b> Go to the newly opened GitHub tab and click the green <b>"Submit new issue"</b> button. The automated bot will merge your answers into the cloud database within 60 seconds!`}
                                </div>
                                <div style="margin-top: 8px; display: flex; gap: 8px; align-items: center;">
                                    <a href="${ghUrl}" target="_blank" rel="noopener noreferrer" class="amaes-btn amaes-btn-blue" style="font-size: 10px; padding: 4px 10px; text-decoration: none; display: inline-flex; align-items: center; gap: 5px;">
                                        ${ICONS.external} <span>Open GitHub Tab (If Blocked by Browser)</span>
                                    </a>
                                </div>
                            </div>
                        `;
                    }
                    showToast(autoCopied ? "JSON auto-copied! GitHub opened." : "GitHub submission page opened!");
                    setLog(`Opened GitHub community submission page for <b>${targetCode}</b>`, "var(--accent-green)");
                };
            }
        }

        document.body.appendChild(modal);
        renderModal();
    }

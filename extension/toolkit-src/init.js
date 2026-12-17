    const DASHBOARD_SYNC_THROTTLE_MS = 400;
    const dashboardSyncPendingQueue = [];
    const dashboardSyncQueuedCodes = new Set();
    let dashboardSyncInFlightCode = null;
    let isDashboardSyncRunning = false;
    let activeDashboardSyncPromise = null;

    function isCourseMissingFromLocalDb(code) {
        if (!code || typeof getCachedAnswers !== 'function') return true;
        const cached = getCachedAnswers(code);
        return !Array.isArray(cached) || cached.length === 0;
    }

    function sortDashboardCoursesMissingFirst(courses) {
        if (!Array.isArray(courses)) return [];
        const missing = [];
        const present = [];
        courses.forEach(c => {
            if (!c || !c.code) return;
            const code = String(c.code).trim().toUpperCase();
            if (!code) return;
            if (isCourseMissingFromLocalDb(code)) {
                missing.push(c);
            } else {
                present.push(c);
            }
        });
        return missing.concat(present);
    }

    function enqueueDashboardCourseSync(courses, options = {}) {
        const list = Array.isArray(courses) ? courses : [];
        list.forEach(c => {
            const rawCode = c && c.code ? String(c.code).trim().toUpperCase() : '';
            if (!rawCode || rawCode === 'DEFAULT' || rawCode === 'GENERAL') return;
            if (dashboardSyncQueuedCodes.has(rawCode) || dashboardSyncInFlightCode === rawCode) return;
            if (typeof sessionStorage !== 'undefined' && sessionStorage.getItem(`amaes_cloud_synced_${rawCode}`) === '1') {
                return;
            }
            dashboardSyncQueuedCodes.add(rawCode);
            dashboardSyncPendingQueue.push({
                ...c,
                code: rawCode
            });
        });

        if (dashboardSyncPendingQueue.length > 1) {
            const sorted = sortDashboardCoursesMissingFirst(dashboardSyncPendingQueue);
            dashboardSyncPendingQueue.splice(0, dashboardSyncPendingQueue.length, ...sorted);
        }

        if (isDashboardSyncRunning && activeDashboardSyncPromise) {
            return activeDashboardSyncPromise;
        }
        if (dashboardSyncPendingQueue.length === 0) {
            return Promise.resolve();
        }

        const throttleMs = (options && typeof options.throttleMs === 'number' && Number.isFinite(options.throttleMs))
            ? Math.max(0, options.throttleMs)
            : DASHBOARD_SYNC_THROTTLE_MS;

        isDashboardSyncRunning = true;
        activeDashboardSyncPromise = (async () => {
            let processedCount = 0;
            try {
                while (dashboardSyncPendingQueue.length > 0) {
                    const course = dashboardSyncPendingQueue.shift();
                    const code = course.code;
                    dashboardSyncQueuedCodes.delete(code);

                    if (typeof sessionStorage !== 'undefined' && sessionStorage.getItem(`amaes_cloud_synced_${code}`) === '1') {
                        continue;
                    }

                    if (processedCount > 0 && throttleMs > 0) {
                        await new Promise(resolve => setTimeout(resolve, throttleMs));
                    }
                    processedCount += 1;
                    dashboardSyncInFlightCode = code;

                    let syncSucceeded = false;
                    try {
                        const res = await syncAnswersFromCloud(code, null, course.title || '');
                        syncSucceeded = true;
                        if (res && res.count > 0 && typeof injectDashboardCourseBadges === 'function') {
                            injectDashboardCourseBadges();
                        }
                    } catch (e) {
                        logDebug(`Dashboard auto-sync note for ${code}: ${e.message}`);
                        if (typeof autoScrapeAmauoed !== 'undefined' && autoScrapeAmauoed) {
                            try {
                                const link = await autoFindAmauoedLink(code, course.title || '');
                                if (link) {
                                    const scraped = await loadAllAmauoedAnswers(link);
                                    if (scraped && scraped.length > 0) {
                                        mergeAnswersIntoCache(code, scraped, 'Study-Guide');
                                        syncSucceeded = true;
                                        if (typeof injectDashboardCourseBadges === 'function') {
                                            injectDashboardCourseBadges();
                                        }
                                    }
                                }
                            } catch (scrapeErr) {
                                logDebug(`Dashboard study-guide fallback note for ${code}: ${scrapeErr.message}`);
                            }
                        }
                    } finally {
                        if (syncSucceeded && typeof sessionStorage !== 'undefined') {
                            try {
                                sessionStorage.setItem(`amaes_cloud_synced_${code}`, '1');
                            } catch (_) {}
                        }
                        dashboardSyncInFlightCode = null;
                    }
                }
            } finally {
                isDashboardSyncRunning = false;
                dashboardSyncInFlightCode = null;
                activeDashboardSyncPromise = null;
            }
        })();

        return activeDashboardSyncPromise;
    }

    async function initializeToolkit() {
        await handleAccountSwitcherNavigation();
        if (isUserLoggedIn()) {
            await completeAccountSwitcherLoginCapture();
            if (await completeAccountSwitcherReturn()) return;
        } else {
            await setupAccountSwitcherLoginCapture();
            logDebug("User not logged in; skipping UI mounting.");
            return;
        }
        if (typeof checkPreloadedClientCompatibility === 'function' && !checkPreloadedClientCompatibility()) return;
        verifyClientCompatibility().catch(() => true);

        checkPendingUpdateInstallation();
        setupPendingUpdateFocusListener();
        document.getElementById('amaes-topbar-version-badge')?.remove();

        const cachedLatest = localStorage.getItem('amaes_latest_version_seen');
        if (cachedLatest && isNewerVersion(cachedLatest, SCRIPT_VERSION)) {
            injectTopNavUpdateNotification(cachedLatest);
        } else {
            localStorage.removeItem('amaes_latest_version_seen');
            document.getElementById('amaes-topnav-update-item')?.remove();
        }

        if (typeof applyRemoteStyleOverrides === 'function') {
            applyRemoteStyleOverrides();
        }
        createPanel();
        checkForScriptUpdates(false);

        // Strict Terms Acceptance Guard: if not acknowledged, pause all tools except update checking
        const isTermsAccepted = isTermsAcknowledged();
        if (!isTermsAccepted) {
            autoQuizMode = false;
            toolkitStorage.set('amaes_auto_quiz_mode', 'false');
            showWelcomeOnboardingModal(true);
            logDebug("Terms not acknowledged. Toolkit paused in locked state.");
            return;
        }

        startCapabilityTips();
        if (typeof bindRelayFlushLifecycle === 'function') {
            bindRelayFlushLifecycle();
        }
        setupQuizAutomation();
        if (typeof flushRelayOutbox === 'function') {
            flushRelayOutbox().catch(() => {});
        }
        setupQuizKeyboardShortcuts();

        try {
            const IDLE_RESUME_MS = 20 * 60 * 1000;
            const LAST_ACTIVE_KEY = 'amaes_last_moodle_activity_ts';
            const checkAndPingActivity = (isResumeEvent = false) => {
                const now = Date.now();
                const lastActive = Number(localStorage.getItem(LAST_ACTIVE_KEY) || 0);
                const wasIdleLong = lastActive > 0 && (now - lastActive) >= IDLE_RESUME_MS;
                localStorage.setItem(LAST_ACTIVE_KEY, String(now));
                if (typeof noteContributorActivity === 'function') {
                    if (wasIdleLong || (!isResumeEvent && checkIsQuizPage())) {
                        noteContributorActivity({ force: true }).catch(() => {});
                    } else {
                        noteContributorActivity().catch(() => {});
                    }
                }
            };
            checkAndPingActivity(false);
            if (typeof document !== 'undefined' && !window.__amaesContributorVisibilityBound) {
                window.__amaesContributorVisibilityBound = true;
                document.addEventListener('visibilitychange', () => {
                    if (!document.hidden && (checkIsQuizPage() || checkIsCoursePage())) {
                        checkAndPingActivity(true);
                    }
                });
            }
        } catch (_) {}
        if (typeof decorateNativeActivityNavigation === 'function') {
            decorateNativeActivityNavigation();
        }
        if (typeof injectQuizBottomNavigation === 'function') {
            injectQuizBottomNavigation();
        }
        setupBreadcrumbListeners();
        if (typeof setupAutoViewBadges === 'function') {
            setupAutoViewBadges();
            if (typeof scanAndAutoMark100PercentQuizzesOnCoursePage === 'function') {
                scanAndAutoMark100PercentQuizzesOnCoursePage();
            }
            if (typeof checkIsCoursePage === 'function' && checkIsCoursePage()) {
                let courseViewDebounce = null;
                const courseViewObs = new MutationObserver(() => {
                    if (courseViewDebounce) clearTimeout(courseViewDebounce);
                    courseViewDebounce = setTimeout(() => {
                        setupAutoViewBadges();
                        if (typeof scanAndAutoMark100PercentQuizzesOnCoursePage === 'function') {
                            scanAndAutoMark100PercentQuizzesOnCoursePage();
                        }
                    }, 400);
                });
                const mainTarget = document.getElementById('region-main') || document.querySelector('.course-content') || document.body;
                if (mainTarget) {
                    courseViewObs.observe(mainTarget, { childList: true, subtree: true });
                }
            }
        }
        showWelcomeOnboardingModal(false);
        injectDashboardCourseBadges();
        if (typeof autoCloseCourseIndexDrawer === 'function') {
            autoCloseCourseIndexDrawer();
        }
        if (typeof injectCourseConfidenceCard === 'function') {
            injectCourseConfidenceCard();
        } else {
            injectCourseReviewabilityNotice();
        }
        if (typeof sendPassiveTelemetryPulse === 'function' && (typeof isTelemetryOptInEnabled === 'function' ? isTelemetryOptInEnabled() : !(typeof localStorage !== 'undefined' && localStorage.getItem('amaes_telemetry_opt_in') === 'false'))) {
            sendPassiveTelemetryPulse();
        }

        if (checkIsQuizViewPage() || checkIsQuizSummaryPage() || checkIsReviewPage()) {
            try {
                const cInfo = typeof detectCourseInfo === 'function' ? detectCourseInfo() : {};
                if (cInfo && cInfo.courseId && typeof localStorage !== 'undefined') {
                    localStorage.removeItem(`amaes_course_grades_cache_time_${cInfo.courseId}`);
                }
                if (typeof window !== 'undefined') {
                    window.__amaesCourseGradesCacheTime = 0;
                }
            } catch (_) {}
        }

        if (checkIsQuizViewPage()) {
            const promotedOk = promoteAttemptEvidenceFromScore();
            if (!promotedOk) {
                setTimeout(() => {
                    try { promoteAttemptEvidenceFromScore(); } catch (_) {}
                }, 800);
            }
        }

        if (checkIsQuizViewPage()) {
            try {
                const landingData = parseQuizLandingData();
                if (landingData && landingData.cmid) {
                    localStorage.setItem('amaes_quiz_attempts_' + landingData.cmid, JSON.stringify(landingData));
                }
            } catch (_) {}
            if (typeof injectQuizBottomNavigation === 'function') {
                injectQuizBottomNavigation();
                setTimeout(() => {
                    try { injectQuizBottomNavigation(); } catch (_) {}
                }, 600);
            }
        }

        // Auto-Harvest past quizzes: scan Grade Report once per session per course or all courses on dashboard
        if (autoHarvestGrades) {
            try {
                const isGradesPage = window.location.pathname.includes('/grade/report/user/index.php');
                const isCoursePage = window.location.pathname.includes('/course/view.php');
                const isDashboard = window.location.pathname.includes('/my/') || window.location.pathname.includes('courses.php');

                if (isDashboard) {
                    if (!sessionStorage.getItem('amaes_dash_harvested')) {
                        sessionStorage.setItem('amaes_dash_harvested', '1');
                        setTimeout(() => {
                            setLog("Auto-Harvest: Scanning all enrolled courses in background...", "var(--accent-blue)", "Auto-populating database with past verified answers");
                            executeGradesHarvester();
                        }, 2500);
                    }
                } else if (isGradesPage || isCoursePage) {
                    const cInfo = detectCourseInfo();
                    const courseKey = (cInfo && cInfo.subjectCode && cInfo.subjectCode !== 'DEFAULT' && cInfo.subjectCode !== 'GENERAL')
                        ? cInfo.subjectCode
                        : (cInfo?.courseId || new URLSearchParams(window.location.search).get('id') || 'grades');
                    const lastScan = parseInt(sessionStorage.getItem(`amaes_auto_harvest_time_${courseKey}`) || '0', 10);
                    const shouldScan = (Date.now() - lastScan > 60000);
                    if (shouldScan) {
                        sessionStorage.setItem(`amaes_auto_harvest_time_${courseKey}`, String(Date.now()));
                        setTimeout(() => {
                            if (isCoursePage && typeof batchHarvestCourseReviews === 'function') {
                                setLog(`Auto-Harvest: Scanning all available reviews for <b>${courseKey}</b> in background...`, "var(--accent-blue)");
                                batchHarvestCourseReviews(cInfo?.courseId, cInfo?.subjectCode, null, true);
                            } else {
                                setLog(`Auto-Harvest: Scanning past quizzes for <b>${courseKey}</b> in background...`, "var(--accent-blue)");
                                executeGradesHarvester();
                            }
                        }, 1200);
                    }
                }
            } catch (e) {
                logDebug(`Auto grades harvest error: ${e.message}`);
            }
        }

        // Auto Cloud Sync: sync answers from community repository once per session in background
        if (autoCloudSync) {
            try {
                const cInfo = detectCourseInfo();
                const sc = cInfo ? cInfo.subjectCode : null;
                if (sc && sc !== 'GENERAL' && sc !== 'DEFAULT' && !sessionStorage.getItem(`amaes_cloud_synced_${sc}`)) {
                    sessionStorage.setItem(`amaes_cloud_synced_${sc}`, '1');
                    setLog(`Auto-syncing community database for <b>${sc}</b>...`, "var(--accent-blue)");
                    syncAnswersFromCloud(sc, null, cInfo.subjectName || '').then(async (res) => {
                        if (res && res.count > 0) {
                            const archiveCount = res.jennysonlineCount || 0;
                            showToast(`Loaded ${res.cachedCount || 0} cached entries and ${archiveCount} unconfirmed archive suggestions for ${sc}.`);
                            setLog(`Loaded <b>${res.cachedCount || 0}</b> cached entries and <b>${archiveCount}</b> locally cached, unconfirmed archive suggestions for <b>${sc}</b>.`, "var(--accent-green)");
                            const fresh = getCachedAnswers(sc);
                            const lbl = document.getElementById('fetch-btn-label');
                            if (lbl && fresh) lbl.innerText = `Refresh Answers (${fresh.length} cached)`;
                            if (checkIsQuizPage() && (autoHighlightQuiz || autoPickQuiz || autoQuizMode)) {
                                const archiveAnswers = archiveCount > 0 ? await loadJennysonlineAnswersForCourse(sc) : [];
                                highlightQuizAnswers((fresh || []).concat(archiveAnswers), Boolean(autoQuizMode || autoPickQuiz));
                            }
                        }
                    }).catch(async (err) => {
                        logDebug(`Auto cloud sync note for ${sc}: ${err.message}`);
                        if (autoScrapeAmauoed) {
                            const link = await autoFindAmauoedLink(sc, cInfo.subjectName || '');
                            if (link) {
                                const scraped = await loadAllAmauoedAnswers(link);
                                if (scraped && scraped.length > 0) {
                                    mergeAnswersIntoCache(sc, scraped, 'Study-Guide');
                                    showToast(`Loaded ${scraped.length} study-guide entries for ${sc}!`);
                                    setLog(`Loaded <b>${scraped.length}</b> study-guide entries for <b>${sc}</b>.`, "var(--accent-green)");
                                    const fresh = getCachedAnswers(sc);
                                    const lbl = document.getElementById('fetch-btn-label');
                                    if (lbl && fresh) lbl.innerText = `Refresh Answers (${fresh.length} cached)`;
                                    if (checkIsQuizPage()) {
                                        highlightQuizAnswers(fresh, Boolean(autoQuizMode || autoPickQuiz));
                                    }
                                }
                            }
                        }
                    });
                }
            } catch (e) {
                logDebug(`Auto cloud sync error: ${e.message}`);
            }

            // Dashboard Auto-Sync: automatically sync all detected courses visible on dashboard
            try {
                const isDashboard = window.location.pathname.includes('/my/') || window.location.pathname.includes('courses.php') || window.location.pathname === '/' || window.location.pathname.endsWith('/index.php');
                if (isDashboard) {
                    setTimeout(() => {
                        const dashCourses = detectDashboardCourses();
                        enqueueDashboardCourseSync(dashCourses);
                    }, 1200);
                }
            } catch (e) {
                logDebug(`Dashboard auto-sync error: ${e.message}`);
            }
        }

        // Observe DOM mutations on dashboard to tag dynamically loaded course cards & auto-sync
        if (window.location.pathname.includes('/my/') || window.location.pathname.includes('courses.php')) {
            let debounceTimer = null;
            const obs = new MutationObserver(() => {
                injectDashboardCourseBadges();
                if (autoCloudSync) {
                    if (debounceTimer) clearTimeout(debounceTimer);
                    debounceTimer = setTimeout(() => {
                        const dashCourses = detectDashboardCourses();
                        enqueueDashboardCourseSync(dashCourses);
                    }, 1500);
                }
            });
            obs.observe(document.body, { childList: true, subtree: true });
        }

    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initializeToolkit);
    } else {
        initializeToolkit();
    }

})();

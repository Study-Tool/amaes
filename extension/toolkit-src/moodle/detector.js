    // ==========================================
    // Course & Activity Detection
    // ==========================================

    const KNOWN_COURSES = {
        // Computer Science
        "CS6202": "Algorithms and Complexity",
        "CS6204": "Computer Architecture and Organization",
        "CS6205": "Automata Theory and Formal Languages",
        "CS6206": "Principles of Operating Systems",
        "CS6209": "Software Engineering 1",
        "CS6300": "Software Engineering 2",
        "CS6301": "Logic Design and Digital Computer Circuits",
        "CS6309": "Introduction to Machine Learning",
        "CS6326": "Mobile Application Development",
        // Information Technology
        "IT6201": "Data Structures and Algorithm Analysis",
        "IT6202": "Data Structures and Algorithms",
        "IT6203": "Web Systems and Technologies 1",
        "IT6204": "Web Systems and Technologies 2",
        "IT6205": "Information Assurance and Security 1",
        "IT6205A": "Information Assurance and Security 1",
        "IT6206": "Information Assurance and Security 2",
        "IT6207": "Database Systems 1",
        "IT6208": "System Integration and Architecture 1",
        "IT6209": "Introduction to Multimedia",
        "IT6210": "Systems Administration and Maintenance",
        "IT6220": "Information Management",
        "IT6221": "Data Communications and Networking 1",
        "IT6222": "Data Communications and Networking 2",
        "IT6224": "Data Communications and Networking 3",
        "IT6224B": "Data Communications and Networking 3",
        "IT6300": "Cloud Computing",
        "IT6301": "Technopreneurship",
        "IT6302": "System Analysis and Design",
        "IT6310": "Network Security",
        "IT6320": "Social and Professional Issues",
        "IT6322": "Mobile Application Development",
        "IT6322A": "Mobile Application Development",
        "IT6323": "Human Computer Interaction",
        "IT6324": "Information Assurance and Security",
        // Information Technology Education Core
        "ITE6100": "Introduction to Computing",
        "ITE6101": "Computer Programming 1",
        "ITE6102": "Computer Programming 1",
        "ITE6103": "Computer Programming 2",
        "ITE6104": "Computer Programming 2",
        "ITE6200": "Application Development and Emerging Technology",
        "ITE6201": "Data Structures and Algorithm Analysis",
        "ITE6220": "Information Management",
        "ITE6300": "Cloud Computing and Internet of Things",
        "ITE6301": "Technopreneurship",
        // Mathematics & Sciences
        "MATH6100": "Calculus 1",
        "MATH6101": "Calculus 2",
        "MATH6102": "Discrete Mathematics",
        // General Education & Institutional
        "GE6100": "Understanding the Self",
        "GE6101": "Readings in Philippine History",
        "GE6102": "The Contemporary World",
        "GE6103": "Mathematics in the Modern World",
        "GE6104": "Purposive Communication",
        "GE6105": "Art Appreciation",
        "GE6106": "Science, Technology and Society",
        "GE6107": "Ethics",
        "GE6108": "Rizal's Life and Works",
        "GE6301": "Gender and Society",
        "GE6115": "Art Appreciation",
        "ETHNS6101": "Euthenics 1",
        "ETHNS6102": "Euthenics 2",
        "NSTP6101": "National Service Training Program 1",
        "NSTP6102": "National Service Training Program 2",
        "PE6101": "Physical Education 1",
        "PE6102": "Physical Education 2",
        "PE6103": "Physical Education 3",
        "PE6104": "Physical Education 4"
    };

    function resolveKnownCourseName(code) {
        if (!code) return "";
        const clean = String(code).trim().toUpperCase();
        if (KNOWN_COURSES[clean]) return KNOWN_COURSES[clean];
        const base = clean.replace(/[A-Za-z]+$/, '');
        if (base && KNOWN_COURSES[base]) return KNOWN_COURSES[base];
        return clean;
    }

    function detectAssessmentOrigin() {
        const host = (window.location && window.location.hostname) ? window.location.hostname.toLowerCase() : '';
        const isExamHost = host.includes('exam');
        const breadcrumbItems = Array.from(document.querySelectorAll('.breadcrumb-item, .breadcrumb a, nav.breadcrumb a, .breadcrumb span'))
            .map(el => (el.innerText || '').trim())
            .filter(Boolean);
        const breadcrumbText = breadcrumbItems.join(' ').toLowerCase();
        const heading = (document.querySelector('.page-header-headings h1, #page-header h1, #region-main h2, #region-main h3')?.innerText || '').trim().toLowerCase();
        const title = (document.title || '').toLowerCase();
        const combined = `${breadcrumbText} ${heading} ${title}`;

        const isExam = isExamHost || /\b(?:exam|examination|prelim\s+exam|midterm\s+exam|prefinal\s+exam|final\s+exam)\b/i.test(combined);

        let examPhase = 'Quiz';
        if (isExam) {
            if (/\bprelim(?:\s+lab)?\s+exam\b/i.test(combined) || /\bprelim\b/i.test(combined)) {
                examPhase = combined.includes('lab') ? 'Prelim Lab Exam' : 'Prelim Exam';
            } else if (/\bmidterm(?:\s+lab)?\s+exam\b/i.test(combined) || /\bmidterm\b/i.test(combined)) {
                examPhase = combined.includes('lab') ? 'Midterm Lab Exam' : 'Midterm Exam';
            } else if (/\bprefinal\b/i.test(combined)) {
                examPhase = 'Prefinal Exam';
            } else if (/\bfinal\b/i.test(combined)) {
                examPhase = 'Final Exam';
            } else {
                examPhase = 'Exam';
            }
        } else if (/\bquiz\b/i.test(combined)) {
            const quizMatch = combined.match(/\bquiz\s*\d+\b/i) || heading.match(/\bquiz\s*\d+\b/i);
            examPhase = quizMatch ? quizMatch[0].replace(/\bquiz\s*/i, 'Quiz ') : 'Quiz';
        }

        return {
            originType: isExam ? 'exam' : 'quiz',
            originLabel: examPhase,
            isExam,
            isExamHost
        };
    }

    function detectCourseInfo() {
        let fullTitle = '';
        const codeRegex = /(?:^|[^A-Za-z0-9]|ugrd[_-])([A-Za-z]{2,6}\d{3,4}[A-Za-z]*)\b/i;

        const candidates = [];
        const addCandidate = (txt) => {
            const cleaned = String(txt || '').replace(/\s+/g, ' ').trim();
            if (cleaned && !candidates.includes(cleaned)) candidates.push(cleaned);
        };
        const heading = document.querySelector('.page-header-headings h1, #page-header h1, .page-header-title');
        if (heading) addCandidate(heading.innerText || heading.textContent);

        const breadcrumbNodes = document.querySelectorAll('.breadcrumb-item, .breadcrumb-item a, nav.breadcrumb a, .breadcrumb a, #page-navbar a');
        for (const node of breadcrumbNodes) {
            addCandidate(node.innerText || node.textContent);
        }
        if (document.title) addCandidate(document.title);

        let bestCandidate = '';
        for (const cand of candidates) {
            if (codeRegex.test(cand)) {
                bestCandidate = cand;
                break;
            }
        }
        if (!bestCandidate && candidates.length > 0) {
            bestCandidate = candidates[0];
        }
        fullTitle = bestCandidate;

        let subjectCode = '';
        let subjectName = '';

        const isSemesterOrPrefixToken = (s) => /^(?:\d{3,5}[A-Za-z]?|UGRD|TERM\s*\d+)$/i.test(String(s || '').trim());
        const stripSemesterTokens = (s) => String(s || '')
            .replace(/^(?:\d{3,5}[A-Za-z]?\s*[-–:|]\s*)+/i, '')
            .replace(/(?:\s*[-–:|]\s*\d{3,5}[A-Za-z]?)+$/i, '')
            .replace(/\bUGRD[_-]?$/i, '')
            .trim();

        const codeMatch = fullTitle.match(codeRegex);
        if (codeMatch) {
            subjectCode = codeMatch[1].toUpperCase();

            const codeIndex = fullTitle.indexOf(codeMatch[1]);
            if (codeIndex !== -1) {
                const after = stripSemesterTokens(fullTitle.substring(codeIndex + codeMatch[1].length).trim().replace(/^[:\-–|\s]+/, '').split('|')[0].trim());
                const before = stripSemesterTokens(fullTitle.substring(0, codeIndex).trim().replace(/[:\-–|\s]+$/, '').split('|')[0].trim());
                if (after && after.length > 2 && !isSemesterOrPrefixToken(after)) {
                    subjectName = after;
                } else if (before && before.length > 2 && !isSemesterOrPrefixToken(before)) {
                    subjectName = before;
                }
            } else {
                const stripped = stripSemesterTokens(fullTitle.replace(codeMatch[1], '').replace(/^[:\-–\s]+/, '').trim());
                if (stripped && !isSemesterOrPrefixToken(stripped)) {
                    subjectName = stripped;
                }
            }
        }

        let currentActivityTitle = '';
        if (window.location.pathname.includes('/mod/quiz/')) {
            const quizHeader = document.querySelector('.page-header-headings h1, #region-main h2, #region-main h3');
            if (quizHeader) {
                currentActivityTitle = (quizHeader.innerText || quizHeader.textContent || '').trim();
            }
        }

        let courseId = '';
        let hasDirectCourseId = false;
        if (window.location.pathname.includes('/course/view.php') || window.location.pathname.includes('/grade/report/')) {
            courseId = new URLSearchParams(window.location.search).get('id') || '';
            if (courseId) hasDirectCourseId = true;
        }
        if (!courseId) {
            const courseSelectors = [
                'ol.breadcrumb a[href*="/course/view.php"]',
                '.breadcrumb a[href*="/course/view.php"]',
                '#page-navbar a[href*="/course/view.php"]',
                'a[data-key="coursehome"]',
                'li[data-key="coursehome"] a',
                '.secondary-navigation a[href*="/course/view.php"]',
                '#courseindex a[href*="/course/view.php"]',
                '[data-region="courseindex"] a[href*="/course/view.php"]',
                'a[href*="/course/view.php?id="]',
                'a[href*="/grade/report/user/index.php?id="]'
            ];
            for (const sel of courseSelectors) {
                const el = document.querySelector(sel);
                const href = el ? (el.getAttribute('href') || el.href || '') : '';
                if (href) {
                    const m = href.match(/[?&]id=(\d+)/);
                    if (m && m[1]) {
                        courseId = m[1];
                        hasDirectCourseId = true;
                        break;
                    }
                }
            }
        }
        if (!courseId && document.body) {
            const bodyMatch = document.body.className ? document.body.className.match(/\bcourse-(\d+)\b/) : null;
            if (bodyMatch && bodyMatch[1] !== '1') {
                courseId = bodyMatch[1];
                hasDirectCourseId = true;
            }
        }

        if (!subjectCode) {
            try {
                if (courseId) {
                    const byId = sessionStorage.getItem(`amaes_course_code_by_id_${courseId}`) ||
                        localStorage.getItem(`amaes_course_code_by_id_${courseId}`);
                    if (byId) {
                        subjectCode = byId.toUpperCase();
                    } else {
                        const lastCourseId = sessionStorage.getItem('amaes_current_course_id') || localStorage.getItem('amaes_last_active_course_id') || '';
                        if (lastCourseId && lastCourseId === courseId) {
                            subjectCode = (sessionStorage.getItem('amaes_last_active_subject_code') || localStorage.getItem('amaes_last_active_subject_code') || '').toUpperCase();
                        }
                    }
                } else {
                    subjectCode = (sessionStorage.getItem('amaes_last_active_subject_code') || localStorage.getItem('amaes_last_active_subject_code') || '').toUpperCase();
                }
            } catch (_) {}
        }

        if (!courseId) {
            try {
                courseId = sessionStorage.getItem('amaes_current_course_id') || localStorage.getItem('amaes_last_active_course_id') || '';
            } catch (_) {}
        }
        if (courseId) {
            try {
                sessionStorage.setItem('amaes_current_course_id', courseId);
                localStorage.setItem('amaes_last_active_course_id', courseId);
                if (subjectCode && subjectCode !== 'GENERAL' && subjectCode !== 'DEFAULT') {
                    sessionStorage.setItem(`amaes_course_code_by_id_${courseId}`, subjectCode);
                    localStorage.setItem(`amaes_course_code_by_id_${courseId}`, subjectCode);
                }
            } catch (_) {}
        }
        if (subjectCode && subjectCode !== 'GENERAL' && subjectCode !== 'DEFAULT' && (hasDirectCourseId || !courseId)) {
            try {
                sessionStorage.setItem('amaes_last_active_subject_code', subjectCode);
                localStorage.setItem('amaes_last_active_subject_code', subjectCode);
            } catch (_) {}
        }

        if (!subjectName || subjectName.toUpperCase() === subjectCode || isSemesterOrPrefixToken(subjectName)) {
            const fallback = resolveKnownCourseName(subjectCode);
            if (fallback && fallback !== subjectCode) {
                subjectName = fallback;
            }
        }

        const assessmentOrigin = detectAssessmentOrigin();

        return {
            fullTitle,
            subjectCode,
            subjectName,
            courseId,
            currentActivityTitle,
            assessmentOrigin,
            originType: assessmentOrigin.originType,
            originLabel: assessmentOrigin.originLabel
        };
    }

    function checkIsCoursePage() {
        return window.location.pathname.includes('/course/view.php') ||
               window.location.pathname.includes('/mod/') ||
               Boolean(document.querySelector('.course-content, .course-section, #region-main .activity, .activity-item, .que'));
    }

    function checkIsQuizPage() {
        return window.location.pathname.includes('/mod/quiz/attempt.php') ||
               window.location.pathname.includes('/mod/quiz/summary.php') ||
               window.location.pathname.includes('/mod/quiz/review.php') ||
               window.location.pathname.includes('/mod/quiz/view.php') ||
               Boolean(document.querySelector('.que, .quizsummarytable, #region-main .summarytable, .quizattemptsummary'));
    }

    function checkIsReviewPage() {
        if (window.location.pathname.includes('/mod/quiz/review.php')) return true;
        if (document.querySelector('#page-mod-quiz-review, body.path-mod-quiz-review, .quizreviewsummary, table.quizreviewsummary')) return true;
        if (document.querySelector('.que .outcome, .que .rightanswer')) return true;
        if (Array.from(document.querySelectorAll('a, button, input[type="submit"], .submitbtns a')).some(el => /finish\s+review/i.test(el.textContent || el.value || ''))) return true;
        return false;
    }

    function checkIsQuizAttemptPage() {
        return window.location.pathname.includes('/mod/quiz/attempt.php');
    }

    function checkIsQuizSummaryPage() {
        return window.location.pathname.includes('/mod/quiz/summary.php') ||
               Boolean(document.querySelector('.quizsummarytable, #region-main .summarytable'));
    }

    function checkIsQuizViewPage() {
        return window.location.pathname.includes('/mod/quiz/view.php') ||
               Boolean(document.querySelector('.quizattemptsummary, #region-main .generaltable, .generaltable.quizattemptsummary'));
    }

    // String Normalization for Question & Answer Matching
    function normalizeText(str) {
        if (!str) return '';
        // Unescape HTML entities
        const doc = new DOMParser().parseFromString(str, 'text/html');
        let text = doc.body.textContent || '';
        text = text.toLowerCase().trim();
        text = unscriptDigits(text);
        // Remove question numbering like "1.", "(1)", "question 1:", "question no. 1", "question #1", "q1.", "item 1:"
        // Require punctuation or surrounding parens for bare leading digits so quantities like "700 yard" stay intact
        text = text.replace(/^(?:(?:question|item|q)\s*(?:no\.?|#)?\s*\d+[\s:.-]*|\(\d+\)[\s:.)-]*|\d+[:.)-]+\s*)/i, '');
        // Strip common question instructions / preambles:
        // e.g. "Choose the best answer.", "Select the correct answer.", "Read the statement carefully and select the best answer."
        const preambleRegex = /^(?:(?:direction|directions|instruction|instructions)\s*[:.\-–]\s*)?(?:read\s+(?:each\s+|the\s+)?(?:statement|question|passage)s?\s+(?:carefully\s+)?(?:and\s+)?)?(?:choose|select|pick|identify|mark)\s+(?:the\s+)?(?:best|correct|appropriate|right)\s+(?:answer|choice|option)[.:?!;\s–-]*/i;
        while (preambleRegex.test(text)) {
            const nextText = text.replace(preambleRegex, '').trim();
            if (nextText.length === 0) break;
            text = nextText;
        }
        // Strip trailing prompt instructions like "select one:", "choose one:", etc.
        const trailingPromptRegex = /\b(?:select\s+one|select\s+one\s+or\s+more|choose\s+one|choose\s+one\s+or\s+more|choose\s+the\s+best\s+answer)[:.]?\s*$/i;
        if (trailingPromptRegex.test(text)) {
            const nextText = text.replace(trailingPromptRegex, '').trim();
            if (nextText.length > 0) text = nextText;
        }
        // Normalize unicode hyphens/dashes/minus signs to ASCII hyphen
        text = text.replace(/[\u2010-\u2014\u2212]/g, '-');
        // Strip multiple underscores down to single placeholder
        text = text.replace(/_{2,}/g, '___');
        // Strip extra whitespace
        text = text.replace(/\s+/g, ' ');
        // Strip trailing punctuation
        text = text.replace(/[.:?!;,]+$/, '');
        return text.trim();
    }

    function stripQuestionMarkup(text) {
        if (!text) return '';
        let prev;
        let curr = String(text);
        // Iteratively strip innermost bracket tokens first (moodle-asset, dropdown, blank, ____, image)
        do {
            prev = curr;
            curr = curr.replace(/\[\s*(?:moodle-asset|dropdown|blank|image|___+)[^\[\]]*\]/gi, ' ');
        } while (curr !== prev);
        // Strip any remaining outer container tags (e.g. outer [Image: ...])
        do {
            prev = curr;
            curr = curr.replace(/\[\s*(?:image|dropdown|blank)[^\[\]]*\]/gi, ' ');
        } while (curr !== prev);
        return curr;
    }

    function normalizeQuestionMatchKey(value) {
        return normalizeText(stripQuestionMarkup(value))
            .replace(/\[\s*_{2,}(?:\s*:\s*[\s\S]*?)?\s*\]/g, ' ')
            .replace(/[_\u00a0]+/g, ' ')
            .trim()
            .replace(/^[:?!;,—–-]+\s*/g, '')
            .replace(/^(?:(?:identify\s+(?:the\s+)?(?:following|term|what\s+is\s+being\s+described)|fill\s+in\s+the\s+blanks?|complete\s+the\s+(?:statement|sentence|following)|identification|identify))\s*[:.-]*\s*/i, '')
            .replace(/^[:?!;,—–-]+\s*/g, '')
            .replace(/^(?:answer\s+)?question\s*(?:no\.?|#)?\s*\d+[\s:.-]*/i, '')
            .replace(/\s+\banswer\s+question\s*(?:no\.?|#)?\s*\d+[\s:.-]*$/i, '')
            .replace(/^(?:(?:this\s+(?:command|method|function)|jquery\s+(?:method|command|function)|it)\s+(?:is\s+)?(?:used\s+to\s+|that\s+is\s+used\s+to\s+))/i, '')
            .replace(/\bcreates\b/gi, 'create')
            .replace(/\s+/g, ' ')
            .replace(/^[:?!;,—–-]+\s*/g, '')
            .replace(/[.:?!;,—–-]+$/g, '')
            .trim();
    }

    function questionTextMatches(left, right) {
        const leftNorm = normalizeQuestionMatchKey(left);
        const rightNorm = normalizeQuestionMatchKey(right);
        if (!leftNorm || !rightNorm) return false;
        if (leftNorm === rightNorm) return true;

        const longer = leftNorm.length >= rightNorm.length ? leftNorm : rightNorm;
        const shorter = leftNorm.length >= rightNorm.length ? rightNorm : leftNorm;

        // Permit harmless prompt markup differences, but never short-token matches
        // or collisions where extra content contains code identifiers or qualifiers.
        if (shorter.length > 20 && longer.includes(shorter)) {
            const idx = longer.indexOf(shorter);
            const prefix = longer.slice(0, idx).trim();
            const suffix = longer.slice(idx + shorter.length).trim();
            const extra = `${prefix} ${suffix}`.trim();
            if (/\b(?:not|never|no|false|true)\b/i.test(extra)) return false;
            if (/^\.[a-z0-9_]+/i.test(prefix) || /\.[a-z0-9_]+\s*\(/i.test(extra)) return false;
            // Reject blank-vs-statement collisions like "[____] is the process of X" vs "Segment is the process of X"
            if (prefix && /^(?:is|are|was|were|refers|means|consists|has|have|can|will|does|do)\b/i.test(shorter)) return false;
            return (shorter.length / longer.length) >= 0.70;
        }

        return false;
    }

    // Helper to unscript unicode superscript and subscript digits to standard digits
    function unscriptDigits(str) {
        if (!str) return '';
        const map = {
            '⁰':'0','¹':'1','²':'2','³':'3','⁴':'4','⁵':'5','⁶':'6','⁷':'7','⁸':'8','⁹':'9',
            '₀':'0','₁':'1','₂':'2','₃':'3','₄':'4','₅':'5','₆':'6','₇':'7','₈':'8','₉':'9'
        };
        return str.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹₀₁₂₃₄₅₆₇₈₉]/g, ch => map[ch] || ch);
    }

    function normalizeChoice(str) {
        if (!str) return '';
        let text = str;
        if (typeof DOMParser !== 'undefined' && /<[a-z][\s\S]*>/i.test(str)) {
            try {
                const doc = new DOMParser().parseFromString(str, 'text/html');
                const imgs = doc.body.querySelectorAll('img');
                let extracted = doc.body.textContent || '';
                if (!extracted.trim() && imgs.length > 0) {
                    extracted = Array.from(imgs).map(img => {
                        const m = (img.src || '').match(/\/pluginfile\.php\/\d+\/question\/(?:answer|questiontext|feedback)\/\d+(?:\/\d+)?\/([^?#\s]+)/i);
                        return img.alt || (m ? `[moodle-asset:${m[1]}]` : img.src) || '';
                    }).join(' ');
                }
                text = extracted || str;
            } catch (_) {}
        }
        text = text.toLowerCase().trim();
        // Moodle answer labels commonly include "a.", "b)", etc.; the
        // stored answer value normally contains only the choice text.
        text = text.replace(/^[a-z]\s*[\.)]\s+/i, '');
        // Normalize Moodle pluginfile image URLs to stable image asset tokens across quiz attempts
        text = text.replace(/https?:\/\/[^\/]+\/pluginfile\.php\/\d+\/question\/(?:answer|questiontext|feedback)\/\d+(?:\/\d+)?\/([^?#\s]+)/gi, '[moodle-asset:$1]');
        // Normalize unicode hyphens/dashes/minus signs to standard hyphen
        text = text.replace(/[\u2010-\u2014\u2212]/g, '-');
        // Remove prefix like "select one: ", "select one or more: ", "a. ", "b) " safely without stripping negative signs
        // Strip unicode checkmarks/crosses and trailing feedback words
        text = text.replace(/[✓✔✗✘✕✖]/g, '');
        text = text.replace(/\s*[\(\[]?(?:correct|incorrect)[\)\]]?\s*$/i, '');
        text = text.replace(/\s+/g, ' ');
        text = text.replace(/[.:?!;,]+$/, '');
        text = unscriptDigits(text);
        return text.trim();
    }

    // Normalize and structure eliminated wrong choices with weighting & deduplication
    function normalizeWrongAnswers(rawWrong) {
        if (!rawWrong || !Array.isArray(rawWrong)) return [];
        return rawWrong.map(item => {
            if (typeof item === 'string') {
                const clean = item.replace(/^[a-zA-Z0-9][.)]\s*/, '').trim();
                const norm = normalizeChoice(clean);
                if (!norm) return null;
                return { text: clean, norm: norm, count: 1, sources: [] };
            }
            if (typeof item === 'object' && item) {
                const txt = (item.text || item.ansRaw || item.choice || '').replace(/^[a-zA-Z0-9][.)]\s*/, '').trim();
                const norm = item.norm || normalizeChoice(txt);
                if (!norm) return null;
                return {
                    text: txt,
                    norm: norm,
                    count: typeof item.count === 'number' ? item.count : (typeof item.weight === 'number' ? item.weight : 1),
                    sources: Array.isArray(item.sources) ? item.sources : []
                };
            }
            return null;
        }).filter(Boolean);
    }

    function splitMultiBlankAnswersSafe(rawAnswer) {
        if (Array.isArray(rawAnswer)) {
            return rawAnswer.map(s => String(s || '').trim()).filter(Boolean);
        }
        const str = String(rawAnswer || '').trim();
        if (!str) return [];

        const tokens = [];
        let current = '';
        let curlyDepth = 0;
        let parenDepth = 0;
        let bracketDepth = 0;

        for (let i = 0; i < str.length; i += 1) {
            const ch = str[i];
            if (ch === '{') {
                curlyDepth += 1;
                current += ch;
            } else if (ch === '}') {
                if (curlyDepth > 0) curlyDepth -= 1;
                current += ch;
            } else if (ch === '(') {
                parenDepth += 1;
                current += ch;
            } else if (ch === ')') {
                if (parenDepth > 0) parenDepth -= 1;
                current += ch;
            } else if (ch === '[') {
                bracketDepth += 1;
                current += ch;
            } else if (ch === ']') {
                if (bracketDepth > 0) bracketDepth -= 1;
                current += ch;
            } else if (
                curlyDepth === 0 &&
                parenDepth === 0 &&
                bracketDepth === 0 &&
                (ch === ',' || ch === ';' || ch === '|' || ch === '\n' || ch === '\r')
            ) {
                const trimmed = current.trim();
                if (trimmed) tokens.push(trimmed);
                current = '';
            } else {
                current += ch;
            }
        }
        const tail = current.trim();
        if (tail) tokens.push(tail);
        return tokens;
    }

    // Auto-closes Moodle 4 Course Index Drawer on course view pages by default
    function autoCloseCourseIndexDrawer() {
        if (typeof window === 'undefined' || typeof document === 'undefined') return false;
        if (!window.location.pathname.includes('/course/view.php')) return false;

        const autoClose = typeof localStorage !== 'undefined'
            ? localStorage.getItem('amaes_auto_close_course_index') !== 'false'
            : true;
        if (!autoClose) return false;

        function tryClose() {
            const drawer = document.querySelector('#theme_boost-drawers-courseindex, .drawer-left');
            const isOpen = (drawer && drawer.classList.contains('show')) ||
                           document.body.classList.contains('drawer-open-left');
            if (!isOpen) return false;

            const closeBtn = document.querySelector(
                'button[data-action="closedrawer"][data-side="left"], ' +
                'button[title*="Close course index" i], ' +
                'button[aria-label*="Close course index" i], ' +
                '#theme_boost-drawers-courseindex [data-action="closedrawer"], ' +
                '.drawer-left [data-action="closedrawer"]'
            );

            if (closeBtn) {
                closeBtn.click();
                return true;
            }
            return false;
        }

        if (!tryClose()) {
            setTimeout(tryClose, 200);
            setTimeout(tryClose, 500);
            setTimeout(tryClose, 1000);
        }
        return true;
    }

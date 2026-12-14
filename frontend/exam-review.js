const byId = id => document.getElementById(id);
const filter = byId('reviewFilter');
const language = byId('reviewLanguage');
const statuses = { correct: 'Correct', wrong: 'Wrong', skipped: 'Skipped' };
const labels = ['A', 'B', 'C', 'D'];
const languageLabels = { en: 'English', te: 'తెలుగు', hi: 'हिन्दी' };
const explanationLabels = { en: 'Explanation', te: 'తెలుగు వివరణ', hi: 'व्याख्या' };
const sourceLabels = { en: 'Source', te: 'మూలం', hi: 'स्रोत' };

function node(tag, text, className) {
    const element = document.createElement(tag);
    if (text) element.textContent = text;
    if (className) element.className = className;
    return element;
}

function addImages(parent, paths, label) {
    paths.forEach((path, index) => {
        if (!/^\/assets\/[a-zA-Z0-9_./-]+\.(?:jpg|jpeg|png|webp|gif)$/i.test(path) || path.includes('..')) return;
        const image = node('img');
        image.alt = `${label} image ${index + 1}`;
        image.loading = 'lazy';
        image.src = /^\/assets\/gate-da-202[456]\//.test(path) ? `${path}?v=clean-3` : path;
        parent.append(image);
    });
}

function renderQuestion(row) {
    const lang = language.value;
    const card = node('article', '', 'review-question');
    card.append(
        node('h3', `Question ${row.number} · ${statuses[row.status]} · ${row.awarded}/${row.marks} marks`),
        node('p', row.questionTranslations[lang] || row.question, 'review-text')
    );
    addImages(card, row.questionImages, `Question ${row.number}`);
    const correctAnswers = row.correctAnswers || (row.correctAnswer ? [row.correctAnswer] : []);
    const choices = node('ul', '', 'review-options');
    const numerical = ['NUMERICAL','NAT'].includes(row.question_type);
    if (numerical) {
        const range = row.acceptedRange;
        const correctAnswerText = row.acceptedRanges?.length
            ? row.acceptedRanges.map(r =>
                r.min === r.max ? r.min :
                `${r.min} to ${r.max} (inclusive)`).join(' or ')
            : range ? `${range.min} to ${range.max} (inclusive)` : row.awardAll ? 'Marks To All' : row.acceptNonnegativeInteger ? 'Any non-negative integer' : correctAnswers.join(', ') || 'Unavailable';
        card.append(node('p', `Your answer: ${row.selected ?? 'Unattempted'}`), node('p', `Correct answer: ${correctAnswerText}`));
    } else labels.forEach((label, index) => {
        const markers = [];
        const selected = row.question_type === 'MSQ' ? row.selected?.includes(label) : label === row.selected;
        if (selected) markers.push('Your answer');
        const isCorrect = !row.awardAll && correctAnswers.includes(label);
        if (isCorrect) markers.push('Correct answer');
        const option = node('li', '', 'review-option');
        option.dataset.correct = String(isCorrect);
        option.dataset.selected = String(!!selected);
        option.append(node('strong', `${label}${markers.length ? ' · ' + markers.join(' · ') : ''}`));
        const content = row.optionTranslations[lang]?.[index] || row.options[index];
        if (content) option.append(document.createTextNode(` — ${content}`));
        addImages(option, row.optionImages[index], `Option ${label}`);
        choices.append(option);
    });
    if (!numerical) card.append(choices);
    if (row.question_type === 'MSQ' && correctAnswers.some(answer => answer.length > 1)) {
        const sets = correctAnswers.map(answer => [...answer].join(', '));
        card.append(node('p', 'Accepted option sets: ' + sets.join(' or ')));
    }
    if (row.selected === null) card.append(node('p', 'You skipped this question.'));
    if (row.awardAll) card.append(node('p', row.question_type === 'NAT' ? 'Marks To All in the final key. Everyone receives full credit.' : 'Dropped in the final key. Everyone receives full credit.'));
    if (!correctAnswers.length && !row.awardAll && !row.acceptNonnegativeInteger && !row.acceptedRange && !row.acceptedRanges?.length) card.append(node('p', 'The answer key is unavailable for this question.'));
    if (!numerical && row.status === 'wrong' && row.correctAnswer) {
        const index = labels.indexOf(row.correctAnswer);
        const answer = row.optionTranslations.te?.[index] || row.options[index];
        const correct = node('p', `సరైన జవాబు: ${row.correctAnswer}${answer ? ' — ' + answer : ''}`, 'review-text');
        correct.lang = 'te';
        card.append(correct);
    }
    const translatedExplanation = row.explanationTranslations?.[lang];
    if (translatedExplanation || row.explanationTe) {
        const explanationLanguage = translatedExplanation ? lang : 'te';
        const explanation = node('div', '', 'review-explanation');
        explanation.lang = explanationLanguage;
        explanation.append(node('strong', explanationLabels[explanationLanguage]),
            node('p', translatedExplanation || row.explanationTe, 'review-text'));
        if (row.explanationSource?.startsWith('https://')) {
            const source = node('a', sourceLabels[explanationLanguage]);
            source.href = row.explanationSource;
            source.target = '_blank';
            source.rel = 'noopener';
            explanation.append(source);
        }
        card.append(explanation);
    } else if (row.explanation) {
        const explanation = node('div', '', 'review-explanation');
        explanation.append(node('strong', 'Explanation'), node('p', row.explanation, 'review-text'));
        card.append(explanation);
    }
    return card;
}

function showLogin() {
    byId('reviewStatus').textContent = 'Log in to view your exam review.';
    const login = node('a', 'Log in', 'review-login');
    login.href = `/login.html?redirect=${encodeURIComponent(location.pathname + location.search)}`;
    byId('reviewStatus').append(login);
}

async function loadReview() {
    const id = new URLSearchParams(location.search).get('id');
    if (!id) throw new Error('Open an exam review from My Results.');
    const adminMode = new URLSearchParams(location.search)
    .get('mode') === 'admin';

    const token = adminMode
    ? localStorage.getItem('adminToken') ||
      localStorage.getItem('token')
    : localStorage.getItem('token') ||
      localStorage.getItem('studentToken');
    if (!token) return showLogin();
    const response = await fetch(`/api/results/${encodeURIComponent(id)}/review`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
    });
    if (response.status === 401) return showLogin();
    const data = await response.json();
    if (!response.ok || !data.success) throw new Error(data.message || 'Unable to load this review.');
    const { result } = data;
    const backLink = document.querySelector('.topbar .nav-link');

    if (backLink && data.viewerRole === 'admin') {
    backLink.href = '/admin-results.html';
    backLink.textContent = 'Back to Admin Results';
    }
    const { counts, rows } = result.review;
    const available = Object.entries(languageLabels).filter(([lang]) => lang === 'en' ||
        rows.some(row => row.questionTranslations[lang] || row.optionTranslations[lang] || row.explanationTranslations?.[lang]));
    available.forEach(([lang, label]) => language.add(new Option(label, lang)));
    byId('reviewLanguageControl').hidden = available.length < 2;
    byId('reviewTitle').textContent = result.exam;
    byId('reviewScore').textContent = `Score: ${result.score}/${result.total} (${result.percentage}%)`;
    function render() {
        const visible = rows.filter(row => filter.value === 'all' || row.status === filter.value);
        byId('reviewSummary').textContent = `${counts.correct} correct · ${counts.wrong} wrong · ${counts.skipped} skipped · Showing ${visible.length} of ${rows.length}`;
        byId('reviewQuestions').replaceChildren(...(visible.length
            ? visible.map(renderQuestion)
            : [node('p', 'No questions match this filter.')]));
    }
    const requestedFilter = new URLSearchParams(location.search)
    .get('filter');

if (['all', 'correct', 'wrong', 'skipped'].includes(requestedFilter)) {
    filter.value = requestedFilter;
}
    filter.addEventListener('change', render);
    language.addEventListener('change', render);
    render();
    byId('reviewStatus').hidden = true;
    byId('reviewContent').hidden = false;
}

loadReview().catch(error => {
    byId('reviewStatus').textContent = error.message;
});

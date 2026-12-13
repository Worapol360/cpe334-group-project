import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import Navbar from '../components/Navbar.jsx';
import { ApiError, api } from '../api.js';
import './OwnerSurveySummary.css';
import './OwnerSurveyAnalysis.css';

const FILTERABLE_TYPES = new Set(['single_choice', 'multi_select', 'rating']);
const RATING_LEVELS = [1, 2, 3, 4, 5];

const STATUS_COLORS = {
  published: { background: '#dcfce7', color: '#166534' },
  closed: { background: '#f3f4f6', color: '#4b5563' },
  draft: { background: '#fef3c7', color: '#92400e' },
};

function badgeStyle(status) {
  const colors = STATUS_COLORS[status] || STATUS_COLORS.draft;
  return {
    padding: '0.2rem 0.65rem',
    borderRadius: '9999px',
    fontSize: '0.78rem',
    textTransform: 'uppercase',
    fontWeight: 600,
    background: colors.background,
    color: colors.color,
  };
}

function formatPercent(percent) {
  return `${Number(percent || 0).toFixed(1)}%`;
}

function describeAnalysisError(err) {
  if (!(err instanceof ApiError)) {
    return {
      retryable: true,
      message: 'Failed to load analysis. Check your connection and try again.',
      fields: [],
    };
  }
  const fields = Array.isArray(err.body?.error?.fields) ? err.body.error.fields : [];
  if (err.status === 401) {
    return { retryable: false, message: 'Authentication required. Please log in.', fields: [] };
  }
  if (err.status === 403) {
    return {
      retryable: false,
      message: 'You are not allowed to view this analysis',
      fields: [],
    };
  }
  if (err.status === 404) {
    return { retryable: false, message: 'Survey not found', fields: [] };
  }
  if (err.status === 409) {
    return {
      retryable: false,
      message: err.message || 'Analysis is available after publishing',
      fields: [],
    };
  }
  if (err.status === 422) {
    return {
      retryable: false,
      message: err.message || 'Invalid filter selection',
      fields,
    };
  }
  if (err.status >= 500) {
    return {
      retryable: true,
      message: err.message || 'Failed to load analysis',
      fields: [],
    };
  }
  return {
    retryable: false,
    message: err.message || 'Failed to load analysis',
    fields,
  };
}

function SummaryCards({ summary }) {
  if (!summary || !Array.isArray(summary.questions)) return null;
  return (
    <div className="summary-questions">
      {summary.questions.map((question) => (
        <section key={question.questionId} className="summary-card">
          <div className="summary-card-head">
            <span style={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{question.text}</span>
            <span className="summary-type">{question.type.replace('_', ' ')}</span>
          </div>

          {(question.type === 'single_choice' || question.type === 'multi_select') && (
            <table className="summary-table">
              <thead>
                <tr>
                  <th>Option</th>
                  <th className="summary-col-count">Count</th>
                  <th className="summary-col-percent">Percent</th>
                  <th className="summary-col-bar"> </th>
                </tr>
              </thead>
              <tbody>
                {question.options.map((option) => (
                  <tr key={option.optionId}>
                    <td role="cell">{option.label}</td>
                    <td role="cell">
                      <span className="summary-stack-label">Count</span>
                      <span>{option.count}</span>
                    </td>
                    <td role="cell">
                      <span className="summary-stack-label">Percent</span>
                      <span>{formatPercent(option.percent)}</span>
                    </td>
                    <td role="cell" className="summary-bar-cell">
                      <div
                        className="summary-bar"
                        style={{
                          width: `${Math.min(100, Math.max(0, option.percent))}%`,
                          minWidth: option.count > 0 ? '4px' : 0,
                        }}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {question.type === 'free_text' && (
            <p style={{ margin: '0.5rem 0 0', color: '#374151' }}>
              {question.answerCount} {question.answerCount === 1 ? 'answer' : 'answers'}
            </p>
          )}

          {question.type === 'rating' && (
            <div>
              <table className="summary-table">
                <thead>
                  <tr>
                    <th>Rating</th>
                    {RATING_LEVELS.map((value) => (
                      <th key={value}>{value}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td role="cell">Count</td>
                    {RATING_LEVELS.map((value) => (
                      <td key={value} role="cell">
                        <span className="summary-stack-label">{value}</span>
                        <span>{question.distribution?.[String(value)] ?? 0}</span>
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
              <p style={{ margin: '0.75rem 0 0', color: '#374151' }}>
                Average:{' '}
                <span>
                  {question.average === null || question.average === undefined
                    ? '—'
                    : question.average.toFixed(2)}
                </span>
              </p>
            </div>
          )}
        </section>
      ))}
    </div>
  );
}

function AnalysisPanel({ panelKey, title, surveyId, survey, surveyError, onRetrySurvey }) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [selectedByQuestion, setSelectedByQuestion] = useState({});
  const [payload, setPayload] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [reloadToken, setReloadToken] = useState(0);

  const isAnonymous = survey?.mode === 'anonymous';
  const filterableQuestions = useMemo(
    () => (survey?.questions || []).filter((q) => FILTERABLE_TYPES.has(q.type)),
    [survey],
  );

  const activeAnswerFilters = useMemo(() => {
    const list = [];
    for (const q of filterableQuestions) {
      const chosen = selectedByQuestion[q.id] || [];
      if (chosen.length > 0) {
        list.push({ questionId: q.id, values: chosen });
      }
    }
    return list;
  }, [filterableQuestions, selectedByQuestion]);

  const queryString = useMemo(() => {
    const params = new URLSearchParams();
    if (!isAnonymous && from) params.set('from', from);
    if (!isAnonymous && to) params.set('to', to);
    if (activeAnswerFilters.length > 0) {
      params.set('answerFilters', JSON.stringify(activeAnswerFilters));
    }
    const str = params.toString();
    return str ? `?${str}` : '';
  }, [from, to, isAnonymous, activeAnswerFilters]);

  useEffect(() => {
    let active = true;

    async function fetchAnalysis() {
      setLoading(true);
      setError(null);
      try {
        const result = await api(`/api/owner/surveys/${surveyId}/analysis${queryString}`);
        if (active) {
          setPayload(result);
        }
      } catch (err) {
        if (active) {
          setError(describeAnalysisError(err));
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    fetchAnalysis();
    return () => {
      active = false;
    };
  }, [surveyId, queryString, reloadToken]);

  const toggleValue = useCallback((questionId, numericValue) => {
    setSelectedByQuestion((prev) => {
      const existing = prev[questionId] || [];
      const next = existing.includes(numericValue)
        ? existing.filter((v) => v !== numericValue)
        : [...existing, numericValue];
      return { ...prev, [questionId]: next };
    });
  }, []);

  const clearFilters = useCallback(() => {
    setFrom('');
    setTo('');
    setSelectedByQuestion({});
    setError(null);
  }, []);

  const retry = useCallback(() => {
    if (surveyError && onRetrySurvey) onRetrySurvey();
    setReloadToken((t) => t + 1);
  }, [surveyError, onRetrySurvey]);

  const fieldErrorMap = useMemo(() => {
    const map = {};
    for (const item of error?.fields || []) {
      if (!item?.field) continue;
      map[item.field] = item.message;
      const match = /^answerFilters\[(\d+)\]/.exec(item.field);
      if (match) {
        const idx = Number(match[1]);
        const targetQuestionId = activeAnswerFilters[idx]?.questionId;
        if (targetQuestionId !== undefined) {
          map[`question:${targetQuestionId}`] = item.message;
        }
      }
    }
    return map;
  }, [error, activeAnswerFilters]);

  const chips = useMemo(() => {
    const items = [];
    if (!isAnonymous && from) items.push(`From: ${from} (UTC)`);
    if (!isAnonymous && to) items.push(`To: ${to} (UTC)`);
    for (const q of filterableQuestions) {
      const chosen = selectedByQuestion[q.id] || [];
      if (chosen.length === 0) continue;
      if (q.type === 'rating') {
        items.push(`${q.text}: ${chosen.join(', ')}`);
      } else {
        const labels = (q.options || [])
          .filter((opt) => chosen.includes(opt.id))
          .map((opt) => opt.label);
        items.push(`${q.text}: ${labels.join(', ')}`);
      }
    }
    return items;
  }, [isAnonymous, from, to, filterableQuestions, selectedByQuestion]);

  const displayError = error || surveyError;

  return (
    <section
      className="analysis-panel"
      data-testid={`analysis-panel-${panelKey}`}
      aria-label={title}
    >
      <h2 style={{ fontSize: '1.05rem', margin: '0 0 0.75rem 0', color: '#111827' }}>{title}</h2>

      <div className="analysis-filter-box">
        <div className="analysis-date-grid">
          <div className="analysis-date-field">
            <label htmlFor={`analysis-from-${panelKey}`}>From date (UTC, inclusive)</label>
            <input
              id={`analysis-from-${panelKey}`}
              type="date"
              data-testid="analysis-from"
              value={from}
              disabled={isAnonymous}
              title="Inclusive UTC start date (00:00:00.000Z)"
              onChange={(e) => setFrom(e.target.value)}
            />
            {fieldErrorMap.from && <p className="analysis-field-error">{fieldErrorMap.from}</p>}
          </div>

          <div className="analysis-date-field">
            <label htmlFor={`analysis-to-${panelKey}`}>To date (UTC, inclusive)</label>
            <input
              id={`analysis-to-${panelKey}`}
              type="date"
              data-testid="analysis-to"
              value={to}
              disabled={isAnonymous}
              title="Inclusive UTC end date (through 23:59:59.999Z)"
              onChange={(e) => setTo(e.target.value)}
            />
            {fieldErrorMap.to && <p className="analysis-field-error">{fieldErrorMap.to}</p>}
          </div>
        </div>

        <p className="analysis-date-hint">
          {isAnonymous
            ? 'Date filters are disabled for anonymous surveys because anonymous answers store no submission time.'
            : 'Dates use strict UTC calendar days (inclusive at both ends).'}
        </p>

        {filterableQuestions.map((question) => {
          const chosen = selectedByQuestion[question.id] || [];
          const choices =
            question.type === 'rating'
              ? RATING_LEVELS.map((val) => ({ value: val, label: `${val} ★` }))
              : (question.options || []).map((opt) => ({ value: opt.id, label: opt.label }));

          return (
            <fieldset
              key={question.id}
              className="analysis-question-fieldset"
              data-testid={`analysis-filter-question-${question.id}`}
            >
              <legend>{question.text}</legend>
              <div className="analysis-values-wrap">
                {choices.map((choice) => (
                  <label key={choice.value} className="analysis-value-label">
                    <input
                      type="checkbox"
                      data-testid={`analysis-filter-value-${choice.value}`}
                      checked={chosen.includes(choice.value)}
                      onChange={() => toggleValue(question.id, choice.value)}
                    />
                    <span>{choice.label}</span>
                  </label>
                ))}
              </div>
              {fieldErrorMap[`question:${question.id}`] && (
                <p className="analysis-field-error">{fieldErrorMap[`question:${question.id}`]}</p>
              )}
            </fieldset>
          );
        })}

        <div className="analysis-chips-bar">
          <div className="analysis-chips" aria-label="Selected filters">
            {chips.length === 0 ? (
              <span style={{ fontSize: '0.8rem', color: '#6b7280' }}>No active filters</span>
            ) : (
              chips.map((chip) => (
                <span key={chip} className="analysis-chip">
                  {chip}
                </span>
              ))
            )}
          </div>
          <button
            type="button"
            className="analysis-clear-btn"
            data-testid="analysis-clear"
            onClick={clearFilters}
          >
            Clear filters
          </button>
        </div>
      </div>

      {loading && (
        <div
          className="analysis-skeleton"
          data-testid="analysis-loading"
          role="status"
          aria-busy="true"
        >
          Loading analysis…
        </div>
      )}

      {!loading && displayError && (
        <div className="analysis-error-box" data-testid="analysis-error" role="alert">
          <p style={{ margin: displayError.retryable ? '0 0 0.65rem 0' : 0 }}>
            {displayError.message}
          </p>
          {displayError.retryable && (
            <button
              type="button"
              className="summary-retry"
              data-testid="analysis-retry"
              onClick={retry}
            >
              Retry
            </button>
          )}
        </div>
      )}

      {!loading && !displayError && payload?.suppressed && (
        <div
          className="analysis-suppressed-box"
          data-testid="analysis-suppressed"
          role="status"
        >
          {payload.message || 'Results are hidden to protect respondent anonymity'}
        </div>
      )}

      {!loading && !displayError && payload && !payload.suppressed && payload.summary && (
        <div>
          <p
            data-testid="analysis-response-count"
            style={{ margin: '0 0 0.75rem 0', fontWeight: 600, color: '#1f2937' }}
          >
            {payload.summary.responseCount}{' '}
            {payload.summary.responseCount === 1 ? 'response' : 'responses'}
          </p>

          {payload.summary.responseCount === 0 && (
            <div
              className="analysis-empty-box"
              data-testid="analysis-empty"
              role="status"
            >
              No responses yet
            </div>
          )}

          <SummaryCards summary={payload.summary} />
        </div>
      )}
    </section>
  );
}

export default function OwnerSurveyAnalysis() {
  const { id } = useParams();
  const [survey, setSurvey] = useState(null);
  const [surveyError, setSurveyError] = useState(null);
  const [surveyReloadToken, setSurveyReloadToken] = useState(0);
  const [compareMode, setCompareMode] = useState(false);

  const retrySurvey = useCallback(() => {
    setSurveyReloadToken((t) => t + 1);
  }, []);

  useEffect(() => {
    let active = true;

    async function loadSurvey() {
      setSurveyError(null);
      try {
        const res = await api(`/api/owner/surveys/${id}`);
        if (active) {
          setSurvey(res?.survey || null);
        }
      } catch (err) {
        if (active) {
          setSurveyError(describeAnalysisError(err));
        }
      }
    }

    loadSurvey();
    return () => {
      active = false;
    };
  }, [id, surveyReloadToken]);

  return (
    <>
      <Navbar />
      <main className="analysis-page">
        <div className="analysis-topbar">
          <Link
            to={`/owner/surveys/${id}`}
            style={{ color: '#6b7280', textDecoration: 'none', fontSize: '0.92rem' }}
          >
            ← Back to Survey
          </Link>
          <button
            type="button"
            data-testid="analysis-compare"
            aria-pressed={compareMode}
            className={`analysis-compare-btn${compareMode ? ' active' : ''}`}
            onClick={() => setCompareMode((prev) => !prev)}
          >
            {compareMode ? 'Exit Compare' : 'Compare mode'}
          </button>
        </div>

        <div className="analysis-title-row">
          <h1 style={{ margin: 0, fontSize: '1.45rem', overflowWrap: 'anywhere' }}>
            {survey?.title ? `Analysis: ${survey.title}` : 'Survey Analysis'}
          </h1>
          {survey && (
            <div className="analysis-badges">
              <span style={badgeStyle(survey.status)}>{survey.status}</span>
              {survey.mode === 'anonymous' && (
                <span
                  style={{
                    padding: '0.2rem 0.65rem',
                    borderRadius: '9999px',
                    fontSize: '0.78rem',
                    fontWeight: 600,
                    background: '#ede9fe',
                    color: '#5b21b6',
                  }}
                >
                  anonymous
                </span>
              )}
            </div>
          )}
        </div>

        <div className={`analysis-panels${compareMode ? ' compare' : ''}`}>
          <AnalysisPanel
            panelKey="a"
            title={compareMode ? 'Filter Group A' : 'Filtered Summary'}
            surveyId={id}
            survey={survey}
            surveyError={surveyError}
            onRetrySurvey={retrySurvey}
          />
          {compareMode && (
            <AnalysisPanel
              panelKey="b"
              title="Filter Group B"
              surveyId={id}
              survey={survey}
              surveyError={surveyError}
              onRetrySurvey={retrySurvey}
            />
          )}
        </div>
      </main>
    </>
  );
}

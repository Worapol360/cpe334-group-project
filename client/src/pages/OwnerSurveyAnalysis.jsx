import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import Navbar from '../components/Navbar.jsx';
import { api, ApiError } from '../api.js';
import './OwnerSurveyAnalysis.css';

const FILTERABLE_TYPES = ['single_choice', 'multi_select', 'rating'];
const RATING_LEVELS = [1, 2, 3, 4, 5];

function formatPercent(percent) {
  return `${Number(percent).toFixed(1)}%`;
}

function describeError(err) {
  if (!(err instanceof ApiError)) {
    return {
      retryable: true,
      message: 'Failed to load analysis. Check your connection and try again.',
      fields: [],
    };
  }
  if (err.status === 401) {
    return { retryable: false, message: 'Authentication required', fields: [] };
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
      message: err.message || 'Analysis filters are invalid',
      fields: Array.isArray(err.body?.error?.fields) ? err.body.error.fields : [],
    };
  }
  if (err.status >= 500) {
    return {
      retryable: true,
      message: err.message || 'Failed to load analysis',
      fields: [],
    };
  }
  return { retryable: false, message: err.message || 'Failed to load analysis', fields: [] };
}

function buildAnswerFilters(questions, selections) {
  return questions
    .filter((question) => FILTERABLE_TYPES.includes(question.type))
    .filter((question) => Array.isArray(selections[question.id]) && selections[question.id].length > 0)
    .map((question) => ({ questionId: question.id, values: selections[question.id] }));
}

function AnalysisQuestionResult({ question }) {
  if (question.type === 'single_choice') {
    return (
      <table className="analysis-table">
        <thead>
          <tr>
            <th>Option</th>
            <th className="analysis-col-count">Count</th>
            <th className="analysis-col-percent">Percent</th>
          </tr>
        </thead>
        <tbody>
          {question.options.map((option) => (
            <tr key={option.optionId}>
              <td>{option.label}</td>
              <td>
                <span className="analysis-stack-label">Count</span>
                <span data-testid={`option-count-${option.optionId}`}>{option.count}</span>
              </td>
              <td>
                <span className="analysis-stack-label">Percent</span>
                <span data-testid={`option-percent-${option.optionId}`}>
                  {formatPercent(option.percent)}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  }

  if (question.type === 'multi_select') {
    return (
      <table className="analysis-table">
        <thead>
          <tr>
            <th>Option</th>
            <th className="analysis-col-count">Count</th>
            <th className="analysis-col-percent">Percent</th>
          </tr>
        </thead>
        <tbody>
          {question.options.map((option) => (
            <tr key={option.optionId}>
              <td>{option.label}</td>
              <td>
                <span className="analysis-stack-label">Count</span>
                <span data-testid={`ms-count-${option.optionId}`}>{option.count}</span>
              </td>
              <td>
                <span className="analysis-stack-label">Percent</span>
                <span data-testid={`ms-percent-${option.optionId}`}>
                  {formatPercent(option.percent)}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  }

  if (question.type === 'free_text') {
    return (
      <p className="analysis-free-text">
        <span data-testid={`ft-answer-count-${question.questionId}`}>
          {question.answerCount} {question.answerCount === 1 ? 'answer' : 'answers'}
        </span>
      </p>
    );
  }

  if (question.type === 'rating') {
    return (
      <div>
        <table className="analysis-table">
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
              <td>Count</td>
              {RATING_LEVELS.map((value) => (
                <td key={value}>
                  <span className="analysis-stack-label">{value}</span>
                  <span data-testid={`rating-count-${question.questionId}-${value}`}>
                    {question.distribution[String(value)]}
                  </span>
                </td>
              ))}
            </tr>
          </tbody>
        </table>
        <p className="analysis-average">
          Average:{' '}
          <span data-testid={`rating-average-${question.questionId}`}>
            {question.average === null || question.average === undefined
              ? '—'
              : Number(question.average).toFixed(2)}
          </span>
        </p>
      </div>
    );
  }

  return null;
}

function AnalysisPanel({ id, survey, panelKey, title }) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [selections, setSelections] = useState({});
  const [state, setState] = useState({ loading: true, data: null, error: null });
  const requestSeq = useRef(0);
  const surveyRef = useRef(survey);
  surveyRef.current = survey;
  const anonymous = survey?.mode === 'anonymous';

  const questions = useMemo(
    () => (Array.isArray(survey?.questions) ? survey.questions : []),
    [survey],
  );

  const load = useCallback(async () => {
    const seq = requestSeq.current + 1;
    requestSeq.current = seq;
    setState((previous) => ({ loading: true, data: previous.data, error: null }));

    const params = new URLSearchParams();
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    const answerFilters = buildAnswerFilters(
      Array.isArray(surveyRef.current?.questions) ? surveyRef.current.questions : [],
      selections,
    );
    if (answerFilters.length > 0) params.set('answerFilters', JSON.stringify(answerFilters));
    const query = params.toString();

    try {
      const data = await api(
        `/api/owner/surveys/${id}/analysis${query ? `?${query}` : ''}`,
      );
      if (requestSeq.current === seq) {
        setState({ loading: false, data, error: null });
      }
    } catch (err) {
      if (requestSeq.current === seq) {
        setState({ loading: false, data: null, error: describeError(err) });
      }
    }
  }, [id, from, to, selections]);

  useEffect(() => {
    load();
  }, [load]);

  function clearFilters() {
    setFrom('');
    setTo('');
    setSelections({});
  }

  function toggleSelection(question, values) {
    setSelections((previous) => ({ ...previous, [question.id]: values }));
  }

  const data = state.data;
  const summary = data?.summary || null;
  const suppressed = data?.suppressed === true;

  return (
    <section
      data-testid={`analysis-panel-${panelKey}`}
      className="analysis-panel"
      aria-label={title}
    >
      <h2 className="analysis-panel-title">{title}</h2>

      {anonymous && (
        <p className="analysis-anonymous-note">
          Anonymous answers have no submitted time, so date filters are unavailable.
        </p>
      )}

      <div className="analysis-filters">
        <label className="analysis-field">
          <span>From (UTC date)</span>
          <input
            type="date"
            data-testid="analysis-from"
            value={from}
            disabled={anonymous}
            onChange={(event) => setFrom(event.target.value)}
          />
        </label>
        <label className="analysis-field">
          <span>To (UTC date)</span>
          <input
            type="date"
            data-testid="analysis-to"
            value={to}
            disabled={anonymous}
            onChange={(event) => setTo(event.target.value)}
          />
        </label>
        <button
          type="button"
          data-testid="analysis-clear"
          className="analysis-clear"
          onClick={clearFilters}
        >
          Clear filters
        </button>
      </div>
      <p className="analysis-date-hint">
        Dates use UTC calendar days. Both the from and to days are inclusive.
      </p>

      {questions.length > 0 && !suppressed && (
        <div className="analysis-question-filters">
          {questions.map((question) => {
            if (question.type === 'free_text') {
              return (
                <p key={question.id} className="analysis-free-text-note">
                  “{question.text}” is free text and cannot be filtered.
                </p>
              );
            }
            if (!FILTERABLE_TYPES.includes(question.type)) return null;
            const selected = selections[question.id] || [];
            const values =
              question.type === 'rating'
                ? RATING_LEVELS
                : question.options.map((option) => ({ id: option.id, label: option.label }));
            return (
              <label key={question.id} className="analysis-question-filter">
                <span>Filter: {question.text}</span>
                <select
                  multiple
                  size={Math.min(Math.max(values.length, 2), 5)}
                  data-testid={`analysis-filter-question-${question.id}`}
                  value={selected.map(String)}
                  onChange={(event) =>
                    toggleSelection(
                      question,
                      Array.from(event.target.selectedOptions, (option) => Number(option.value)),
                    )
                  }
                >
                  {values.map((value) => {
                    const optionId = typeof value === 'object' ? value.id : value;
                    const label = typeof value === 'object' ? value.label : String(value);
                    return (
                      <option
                        key={optionId}
                        value={String(optionId)}
                        data-testid={`analysis-filter-value-${optionId}`}
                      >
                        {label}
                      </option>
                    );
                  })}
                </select>
                {selected.length > 0 && (
                  <span className="analysis-chips">
                    {selected.map((selectedValue) => {
                      const match = values.find((value) =>
                        typeof value === 'object'
                          ? value.id === selectedValue
                          : value === selectedValue,
                      );
                      const label =
                        match === undefined
                          ? String(selectedValue)
                          : typeof match === 'object'
                            ? match.label
                            : String(match);
                      return (
                        <span key={selectedValue} className="analysis-chip">
                          {label}
                        </span>
                      );
                    })}
                  </span>
                )}
              </label>
            );
          })}
        </div>
      )}

      {state.loading && (
        <p data-testid="analysis-loading" className="analysis-loading">
          Loading analysis…
        </p>
      )}

      {!state.loading && state.error && (
        <div data-testid="analysis-error" className="analysis-error" role="alert">
          <p className="analysis-error-message">{state.error.message}</p>
          {state.error.fields.length > 0 && (
            <ul className="analysis-error-fields">
              {state.error.fields.map((field) => (
                <li key={`${field.field}:${field.message}`}>
                  <strong>{field.field}</strong>: {field.message}
                </li>
              ))}
            </ul>
          )}
          {state.error.retryable && (
            <button
              type="button"
              data-testid="analysis-retry"
              className="analysis-retry"
              onClick={load}
            >
              Retry
            </button>
          )}
        </div>
      )}

      {!state.loading && !state.error && suppressed && (
        <div data-testid="analysis-suppressed" className="analysis-suppressed">
          {data.message}
        </div>
      )}

      {!state.loading && !state.error && !suppressed && summary && (
        <div className="analysis-results">
          <p data-testid="analysis-response-count" className="analysis-response-count">
            {summary.responseCount} {summary.responseCount === 1 ? 'response' : 'responses'}
          </p>

          {summary.responseCount === 0 ? (
            <div data-testid="analysis-empty" className="analysis-empty">
              No responses match these filters.
            </div>
          ) : (
            <div className="analysis-questions">
              {summary.questions.map((question) => (
                <section
                  key={question.questionId}
                  data-testid={`analysis-question-${question.questionId}`}
                  className="analysis-card"
                >
                  <div className="analysis-card-head">
                    <span>{question.text}</span>
                    <span className="analysis-type">{question.type.replace('_', ' ')}</span>
                  </div>
                  <AnalysisQuestionResult question={question} />
                </section>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

export default function OwnerSurveyAnalysis() {
  const { id } = useParams();
  const [survey, setSurvey] = useState(null);
  const [compare, setCompare] = useState(false);

  useEffect(() => {
    let active = true;

    async function loadSurvey() {
      try {
        const data = await api(`/api/owner/surveys/${id}`);
        if (active) setSurvey(data?.survey || null);
      } catch {
        if (active) setSurvey(null);
      }
    }

    loadSurvey();
    return () => {
      active = false;
    };
  }, [id]);

  return (
    <>
      <Navbar />
      <main className="analysis-page">
        <div className="analysis-back">
          <Link to={`/owner/surveys/${id}`}>← Back to Survey</Link>
        </div>

        <div className="analysis-heading">
          <div>
            <h1>{survey?.title || 'Advanced analysis'}</h1>
            <p className="analysis-subtitle">
              Filter results by UTC date and by supported answer choices.
            </p>
          </div>
          <button
            type="button"
            data-testid="analysis-compare"
            className="analysis-compare"
            onClick={() => setCompare((value) => !value)}
            aria-pressed={compare}
          >
            {compare ? 'Exit compare' : 'Compare'}
          </button>
        </div>

        <div className={`analysis-panels${compare ? ' analysis-panels-compare' : ''}`}>
          <AnalysisPanel
            key={`a-${id}`}
            id={id}
            survey={survey}
            panelKey="a"
            title={compare ? 'Results A' : 'Results'}
          />
          {compare && (
            <AnalysisPanel
              key={`b-${id}`}
              id={id}
              survey={survey}
              panelKey="b"
              title="Results B"
            />
          )}
        </div>
      </main>
    </>
  );
}

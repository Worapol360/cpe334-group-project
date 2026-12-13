import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import Navbar from '../components/Navbar.jsx';
import { api, ApiError } from '../api.js';
import './OwnerSurveyResponses.css';

const PAGE_LIMIT = 20;

function describeError(error) {
  if (!(error instanceof ApiError)) {
    return {
      retryable: true,
      message: 'Failed to load raw responses. Check your connection and try again.',
    };
  }
  if (error.status === 401) {
    return { retryable: false, message: error.message || 'Authentication required' };
  }
  if (error.status === 403) {
    return { retryable: false, message: 'You are not allowed to view these responses' };
  }
  if (error.status === 404) {
    return { retryable: false, message: 'Survey not found' };
  }
  if (error.status === 409) {
    return { retryable: false, message: 'raw responses are available after publishing' };
  }
  if (error.status >= 500) {
    return { retryable: true, message: error.message || 'Failed to load raw responses' };
  }
  return { retryable: false, message: error.message || 'Failed to load raw responses' };
}

export function formatSubmittedAt(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const pad = (part) => String(part).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
    `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function answerValue(answer) {
  if (answer.type === 'free_text') return answer.text;
  if (answer.type === 'single_choice') return answer.optionLabel;
  if (answer.type === 'multi_select') return answer.optionLabels.join(', ');
  if (answer.type === 'rating') return answer.ratingValue;
  return `Unsupported answer type: ${answer.type}`;
}

export default function OwnerSurveyResponses() {
  const { id } = useParams();
  const [page, setPage] = useState(1);
  const [payload, setPayload] = useState(null);
  const [surveyMode, setSurveyMode] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    let active = true;

    async function loadResponses() {
      setLoading(true);
      setError(null);
      try {
        const [data, surveyData] = await Promise.all([
          api(`/api/owner/surveys/${id}/responses?page=${page}&limit=${PAGE_LIMIT}`),
          api(`/api/owner/surveys/${id}`),
        ]);
        if (!['identified', 'anonymous'].includes(surveyData?.survey?.mode)) {
          throw new Error('Survey mode could not be verified');
        }
        if (active) {
          setPayload(data);
          setSurveyMode(surveyData.survey.mode);
        }
      } catch (requestError) {
        if (active) setError(describeError(requestError));
      } finally {
        if (active) setLoading(false);
      }
    }

    loadResponses();
    return () => {
      active = false;
    };
  }, [id, page, reloadToken]);

  const retry = () => setReloadToken((token) => token + 1);
  const responses = payload?.responses || [];
  const total = payload?.total || 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_LIMIT));

  return (
    <>
      <Navbar />
      <main className="raw-responses">
        <h1>Raw responses</h1>

        {loading && (
          <div className="raw-loading" role="status" aria-busy="true">
            Loading responses…
          </div>
        )}

        {error && (
          <div className="raw-error" data-testid="raw-error" role="alert">
            <p>{error.message}</p>
            {error.retryable && (
              <button type="button" data-testid="raw-retry" onClick={retry}>
                Retry
              </button>
            )}
          </div>
        )}

        {!loading && !error && payload && (
          <>
            {responses.length === 0 ? (
              <div className="raw-empty" data-testid="raw-empty">
                No responses yet
              </div>
            ) : (
              <div className="raw-table-wrap">
                <table className="raw-table">
                  <thead>
                    <tr>
                      {surveyMode === 'identified' && <th scope="col">Respondent</th>}
                      {surveyMode === 'identified' && <th scope="col">Submitted</th>}
                      <th scope="col">Answers</th>
                    </tr>
                  </thead>
                  <tbody>
                    {responses.map((response, index) => (
                      <tr
                        key={surveyMode === 'anonymous' ? `anonymous-${index}` : response.responseId}
                        data-testid={surveyMode === 'anonymous' ? 'raw-anonymous-response' : `raw-respondent-${response.responseId}`}
                      >
                        {surveyMode === 'identified' && (
                          <td>
                            <span className="raw-mobile-label">Respondent</span>
                            <span className="raw-display-name">{response.respondent.displayName}</span>
                            <span className="raw-email">{response.respondent.email}</span>
                          </td>
                        )}
                        {surveyMode === 'identified' && (
                          <td>
                            <span className="raw-mobile-label">Submitted</span>
                            {formatSubmittedAt(response.submittedAt)}
                          </td>
                        )}
                        <td>
                          <span className="raw-mobile-label">Answers</span>
                          <ul className="raw-answers">
                            {response.answers.map((answer) => (
                              <li key={answer.questionId}>
                                <span className="raw-question">{answer.questionText}</span>
                                <span className="raw-answer">{answerValue(answer)}</span>
                              </li>
                            ))}
                          </ul>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <nav className="raw-pagination" aria-label="Response pages">
              <button
                type="button"
                data-testid="raw-prev"
                disabled={page <= 1 || loading}
                onClick={() => setPage((current) => Math.max(1, current - 1))}
              >
                Previous
              </button>
              <span data-testid="raw-page">
                Page {payload.page} of {totalPages}
              </span>
              <span aria-hidden="true">·</span>
              <span data-testid="raw-total">
                {total} {total === 1 ? 'response' : 'responses'}
              </span>
              <button
                type="button"
                data-testid="raw-next"
                disabled={page >= totalPages || loading}
                onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
              >
                Next
              </button>
            </nav>
          </>
        )}
      </main>
    </>
  );
}

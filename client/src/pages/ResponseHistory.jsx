import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Navbar from '../components/Navbar.jsx';
import { api, ApiError } from '../api.js';
import './ResponseHistory.css';

const PAGE_LIMIT = 20;

function describeError(error) {
  if (!(error instanceof ApiError)) {
    return { retryable: true, message: 'Failed to load your responses. Check your connection and try again.' };
  }
  if (error.status === 401) {
    return { retryable: false, message: error.message || 'Authentication required' };
  }
  if (error.status === 403) {
    return { retryable: false, message: 'You are not allowed to view these responses' };
  }
  if (error.status >= 500) {
    return { retryable: true, message: error.message || 'Failed to load your responses' };
  }
  return { retryable: false, message: error.message || 'Failed to load your responses' };
}

function formatSubmittedAt(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

export default function ResponseHistory() {
  const [page, setPage] = useState(1);
  const [payload, setPayload] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    let active = true;

    async function loadHistory() {
      setLoading(true);
      setError(null);
      try {
        const data = await api(`/api/responses?page=${page}&limit=${PAGE_LIMIT}`);
        if (active) setPayload(data);
      } catch (requestError) {
        if (active) setError(describeError(requestError));
      } finally {
        if (active) setLoading(false);
      }
    }

    loadHistory();
    return () => {
      active = false;
    };
  }, [page, reloadToken]);

  const retry = () => setReloadToken((token) => token + 1);
  const responses = payload?.responses || [];
  const total = payload?.total || 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_LIMIT));

  return (
    <>
      <Navbar />
      <main className="response-history">
        <h1>My responses</h1>

        {loading && (
          <div className="history-loading" role="status" aria-busy="true">
            Loading your responses…
            <div className="history-skeletons" aria-hidden="true">
              <div className="history-skeleton-row">
                <span className="history-skeleton-title" />
                <span className="history-skeleton-time" />
              </div>
              <div className="history-skeleton-row">
                <span className="history-skeleton-title" />
                <span className="history-skeleton-time" />
              </div>
              <div className="history-skeleton-row">
                <span className="history-skeleton-title" />
                <span className="history-skeleton-time" />
              </div>
            </div>
          </div>
        )}

        {error && (
          <div className="history-error" data-testid="hist-error" role="alert">
            <p>{error.message}</p>
            {error.retryable && (
              <button type="button" data-testid="hist-retry" onClick={retry}>
                Retry
              </button>
            )}
          </div>
        )}

        {!loading && !error && payload && (
          <>
            {responses.length === 0 ? (
              <section className="history-empty">
                <p data-testid="hist-empty">You have not answered any survey yet</p>
                <Link to="/surveys">Browse surveys</Link>
              </section>
            ) : (
              <ul className="history-list">
                {responses.map((response) => (
                  <li
                    className="history-item"
                    key={response.responseId || `anonymous-${response.surveyId}`}
                    data-testid={response.mode === 'anonymous'
                      ? `anonymous-history-${response.surveyId}`
                      : `hist-item-${response.responseId}`}
                  >
                    {response.mode === 'anonymous' ? (
                      <>
                        <span className="history-title">{response.title}</span>
                        <time className="history-submitted" dateTime={response.participatedOn}>
                          {response.participatedOn}
                        </time>
                      </>
                    ) : (
                      <>
                        <Link className="history-title" to={`/responses/${response.responseId}`}>
                          {response.title}
                        </Link>
                        <time className="history-submitted" dateTime={response.submittedAt}>
                          {formatSubmittedAt(response.submittedAt)}
                        </time>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            )}

            {responses.length > 0 && (
              <nav className="history-pagination" aria-label="Response pages">
                <button
                  type="button"
                  data-testid="hist-prev"
                  disabled={page <= 1 || loading}
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                >
                  Previous
                </button>
                <span data-testid="hist-page">
                  Page {payload.page} of {totalPages}
                </span>
                <span data-testid="hist-total">
                  {total} {total === 1 ? 'response' : 'responses'}
                </span>
                <button
                  type="button"
                  data-testid="hist-next"
                  disabled={page >= totalPages || loading}
                  onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
                >
                  Next
                </button>
              </nav>
            )}
          </>
        )}
      </main>
    </>
  );
}

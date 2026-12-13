import { useEffect, useState } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import Navbar from '../components/Navbar.jsx';
import { api, ApiError } from '../api.js';

export default function OwnerSurveyDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [survey, setSurvey] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [publishError, setPublishError] = useState(null);
  const [closeConfirmOpen, setCloseConfirmOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const [closeError, setCloseError] = useState(null);
  const [duplicating, setDuplicating] = useState(false);
  const [duplicateError, setDuplicateError] = useState(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState(null);
  const [exported, setExported] = useState(false);

  async function handleExport() {
    if (exporting) return;
    setExporting(true);
    setExportError(null);
    setExported(false);
    try {
      const res = await fetch(`/api/owner/surveys/${id}/export.csv`, {
        credentials: 'same-origin',
      });
      if (!res.ok) {
        let body = null;
        try {
          body = await res.json();
        } catch {
          body = null;
        }
        const serverMessage = body?.error?.message;
        if (res.status === 401) {
          setExportError({ retryable: false, message: 'Authentication required' });
        } else if (res.status === 403) {
          setExportError({ retryable: false, message: 'You are not allowed to export this survey' });
        } else if (res.status === 404) {
          setExportError({ retryable: false, message: 'Survey not found' });
        } else if (res.status === 409) {
          setExportError({
            retryable: false,
            message: serverMessage || 'Export is available after publishing',
          });
        } else if (res.status === 422) {
          setExportError({ retryable: false, message: serverMessage || 'Invalid export request' });
        } else {
          setExportError({
            retryable: true,
            message: 'Failed to export CSV. Check your connection and try again.',
          });
        }
        return;
      }

      const blob = await res.blob();
      const disposition = res.headers.get('content-disposition') || '';
      const match = /filename="([^"]+)"/.exec(disposition);
      const filename = match ? match[1] : `survey-${id}-results.csv`;
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setExported(true);
    } catch {
      setExportError({
        retryable: true,
        message: 'Failed to export CSV. Check your connection and try again.',
      });
    } finally {
      setExporting(false);
    }
  }

  async function handlePublish() {
    setPublishing(true);
    setPublishError(null);
    try {
      const data = await api(`/api/owner/surveys/${id}/publish`, { method: 'POST' });
      setSurvey(data?.survey || null);
      setConfirmOpen(false);
    } catch (err) {
      setPublishError(err instanceof ApiError ? err.message : 'Failed to publish survey');
      setConfirmOpen(false);
    } finally {
      setPublishing(false);
    }
  }

  async function handleClose() {
    setClosing(true);
    setCloseError(null);
    try {
      const data = await api(`/api/owner/surveys/${id}/close`, { method: 'POST' });
      setSurvey((previous) => ({ ...previous, ...(data?.survey || {}) }));
      setCloseConfirmOpen(false);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setCloseError('Survey is already closed or not published');
      } else if (err instanceof ApiError && err.status === 404) {
        setCloseError('Survey not found');
      } else {
        setCloseError(err instanceof ApiError ? err.message : 'Failed to close survey');
      }
      setCloseConfirmOpen(false);
    } finally {
      setClosing(false);
    }
  }

  async function handleDuplicate() {
    setDuplicating(true);
    setDuplicateError(null);
    navigate(`/owner/surveys/${id}?duplicating=1`);
    try {
      const data = await api(`/api/owner/surveys/${id}/duplicate`, { method: 'POST' });
      if (data?.survey) {
        navigate(`/owner/surveys/${data.survey.id}`);
      } else {
        navigate(`/owner/surveys/${id}`);
      }
    } catch (err) {
      setDuplicateError(err instanceof ApiError ? err.message : 'Failed to duplicate survey');
      navigate(`/owner/surveys/${id}`);
    } finally {
      setDuplicating(false);
    }
  }

  async function handleDelete() {
    setDeleting(true);
    setDeleteError(null);
    try {
      await api(`/api/owner/surveys/${id}`, { method: 'DELETE' });
      navigate('/owner/surveys');
    } catch (err) {
      setDeleteError(err instanceof ApiError ? err.message : 'Failed to delete survey');
    } finally {
      setDeleting(false);
    }
  }

  useEffect(() => {
    let active = true;

    async function loadSurvey() {
      try {
        setLoading(true);
        setError(null);
        const data = await api(`/api/owner/surveys/${id}`);
        if (active) {
          setSurvey(data?.survey || null);
        }
      } catch (err) {
        if (active) {
          setError(err instanceof ApiError ? err.message : 'Failed to load survey');
        }
      } finally {
        if (active) {
          setLoading(false);
        }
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
      <main style={{ maxWidth: '800px', margin: '2rem auto', padding: '0 1rem' }}>
        <div style={{ marginBottom: '1.5rem' }}>
          <Link to="/owner/surveys" style={{ color: '#6b7280', textDecoration: 'none' }}>
            ← Back to Surveys
          </Link>
        </div>

        {loading && <p data-testid="loading">Loading survey…</p>}

        {error && (
          <div data-testid="error-message" role="alert" style={{ color: '#dc2626', background: '#fee2e2', padding: '1rem', borderRadius: '4px' }}>
            {error}
          </div>
        )}

        {!loading && !error && survey && (
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '1rem' }}>
              <div>
                <h1 style={{ margin: '0 0 0.5rem 0' }}>{survey.title}</h1>
                {survey.description && (
                  <p style={{ color: '#4b5563', margin: '0 0 0.5rem 0', fontSize: '1.05rem' }}>
                    {survey.description}
                  </p>
                )}
                <div style={{ fontSize: '0.85rem', color: '#9ca3af' }}>
                  <span>Created on {new Date(survey.createdAt).toLocaleDateString()}</span>
                  <span data-testid="survey-mode-value" style={{ display: 'block' }}>{survey.mode}</span>
                  {survey.status === 'draft' ? (
                    <div style={{ marginTop: '0.5rem' }}>
                      <label htmlFor="survey-mode" style={{ marginRight: '0.5rem' }}>Survey mode</label>
                      <select
                        id="survey-mode"
                        data-testid="survey-mode"
                        value={survey.mode}
                        disabled
                      >
                        <option value={survey.mode}>
                          {survey.mode === 'anonymous' ? 'Anonymous' : 'Identified'}
                        </option>
                      </select>
                      {survey.mode === 'anonymous' && (
                        <p style={{ color: '#4b5563', margin: '0.5rem 0' }}>
                          Answers are stored separately from participation identity. Owners can see answers, but not respondent identity.
                        </p>
                      )}
                    </div>
                  ) : (
                    <span data-testid="survey-mode-locked" style={{ display: 'block' }}>
                      Survey mode is locked after publishing.
                    </span>
                  )}
                  <span data-testid="eligibility-summary" style={{ display: 'block' }}>
                    {survey.eligibility?.mode === 'selected'
                      ? `Selected: ${survey.eligibility.respondentIds.length} respondents`
                      : 'All respondents'}
                  </span>
                  {survey.closedAt && (
                    <span data-testid="survey-closed-at" style={{ display: 'block' }}>
                      Closed at {new Date(survey.closedAt).toLocaleString()}
                    </span>
                  )}
                </div>
              </div>
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'flex-end',
                  gap: '0.75rem',
                }}
              >
                <span
                  data-testid="status-badge"
                  style={{
                    padding: '0.25rem 0.75rem',
                    borderRadius: '9999px',
                    fontSize: '0.85rem',
                    textTransform: 'uppercase',
                    fontWeight: 600,
                    background:
                      survey.status === 'published' ? '#dcfce7' : survey.status === 'closed' ? '#f3f4f6' : '#fef3c7',
                    color:
                      survey.status === 'published' ? '#166534' : survey.status === 'closed' ? '#4b5563' : '#92400e',
                  }}
                >
                  {survey.status}
                </span>
                {survey.status === 'draft' && (
                  <button
                    type="button"
                    data-testid="publish-button"
                    onClick={() => {
                      setPublishError(null);
                      setConfirmOpen(true);
                    }}
                    style={{
                      padding: '0.5rem 1.25rem',
                      borderRadius: '4px',
                      border: 'none',
                      background: '#16a34a',
                      color: '#fff',
                      fontWeight: 500,
                      cursor: 'pointer',
                    }}
                  >
                    Publish
                  </button>
                )}
                {survey.status === 'published' && (
                  <button
                    type="button"
                    data-testid="survey-close"
                    onClick={() => {
                      setCloseError(null);
                      setCloseConfirmOpen(true);
                    }}
                    style={{
                      padding: '0.5rem 1.25rem',
                      borderRadius: '4px',
                      border: '1px solid #fecaca',
                      background: '#fff',
                      color: '#dc2626',
                      fontWeight: 500,
                      cursor: 'pointer',
                    }}
                  >
                    Close
                  </button>
                )}
                {survey.status === 'draft' && (
                  <>
                    <Link
                      to={`/owner/surveys/${id}/edit`}
                      data-testid="survey-edit"
                      style={{
                        padding: '0.5rem 1.25rem',
                        borderRadius: '4px',
                        border: '1px solid #d1d5db',
                        background: '#fff',
                        color: '#374151',
                        fontWeight: 500,
                        textDecoration: 'none',
                        textAlign: 'center',
                      }}
                    >
                      Edit
                    </Link>
                    <button
                      type="button"
                      data-testid="survey-duplicate"
                      onClick={handleDuplicate}
                      disabled={duplicating}
                      style={{
                        padding: '0.5rem 1.25rem',
                        borderRadius: '4px',
                        border: '1px solid #d1d5db',
                        background: '#fff',
                        color: '#374151',
                        fontWeight: 500,
                        cursor: duplicating ? 'not-allowed' : 'pointer',
                      }}
                    >
                      {duplicating ? 'Duplicating…' : 'Duplicate'}
                    </button>
                    <button
                      type="button"
                      data-testid="survey-delete"
                      onClick={() => {
                        setDeleteError(null);
                        setDeleteOpen(true);
                      }}
                      style={{
                        padding: '0.5rem 1.25rem',
                        borderRadius: '4px',
                        border: '1px solid #fecaca',
                        background: '#fff',
                        color: '#dc2626',
                        fontWeight: 500,
                        cursor: 'pointer',
                      }}
                    >
                      Delete
                    </button>
                  </>
                )}
                <Link
                  to={`/owner/surveys/${id}/summary`}
                  data-testid="view-summary-link"
                  style={{
                    color: '#2563eb',
                    fontWeight: 500,
                    fontSize: '0.9rem',
                    textDecoration: 'none',
                  }}
                >
                  View summary →
                </Link>
                {(survey.status === 'published' || survey.status === 'closed') && (
                  <Link
                    to={`/owner/surveys/${id}/analysis`}
                    data-testid="view-analysis-link"
                    style={{
                      color: '#2563eb',
                      fontWeight: 500,
                      fontSize: '0.9rem',
                      textDecoration: 'none',
                    }}
                  >
                    View advanced analysis →
                  </Link>
                )}
                {(survey.status === 'published' || survey.status === 'closed') && (
                  <Link
                    to={`/owner/surveys/${id}/responses`}
                    style={{
                      color: '#2563eb',
                      fontWeight: 500,
                      fontSize: '0.9rem',
                      textDecoration: 'none',
                    }}
                  >
                    View raw responses →
                  </Link>
                )}
                {(survey.status === 'published' || survey.status === 'closed') && (
                  <button
                    type="button"
                    data-testid="export-csv"
                    onClick={handleExport}
                    disabled={exporting}
                    aria-busy={exporting}
                    style={{
                      padding: '0.5rem 1.25rem',
                      borderRadius: '4px',
                      border: '1px solid #2563eb',
                      background: '#2563eb',
                      color: '#fff',
                      fontWeight: 500,
                      cursor: exporting ? 'not-allowed' : 'pointer',
                    }}
                  >
                    {exporting ? 'Exporting…' : 'Export CSV'}
                  </button>
                )}
                {survey.status === 'draft' && (
                  <>
                    <button
                      type="button"
                      data-testid="export-csv"
                      disabled
                      style={{
                        padding: '0.5rem 1.25rem',
                        borderRadius: '4px',
                        border: '1px solid #d1d5db',
                        background: '#f3f4f6',
                        color: '#9ca3af',
                        fontWeight: 500,
                        cursor: 'not-allowed',
                      }}
                    >
                      Export CSV
                    </button>
                    <span style={{ fontSize: '0.8rem', color: '#6b7280' }}>
                      Export is available after publishing
                    </span>
                  </>
                )}
                {exporting && (
                  <span
                    data-testid="export-loading"
                    role="status"
                    style={{ fontSize: '0.85rem', color: '#4b5563' }}
                  >
                    Preparing CSV…
                  </span>
                )}
                {exported && !exporting && (
                  <span role="status" style={{ fontSize: '0.85rem', color: '#166534' }}>
                    Export downloaded.
                  </span>
                )}
              </div>
            </div>

            {publishError && (
              <div
                data-testid="publish-error"
                role="alert"
                style={{
                  color: '#dc2626',
                  background: '#fee2e2',
                  padding: '1rem',
                  borderRadius: '4px',
                  marginBottom: '1rem',
                }}
              >
                {publishError}
              </div>
            )}

            {closeError && (
              <div
                data-testid="survey-close-error"
                role="alert"
                style={{
                  color: '#dc2626',
                  background: '#fee2e2',
                  padding: '1rem',
                  borderRadius: '4px',
                  marginBottom: '1rem',
                }}
              >
                {closeError}
              </div>
            )}

            {duplicateError && (
              <div
                data-testid="duplicate-error"
                role="alert"
                style={{
                  color: '#dc2626',
                  background: '#fee2e2',
                  padding: '1rem',
                  borderRadius: '4px',
                  marginBottom: '1rem',
                }}
              >
                {duplicateError}
              </div>
            )}

            {exportError && (
              <div
                data-testid="export-error"
                role="alert"
                style={{
                  color: '#dc2626',
                  background: '#fee2e2',
                  padding: '1rem',
                  borderRadius: '4px',
                  marginBottom: '1rem',
                }}
              >
                <p style={{ margin: exportError.retryable ? '0 0 0.5rem 0' : 0, overflowWrap: 'anywhere' }}>
                  {exportError.message}
                </p>
                {exportError.retryable && (
                  <button
                    type="button"
                    data-testid="export-retry"
                    onClick={handleExport}
                    disabled={exporting}
                    style={{
                      padding: '0.5rem 1rem',
                      borderRadius: '4px',
                      border: 'none',
                      background: '#dc2626',
                      color: '#fff',
                      fontWeight: 500,
                      cursor: exporting ? 'not-allowed' : 'pointer',
                    }}
                  >
                    Retry
                  </button>
                )}
              </div>
            )}

            <hr style={{ border: 'none', borderTop: '1px solid #e5e7eb', margin: '1.5rem 0' }} />

            <h2>Questions ({survey.questions?.length || 0})</h2>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', marginTop: '1rem' }}>
              {survey.questions && survey.questions.map((q) => (
                <div
                  key={q.id || q.position}
                  data-testid={`question-card-${q.position}`}
                  style={{
                    border: '1px solid #e5e7eb',
                    borderRadius: '6px',
                    padding: '1rem 1.25rem',
                    background: '#fff',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.5rem' }}>
                    <span style={{ fontWeight: 600, fontSize: '1rem' }}>
                      {q.position}. {q.text}
                    </span>
                    <span style={{ fontSize: '0.8rem', color: '#6b7280', textTransform: 'capitalize' }}>
                      {q.type.replace('_', ' ')}
                    </span>
                  </div>

                  {(q.type === 'single_choice' || q.type === 'multi_select') && q.options && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', marginTop: '0.5rem' }}>
                      {q.options.map((opt) => (
                        <label
                          key={opt.id || opt.position}
                          style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#374151' }}
                        >
                          <input type={q.type === 'single_choice' ? 'radio' : 'checkbox'} disabled />
                          <span>{opt.label}</span>
                        </label>
                      ))}
                      {q.type === 'multi_select' && (q.minSelections || q.maxSelections) && (
                        <span style={{ fontSize: '0.8rem', color: '#6b7280' }}>
                          Select between {q.minSelections ?? 1} and {q.maxSelections ?? q.options.length} option(s)
                        </span>
                      )}
                    </div>
                  )}

                  {q.type === 'free_text' && (
                    <p style={{ margin: '0.5rem 0 0', fontSize: '0.85rem', color: '#6b7280' }}>
                      Respondents type an answer of up to 1000 characters.
                    </p>
                  )}

                  {q.type === 'rating' && (
                    <div style={{ display: 'flex', gap: '0.75rem', marginTop: '0.5rem' }}>
                      {[1, 2, 3, 4, 5].map((val) => (
                        <div
                          key={val}
                          style={{
                            width: '36px',
                            height: '36px',
                            border: '1px solid #d1d5db',
                            borderRadius: '4px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            color: '#6b7280',
                            fontSize: '0.9rem',
                          }}
                        >
                          {val}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>

            {confirmOpen && (
              <div
                role="dialog"
                aria-modal="true"
                data-testid="publish-confirm-dialog"
                style={{
                  position: 'fixed',
                  inset: 0,
                  background: 'rgba(0, 0, 0, 0.4)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  zIndex: 10,
                }}
              >
                <div
                  style={{
                    background: '#fff',
                    borderRadius: '8px',
                    padding: '1.5rem',
                    maxWidth: '420px',
                    width: '100%',
                    boxShadow: '0 10px 25px rgba(0, 0, 0, 0.15)',
                  }}
                >
                  <h2 style={{ marginTop: 0 }}>Publish this survey?</h2>
                  <p style={{ color: '#4b5563' }}>
                    Once you publish, respondents will be able to see this survey and
                    the questions cannot be changed afterwards.
                  </p>
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem' }}>
                    <button
                      type="button"
                      onClick={() => setConfirmOpen(false)}
                      disabled={publishing}
                      style={{
                        padding: '0.5rem 1rem',
                        borderRadius: '4px',
                        border: '1px solid #d1d5db',
                        background: '#fff',
                        color: '#374151',
                        cursor: 'pointer',
                      }}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      data-testid="publish-confirm-button"
                      onClick={handlePublish}
                      disabled={publishing}
                      style={{
                        padding: '0.5rem 1rem',
                        borderRadius: '4px',
                        border: 'none',
                        background: '#16a34a',
                        color: '#fff',
                        fontWeight: 500,
                        cursor: 'pointer',
                      }}
                    >
                      {publishing ? 'Publishing…' : 'Publish'}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {closeConfirmOpen && (
              <div
                role="dialog"
                aria-modal="true"
                data-testid="survey-close-confirm"
                style={{
                  position: 'fixed',
                  inset: 0,
                  background: 'rgba(0, 0, 0, 0.4)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  zIndex: 10,
                }}
              >
                <div
                  style={{
                    background: '#fff',
                    borderRadius: '8px',
                    padding: '1.5rem',
                    maxWidth: '420px',
                    width: 'calc(100% - 2rem)',
                    boxSizing: 'border-box',
                    boxShadow: '0 10px 25px rgba(0, 0, 0, 0.15)',
                  }}
                >
                  <h2 style={{ marginTop: 0, overflowWrap: 'anywhere' }}>
                    Close {survey.title}?
                  </h2>
                  <p style={{ color: '#4b5563' }}>
                    No new responses will be accepted; existing responses and the summary remain.
                  </p>
                  <div style={{ display: 'flex', justifyContent: 'flex-end', flexWrap: 'wrap', gap: '0.75rem' }}>
                    <button
                      type="button"
                      onClick={() => setCloseConfirmOpen(false)}
                      disabled={closing}
                      style={{
                        padding: '0.5rem 1rem',
                        borderRadius: '4px',
                        border: '1px solid #d1d5db',
                        background: '#fff',
                        color: '#374151',
                        cursor: closing ? 'not-allowed' : 'pointer',
                      }}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleClose}
                      disabled={closing}
                      style={{
                        padding: '0.5rem 1rem',
                        borderRadius: '4px',
                        border: 'none',
                        background: '#dc2626',
                        color: '#fff',
                        fontWeight: 500,
                        cursor: closing ? 'not-allowed' : 'pointer',
                      }}
                    >
                      {closing ? 'Closing…' : 'Close'}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {deleteOpen && (
              <div
                role="dialog"
                aria-modal="true"
                data-testid="survey-delete-confirm"
                style={{
                  position: 'fixed',
                  inset: 0,
                  background: 'rgba(0, 0, 0, 0.4)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  zIndex: 10,
                }}
              >
                <div
                  style={{
                    background: '#fff',
                    borderRadius: '8px',
                    padding: '1.5rem',
                    maxWidth: '420px',
                    width: '100%',
                    boxShadow: '0 10px 25px rgba(0, 0, 0, 0.15)',
                  }}
                >
                  <h2 style={{ marginTop: 0 }}>Delete this survey?</h2>
                  <p style={{ color: '#4b5563' }}>
                    <strong>{survey.title}</strong> and its questions will be permanently
                    deleted. This cannot be undone.
                  </p>
                  {deleteError && (
                    <div
                      role="alert"
                      style={{
                        color: '#dc2626',
                        background: '#fee2e2',
                        padding: '0.75rem',
                        borderRadius: '4px',
                        marginBottom: '0.75rem',
                      }}
                    >
                      {deleteError}
                    </div>
                  )}
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem' }}>
                    <button
                      type="button"
                      onClick={() => setDeleteOpen(false)}
                      disabled={deleting}
                      style={{
                        padding: '0.5rem 1rem',
                        borderRadius: '4px',
                        border: '1px solid #d1d5db',
                        background: '#fff',
                        color: '#374151',
                        cursor: 'pointer',
                      }}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleDelete}
                      disabled={deleting}
                      style={{
                        padding: '0.5rem 1rem',
                        borderRadius: '4px',
                        border: 'none',
                        background: '#dc2626',
                        color: '#fff',
                        fontWeight: 500,
                        cursor: 'pointer',
                      }}
                    >
                      {deleting ? 'Deleting…' : 'Delete'}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </main>
    </>
  );
}

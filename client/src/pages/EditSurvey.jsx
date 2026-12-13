import { useEffect, useState } from 'react';
import { useParams, Link, useNavigate, useLocation } from 'react-router-dom';
import Navbar from '../components/Navbar.jsx';
import SurveyForm from '../components/SurveyForm.jsx';
import EligibilityEditor from '../components/EligibilityEditor.jsx';
import { api, ApiError } from '../api.js';

function toFormQuestions(survey) {
  return (survey.questions || []).map((q) => ({
    text: q.text,
    type: q.type,
    options: (q.options || []).map((o) => o.label),
    minSelections: q.minSelections ?? '',
    maxSelections: q.maxSelections ?? '',
  }));
}

export default function EditSurvey() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [survey, setSurvey] = useState(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [conflict, setConflict] = useState(null);

  useEffect(() => {
    let active = true;

    async function loadSurvey() {
      try {
        setLoading(true);
        setLoadError(null);
        const data = await api(`/api/owner/surveys/${id}`);
        if (active) {
          setSurvey(data?.survey || null);
        }
      } catch (err) {
        if (active) {
          if (err instanceof ApiError && err.status === 404) {
            setNotFound(true);
          } else {
            setLoadError(err instanceof ApiError ? err.message : 'Failed to load survey');
          }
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

  async function handleSave(payload) {
    const { mode, ...definition } = payload;
    const res = await api(`/api/owner/surveys/${id}`, {
      method: 'PUT',
      body: definition,
    });

    if (res && res.survey) {
      if (mode !== survey.mode) {
        await api(`/api/owner/surveys/${id}/mode`, {
          method: 'PATCH',
          body: { mode },
        });
      }
      navigate(`/owner/surveys/${id}`);
    }
  }

  function handleFormError(err) {
    if (err instanceof ApiError && err.status === 409) {
      setConflict(err.message || 'This survey is no longer a draft');
      return true;
    }
    if (err instanceof ApiError && err.status === 404) {
      setNotFound(true);
      return true;
    }
    return false;
  }

  return (
    <>
      <Navbar />
      <main style={{ maxWidth: '800px', margin: '2rem auto', padding: '0 1rem' }}>
        <div style={{ marginBottom: '1.5rem' }}>
          <Link to="/owner/surveys" style={{ color: '#6b7280', textDecoration: 'none' }}>
            ← Back to Surveys
          </Link>
          <h1 style={{ marginTop: '0.5rem' }}>Edit Survey</h1>
        </div>

        {location.state?.eligibilitySaveError && (
          <div
            data-testid="eligibility-save-error"
            role="alert"
            style={{
              color: '#b91c1c',
              background: '#fee2e2',
              padding: '1rem',
              borderRadius: '4px',
              marginBottom: '1.5rem',
            }}
          >
            {location.state.eligibilitySaveError}
          </div>
        )}

        {loading && <p data-testid="loading">Loading survey…</p>}

        {notFound && (
          <div
            data-testid="error-message"
            role="alert"
            style={{
              color: '#dc2626',
              background: '#fee2e2',
              padding: '1rem',
              borderRadius: '4px',
            }}
          >
            Survey not found
          </div>
        )}

        {loadError && (
          <div
            data-testid="error-message"
            role="alert"
            style={{
              color: '#dc2626',
              background: '#fee2e2',
              padding: '1rem',
              borderRadius: '4px',
            }}
          >
            {loadError}
          </div>
        )}

        {!loading && !notFound && !loadError && survey && (
          <div>
            <EligibilityEditor
              surveyId={id}
              initialEligibility={survey.eligibility}
              locked={survey.status !== 'draft'}
            />
            <div>
              {conflict && (
                <div
                  data-testid="survey-form-error"
                  role="alert"
                  style={{
                    color: '#92400e',
                    background: '#fef3c7',
                    padding: '1rem',
                    borderRadius: '4px',
                    marginBottom: '1.5rem',
                  }}
                >
                  {conflict}{' '}
                  <Link to={`/owner/surveys/${id}`} style={{ color: '#92400e', fontWeight: 600 }}>
                    View survey →
                  </Link>
                </div>
              )}
            </div>

            <SurveyForm
              initialTitle={survey.title}
              initialDescription={survey.description || ''}
              initialQuestions={toFormQuestions(survey)}
              initialMode={survey.mode || 'identified'}
              submitLabel="Save"
              submitTestId="survey-save"
              errorTestId="survey-form-error"
              onSubmit={handleSave}
              onError={handleFormError}
            />
          </div>
        )}
      </main>
    </>
  );
}

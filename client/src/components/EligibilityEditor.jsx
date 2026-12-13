import { useEffect, useState } from 'react';
import { ApiError, api } from '../api.js';

function eligibilityBody(mode, respondentIds) {
  return {
    mode,
    respondentIds: mode === 'selected' ? respondentIds : [],
  };
}

export default function EligibilityEditor({
  surveyId,
  initialEligibility,
  locked = false,
  onChange,
  externalError,
  showSave = Boolean(surveyId),
}) {
  const [mode, setMode] = useState(initialEligibility?.mode || 'all');
  const [respondentIds, setRespondentIds] = useState(
    initialEligibility?.respondentIds || [],
  );
  const [respondents, setRespondents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [validationError, setValidationError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    if (!initialEligibility) return;
    setMode(initialEligibility.mode === 'selected' ? 'selected' : 'all');
    setRespondentIds(initialEligibility.respondentIds || []);
  }, [initialEligibility]);

  useEffect(() => {
    let active = true;

    async function loadRespondents() {
      setLoading(true);
      setLoadError(null);
      try {
        const data = await api('/api/owner/surveys/respondents');
        if (!Array.isArray(data?.respondents)) {
          throw new Error('Respondent account list is unavailable');
        }
        if (active) setRespondents(data.respondents);
      } catch (err) {
        if (active) {
          setLoadError(
            err instanceof ApiError ? err.message : 'Failed to load respondent accounts',
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    loadRespondents();
    return () => {
      active = false;
    };
  }, [retryCount]);

  function updateSelection(nextMode, nextIds) {
    setMode(nextMode);
    setRespondentIds(nextIds);
    setValidationError(null);
    setSaved(false);
    onChange?.(eligibilityBody(nextMode, nextIds));
  }

  async function saveEligibility() {
    setValidationError(null);
    setSaved(false);
    if (mode === 'selected' && respondentIds.length === 0) {
      setValidationError('Select at least one respondent.');
      return;
    }

    const body = eligibilityBody(mode, respondentIds);
    if (!surveyId) {
      onChange?.(body);
      setSaved(true);
      return;
    }

    setSaving(true);
    try {
      await api(`/api/owner/surveys/${surveyId}/eligibility`, {
        method: 'PUT',
        body,
      });
      setSaved(true);
    } catch (err) {
      const fields = err instanceof ApiError ? err.body?.error?.fields : null;
      if (Array.isArray(fields) && fields.length > 0) {
        setValidationError(fields.map((field) => field.message).join(' '));
      } else {
        setValidationError(
          err instanceof ApiError ? err.message : 'Failed to save respondent eligibility',
        );
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <section
      aria-labelledby="eligibility-heading"
      style={{ margin: '1.5rem 0', padding: '1rem', border: '1px solid #d1d5db', borderRadius: '6px' }}
    >
      <h2 id="eligibility-heading" style={{ marginTop: 0 }}>Respondent eligibility</h2>
      {locked && (
        <p data-testid="elig-locked-hint" style={{ color: '#6b7280' }}>
          Eligibility is locked after publishing
        </p>
      )}
      <fieldset disabled={locked} style={{ border: 0, padding: 0, margin: 0 }}>
        <label style={{ display: 'block', marginBottom: '0.5rem' }}>
          <input
            type="radio"
            name="eligibility-mode"
            data-testid="elig-mode-all"
            checked={mode === 'all'}
            onChange={() => updateSelection('all', [])}
          />{' '}
          All respondents
        </label>
        <label style={{ display: 'block', marginBottom: '0.75rem' }}>
          <input
            type="radio"
            name="eligibility-mode"
            data-testid="elig-mode-selected"
            checked={mode === 'selected'}
            onChange={() => updateSelection('selected', respondentIds)}
          />{' '}
          Selected respondents
        </label>

        {mode === 'selected' && (
          <div
            data-testid="elig-picker"
            style={{
              maxHeight: '16rem',
              overflowY: 'auto',
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(15rem, 1fr))',
              gap: '0.5rem',
              padding: '0.5rem',
              border: '1px solid #d1d5db',
              borderRadius: '4px',
            }}
          >
            {loading && <p>Loading respondent accounts…</p>}
            {!loading && loadError && (
              <div role="alert" data-testid="elig-load-error">
                <span>{loadError}</span>{' '}
                <button type="button" onClick={() => setRetryCount((count) => count + 1)}>
                  Retry
                </button>
              </div>
            )}
            {!loading && !loadError && respondents.length === 0 && (
              <p>No respondent accounts available</p>
            )}
            {!loading && !loadError && respondents.map((respondent) => (
              <label
                key={respondent.id}
                style={{ display: 'flex', gap: '0.5rem', alignItems: 'flex-start' }}
              >
                <input
                  type="checkbox"
                  data-testid={`elig-option-${respondent.id}`}
                  checked={respondentIds.includes(respondent.id)}
                  onChange={(event) => {
                    const nextIds = event.target.checked
                      ? [...respondentIds, respondent.id]
                      : respondentIds.filter((id) => id !== respondent.id);
                    updateSelection('selected', nextIds);
                  }}
                />
                <span>
                  <span style={{ display: 'block', fontWeight: 600 }}>{respondent.displayName}</span>
                  <span style={{ display: 'block', color: '#6b7280' }}>{respondent.email}</span>
                </span>
              </label>
            ))}
          </div>
        )}
      </fieldset>

      {(validationError || externalError) && (
        <p data-testid="elig-error" role="alert" style={{ color: '#b91c1c' }}>
          {validationError || externalError}
        </p>
      )}
      {saved && <p role="status">Eligibility saved.</p>}
      {showSave && (
        <button
          type="button"
          data-testid="elig-save"
          onClick={saveEligibility}
          disabled={locked || loading || Boolean(loadError) || saving}
          style={{ marginTop: '0.75rem' }}
        >
          {saving ? 'Saving…' : 'Save eligibility'}
        </button>
      )}
    </section>
  );
}

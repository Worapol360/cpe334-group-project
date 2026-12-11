import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import Navbar from '../components/Navbar.jsx';
import SurveyForm from '../components/SurveyForm.jsx';
import EligibilityEditor from '../components/EligibilityEditor.jsx';
import { ApiError, api } from '../api.js';

export default function CreateSurvey() {
  const navigate = useNavigate();
  const [eligibility, setEligibility] = useState({ mode: 'all', respondentIds: [] });
  const [eligibilityError, setEligibilityError] = useState(null);
  const [createdSurveyId, setCreatedSurveyId] = useState(null);

  async function handleCreate(payload) {
    setEligibilityError(null);
    if (eligibility.mode === 'selected' && eligibility.respondentIds.length === 0) {
      setEligibilityError('Select at least one respondent.');
      return;
    }

    let surveyId = createdSurveyId;
    if (!surveyId) {
      const res = await api('/api/owner/surveys', {
        method: 'POST',
        body: payload,
      });
      surveyId = res?.survey?.id;
      if (!surveyId) throw new Error('The survey could not be created');
      setCreatedSurveyId(surveyId);
    }

    try {
      await api(`/api/owner/surveys/${surveyId}/eligibility`, {
        method: 'PUT',
        body: eligibility,
      });
    } catch (err) {
      if (err instanceof ApiError && Array.isArray(err.body?.error?.fields)) {
        setEligibilityError(err.body.error.fields.map((field) => field.message).join(' '));
      }
      throw err;
    }

    navigate(`/owner/surveys/${surveyId}`);
  }

  return (
    <>
      <Navbar />
      <main style={{ maxWidth: '800px', margin: '2rem auto', padding: '0 1rem' }}>
        <div style={{ marginBottom: '1.5rem' }}>
          <Link to="/owner/surveys" style={{ color: '#6b7280', textDecoration: 'none' }}>
            ← Back to Surveys
          </Link>
          <h1 style={{ marginTop: '0.5rem' }}>Create New Survey</h1>
        </div>

        <EligibilityEditor
          onChange={(value) => {
            setEligibility(value);
            setEligibilityError(null);
          }}
          externalError={eligibilityError}
          showSave={false}
        />
        <SurveyForm onSubmit={handleCreate} />
      </main>
    </>
  );
}

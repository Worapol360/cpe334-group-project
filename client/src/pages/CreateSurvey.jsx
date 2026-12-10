import { useNavigate, Link } from 'react-router-dom';
import Navbar from '../components/Navbar.jsx';
import SurveyForm from '../components/SurveyForm.jsx';
import { api } from '../api.js';

export default function CreateSurvey() {
  const navigate = useNavigate();

  async function handleCreate(payload) {
    const res = await api('/api/owner/surveys', {
      method: 'POST',
      body: payload,
    });

    if (res && res.survey) {
      navigate(`/owner/surveys/${res.survey.id}`);
    }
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

        <SurveyForm onSubmit={handleCreate} />
      </main>
    </>
  );
}

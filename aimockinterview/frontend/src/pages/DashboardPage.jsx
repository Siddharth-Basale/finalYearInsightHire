import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { api } from "../services/api";

export default function DashboardPage() {
  const [interviews, setInterviews] = useState([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [jobPosition, setJobPosition] = useState("");
  const [jobDescription, setJobDescription] = useState("");
  const [jobExperience, setJobExperience] = useState("");

  const loadInterviews = async () => {
    setLoading(true);
    try {
      const data = await api.interviews.list();
      setInterviews(data.interviews || []);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadInterviews();
  }, []);

  const bestScore = useMemo(() => {
    let best = 0;
    for (const i of interviews) {
      const rating = Number(i.rating || 0);
      if (rating > best) best = rating;
    }
    return best ? `${best}/10` : "N/A";
  }, [interviews]);

  const onCreate = async (e) => {
    e.preventDefault();
    setCreating(true);
    try {
      const data = await api.interviews.create({ jobPosition, jobDescription, jobExperience });
      toast.success("Interview created");
      setJobPosition("");
      setJobDescription("");
      setJobExperience("");
      await loadInterviews();
      if (data.interview?.mockId) {
        window.location.href = `/dashboard/interview/${data.interview.mockId}`;
      }
    } catch (err) {
      toast.error(err.message);
    } finally {
      setCreating(false);
    }
  };

  const onDelete = async (mockId) => {
    try {
      await api.interviews.delete(mockId);
      toast.success("Interview deleted");
      await loadInterviews();
    } catch (err) {
      toast.error(err.message);
    }
  };

  return (
    <div className="col gap">
      <section className="card">
        <h2>Dashboard</h2>
        <div className="stats">
          <div className="stat">
            <div>Total interviews</div>
            <strong>{interviews.length}</strong>
          </div>
          <div className="stat">
            <div>Best score</div>
            <strong>{bestScore}</strong>
          </div>
        </div>
      </section>

      <section className="card">
        <h3>Create interview</h3>
        <form className="col gap" onSubmit={onCreate}>
          <input
            placeholder="Job role"
            value={jobPosition}
            onChange={(e) => setJobPosition(e.target.value)}
            required
          />
          <textarea
            placeholder="Tech stack / job description"
            value={jobDescription}
            onChange={(e) => setJobDescription(e.target.value)}
            required
          />
          <input
            placeholder="Years of experience"
            value={jobExperience}
            onChange={(e) => setJobExperience(e.target.value)}
            required
          />
          <button className="btn primary" disabled={creating}>
            {creating ? "Generating..." : "Start Interview"}
          </button>
        </form>
      </section>

      <section className="card">
        <h3>Interview history</h3>
        {loading ? (
          <p>Loading...</p>
        ) : interviews.length === 0 ? (
          <p className="muted">No interviews yet.</p>
        ) : (
          <div className="col gap">
            {interviews.map((item) => (
              <div key={item.mockId} className="row card-lite">
                <div className="col">
                  <strong>{item.jobPosition}</strong>
                  <span className="muted">{item.jobExperience} years</span>
                </div>
                <div className="row">
                  <Link className="btn ghost" to={`/dashboard/interview/${item.mockId}`}>
                    Open
                  </Link>
                  <Link className="btn ghost" to={`/dashboard/interview/${item.mockId}/feedback`}>
                    Feedback
                  </Link>
                  <button className="btn ghost" onClick={() => onDelete(item.mockId)}>
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}


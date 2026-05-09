import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { toast } from "sonner";
import { api } from "../services/api";

export default function InterviewDetailsPage() {
  const { id } = useParams();
  const [interview, setInterview] = useState(null);

  useEffect(() => {
    (async () => {
      try {
        const data = await api.interviews.getOne(id);
        setInterview(data.interview);
      } catch (err) {
        toast.error(err.message);
      }
    })();
  }, [id]);

  if (!interview) return <div className="card">Loading interview...</div>;

  return (
    <section className="card">
      <h2>{interview.jobPosition}</h2>
      <p className="muted">{interview.jobDesc}</p>
      <p>Experience: {interview.jobExperience} years</p>
      <p>Questions prepared: {interview.questionsJson?.length || 0}</p>
      <div className="row">
        <Link className="btn primary" to={`/dashboard/interview/${id}/start`}>
          Start interview
        </Link>
        <Link className="btn ghost" to={`/dashboard/interview/${id}/feedback`}>
          View feedback
        </Link>
      </div>
    </section>
  );
}


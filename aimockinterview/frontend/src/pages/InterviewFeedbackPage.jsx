import { useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { toast } from "sonner";
import { api } from "../services/api";

export default function InterviewFeedbackPage() {
  const { id } = useParams();
  const [answers, setAnswers] = useState([]);

  useEffect(() => {
    (async () => {
      try {
        const data = await api.interviews.answers(id);
        setAnswers(data.answers || []);
      } catch (err) {
        toast.error(err.message);
      }
    })();
  }, [id]);

  const avg = useMemo(() => {
    if (!answers.length) return "N/A";
    const nums = answers.map((a) => Number(a.rating || 0)).filter((n) => !Number.isNaN(n));
    if (!nums.length) return "N/A";
    return `${(nums.reduce((s, n) => s + n, 0) / nums.length).toFixed(1)}/10`;
  }, [answers]);

  return (
    <section className="card">
      <h2>Interview feedback</h2>
      <p>Average rating: {avg}</p>

      <div className="col gap">
        {answers.map((ans) => (
          <div key={ans._id} className="card-lite col">
            <strong>{ans.question}</strong>
            <p>
              <b>Rating:</b> {ans.rating || "N/A"}
            </p>
            <p>
              <b>Feedback:</b> {ans.feedback || "No feedback"}
            </p>
            <p className="muted">
              <b>Your answer:</b> {ans.userAns}
            </p>
          </div>
        ))}
      </div>
    </section>
  );
}


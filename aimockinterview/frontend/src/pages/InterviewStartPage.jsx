import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { api } from "../services/api";

export default function InterviewStartPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [interview, setInterview] = useState(null);
  const [activeQuestionIndex, setActiveQuestionIndex] = useState(0);
  const [userAnswer, setUserAnswer] = useState("");
  const [isRecording, setIsRecording] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedQuestionIndexes, setSavedQuestionIndexes] = useState([]);

  const wsRef = useRef(null);
  const recorderRef = useRef(null);
  const streamRef = useRef(null);

  useEffect(() => {
    (async () => {
      try {
        const data = await api.interviews.getOne(id);
        setInterview(data.interview);
      } catch (err) {
        toast.error(err.message);
      }
    })();

    return () => stopRecording();
  }, [id]);

  const stopRecording = () => {
    try {
      if (recorderRef.current && recorderRef.current.state !== "inactive") recorderRef.current.stop();
      if (streamRef.current) streamRef.current.getTracks().forEach((t) => t.stop());
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) wsRef.current.close();
    } catch (error) {
      console.error("Failed to stop recording cleanly", error);
    }
    setIsRecording(false);
  };

  const toggleRecording = async () => {
    if (isRecording) {
      stopRecording();
      return;
    }
    const key = import.meta.env.VITE_DEEPGRAM_API_KEY;
    if (!key) {
      toast.error("Missing VITE_DEEPGRAM_API_KEY");
      return;
    }
    const ws = new WebSocket(
      "wss://api.deepgram.com/v1/listen?model=nova-2-general&language=en&punctuate=true&smart_format=true",
      ["token", key]
    );
    wsRef.current = ws;
    ws.onopen = async () => {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const rec = new MediaRecorder(stream, { mimeType: "audio/webm" });
      recorderRef.current = rec;
      rec.ondataavailable = (event) => {
        if (event.data.size > 0 && ws.readyState === WebSocket.OPEN) ws.send(event.data);
      };
      rec.start(250);
      setIsRecording(true);
      toast.info("Recording started");
    };
    ws.onmessage = (event) => {
      const payload = JSON.parse(event.data);
      const transcript = payload.channel?.alternatives?.[0]?.transcript;
      if (payload.is_final && transcript) {
        setUserAnswer((prev) => `${prev} ${transcript}`.trim());
      }
    };
    ws.onerror = () => toast.error("Deepgram streaming error");
    ws.onclose = () => setIsRecording(false);
  };

  const saveAnswer = async () => {
    if (!interview) return;
    const q = interview.questionsJson?.[activeQuestionIndex];
    if (!q || !userAnswer.trim()) return;
    if (savedQuestionIndexes.includes(activeQuestionIndex)) {
      toast.info("This question is already saved. Move to another question.");
      return;
    }

    const isLastQuestion = activeQuestionIndex === interview.questionsJson.length - 1;

    setSaving(true);
    try {
      await api.answers.save({
        mockIdRef: id,
        question: q.question,
        correctAns: q.answer,
        userAns: userAnswer,
      });
      toast.success("Answer recorded successfully");
      setSavedQuestionIndexes((prev) => [...prev, activeQuestionIndex]);
      setUserAnswer("");
      stopRecording();

      if (isLastQuestion) {
        toast.success("Interview completed. Opening feedback...");
        navigate(`/dashboard/interview/${id}/feedback`);
        return;
      }

      setActiveQuestionIndex((idx) => Math.min(idx + 1, interview.questionsJson.length - 1));
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  if (!interview) return <div className="card">Loading interview...</div>;
  const current = interview.questionsJson?.[activeQuestionIndex];
  const isLastQuestion = activeQuestionIndex === interview.questionsJson.length - 1;
  const isAlreadySaved = savedQuestionIndexes.includes(activeQuestionIndex);

  return (
    <section className="card">
      <h2>Interview in progress</h2>
      <p>
        Question {activeQuestionIndex + 1} / {interview.questionsJson.length}
      </p>
      <div className="card-lite">
        <strong>{current?.question}</strong>
      </div>

      <div className="row">
        <button className="btn ghost" onClick={() => setActiveQuestionIndex((i) => Math.max(0, i - 1))}>
          Prev
        </button>
        <button
          className="btn ghost"
          onClick={() =>
            setActiveQuestionIndex((i) => Math.min(interview.questionsJson.length - 1, i + 1))
          }
        >
          Next
        </button>
      </div>

      <div className="row">
        <button className="btn primary" onClick={toggleRecording} disabled={isAlreadySaved}>
          {isRecording ? "Stop Recording" : "Record Answer"}
        </button>
      </div>
      <textarea
        rows={7}
        placeholder="Your answer appears here..."
        value={userAnswer}
        onChange={(e) => setUserAnswer(e.target.value)}
      />

      <button
        className="btn primary"
        onClick={saveAnswer}
        disabled={saving || !userAnswer.trim() || isAlreadySaved}
      >
        {saving ? "Saving..." : isLastQuestion ? "Submit Interview" : "Save & Next"}
      </button>
    </section>
  );
}


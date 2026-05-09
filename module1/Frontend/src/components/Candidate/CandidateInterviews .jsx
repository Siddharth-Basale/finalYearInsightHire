// export default CandidateInterviews;
import React, { useState, useEffect } from 'react';
import { format, isWithinInterval, parseISO, addMinutes } from 'date-fns';

// Helper to format date nicely
const formatDateTime = (isoString) => {
  try {
    const date = new Date(isoString);
    return date.toLocaleString('en-US', {
      weekday: 'short',
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZoneName: 'short'
    });
  } catch {
    return isoString;
  }
};

const CandidateInterviews = ({ candidateId }) => {
  const [interviews, setInterviews] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!candidateId) {
      setLoading(false);
      return;
    }

    const fetchInterviews = async () => {
      setLoading(true);
      setError(null);
      try {
        const response = await fetch('/api/candidate/interviews', {
          method: 'GET',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
        });

        if (!response.ok) {
          const errorData = await response.json().catch(() => ({}));
          throw new Error(errorData.detail || `Failed to fetch: ${response.status}`);
        }

        const data = await response.json();
        setInterviews(data.interviews || []);
      } catch (err) {
        console.error('Error fetching interviews:', err);
        setError(err.message);
      } finally {
        setLoading(false);
      }
    };

    fetchInterviews();
  }, [candidateId]);

  // Determine if the candidate can join now
  const getInterviewStatus = (interview) => {
    const now = new Date();
    const start = parseISO(interview.scheduled_time);
    const end = addMinutes(start, interview.duration || 60);

    if (now < start) {
      return { canJoin: false, message: `Starts at ${format(start, 'h:mm a')}`, disabled: true };
    } else if (now >= start && now <= end) {
      return { canJoin: true, message: 'Join Interview', disabled: false };
    } else {
      return { canJoin: false, message: 'Interview Passed', disabled: true };
    }
  };

  // Generate join link – Vite uses import.meta.env, not process.env
  const getJoinLink = (interview) => {
    // Use VITE_MEET_JANUS_URL (must be prefixed with VITE_ in your .env file)
    const meetJanusUrl = import.meta.env.VITE_MEET_JANUS_URL || 'http://localhost:5174';
    const roomId = interview.interview_id; // This is the meeting room ID
    const candidateName = encodeURIComponent(interview.candidate_name || 'Candidate');
    return `${meetJanusUrl}/?room=${roomId}&role=candidate&name=${candidateName}`;
  };

  const handleJoin = (interview) => {
    const link = getJoinLink(interview);
    // Try to open the link; if blocked, alert the user
    const newWindow = window.open(link, '_blank');
    if (!newWindow) {
      alert('Pop-up blocked. Please allow pop-ups for this site or click the link manually:\n' + link);
    }
  };

  if (loading) {
    return (
      <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-6">
        <h4 className="font-semibold text-gray-900 mb-4 text-lg">My Interviews</h4>
        <div className="text-center py-8">
          <div className="inline-block animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div>
          <p className="text-gray-600 mt-2">Loading interviews...</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-6">
        <h4 className="font-semibold text-gray-900 mb-4 text-lg">My Interviews</h4>
        <div className="bg-red-50 border border-red-200 rounded-lg p-4 text-red-700">
          <p>Error loading interviews: {error}</p>
          <button
            onClick={() => window.location.reload()}
            className="mt-2 text-sm text-red-600 underline"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  if (!candidateId) {
    return (
      <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-6">
        <h4 className="font-semibold text-gray-900 mb-4 text-lg">My Interviews</h4>
        <div className="text-center py-8">
          <p className="text-gray-600">Please complete your profile first.</p>
        </div>
      </div>
    );
  }

  if (interviews.length === 0) {
    return (
      <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-6">
        <h4 className="font-semibold text-gray-900 mb-4 text-lg">My Interviews</h4>
        <div className="bg-blue-50 rounded-xl p-6 border border-blue-100 text-center py-12">
          <svg className="mx-auto h-16 w-16 text-blue-300 mb-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
          </svg>
          <h3 className="text-lg font-medium text-gray-900 mb-2">No Interviews Scheduled</h3>
          <p className="text-gray-600">
            When an interviewer schedules an interview with you, it will appear here.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-6">
      <h4 className="font-semibold text-gray-900 mb-4 text-lg">My Interviews</h4>
      <div className="space-y-4">
        {interviews.map((interview) => {
          const { canJoin, message, disabled } = getInterviewStatus(interview);
          return (
            <div
              key={interview.interview_id}
              className="border border-gray-200 rounded-lg p-4 hover:shadow-md transition-shadow"
            >
              <div className="flex flex-col md:flex-row md:items-center md:justify-between">
                <div className="flex-1">
                  <h5 className="font-semibold text-gray-900 text-lg mb-1">
                    {interview.job_title}
                  </h5>
                  <div className="text-sm text-gray-600 space-y-1">
                    <p>
                      <span className="font-medium">Scheduled:</span>{' '}
                      {formatDateTime(interview.scheduled_time)}
                    </p>
                    <p>
                      <span className="font-medium">Duration:</span> {interview.duration} minutes
                    </p>
                    <p>
                      <span className="font-medium">Type:</span>{' '}
                      <span className="capitalize">{interview.interview_type}</span>
                    </p>
                    <p>
                      <span className="font-medium">Status:</span>{' '}
                      <span
                        className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${
                          interview.status === 'scheduled'
                            ? 'bg-green-100 text-green-800'
                            : interview.status === 'rescheduled'
                            ? 'bg-yellow-100 text-yellow-800'
                            : 'bg-gray-100 text-gray-800'
                        }`}
                      >
                        {interview.status}
                      </span>
                    </p>
                    {interview.notes && (
                      <p className="text-gray-500 italic text-xs mt-1">
                        Note: {interview.notes}
                      </p>
                    )}
                  </div>
                </div>
                <div className="mt-4 md:mt-0 md:ml-4">
                  <button
                    onClick={() => handleJoin(interview)}
                    disabled={disabled}
                    className={`px-6 py-2 rounded-lg font-medium text-sm transition-colors ${
                      disabled
                        ? 'bg-gray-200 text-gray-500 cursor-not-allowed'
                        : 'bg-blue-600 text-white hover:bg-blue-700'
                    }`}
                  >
                    {message}
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default CandidateInterviews;
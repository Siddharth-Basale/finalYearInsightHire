import React, { useState, useEffect } from "react";
import axios from "axios";
import ScheduleInterviewModal from "./ScheduleInterviewModal";
const Interviews = () => {
  const [shortlistedCandidates, setShortlistedCandidates] = useState([]);
  const [selectedCandidate, setSelectedCandidate] = useState(null);
  const [isScheduleModalOpen, setIsScheduleModalOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("all");
  const [scheduledInterviews, setScheduledInterviews] = useState([]);
  const [currentTime, setCurrentTime] = useState(new Date());

  // Update current time every minute
  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(new Date());
    }, 60000); // Check every minute

    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    fetchShortlistedCandidates();
    fetchScheduledInterviews();
  }, []);

  const fetchShortlistedCandidates = async () => {
    try {
      setIsLoading(true);
      setError("");

      const response = await axios.get("/api/applications/shortlisted", {
        withCredentials: true,
      });

      if (response.data?.success) {
        setShortlistedCandidates(response.data.candidates || []);
      } else {
        setError(
          response.data?.message || "Failed to fetch shortlisted candidates",
        );
      }
    } catch (err) {
      console.error("Error fetching shortlisted candidates:", err);
      setError(
        err.response?.data?.detail || "Failed to load shortlisted candidates",
      );
    } finally {
      setIsLoading(false);
    }
  };

  const fetchScheduledInterviews = async () => {
    try {
      const response = await axios.get("/api/interviews/scheduled", {
        withCredentials: true,
      });

      if (response.data?.success) {
        setScheduledInterviews(response.data.interviews || []);
      }
    } catch (err) {
      console.error("Error fetching scheduled interviews:", err);
    }
  };

  const handleScheduleClick = (candidate) => {
    setSelectedCandidate(candidate);
    setIsScheduleModalOpen(true);
  };

  const handleScheduleSubmit = async (scheduleData) => {
    try {
      const response = await axios.post(
        "/api/interviews/schedule",
        scheduleData,
        {
          withCredentials: true,
        },
      );

      console.log("Schedule Response:", response.data);
      if (response.data?.success) {
        await fetchShortlistedCandidates();
        await fetchScheduledInterviews();
        setIsScheduleModalOpen(false);
        setSelectedCandidate(null);
      } else {
        alert(response.data?.message || "Failed to schedule interview");
      }
    } catch (err) {
      console.error("Error scheduling interview:", err);
      alert(err.response?.data?.detail || "Failed to schedule interview");
    }
  };

  const handleStartMeeting = async (interview) => {
    try {
      const response = await axios.get(
        `/api/interviews/${interview.interview_id}/join-link`,
        {
          withCredentials: true,
        },
      );
      if (response.data?.success) {
        window.open(response.data.join_url, "_blank");
      } else {
        alert("Failed to get meeting link");
      }
    } catch (err) {
      console.error("Error getting meeting link:", err);
      alert(err.response?.data?.detail || "Failed to start meeting");
    }
  };

  const isMeetingTime = (scheduledTime) => {
    const interviewTime = new Date(scheduledTime);
    const timeDiff = (currentTime - interviewTime) / (1000 * 60); // Difference in minutes

    // Allow starting meeting 5 minutes before scheduled time
    return timeDiff >= -5 && timeDiff <= 30; // Within 5 minutes before to 30 minutes after
  };

  const getFilteredCandidates = () => {
    if (filter === "scheduled") {
      const scheduledIds = new Set(
        scheduledInterviews.map((s) => s.application_id),
      );
      return shortlistedCandidates.filter((c) =>
        scheduledIds.has(c.application_id),
      );
    } else if (filter === "pending") {
      const scheduledIds = new Set(
        scheduledInterviews.map((s) => s.application_id),
      );
      return shortlistedCandidates.filter(
        (c) => !scheduledIds.has(c.application_id),
      );
    }
    return shortlistedCandidates;
  };

  const isCandidateScheduled = (applicationId) => {
    return scheduledInterviews.some((s) => s.application_id === applicationId);
  };

  const getCandidateInterview = (applicationId) => {
    return scheduledInterviews.find((s) => s.application_id === applicationId);
  };

  const getScheduledTime = (applicationId) => {
    const interview = scheduledInterviews.find(
      (s) => s.application_id === applicationId,
    );
    if (interview) {
      return new Date(interview.scheduled_time).toLocaleString();
    }
    return null;
  };

  const filteredCandidates = getFilteredCandidates();

  return (
    <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-6">
      <div className="flex justify-between items-center mb-6">
        <h4 className="font-semibold text-gray-900 text-lg">
          Interview Management
        </h4>

        {/* Filter Tabs */}
        <div className="flex space-x-2 bg-gray-100 p-1 rounded-lg">
          <button
            onClick={() => setFilter("all")}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
              filter === "all"
                ? "bg-white text-purple-700 shadow-sm"
                : "text-gray-600 hover:text-gray-900"
            }`}
          >
            All Shortlisted
          </button>
          <button
            onClick={() => setFilter("pending")}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
              filter === "pending"
                ? "bg-white text-purple-700 shadow-sm"
                : "text-gray-600 hover:text-gray-900"
            }`}
          >
            Pending Scheduling
          </button>
          <button
            onClick={() => setFilter("scheduled")}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
              filter === "scheduled"
                ? "bg-white text-purple-700 shadow-sm"
                : "text-gray-600 hover:text-gray-900"
            }`}
          >
            Scheduled
          </button>
        </div>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg mb-6">
          {error}
        </div>
      )}

      {isLoading ? (
        <div className="text-center py-8">
          <div className="text-gray-600 text-lg">Loading candidates...</div>
        </div>
      ) : filteredCandidates.length === 0 ? (
        <div className="bg-purple-50 rounded-xl p-8 border border-purple-100 text-center">
          <p className="text-gray-600 text-lg mb-2">
            No shortlisted candidates found
          </p>
          <p className="text-gray-500 text-base">
            {filter === "all"
              ? "Candidates you shortlist from job applications will appear here."
              : filter === "pending"
                ? "All shortlisted candidates have been scheduled for interviews."
                : "No interviews have been scheduled yet."}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredCandidates.map((candidate) => {
            const scheduled = isCandidateScheduled(candidate.application_id);
            const scheduledTime = getScheduledTime(candidate.application_id);
            const interview = getCandidateInterview(candidate.application_id);
            const canStartMeeting =
              interview && isMeetingTime(interview.scheduled_time);

            return (
              <div
                key={candidate.application_id}
                className="bg-white rounded-lg border border-gray-200 shadow-sm p-4 hover:shadow-md transition-shadow"
              >
                <div className="flex justify-between items-start mb-3">
                  <div>
                    <div className="flex items-center space-x-3 mb-2">
                      <h3 className="font-semibold text-gray-900 text-lg">
                        {candidate.candidate_name || "Unknown Candidate"}
                      </h3>
                      <span
                        className={`px-2 py-1 rounded-full text-xs font-medium ${
                          scheduled
                            ? "bg-green-100 text-green-800"
                            : "bg-yellow-100 text-yellow-800"
                        }`}
                      >
                        {scheduled
                          ? "Interview Scheduled"
                          : "Pending Scheduling"}
                      </span>
                    </div>

                    <p className="text-gray-600 text-sm mb-1">
                      {candidate.candidate_current_role || "Role not specified"}
                    </p>

                    <div className="flex items-center space-x-4 text-sm text-gray-500">
                      {candidate.candidate_experience_years != null && (
                        <span>
                          📅 {candidate.candidate_experience_years} years exp
                        </span>
                      )}
                      <span>
                        📧 {candidate.candidate_email || "Email not available"}
                      </span>
                    </div>

                    {/* Job they applied for */}
                    <div className="mt-2 bg-gray-50 rounded-lg p-2">
                      <p className="text-sm text-gray-700">
                        <span className="font-medium">Applied for:</span>{" "}
                        {candidate.job_title || "Position not specified"}
                      </p>
                    </div>

                    {/* Scheduled time if exists */}
                    {scheduled && scheduledTime && (
                      <div className="mt-2 bg-green-50 rounded-lg p-2 border border-green-100">
                        <p className="text-sm text-green-700">
                          <span className="font-medium">📅 Scheduled:</span>{" "}
                          {scheduledTime}
                        </p>
                      </div>
                    )}
                  </div>

                  <div className="flex space-x-2">
                    <button
                      onClick={() =>
                        window.open(
                          `/candidate-profile/${candidate.candidate_id}`,
                          "_blank",
                        )
                      }
                      className="px-4 py-2 bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200 transition-colors text-sm font-medium"
                    >
                      View Profile
                    </button>

                    {scheduled ? (
                      <>
                        {canStartMeeting ? (
                          <button
                            onClick={() => handleStartMeeting(interview)}
                            className="px-4 py-2 bg-green-500 text-white rounded-lg hover:bg-green-600 transition-colors text-sm font-medium flex items-center space-x-1"
                          >
                            <svg
                              className="w-4 h-4"
                              fill="none"
                              stroke="currentColor"
                              viewBox="0 0 24 24"
                            >
                              <path
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                strokeWidth="2"
                                d="M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z"
                              />
                              <path
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                strokeWidth="2"
                                d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                              />
                            </svg>
                            <span>Start Meeting</span>
                          </button>
                        ) : (
                          <button
                            onClick={() => handleScheduleClick(candidate)}
                            className="px-4 py-2 bg-blue-500 text-white rounded-lg hover:bg-blue-600 transition-colors text-sm font-medium flex items-center space-x-1"
                          >
                            <svg
                              className="w-4 h-4"
                              fill="none"
                              stroke="currentColor"
                              viewBox="0 0 24 24"
                            >
                              <path
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                strokeWidth="2"
                                d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z"
                              />
                            </svg>
                            <span>Reschedule</span>
                          </button>
                        )}
                      </>
                    ) : (
                      <button
                        onClick={() => handleScheduleClick(candidate)}
                        className="px-4 py-2 bg-gradient-to-r from-purple-500 to-purple-600 text-white rounded-lg hover:from-purple-600 hover:to-purple-700 transition-colors text-sm font-medium flex items-center space-x-1"
                      >
                        <svg
                          className="w-4 h-4"
                          fill="none"
                          stroke="currentColor"
                          viewBox="0 0 24 24"
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth="2"
                            d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"
                          />
                        </svg>
                        <span>Schedule Interview</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Schedule Interview Modal */}
      {isScheduleModalOpen && selectedCandidate && (
        <ScheduleInterviewModal
          candidate={selectedCandidate}
          onClose={() => {
            setIsScheduleModalOpen(false);
            setSelectedCandidate(null);
          }}
          onSchedule={handleScheduleSubmit}
        />
      )}
    </div>
  );
};

export default Interviews;

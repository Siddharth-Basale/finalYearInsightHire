import React, { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import axios from 'axios';

const CandidateProfileView = () => {
  const { candidateId } = useParams();
  const [candidate, setCandidate] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const fetchCandidate = async () => {
      if (!candidateId) {
        setError('Candidate ID is missing');
        setIsLoading(false);
        return;
      }

      try {
        setIsLoading(true);
        setError('');
        const response = await axios.get(`/api/candidate-get/${candidateId}`, {
          withCredentials: true,
        });

        if (response.data?.success && response.data?.candidate) {
          setCandidate(response.data.candidate);
        } else {
          setError(response.data?.detail || response.data?.message || 'Failed to load candidate profile');
        }
      } catch (err) {
        const msg =
          err.response?.data?.detail ||
          err.response?.data?.message ||
          'Failed to load candidate profile';
        setError(msg);
      } finally {
        setIsLoading(false);
      }
    };

    fetchCandidate();
  }, [candidateId]);

  const personal = useMemo(() => {
    if (!candidate) return {};
    return {
      name: candidate.name || 'Not provided',
      email: candidate.mail || candidate.email || 'Not provided',
      phone: candidate.phone || 'Not provided',
      currentRole: candidate.current_role || 'Not provided',
      location: candidate.location || 'Not provided',
      experience:
        candidate.total_experience_years != null
          ? `${candidate.total_experience_years} years`
          : 'Not provided',
    };
  }, [candidate]);

  const skills = Array.isArray(candidate?.skills) ? candidate.skills : [];
  const experience = Array.isArray(candidate?.experience) ? candidate.experience : [];
  const education = Array.isArray(candidate?.education) ? candidate.education : [];
  const projects = Array.isArray(candidate?.projects) ? candidate.projects : [];

  return (
    <div className="min-h-screen bg-gray-50 p-6">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-6">
          <h1 className="text-2xl font-bold text-gray-900">Candidate Profile</h1>
          <p className="text-gray-600 text-sm mt-1">
            Candidate ID: <span className="font-mono">{candidateId}</span>
          </p>
        </div>

        {isLoading && (
          <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-6 text-gray-700">
            Loading candidate profile...
          </div>
        )}

        {!isLoading && error && (
          <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl p-4">
            {error}
          </div>
        )}

        {!isLoading && !error && candidate && (
          <>
            <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-6">
              <h2 className="font-semibold text-gray-900 mb-4">Personal Information</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
                <div><span className="text-gray-500">Name:</span> <span className="text-gray-900">{personal.name}</span></div>
                <div><span className="text-gray-500">Email:</span> <span className="text-gray-900">{personal.email}</span></div>
                <div><span className="text-gray-500">Phone:</span> <span className="text-gray-900">{personal.phone}</span></div>
                <div><span className="text-gray-500">Current Role:</span> <span className="text-gray-900">{personal.currentRole}</span></div>
                <div><span className="text-gray-500">Location:</span> <span className="text-gray-900">{personal.location}</span></div>
                <div><span className="text-gray-500">Experience:</span> <span className="text-gray-900">{personal.experience}</span></div>
              </div>
            </div>

            <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-6">
              <h2 className="font-semibold text-gray-900 mb-4">Skills</h2>
              {skills.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {skills.map((skill, idx) => (
                    <span key={`${skill}_${idx}`} className="bg-purple-50 text-purple-700 px-3 py-1 rounded-full text-sm border border-purple-100">
                      {skill}
                    </span>
                  ))}
                </div>
              ) : (
                <p className="text-gray-500 text-sm">No skills listed.</p>
              )}
            </div>

            <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-6">
              <h2 className="font-semibold text-gray-900 mb-4">Experience</h2>
              {experience.length > 0 ? (
                <div className="space-y-3">
                  {experience.map((exp, idx) => (
                    <div key={idx} className="border border-gray-200 rounded-lg p-4">
                      <p className="font-semibold text-gray-900">{exp.designation || 'Role not specified'}</p>
                      <p className="text-gray-700 text-sm">{exp.company_name || 'Company not specified'}</p>
                      <p className="text-gray-500 text-xs mt-1">
                        {(exp.start || 'Start N/A')} - {(exp.end || 'Present')}
                      </p>
                      {exp.description && (
                        <p className="text-gray-700 text-sm mt-2">{exp.description}</p>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-gray-500 text-sm">No experience details listed.</p>
              )}
            </div>

            <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-6">
              <h2 className="font-semibold text-gray-900 mb-4">Education</h2>
              {education.length > 0 ? (
                <div className="space-y-3">
                  {education.map((edu, idx) => (
                    <div key={idx} className="border border-gray-200 rounded-lg p-4">
                      <p className="font-semibold text-gray-900">{edu.degree || edu.qualification || 'Degree not specified'}</p>
                      <p className="text-gray-700 text-sm">{edu.college_name || edu.institution || 'Institution not specified'}</p>
                      <p className="text-gray-500 text-xs mt-1">{edu.year_of_passing || edu.year || 'Year not specified'}</p>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-gray-500 text-sm">No education details listed.</p>
              )}
            </div>

            <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-6">
              <h2 className="font-semibold text-gray-900 mb-4">Projects</h2>
              {projects.length > 0 ? (
                <div className="space-y-3">
                  {projects.map((project, idx) => (
                    <div key={idx} className="border border-gray-200 rounded-lg p-4">
                      <p className="font-semibold text-gray-900">{project.project_name || 'Untitled project'}</p>
                      {project.description && <p className="text-gray-700 text-sm mt-2">{project.description}</p>}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-gray-500 text-sm">No project details listed.</p>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export default CandidateProfileView;

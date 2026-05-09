// // export default InterviewerDashboard;
// import React, { useState, useEffect } from 'react';
// import { useAuthContext } from '../../context/AuthContext';
// import JobPostingForm from './JobPostingForm';
// import JobPostings from './JobPostings';
// import Interviews from './Interviews';

// // Cross‑environment base URL detection
// const getBaseUrl = () => {
//   // Create React App / Node-like
//   if (typeof process !== 'undefined' && process.env && process.env.REACT_APP_API_URL) {
//     return process.env.REACT_APP_API_URL;
//   }
//   // Vite
//   if (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_API_URL) {
//     return import.meta.env.VITE_API_URL;
//   }
//   // Fallback (local development)
//   return 'http://localhost:8000';
// };

// const API_BASE_URL = getBaseUrl();

// const InterviewerDashboard = () => {
//   const { user, backendUser, logout, isLoading } = useAuthContext();
//   const [activeTab, setActiveTab] = useState('dashboard');

//   // State for fetched data
//   const [projects, setProjects] = useState([]);
//   const [interviews, setInterviews] = useState([]);
//   const [shortlisted, setShortlisted] = useState([]);
//   const [loading, setLoading] = useState({
//     projects: false,
//     interviews: false,
//     shortlisted: false,
//   });
//   const [error, setError] = useState(null);

//   // Helper to get user display name (same as original)
//   const getUserName = () => {
//     if (backendUser?.username) return backendUser.username;
//     if (backendUser?.email) return backendUser.email.split('@')[0];
//     if (user?.username) return user.username;
//     if (user?.primaryEmailAddress?.emailAddress) {
//       return user.primaryEmailAddress.emailAddress.split('@')[0];
//     }
//     return 'interviewer';
//   };

//   const getUserDisplayName = () => {
//     if (backendUser?.full_name) return backendUser.full_name;
//     if (backendUser?.first_name || backendUser?.last_name) {
//       return `${backendUser.first_name || ''} ${backendUser.last_name || ''}`.trim();
//     }
//     if (user?.fullName) return user.fullName;
//     return getUserName();
//   };

//   // Fetch data on component mount
//   useEffect(() => {
//     const fetchDashboardData = async () => {
//       setError(null);
//       try {
//         // Fetch projects
//         setLoading(prev => ({ ...prev, projects: true }));
//         const projectsRes = await fetch(`${API_BASE_URL}/api/get-my-projects`, {
//           credentials: 'include',
//         });
//         if (!projectsRes.ok) throw new Error('Failed to fetch projects');
//         const projectsData = await projectsRes.json();
//         setProjects(projectsData.projects || []);

//         // Fetch scheduled interviews
//         setLoading(prev => ({ ...prev, interviews: true }));
//         const interviewsRes = await fetch(`${API_BASE_URL}/api/interviews/scheduled`, {
//           credentials: 'include',
//         });
//         if (!interviewsRes.ok) throw new Error('Failed to fetch interviews');
//         const interviewsData = await interviewsRes.json();
//         setInterviews(interviewsData.interviews || []);

//         // Fetch shortlisted applications (optional)
//         setLoading(prev => ({ ...prev, shortlisted: true }));
//         const shortlistedRes = await fetch(`${API_BASE_URL}/api/applications/shortlisted`, {
//           credentials: 'include',
//         });
//         if (!shortlistedRes.ok) throw new Error('Failed to fetch shortlisted');
//         const shortlistedData = await shortlistedRes.json();
//         setShortlisted(shortlistedData.candidates || []);
//       } catch (err) {
//         setError(err.message);
//         console.error('Dashboard data fetch error:', err);
//       } finally {
//         setLoading({ projects: false, interviews: false, shortlisted: false });
//       }
//     };

//     if (!isLoading) {
//       fetchDashboardData();
//     }
//   }, [isLoading]);

//   // Compute stats
//   const totalJobPostings = projects.length;

//   // Active jobs: projects with future deadline or no deadline
//   const now = new Date();
//   const activeJobs = projects.filter(proj => {
//     if (!proj.application_deadline) return true;
//     try {
//       const deadline = new Date(proj.application_deadline);
//       return deadline > now;
//     } catch {
//       return true;
//     }
//   }).length;

//   // Interviews scheduled for today
//   const todayStr = now.toISOString().split('T')[0];
//   const interviewsToday = interviews.filter(interview => {
//     try {
//       const interviewDate = new Date(interview.scheduled_time).toISOString().split('T')[0];
//       return interviewDate === todayStr;
//     } catch {
//       return false;
//     }
//   }).length;

//   // Upcoming interviews (next 5, sorted)
//   const upcomingInterviews = [...interviews]
//     .sort((a, b) => new Date(a.scheduled_time) - new Date(b.scheduled_time))
//     .slice(0, 5);

//   const handleJobPosted = (projectId) => {
//     console.log('Job posted successfully with ID:', projectId);
//   };

//   if (isLoading || loading.projects || loading.interviews) {
//     return (
//       <div className="min-h-screen flex items-center justify-center bg-gray-50">
//         <div className="text-gray-700 text-lg">Loading dashboard...</div>
//       </div>
//     );
//   }

//   const username = getUserName();
//   const displayName = getUserDisplayName();

//   return (
//     <div className="min-h-screen bg-gray-50">
//       {/* Header – unchanged */}
//       <header className="bg-white shadow-sm border-b border-gray-200">
//         <div className="mx-auto px-4 sm:px-6 lg:px-8">
//           <div className="flex justify-between items-center py-4">
//             <div>
//               <h1 className="text-2xl font-bold text-gray-900">
//                 Welcome back, <span className="text-purple-600">{username}</span>
//               </h1>
//               <p className="text-gray-600 mt-1 text-base">
//                 Manage interviews and evaluate candidate profiles
//               </p>
//             </div>
//             <button
//               onClick={logout}
//               className="bg-red-500 text-white px-4 py-2 rounded-lg hover:bg-red-600 transition-colors text-base font-medium"
//             >
//               Sign Out
//             </button>
//           </div>
//         </div>
//       </header>

//       <div className="mx-auto px-4 sm:px-6 lg:px-8 py-6">
//         <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
//           {/* Left Sidebar – unchanged */}
//           <div className="lg:col-span-1 space-y-6">
//             {/* Profile Card */}
//             <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-6">
//               <div className="flex items-center space-x-4">
//                 <div className="w-12 h-12 bg-gradient-to-r from-purple-500 to-purple-600 rounded-full flex items-center justify-center text-white font-bold text-lg">
//                   {displayName.charAt(0).toUpperCase()}
//                 </div>
//                 <div>
//                   <h3 className="font-semibold text-gray-900 text-lg">
//                     {displayName}
//                   </h3>
//                   <p className="text-gray-600 text-sm">Senior Interviewer</p>
//                   <p className="text-purple-600 text-sm mt-1">Technical Hiring Team</p>
//                   <p className="text-green-600 text-sm mt-1">✓ Active</p>
//                 </div>
//               </div>
//             </div>

//             {/* Navigation Menu */}
//             <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-6">
//               <h4 className="font-semibold text-gray-900 mb-4 text-lg">Interview Panel</h4>
//               <nav className="space-y-2">
//                 {[
//                   { id: 'dashboard', label: 'Dashboard' },
//                   { id: 'interviews', label: 'Interviews' },
//                   { id: 'postnewjob', label: 'Post New Job' },
//                   { id: 'jobpostings', label: 'Job Postings' },
//                 ].map((item) => (
//                   <button
//                     key={item.id}
//                     onClick={() => setActiveTab(item.id)}
//                     className={`w-full text-left px-4 py-3 rounded-lg transition-all duration-200 flex items-center space-x-3 text-base ${
//                       activeTab === item.id
//                         ? 'bg-purple-50 text-purple-700 font-semibold border border-purple-200'
//                         : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900 border border-transparent'
//                     }`}
//                   >
//                     <span className="text-xl">{item.icon}</span>
//                     <span>{item.label}</span>
//                   </button>
//                 ))}
//               </nav>
//             </div>

//             {/* Quick Actions Card */}
//             {/* <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-6">
//               <h4 className="font-semibold text-gray-900 mb-3 text-lg">Quick Actions</h4>
//               <div className="bg-purple-50 rounded-xl p-5 border border-purple-100">
//                 <h5 className="font-semibold text-gray-900 mb-2 text-base">Start New Interview</h5>
//                 <p className="text-purple-700 text-sm mb-2 font-medium">
//                   AI-Powered Assessment
//                 </p>
//                 <p className="text-purple-600 text-sm mb-4 leading-relaxed">
//                   Conduct structured interviews with AI assistance
//                 </p>
//                 <button className="w-full bg-gradient-to-r from-purple-500 to-purple-600 text-white py-3 rounded-lg hover:from-purple-600 hover:to-purple-700 transition-all duration-200 font-medium text-base">
//                   Start Interview
//                 </button>
//               </div>
//             </div> */}
//           </div>

//           {/* Main Content Area */}
//           <div className="lg:col-span-3 space-y-6">
//             {/* Dashboard Tab Content */}
//             {activeTab === 'dashboard' && (
//               <div className="space-y-6">
//                 {/* Performance Stats */}
//                 <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-6">
//                   <div className="flex justify-between items-center mb-4">
//                     <h4 className="font-semibold text-gray-900 text-lg">Interview Panel</h4>
//                     <button
//                       onClick={() => setActiveTab('postnewjob')}
//                       className="bg-gradient-to-r from-purple-500 to-purple-600 text-white px-4 py-2 rounded-lg hover:from-purple-600 hover:to-purple-700 transition-all duration-200 text-base font-medium flex items-center space-x-2"
//                     >
//                       <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
//                         <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 4v16m8-8H4" />
//                       </svg>
//                       <span>New Job Posting</span>
//                     </button>
//                   </div>
//                   <div className="bg-purple-50 rounded-xl p-6 border border-purple-100">
//                     <h5 className="font-semibold text-gray-900 mb-4 text-base">Today's Overview</h5>
//                     {error && (
//                       <div className="mb-4 p-3 bg-red-100 text-red-700 rounded-lg">
//                         Error loading data: {error}
//                       </div>
//                     )}
//                     <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
//                       <div className="text-center bg-white rounded-lg p-4 border border-gray-200 shadow-sm">
//                         <div className="text-2xl font-bold text-purple-600 mb-2">
//                           {interviewsToday}
//                         </div>
//                         <div className="text-gray-600 text-sm font-medium">Interviews Today</div>
//                       </div>
//                       <div className="text-center bg-white rounded-lg p-4 border border-gray-200 shadow-sm">
//                         <div className="text-2xl font-bold text-green-600 mb-2">
//                           {totalJobPostings}
//                         </div>
//                         <div className="text-gray-600 text-sm font-medium">Total Job Postings</div>
//                       </div>
//                       <div className="text-center bg-white rounded-lg p-4 border border-gray-200 shadow-sm">
//                         <div className="text-2xl font-bold text-orange-600 mb-2">
//                           {activeJobs}
//                         </div>
//                         <div className="text-gray-600 text-sm font-medium">Active Jobs</div>
//                       </div>
//                     </div>
//                   </div>
//                 </div>

//                 {/* Upcoming Interviews */}
//                 <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-6">
//                   <div className="flex justify-between items-center mb-4">
//                     <h4 className="font-semibold text-gray-900 text-lg">Upcoming Interviews</h4>
//                     <button
//                       onClick={() => setActiveTab('interviews')}
//                       className="bg-gradient-to-r from-purple-500 to-purple-600 text-white px-4 py-2 rounded-lg hover:from-purple-600 hover:to-purple-700 transition-all duration-200 text-base font-medium flex items-center space-x-2"
//                     >
//                       <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
//                         <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 6v6m0 0v6m0-6h6m-6 0H6" />
//                       </svg>
//                       <span>Schedule Interview</span>
//                     </button>
//                   </div>
//                   <div className="bg-purple-50 rounded-xl p-6 border border-purple-100">
//                     <h5 className="font-semibold text-gray-900 mb-2 text-base">
//                       Upcoming Interviews
//                     </h5>
//                     <p className="text-gray-600 text-sm mb-6">
//                       Manage your scheduled interview sessions
//                     </p>

//                     {upcomingInterviews.length === 0 ? (
//                       <div className="text-center py-8 text-gray-500">
//                         No upcoming interviews scheduled.
//                       </div>
//                     ) : (
//                       <div className="space-y-4">
//                         {upcomingInterviews.map((interview) => {
//                           const interviewTime = new Date(interview.scheduled_time);
//                           const formattedTime = interviewTime.toLocaleTimeString([], {
//                             hour: '2-digit',
//                             minute: '2-digit',
//                           });
//                           const formattedDate = interviewTime.toLocaleDateString([], {
//                             month: 'short',
//                             day: 'numeric',
//                           });

//                           return (
//                             <div key={interview.interview_id} className="bg-white rounded-lg p-4 border border-gray-200 shadow-sm">
//                               <div className="flex justify-between items-start">
//                                 <div>
//                                   <h6 className="font-semibold text-gray-900 text-base">{interview.job_title}</h6>
//                                   <p className="text-gray-600 text-sm">Candidate: {interview.candidate_name}</p>
//                                   <p className="text-purple-600 text-sm mt-1">
//                                     {formattedDate}, {formattedTime} ({interview.duration} min)
//                                   </p>
//                                 </div>
//                                 <span
//                                   className={`text-sm px-2 py-1 rounded-full font-medium ${
//                                     interview.status === 'scheduled'
//                                       ? 'bg-green-100 text-green-800'
//                                       : interview.status === 'rescheduled'
//                                       ? 'bg-yellow-100 text-yellow-800'
//                                       : 'bg-gray-100 text-gray-800'
//                                   }`}
//                                 >
//                                   {interview.status === 'scheduled'
//                                     ? 'Confirmed'
//                                     : interview.status === 'rescheduled'
//                                     ? 'Rescheduled'
//                                     : 'Pending'}
//                                 </span>
//                               </div>
//                             </div>
//                           );
//                         })}
//                       </div>
//                     )}
//                   </div>
//                 </div>

//                 {/* Session Information */}
//                 <div className="bg-purple-50 rounded-xl border border-purple-200 p-5">
//                   <h3 className="font-semibold text-purple-700 mb-2 text-base">Session Information</h3>
//                   <p className="text-purple-600 text-sm">
//                     • Secure interviewer session with role-based access
//                   </p>
//                   <p className="text-purple-600 text-sm mt-1">
//                     • Real-time candidate evaluation system
//                   </p>
//                   <p className="text-purple-600 text-sm mt-1">
//                     • AI-powered interview assistance available
//                   </p>
//                 </div>
//               </div>
//             )}

//             {/* Other tabs */}
//             {activeTab === 'postnewjob' && (
//               <JobPostingForm onJobPosted={handleJobPosted} />
//             )}
//             {activeTab === 'jobpostings' && (
//               <JobPostings />
//             )}
//             {activeTab === 'interviews' && (
//               <Interviews />
//             )}
//           </div>
//         </div>
//       </div>
//     </div>
//   );
// };

// export default InterviewerDashboard;
import React, { useState, useEffect } from 'react';
import { useAuthContext } from '../../context/AuthContext';
import JobPostingForm from './JobPostingForm';
import JobPostings from './JobPostings';
import Interviews from './Interviews';

// Cross‑environment base URL detection
const getBaseUrl = () => {
  if (typeof process !== 'undefined' && process.env && process.env.REACT_APP_API_URL) {
    return process.env.REACT_APP_API_URL;
  }
  if (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_API_URL) {
    return import.meta.env.VITE_API_URL;
  }
  return 'http://localhost:8000';
};

const API_BASE_URL = getBaseUrl();

const InterviewerDashboard = () => {
  const { user, backendUser, logout, isLoading } = useAuthContext();
  const [activeTab, setActiveTab] = useState('dashboard');

  // State for fetched data
  const [projects, setProjects] = useState([]);
  const [interviews, setInterviews] = useState([]);
  const [shortlisted, setShortlisted] = useState([]);
  const [loading, setLoading] = useState({
    projects: false,
    interviews: false,
    shortlisted: false,
  });
  const [error, setError] = useState(null);

  // Helper to get user display name (same as original)
  const getUserName = () => {
    if (backendUser?.username) return backendUser.username;
    if (backendUser?.email) return backendUser.email.split('@')[0];
    if (user?.username) return user.username;
    if (user?.primaryEmailAddress?.emailAddress) {
      return user.primaryEmailAddress.emailAddress.split('@')[0];
    }
    return 'interviewer';
  };

  const getUserDisplayName = () => {
    if (backendUser?.full_name) return backendUser.full_name;
    if (backendUser?.first_name || backendUser?.last_name) {
      return `${backendUser.first_name || ''} ${backendUser.last_name || ''}`.trim();
    }
    if (user?.fullName) return user.fullName;
    return getUserName();
  };

  // Fetch data on component mount
  useEffect(() => {
    const fetchDashboardData = async () => {
      setError(null);
      try {
        // Fetch projects
        setLoading(prev => ({ ...prev, projects: true }));
        const projectsRes = await fetch(`${API_BASE_URL}/api/get-my-projects`, {
          credentials: 'include',
        });
        if (!projectsRes.ok) throw new Error('Failed to fetch projects');
        const projectsData = await projectsRes.json();
        setProjects(projectsData.projects || []);

        // Fetch scheduled interviews
        setLoading(prev => ({ ...prev, interviews: true }));
        const interviewsRes = await fetch(`${API_BASE_URL}/api/interviews/scheduled`, {
          credentials: 'include',
        });
        if (!interviewsRes.ok) throw new Error('Failed to fetch interviews');
        const interviewsData = await interviewsRes.json();
        setInterviews(interviewsData.interviews || []);

        // Fetch shortlisted applications (optional)
        setLoading(prev => ({ ...prev, shortlisted: true }));
        const shortlistedRes = await fetch(`${API_BASE_URL}/api/applications/shortlisted`, {
          credentials: 'include',
        });
        if (!shortlistedRes.ok) throw new Error('Failed to fetch shortlisted');
        const shortlistedData = await shortlistedRes.json();
        setShortlisted(shortlistedData.candidates || []);
      } catch (err) {
        setError(err.message);
        console.error('Dashboard data fetch error:', err);
      } finally {
        setLoading({ projects: false, interviews: false, shortlisted: false });
      }
    };

    if (!isLoading) {
      fetchDashboardData();
    }
  }, [isLoading]);

  // Compute stats
  const totalJobPostings = projects.length;

  // Active jobs: projects with future deadline or no deadline
  const now = new Date();
  const activeJobs = projects.filter(proj => {
    if (!proj.application_deadline) return true;
    try {
      const deadline = new Date(proj.application_deadline);
      return deadline > now;
    } catch {
      return true;
    }
  }).length;

  // Interviews scheduled for today
  const todayStr = now.toISOString().split('T')[0];
  const interviewsToday = interviews.filter(interview => {
    try {
      const interviewDate = new Date(interview.scheduled_time).toISOString().split('T')[0];
      return interviewDate === todayStr;
    } catch {
      return false;
    }
  }).length;

  // Upcoming interviews (sorted)
  const upcomingInterviews = [...interviews]
    .sort((a, b) => new Date(a.scheduled_time) - new Date(b.scheduled_time));

  const handleJobPosted = (projectId) => {
    console.log('Job posted successfully with ID:', projectId);
  };

  if (isLoading || loading.projects || loading.interviews) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="text-gray-700 text-lg">Loading dashboard...</div>
      </div>
    );
  }

  const username = getUserName();
  const displayName = getUserDisplayName();

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header – unchanged */}
      <header className="bg-white shadow-sm border-b border-gray-200">
        <div className="mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex justify-between items-center py-4">
            <div>
              <h1 className="text-2xl font-bold text-gray-900">
                Welcome back, <span className="text-purple-600">{username}</span>
              </h1>
              <p className="text-gray-600 mt-1 text-base">
                Manage interviews and evaluate candidate profiles
              </p>
            </div>
            <button
              onClick={logout}
              className="bg-red-500 text-white px-4 py-2 rounded-lg hover:bg-red-600 transition-colors text-base font-medium"
            >
              Sign Out
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto px-4 sm:px-6 lg:px-8 py-6">
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
          {/* Left Sidebar – unchanged */}
          <div className="lg:col-span-1 space-y-6">
            {/* Profile Card */}
            <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-6">
              <div className="flex items-center space-x-4">
                <div className="w-12 h-12 bg-gradient-to-r from-purple-500 to-purple-600 rounded-full flex items-center justify-center text-white font-bold text-lg">
                  {displayName.charAt(0).toUpperCase()}
                </div>
                <div>
                  <h3 className="font-semibold text-gray-900 text-lg">
                    {displayName}
                  </h3>
                  <p className="text-gray-600 text-sm">Senior Interviewer</p>
                  <p className="text-purple-600 text-sm mt-1">Technical Hiring Team</p>
                  <p className="text-green-600 text-sm mt-1">✓ Active</p>
                </div>
              </div>
            </div>

            {/* Navigation Menu */}
            <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-6">
              <h4 className="font-semibold text-gray-900 mb-4 text-lg">Interview Panel</h4>
              <nav className="space-y-2">
                {[
                  { id: 'dashboard', label: 'Dashboard' },
                  { id: 'interviews', label: 'Interviews' },
                  { id: 'postnewjob', label: 'Post New Job' },
                  { id: 'jobpostings', label: 'Job Postings' },
                ].map((item) => (
                  <button
                    key={item.id}
                    onClick={() => setActiveTab(item.id)}
                    className={`w-full text-left px-4 py-3 rounded-lg transition-all duration-200 flex items-center space-x-3 text-base ${
                      activeTab === item.id
                        ? 'bg-purple-50 text-purple-700 font-semibold border border-purple-200'
                        : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900 border border-transparent'
                    }`}
                  >
                    <span className="text-xl">{item.icon}</span>
                    <span>{item.label}</span>
                  </button>
                ))}
              </nav>
            </div>

            {/* Quick Actions Card */}
            {/* <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-6">
              <h4 className="font-semibold text-gray-900 mb-3 text-lg">Quick Actions</h4>
              <div className="bg-purple-50 rounded-xl p-5 border border-purple-100">
                <h5 className="font-semibold text-gray-900 mb-2 text-base">Start New Interview</h5>
                <p className="text-purple-700 text-sm mb-2 font-medium">
                  AI-Powered Assessment
                </p>
                <p className="text-purple-600 text-sm mb-4 leading-relaxed">
                  Conduct structured interviews with AI assistance
                </p>
                <button className="w-full bg-gradient-to-r from-purple-500 to-purple-600 text-white py-3 rounded-lg hover:from-purple-600 hover:to-purple-700 transition-all duration-200 font-medium text-base">
                  Start Interview
                </button>
              </div>
            </div> */}
          </div>

          {/* Main Content Area */}
          <div className="lg:col-span-3 space-y-6">
            {/* Dashboard Tab Content */}
            {activeTab === 'dashboard' && (
              <div className="space-y-6">
                {/* Performance Stats */}
                <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-6">
                  <div className="flex justify-between items-center mb-4">
                    <h4 className="font-semibold text-gray-900 text-lg">Interview Panel</h4>
                    <button
                      onClick={() => setActiveTab('postnewjob')}
                      className="bg-gradient-to-r from-purple-500 to-purple-600 text-white px-4 py-2 rounded-lg hover:from-purple-600 hover:to-purple-700 transition-all duration-200 text-base font-medium flex items-center space-x-2"
                    >
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 4v16m8-8H4" />
                      </svg>
                      <span>New Job Posting</span>
                    </button>
                  </div>
                  <div className="bg-purple-50 rounded-xl p-6 border border-purple-100">
                    <h5 className="font-semibold text-gray-900 mb-4 text-base">Today's Overview</h5>
                    {error && (
                      <div className="mb-4 p-3 bg-red-100 text-red-700 rounded-lg">
                        Error loading data: {error}
                      </div>
                    )}
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                      <div className="text-center bg-white rounded-lg p-4 border border-gray-200 shadow-sm">
                        <div className="text-2xl font-bold text-purple-600 mb-2">
                          {interviewsToday}
                        </div>
                        <div className="text-gray-600 text-sm font-medium">Interviews Today</div>
                      </div>
                      <div className="text-center bg-white rounded-lg p-4 border border-gray-200 shadow-sm">
                        <div className="text-2xl font-bold text-green-600 mb-2">
                          {totalJobPostings}
                        </div>
                        <div className="text-gray-600 text-sm font-medium">Total Job Postings</div>
                      </div>
                      <div className="text-center bg-white rounded-lg p-4 border border-gray-200 shadow-sm">
                        <div className="text-2xl font-bold text-orange-600 mb-2">
                          {activeJobs}
                        </div>
                        <div className="text-gray-600 text-sm font-medium">Active Jobs</div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Upcoming Interviews */}
                <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-6">
                  <div className="flex justify-between items-center mb-4">
                    <h4 className="font-semibold text-gray-900 text-lg">Upcoming Interviews</h4>
                    <button
                      onClick={() => setActiveTab('interviews')}
                      className="bg-gradient-to-r from-purple-500 to-purple-600 text-white px-4 py-2 rounded-lg hover:from-purple-600 hover:to-purple-700 transition-all duration-200 text-base font-medium flex items-center space-x-2"
                    >
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 6v6m0 0v6m0-6h6m-6 0H6" />
                      </svg>
                      <span>Schedule Interview</span>
                    </button>
                  </div>
                  <div className="bg-purple-50 rounded-xl p-6 border border-purple-100">
                    <h5 className="font-semibold text-gray-900 mb-2 text-base">
                      Upcoming Interviews
                    </h5>
                    <p className="text-gray-600 text-sm mb-6">
                      Manage your scheduled interview sessions
                    </p>

                    {upcomingInterviews.length === 0 ? (
                      <div className="text-center py-8 text-gray-500">
                        No upcoming interviews scheduled.
                      </div>
                    ) : (
                      <div className="space-y-4">
                        {upcomingInterviews.slice(0, 2).map((interview) => {
                          const interviewTime = new Date(interview.scheduled_time);
                          const formattedTime = interviewTime.toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          });
                          const formattedDate = interviewTime.toLocaleDateString([], {
                            month: 'short',
                            day: 'numeric',
                          });

                          return (
                            <div key={interview.interview_id} className="bg-white rounded-lg p-4 border border-gray-200 shadow-sm">
                              <div className="flex justify-between items-start">
                                <div>
                                  <h6 className="font-semibold text-gray-900 text-base">{interview.job_title}</h6>
                                  <p className="text-gray-600 text-sm">Candidate: {interview.candidate_name}</p>
                                  <p className="text-purple-600 text-sm mt-1">
                                    {formattedDate}, {formattedTime} ({interview.duration} min)
                                  </p>
                                </div>
                                <span
                                  className={`text-sm px-2 py-1 rounded-full font-medium ${
                                    interview.status === 'scheduled'
                                      ? 'bg-green-100 text-green-800'
                                      : interview.status === 'rescheduled'
                                      ? 'bg-yellow-100 text-yellow-800'
                                      : 'bg-gray-100 text-gray-800'
                                  }`}
                                >
                                  {interview.status === 'scheduled'
                                    ? 'Confirmed'
                                    : interview.status === 'rescheduled'
                                    ? 'Rescheduled'
                                    : 'Pending'}
                                </span>
                              </div>
                              {/* <div className="flex space-x-2 mt-3">
                                <button
                                  onClick={() => {
                                    console.log('View profile for candidate', interview.candidate_id);
                                  }}
                                  className="bg-gradient-to-r from-purple-500 to-purple-600 text-white px-3 py-1 rounded text-sm hover:from-purple-600 hover:to-purple-700 transition-colors"
                                >
                                  View Profile
                                </button>
                                <button
                                  onClick={() => {
                                    if (interview.meeting_link) {
                                      window.open(interview.meeting_link, '_blank');
                                    } else {
                                      window.open(`${API_BASE_URL}/api/interviews/${interview.interview_id}/join-link`, '_blank');
                                    }
                                  }}
                                  className="bg-gradient-to-r from-purple-500 to-purple-600 text-white px-3 py-1 rounded text-sm hover:from-purple-600 hover:to-purple-700 transition-colors"
                                >
                                  Start Interview
                                </button>
                              </div> */}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {upcomingInterviews.length > 2 && (
                      <div className="mt-4 text-center">
                        <button
                          onClick={() => setActiveTab('interviews')}
                          className="text-purple-600 hover:text-purple-800 font-medium text-sm"
                        >
                          Show More ({upcomingInterviews.length - 2} more)
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Session Information */}
                <div className="bg-purple-50 rounded-xl border border-purple-200 p-5">
                  <h3 className="font-semibold text-purple-700 mb-2 text-base">Session Information</h3>
                  <p className="text-purple-600 text-sm">
                    • Secure interviewer session with role-based access
                  </p>
                  <p className="text-purple-600 text-sm mt-1">
                    • Real-time candidate evaluation system
                  </p>
                  <p className="text-purple-600 text-sm mt-1">
                    • AI-powered interview assistance available
                  </p>
                </div>
              </div>
            )}

            {/* Other tabs */}
            {activeTab === 'postnewjob' && (
              <JobPostingForm onJobPosted={handleJobPosted} />
            )}
            {activeTab === 'jobpostings' && (
              <JobPostings />
            )}
            {activeTab === 'interviews' && (
              <Interviews />
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default InterviewerDashboard;
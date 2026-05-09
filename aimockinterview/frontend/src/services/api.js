const API_BASE = import.meta.env.VITE_API_BASE_URL || "http://localhost:5001/api";
const TOKEN_KEY = "module1_mock_launch_token";

async function request(path, options = {}) {
  const launchToken = localStorage.getItem(TOKEN_KEY);
  const res = await fetch(`${API_BASE}${path}`, {
    headers: {
      "Content-Type": "application/json",
      ...(launchToken ? { Authorization: `Bearer ${launchToken}` } : {}),
      ...(options.headers || {}),
    },
    ...options,
  });

  if (!res.ok) {
    const payload = await res.json().catch(() => ({}));
    throw new Error(payload.message || "Request failed");
  }

  return res.json();
}

export const api = {
  interviews: {
    create: (body) => request("/interviews", { method: "POST", body: JSON.stringify(body) }),
    list: () => request("/interviews"),
    getOne: (id) => request(`/interviews/${id}`),
    delete: (id) => request(`/interviews/${id}`, { method: "DELETE" }),
    answers: (id) => request(`/interviews/${id}/answers`),
  },
  answers: {
    save: (body) => request("/answers", { method: "POST", body: JSON.stringify(body) }),
  },
};


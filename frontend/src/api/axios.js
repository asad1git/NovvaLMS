import axios from "axios";

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || "http://localhost:5000/api",
});

// Attach the JWT to every outgoing request, if we have one.
api.interceptors.request.use((config) => {
  const token = localStorage.getItem("novva_token");
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// If the token is invalid/expired, force a clean logout instead of
// leaving the user stuck on a broken screen.
api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      localStorage.removeItem("novva_token");
      localStorage.removeItem("novva_role");
      localStorage.removeItem("novva_name");
      localStorage.removeItem("novva_must_change_password");
      if (window.location.pathname !== "/login") {
        window.location.href = "/login";
      }
    } else if (error.response?.status === 429) {
      // Rate limited — NOT a session problem, so never log out. Make sure
      // every caller's usual `err.response.data.message` shows something
      // readable even if the body wasn't our standard JSON.
      const data = error.response.data;
      if (!data || typeof data !== "object" || !data.message) {
        error.response.data = { success: false, message: "Too many requests. Please wait a moment and try again." };
      }
    }
    return Promise.reject(error);
  }
);

export default api;

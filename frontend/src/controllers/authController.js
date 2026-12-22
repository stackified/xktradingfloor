import api from "./api.js";
import { getUserCookie } from "../utils/cookies.js";

// Real backend API calls for authentication
export async function signup({
  fullName,
  email,
  password,
  role,
  mobileNumber,
}) {
  try {
    const response = await api.post("/auth/signup", {
      fullName,
      email,
      password,
      role: role || "User",
      mobileNumber,
    });
    return response;
  } catch (error) {
    throw error;
  }
}

export async function login({ email, password }) {
  try {
    const response = await api.post("/auth/login", { email, password });
    // Backend returns: { success: true, message, token, data: { user, permissions } }
    // The httpOnly cookie 'token' is automatically set by the backend
    // We also get the token in the response body for Authorization header
    if (response.data && response.data.data) {
      // Map backend response to frontend format
      const userData = response.data.data;
      return {
        data: {
          id: userData._id || userData.id,
          _id: userData._id || userData.id,
          email: userData.email,
          fullName: userData.fullName,
          name: userData.fullName,
          role: userData.role,
          mobileNumber: userData.mobileNumber,
          permissions: userData.permissions,
          token: response.data.token, // Store token for Authorization header
        },
      };
    }
    return response;
  } catch (error) {
    throw error;
  }
}

// Tells the server to end the session, so the token stops working at once
// (it used to stay valid until it expired). Call this BEFORE the local state
// is cleared: the token is read here, at call time. A failed call never
// blocks the local sign-out.
export function logoutRequest() {
  let token = null;
  try {
    token = getUserCookie()?.token || null;
  } catch (error) {
    token = null;
  }
  if (!token) return Promise.resolve({ data: { success: true } });
  return api
    .post("/auth/logout", null, { headers: { Authorization: `Bearer ${token}` } })
    .catch(() => ({ data: { success: false } }));
}

export async function forgotPassword({ email }) {
  try {
    const response = await api.post("/auth/forget-password", {
      email: String(email).trim().toLowerCase(),
    });
    return response.data;
  } catch (error) {
    throw error;
  }
}

export async function validateResetToken(token) {
  try {
    const response = await api.get(
      `/auth/reset-password/validate?token=${encodeURIComponent(token)}`
    );
    return response.data;
  } catch (error) {
    throw error;
  }
}

export async function resetPassword({ token, newPassword, confirmPassword }) {
  try {
    // The token goes in the body: a query string ends up in access logs.
    const response = await api.post("/auth/reset-password", {
      token,
      newPassword,
      confirmPassword,
    });
    return response.data;
  } catch (error) {
    throw error;
  }
}

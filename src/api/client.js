import {
  nativeApp,
  readRefreshToken,
  saveRefreshToken,
  saveBlob,
} from "../native.js";

export const API_URL = (
  import.meta.env?.VITE_API_URL || (nativeApp ? "https://idstudio.in/api" : "")
).replace(/\/$/, "");
export const apiMode = Boolean(API_URL);
let accessToken = null;
let mobileRefreshToken = null;
let impersonation = null;
let refreshing = null;
let sessionVersion = 0;
let nextLanding = null;
const listeners = new Set();
export const onAuthChange = (fn) => (
  listeners.add(fn),
  () => listeners.delete(fn)
);
const emit = () => listeners.forEach((fn) => fn());
const currentToken = () => impersonation?.accessToken || accessToken;

export class ApiError extends Error {
  constructor(status, body) {
    super(body?.error?.message || `Request failed (${status})`);
    this.status = status;
    this.code = body?.error?.code;
    this.details = body?.error?.details;
  }
}

async function fetchApi(path, options) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 60_000);
  try {
    return await fetch(`${API_URL}/api/v1${path}`, {
      ...options,
      signal: controller.signal,
      credentials: nativeApp ? "omit" : "include",
    });
  } catch (error) {
    throw new ApiError(0, {
      error: {
        code: error.name === "AbortError" ? "TIMEOUT" : "OFFLINE",
        message:
          error.name === "AbortError"
            ? "The server took too long to respond. Check the latest status before trying again."
            : "Cannot reach ID Studio. Check your internet connection and try again.",
      },
    });
  } finally {
    clearTimeout(timeout);
  }
}

async function refresh() {
  const version = sessionVersion;
  const acting = impersonation;
  const refreshToken = acting?.refreshToken || mobileRefreshToken;
  if (nativeApp && !refreshToken) return false;
  const response = await fetchApi("/auth/refresh", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(nativeApp || acting ? { "X-Client": "mobile" } : {}),
    },
    body: JSON.stringify(refreshToken ? { refreshToken } : {}),
  });
  if (version !== sessionVersion) return false;
  if (!response.ok) {
    if (response.status !== 401 && response.status !== 403) {
      throw new ApiError(
        response.status,
        await response.json().catch(() => null),
      );
    }
    if (acting) impersonation = null;
    else {
      accessToken = null;
      mobileRefreshToken = null;
      await saveRefreshToken(null);
    }
    emit();
    return false;
  }
  const body = await response.json();
  if (version !== sessionVersion) return false;
  if (acting)
    impersonation = {
      ...acting,
      accessToken: body.accessToken,
      refreshToken: body.refreshToken,
    };
  else {
    if (nativeApp) {
      await saveRefreshToken(body.refreshToken);
      if (version !== sessionVersion) {
        await saveRefreshToken(mobileRefreshToken);
        return false;
      }
      mobileRefreshToken = body.refreshToken;
    }
    accessToken = body.accessToken;
  }
  return true;
}

async function refreshOnce() {
  refreshing ??= refresh().finally(() => (refreshing = null));
  return refreshing;
}

export async function request(
  path,
  { method = "GET", body, form, raw, token, retry = true } = {},
) {
  const version = sessionVersion;
  const headers = {};
  const bearer = token ?? currentToken();
  if (bearer) headers.authorization = `Bearer ${bearer}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  if (nativeApp) headers["X-Client"] = "mobile";
  const response = await fetchApi(path, {
    method,
    headers,
    body: form ?? (body !== undefined ? JSON.stringify(body) : undefined),
  });
  if (version !== sessionVersion && token === undefined) {
    throw new ApiError(401, {
      error: { message: "The account changed. Reopen this screen." },
    });
  }
  if (
    response.status === 401 &&
    retry &&
    token === undefined &&
    !path.startsWith("/auth/")
  ) {
    if (await refreshOnce())
      return request(path, { method, body, form, raw, retry: false });
  }
  if (!response.ok)
    throw new ApiError(
      response.status,
      await response.json().catch(() => null),
    );
  if (raw) return response;
  return response.status === 204 ? null : response.json();
}

export const api = {
  get: (path, options) => request(path, options),
  post: (path, body, options) =>
    request(path, { ...options, method: "POST", body }),
  patch: (path, body) => request(path, { method: "PATCH", body }),
  put: (path, body) => request(path, { method: "PUT", body }),
  del: (path) => request(path, { method: "DELETE" }),
  upload: (path, fields) => {
    const form = new FormData();
    for (const [key, value] of Object.entries(fields)) {
      if (value === undefined || value === null) continue;
      const append = (entry) =>
        entry instanceof Blob
          ? form.append(key, entry, entry.name || "file")
          : form.append(key, String(entry));
      if (Array.isArray(value)) value.forEach(append);
      else append(value);
    }
    return request(path, { method: "POST", form });
  },
};

export async function downloadFile(path, fallbackName) {
  const response = await request(path, { raw: true });
  const name =
    response.headers
      .get("content-disposition")
      ?.match(/filename="([^"]+)"/)?.[1] || fallbackName;
  await saveBlob(name, await response.blob());
}

async function acceptSession(body) {
  if (nativeApp) {
    if (!body.refreshToken)
      throw new Error("The server did not return a mobile session.");
    await saveRefreshToken(body.refreshToken);
    mobileRefreshToken = body.refreshToken;
  }
  sessionVersion++;
  impersonation = null;
  accessToken = body.accessToken;
  emit();
  return body;
}

export const auth = {
  isSignedIn: () => Boolean(currentToken()),
  impersonating: () => impersonation?.user || null,
  async restore() {
    if (accessToken) return true;
    if (nativeApp) mobileRefreshToken = await readRefreshToken();
    return refreshOnce();
  },
  async login(email, password) {
    return acceptSession(
      await request("/auth/login", {
        method: "POST",
        body: { email, password },
      }),
    );
  },
  async onboard(token, password, extra = {}) {
    return acceptSession(
      await request("/auth/onboard", {
        method: "POST",
        body: { token, password, ...extra },
      }),
    );
  },
  async logout() {
    if (impersonation) return auth.stopImpersonating();
    const refreshToken = mobileRefreshToken;
    const token = accessToken;
    await saveRefreshToken(null);
    sessionVersion++;
    accessToken = null;
    mobileRefreshToken = null;
    emit();
    await request("/auth/logout", {
      method: "POST",
      body: refreshToken ? { refreshToken } : {},
      token: token || "",
    }).catch(() => {});
  },
  async impersonate(userId, landing) {
    const body = await request("/auth/impersonate", {
      method: "POST",
      body: { userId },
      token: accessToken,
    });
    sessionVersion++;
    impersonation = {
      accessToken: body.accessToken,
      refreshToken: body.refreshToken,
      user: body.user,
    };
    nextLanding = landing || null;
    emit();
  },
  takeLanding() {
    const landing = nextLanding;
    nextLanding = null;
    return landing;
  },
  async stopImpersonating() {
    if (!impersonation) return;
    const refreshToken = impersonation.refreshToken;
    impersonation = null;
    sessionVersion++;
    emit();
    await request("/auth/logout", {
      method: "POST",
      body: { refreshToken },
      token: accessToken,
    }).catch(() => {});
  },
};

export async function dataUrlToFile(dataUrl, name = "photo.jpg") {
  const blob = await (await fetch(dataUrl)).blob();
  return new File([blob], name, { type: blob.type || "image/jpeg" });
}

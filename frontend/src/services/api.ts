import axios from 'axios';

// �"?�"?�"? Token Storage (sync-safe for web, no Capacitor dependency at module level) �"?�"?
const COOKIE_MAX_AGE = 60 * 60 * 24 * 7; // 7 days

const normalizeApiBase = (url: string): string => {
  const base = url.trim().replace(/\/+$/, '');
  return base.endsWith('/api') ? base : `${base}/api`;
};

const usableAccessToken = (value: string | null | undefined): string | null => {
  const token = value?.trim();
  return token && token !== 'undefined' && token !== 'null' ? token : null;
};

export const tokenStorage = {
  getToken: (): string | null => {
    if (typeof window === 'undefined') return null;
    try {
      const storedToken = usableAccessToken(localStorage.getItem('access_token'));
      if (storedToken) return storedToken;
    } catch {
      // Fall back to the access-token cookie if localStorage is unavailable.
    }

    const cookie = document.cookie
      .split('; ')
      .find((entry) => entry.startsWith('access_token='));
    if (!cookie) return null;

    const value = cookie.slice('access_token='.length);
    try {
      return usableAccessToken(decodeURIComponent(value));
    } catch {
      return usableAccessToken(value);
    }
  },
  getRefreshToken: (): string | null => {
    if (typeof window === 'undefined') return null;
    try {
      return usableAccessToken(localStorage.getItem('refresh_token'));
    } catch {
      return null;
    }
  },
  setTokens: (access: string, refresh: string) => {
    if (typeof window === 'undefined') return;
    localStorage.setItem('access_token', access);
    localStorage.setItem('refresh_token', refresh);
    const secureAttr = window.location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `access_token=${access}; path=/; max-age=${COOKIE_MAX_AGE}; SameSite=Lax${secureAttr}`;
  },
  clearTokens: () => {
    if (typeof window === 'undefined') return;
    localStorage.removeItem('access_token');
    localStorage.removeItem('refresh_token');
    const secureAttr = window.location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `access_token=; path=/; max-age=0; SameSite=Lax${secureAttr}`;
  },
};

// �"?�"?�"? Base URL �"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?
const getBaseURL = (): string => {
  if (typeof window === 'undefined') {
    // SSR context - use direct backend URL
    return normalizeApiBase(process.env.NEXT_PUBLIC_API_URL || process.env.NEXT_PUBLIC_BACKEND_URL || 'http://localhost:8000');
  }

  // Capacitor native app
  const cap = (window as any).Capacitor;
  if (cap) {
    const apiUrl = process.env.NEXT_PUBLIC_API_URL;
    if (apiUrl) return normalizeApiBase(apiUrl);
    const backendUrl = process.env.NEXT_PUBLIC_BACKEND_URL;
    if (backendUrl) return normalizeApiBase(backendUrl);
    const isAndroid = /android/i.test(navigator.userAgent);
    return isAndroid ? 'http://10.0.2.2:8000/api' : 'http://localhost:8000/api';
  }

  // Web requests use the same-origin Next.js rewrite in development and production.
  // This avoids CORS differences and keeps the backend host out of browser API calls.
  return '/api';
};

const api = axios.create({
  baseURL: getBaseURL(),
  headers: { 'Content-Type': 'application/json' },
  timeout: 60000,
});

// �"?�"?�"? Request Interceptor �?" SYNCHRONOUS token read (no async, no race condition) �"?
api.interceptors.request.use(
  (config) => {
    // Keep browser traffic on the Vercel origin so its /api rewrite can proxy
    // requests with the user's auth token. The native app still talks to the
    // backend directly.
    if (typeof window !== 'undefined' && !(window as any).Capacitor) {
      config.baseURL = new URL('/api', window.location.origin).toString();
    }

    const token = tokenStorage.getToken();
    if (token && token !== 'undefined' && token !== 'null') {
      if (config.headers && typeof config.headers.set === 'function') {
        config.headers.set('Authorization', `Bearer ${token}`);
      } else {
        config.headers.Authorization = `Bearer ${token}`;
      }
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// �"?�"?�"? Response Interceptor �?" handle 401 & token refresh �"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?
let isRefreshing = false;
let failedQueue: Array<{ resolve: (v: string) => void; reject: (e: any) => void }> = [];

const shouldClearSessionForError = (error: any): boolean => {
  const status = error?.response?.status;
  return status === 401 || status === 403;
};

const processQueue = (error: any, token: string | null = null) => {
  failedQueue.forEach((p) => {
    if (error) {
      p.reject(error);
    } else {
      p.resolve(token!);
    }
  });
  failedQueue = [];
};

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    if (error.response?.data?.detail) {
      const detail = error.response.data.detail;
      if (Array.isArray(detail)) {
        error.response.data.detail = detail
          .map((d: any) => {
            const field = d.loc ? d.loc[d.loc.length - 1] : 'field';
            return `${field}: ${d.msg}`;
          })
          .join(', ');
      } else if (typeof detail === 'object') {
        error.response.data.detail = JSON.stringify(detail);
      }
    }
    const originalRequest = error.config;

    const requestPath = String(originalRequest?.url || '').split('?')[0];
    const isLoginRequest = /(?:^|\/)auth\/login\/?$/.test(requestPath);
    if (error.response?.status === 401 && originalRequest && !originalRequest._retry && !isLoginRequest) {
      if (isRefreshing) {
        // Queue subsequent calls while refresh is in progress
        return new Promise<string>((resolve, reject) => {
          failedQueue.push({ resolve, reject });
        }).then((token) => {
          if (originalRequest.headers) {
            if (typeof originalRequest.headers.set === 'function') {
              originalRequest.headers.set('Authorization', `Bearer ${token}`);
            } else {
              originalRequest.headers.Authorization = `Bearer ${token}`;
            }
          }
          return api(originalRequest);
        }).catch((err) => Promise.reject(err));
      }

      originalRequest._retry = true;
      isRefreshing = true;

      const refreshToken = tokenStorage.getRefreshToken();

      if (!refreshToken) {
        processQueue(error);
        tokenStorage.clearTokens();
        isRefreshing = false;
        if (typeof window !== 'undefined') {
          window.location.href = '/login';
        }
        return Promise.reject(error);
      }

      try {
        const res = await axios.post(`${getBaseURL()}/auth/refresh`, {
          refresh_token: refreshToken,
        });
        const { access_token, refresh_token: new_refresh } = res.data;
        if (!usableAccessToken(access_token) || !usableAccessToken(new_refresh)) {
          throw new Error('The authentication service returned an invalid refresh response.');
        }
        tokenStorage.setTokens(access_token, new_refresh);

        processQueue(null, access_token);
        originalRequest.headers.Authorization = `Bearer ${access_token}`;
        return api(originalRequest);
      } catch (err) {
        processQueue(err);
        if (shouldClearSessionForError(err)) {
          tokenStorage.clearTokens();
        }
        if (shouldClearSessionForError(err) && typeof window !== 'undefined') {
          window.location.href = '/login';
        }
        return Promise.reject(err);
      } finally {
        isRefreshing = false;
      }
    }

    return Promise.reject(error);
  }
);

// �"?�"?�"? Auth API �"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?
export const authAPI = {
  login: (data: { ic_number: string; password: string }) =>
    api.post('/auth/login', data),
  me: () => api.get('/auth/me'),
  completeProfile: (data: { full_name: string; email: string; mobile: string; avatar_url?: string }) =>
    api.put('/auth/complete-profile', data),
  changePassword: (data: { new_password: string; otp: string }) =>
    api.put('/auth/change-password', data),
  requestChangePasswordOtp: () => api.post('/auth/change-password/request-otp'),
  verifyChangePasswordOtp: (otp: string) => api.post('/auth/change-password/verify-otp', { otp }),
  refresh: (refresh_token: string) => api.post('/auth/refresh', { refresh_token }),
  forgotPassword: (data: { ic_number: string; method?: string }) =>
    api.post('/auth/forgot-password', { ic_number: data.ic_number, method: data.method || 'email' }),
  verifyOtp: (data: { ic_number: string; otp: string; new_password: string }) =>
    api.post('/auth/verify-otp', data),
  logout: (refresh_token?: string | null) =>
    api.post('/auth/logout', refresh_token ? { refresh_token } : {}),
  requestOtp: (mobile: string) => api.post('/auth/register/request-otp', { mobile }),
  register: (data: any) => api.post('/auth/register', data),
};

// �"?�"?�"? Dashboard API �"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?
export const dashboardAPI = {
  admin: () => api.get('/dashboard/admin'),
  student: () => api.get('/dashboard/student'),
  activeAttendanceSessions: () => api.get('/dashboard/active-attendance-sessions'),
  myActiveAttendanceSession: () => api.get('/dashboard/my-active-attendance-session'),

  projectStatus: () => api.get('/dashboard/charts/project-status'),
  departmentChart: () => api.get('/dashboard/charts/department-distribution'),
};

// �"?�"?�"? Attendance QR API �"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?
export const attendanceAPI = {
  getSession: (sessionId: string) => api.get(`/attendance/session/${sessionId}`),
  getRecords: (sessionId: string) => api.get(`/attendance/session/${sessionId}/records`),
  createSession: (data: {
    subject_name: string;
    section: string;
    duration_minutes: number;
    gps_latitude?: number;
    gps_longitude?: number;
    gps_radius?: number;
  }) => api.post('/attendance/session/create', data),
  closeSession: (sessionId: string) => api.post(`/attendance/session/${sessionId}/close`),

  // �"?�"? Reporting �"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?
  getSessions: (params: { date?: string; section?: string; subject?: string }) =>
    api.get('/attendance/report/sessions', { params }),

  getDailyReport: (params: { date: string; section?: string; subject?: string }) =>
    api.get('/attendance/report/daily', { params }),

  getMonthlyReport: (params: { month: number; year: number; section?: string; subject?: string }) =>
    api.get('/attendance/report/monthly', { params }),

  getSubjectSummary: (params: { month: number; year: number; section?: string }) =>
    api.get('/attendance/report/subject-summary', { params }),

  // �"?�"? Student (identity derived from JWT on server) �"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?
  getMyAttendance: (params: { month: number; year: number; date?: string }) =>
    api.get('/attendance/report/my', { params }),

  getMySubjects: (params: { month: number; year: number }) =>
    api.get('/attendance/report/my/subjects', { params }),
};

// �"?�"?�"? Students API �"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?
export const studentsAPI = {
  list: (params?: Record<string, any>) => api.get('/students', { params }),
  available: (params?: Record<string, any>) => api.get('/students/available', { params }),
  get: (id: number) => api.get(`/students/${id}`),
  create: (data: any) => api.post('/students', data),
  update: (id: number, data: any) => api.put(`/students/${id}`, data),
  delete: (id: number) => api.delete(`/students/${id}`),
  bulkDelete: (ids: number[]) => api.request({ method: 'DELETE', url: '/students/bulk/delete', data: ids }),
  importCSV: (file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    return api.post('/students/bulk-import', formData, {
      headers: { 'Content-Type': undefined }
    });
  },
  departments: () => api.get('/students/departments/list'),
  getSelfProfile: () => api.get('/students/profile/self'),
  updateSelfProfile: (data: any) => api.put('/students/profile/self', data),
};

// �"?�"?�"? Teams API �"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?
export const teamsAPI = {
  list: (params?: Record<string, any>) => api.get('/teams', { params }),
  get: (id: number) => api.get(`/teams/${id}`),
  create: (data: any) => api.post('/teams', data),
  update: (id: number, data: any) => api.put(`/teams/${id}`, data),
  delete: (id: number) => api.delete(`/teams/${id}`),
  members: (id: number) => api.get(`/teams/${id}/members`),
  importCSV: (file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    return api.post('/teams/bulk-import', formData, {
      headers: { 'Content-Type': undefined }
    });
  },
};

// �"?�"?�"? Projects API �"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?
export const projectsAPI = {
  list: (params?: Record<string, any>) => api.get('/projects', { params }),
  get: (id: number) => api.get(`/projects/${id}`),
  create: (data: any) => api.post('/projects', data),
  update: (id: number, data: any) => api.put(`/projects/${id}`, data),
  delete: (id: number) => api.delete(`/projects/${id}`),
  submissions: (projectId: number) => api.get(`/projects/${projectId}/submissions`),
  createSubmission: (projectId: number, data: any) =>
    api.post(`/projects/${projectId}/submissions`, data),
  reviewSubmission: (projectId: number, submissionId: number, data: any) =>
    api.put(`/projects/${projectId}/submissions/${submissionId}/review`, data),
};

// �"?�"?�"? Dynamic Forms API �"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?
export const formsAPI = {
  list: (params?: Record<string, any>) => api.get('/forms', { params }),
  get: (id: number) => api.get(`/forms/${id}`),
  create: (data: any) => api.post('/forms', data),
  update: (id: number, data: any) => api.put(`/forms/${id}`, data),
  delete: (id: number) => api.delete(`/forms/${id}`),
  submit: (formId: number, data: any) => api.post(`/forms/${formId}/submit`, data),
  responses: (formId: number, params?: Record<string, any>) =>
    api.get(`/forms/${formId}/responses`, { params }),
};

// �"?�"?�"? Weekly Reports API �"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?
export const weeklyReportsAPI = {
  list: (params?: Record<string, any>) => api.get('/weekly-reports', { params }),
  submit: (data: any) => api.post('/weekly-reports', data),
  review: (id: number, data: any) => api.put(`/weekly-reports/${id}/review`, data),
};

// �"?�"?�"? Announcements API �"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?
export const announcementsAPI = {
  list: (params?: Record<string, any>) => api.get('/announcements', { params }),
  create: (data: any) => api.post('/announcements', data),
  update: (id: number, data: any) => api.put(`/announcements/${id}`, data),
  delete: (id: number) => api.delete(`/announcements/${id}`),
};

// �"?�"?�"? Meetings API �"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?
export const meetingsAPI = {
  list: (params?: Record<string, any>) => api.get('/meetings', { params }),
  get: (id: number) => api.get(`/meetings/${id}`),
  create: (data: any) => api.post('/meetings', data),
  update: (id: number, data: any) => api.put(`/meetings/${id}`, data),
  delete: (id: number) => api.delete(`/meetings/${id}`),
  invitees: (id: number) => api.get(`/meetings/${id}/invitees`),
};



// �"?�"?�"? Uploads API �"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?
export const uploadsAPI = {
  upload: (file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    return api.post('/uploads', formData, {
      headers: { 'Content-Type': undefined }
    });
  },
};

// �"?�"?�"? Events API �"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?
export const eventsAPI = {
  list: (params?: Record<string, any>) => api.get('/events', { params }),
  get: (id: number) => api.get(`/events/${id}`),
  create: (data: any) => api.post('/events', data),
  update: (id: number, data: any) => api.put(`/events/${id}`, data),
  delete: (id: number) => api.delete(`/events/${id}`),
  register: (id: number) => api.post(`/events/${id}/register`),
};

// �"?�"?�"? Notifications API �"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?
export const notificationsAPI = {
  list: (params?: Record<string, any>) => api.get('/notifications', { params }),
  unreadCount: () => api.get('/notifications/unread-count'),
  markRead: (id: number) => api.put(`/notifications/${id}/read`),
  markAllRead: () => api.put('/notifications/read-all'),
};

// �"?�"?�"? Users API �"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?
export const usersAPI = {
  list: (params?: Record<string, any>) => api.get('/users', { params }),
  get: (id: number) => api.get(`/users/${id}`),
  getRoles: () => api.get('/users/roles'),
  update: (id: number, data: any) => api.put(`/users/${id}`, data),
  delete: (id: number) => api.delete(`/users/${id}`),
  restore: (id: number) => api.put(`/users/${id}/restore`),
  /** role_name is a string like 'admin' or 'super_admin'; the backend resolves the DB id */
  createAdmin: (data: {
    ic_number: string;
    full_name: string;
    email: string;
    mobile: string;
    password: string;
    role_name: string;
  }) => api.post('/users/admin/create', data),
};




// �"?�"?�"? Achievements & Certifications API �"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?
const achievementAuthConfig = () => {
  const token = tokenStorage.getToken();
  return token ? { headers: { Authorization: `Bearer ${token}` } } : {};
};

export const achievementsAPI = {
  upload: (data: any) => api.post('/achievements/', data, achievementAuthConfig()),
  listMy: () => api.get('/achievements/', achievementAuthConfig()),
  update: (id: number, data: any) => api.put(`/achievements/${id}`, data, achievementAuthConfig()),
  delete: (id: number) => api.delete(`/achievements/${id}`, achievementAuthConfig()),
};

// �"?�"?�"? Admin Achievements API �"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?
export const adminAchievementsAPI = {
  listAll: (params?: Record<string, any>) => api.get('/admin/achievements/', { params }),
  review: (id: number, status: string, rejection_reason?: string) =>
    api.put(`/admin/achievements/${id}/review`, { status, rejection_reason }),
};

// �"?�"?�"? Exports API �"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?
export const exportsAPI = {
  students: () => api.get('/exports/students', { responseType: 'blob' }),
  attendance: (eventId?: number) => api.get('/exports/attendance', { params: { event_id: eventId }, responseType: 'blob' }),
  formResponses: (formId: number, format: 'csv' | 'excel' = 'csv') => 
    api.get(`/exports/forms/${formId}`, { params: { format }, responseType: 'blob' }),
};

export default api;


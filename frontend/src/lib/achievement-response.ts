export type Achievement = {
  id: number | string;
  title: string;
  description?: string | null;
  issuer?: string | null;
  issue_date?: string | null;
  certificate_url?: string | null;
  status?: string | null;
  rejection_reason?: string | null;
  created_at?: string | null;
};

export function normalizeAchievementsResponse(data: unknown): Achievement[] {
  if (data == null || (typeof data === 'string' && data.trim() === '')) return [];

  let records: unknown = data;
  if (!Array.isArray(records) && typeof records === 'object') {
    const payload = records as Record<string, unknown>;
    if (Array.isArray(payload.achievements)) records = payload.achievements;
    else if (Array.isArray(payload.items)) records = payload.items;
  }

  if (!Array.isArray(records)) {
    throw new Error('The achievements service returned an unexpected response.');
  }

  const validRecords = records.every((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
    const record = item as Record<string, unknown>;
    return (typeof record.id === 'number' || typeof record.id === 'string') &&
      typeof record.title === 'string';
  });

  if (!validRecords) {
    throw new Error('The achievements service returned an invalid achievement record.');
  }

  return records as Achievement[];
}

export function formatAchievementDate(value?: string | null): string | null {
  if (!value) return null;
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const date = dateOnly
    ? new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]))
    : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toLocaleDateString();
}

export function getAchievementErrorMessage(error: unknown): string {
  const requestError = error as {
    response?: { status?: number; data?: { detail?: unknown } };
    message?: string;
  };
  const status = requestError.response?.status;

  if (status === 401) return 'Your session has expired. Sign in again to view your achievements.';
  if (status === 403) return 'Your account is not allowed to view student achievements.';

  const detail = requestError.response?.data?.detail;
  if (typeof detail === 'string' && detail.trim()) return detail;
  if (requestError.message) return requestError.message;
  return 'We could not complete the request. Please try again.';
}

export function getAchievementRequestStatus(error: unknown): number | undefined {
  return (error as { response?: { status?: number } })?.response?.status;
}


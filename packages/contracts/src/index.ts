export interface HealthResponse {
  status: 'ok' | 'error';
  service: string;
  database: 'connected' | 'unavailable';
  timestamp: string;
}

export interface ApiErrorResponse {
  statusCode: number;
  message: string | string[];
  error?: string;
}

export interface PaginatedResponse<T> {
  data: T[];
  total: number;
  page: number;
  limit: number;
}

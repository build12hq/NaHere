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

export type Role = 'USER' | 'RIDER' | 'ADMIN';
export type TravelMode = 'DRIVE' | 'WALK' | 'BICYCLE' | 'TWO_WHEELER';
export interface Coordinate { latitude: number; longitude: number }
export interface TracePoint extends Coordinate { timestamp: string; accuracy: number }
export interface Resource<T> { data: T }
export interface CursorPage<T> extends Resource<T[]> { meta: { nextCursor: string | null } }
export interface Failure {
  error: { code: string; message: string; requestId: string; fieldErrors?: Record<string, string[]> }
}
export interface Identity {
  id: string; handle: string; displayName: string; email: string; role: Role
}
export interface AuthSession { accessToken: string; user: Identity }

export interface User {
  id: string;
  email: string;
  name: string;
  role: string;
}

export interface Event {
  id: string;
  title: string;
  description: string | null;
  date: string;
  location: string;
  capacity: number;
  price: number;
  status: 'DRAFT' | 'PUBLISHED' | 'CANCELLED';
}

export interface Ticket {
  id: string;
  ticketCode: string;
  eventTitle: string;
  quantity: number;
  totalPrice: number;
  status: 'PENDING' | 'CONFIRMED' | 'CANCELLED' | 'CHECKED_IN';
  purchasedAt: string;
  eventDate?: string;
  eventLocation?: string;
}

export interface Activity {
  id: number;
  time: string;
  method: string;
  path: string;
  status: number;
  response: unknown;
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

function errorMessage(body: unknown, status: number): string {
  if (body && typeof body === 'object' && 'message' in body) {
    const message = body.message;
    if (typeof message === 'string') return message;
    if (
      Array.isArray(message) &&
      message.every((item) => typeof item === 'string')
    ) {
      return message.join('. ');
    }
  }
  return `Request failed (HTTP ${status}). Check the gateway and service logs.`;
}

let requestSequence = 0;

export function createApi(
  token: string | null,
  onActivity: (activity: Activity) => void,
  onUnauthorized: () => void,
) {
  return async function request<T>(
    path: string,
    method = 'GET',
    body?: unknown,
  ): Promise<T> {
    let response: Response;
    try {
      response = await fetch(`/api${path}`, {
        method,
        headers: {
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    } catch (error) {
      const message = `Cannot reach the API. Start the gateway and services with pnpm start:dev. ${error instanceof Error ? error.message : 'Network request failed.'}`;
      onActivity({
        id: ++requestSequence,
        time: new Date().toLocaleTimeString(),
        method,
        path,
        status: 0,
        response: { message },
      });
      throw new ApiError(0, message);
    }

    if (response.status === 401 && token) onUnauthorized();
    const text = await response.text();
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      data = {
        message:
          'API returned a non-JSON response. Check that the gateway and downstream services are running.',
      };
      onActivity({
        id: ++requestSequence,
        time: new Date().toLocaleTimeString(),
        method,
        path,
        status: response.status,
        response: data,
      });
      throw new ApiError(response.status, errorMessage(data, response.status));
    }

    // The learning log never stores passwords, bearer headers, or login tokens.
    const safeResponse =
      path === '/auth/login' && response.ok
        ? { message: 'Signed in. Access token omitted from this log.' }
        : data;
    onActivity({
      id: ++requestSequence,
      time: new Date().toLocaleTimeString(),
      method,
      path,
      status: response.status,
      response: safeResponse,
    });

    if (!response.ok) {
      throw new ApiError(response.status, errorMessage(data, response.status));
    }
    return data as T;
  };
}

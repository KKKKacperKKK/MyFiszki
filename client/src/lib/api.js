// Cienka warstwa nad fetch(): zamienia odpowiedzi błędów na wyjątki ApiError.

import { refreshSession } from '@netlify/identity';

// Sesja Netlify Identity jest przekazywana w cookie `nf_jwt` (ta sama domena), więc nie trzeba dołączać nagłówka.

export class ApiError extends Error {
  constructor(message, { status = 0, code = 'unknown', fields = null } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

// Wywoływane, gdy serwer odrzuci token (wygasł, zmieniono hasło albo konto usunięto).
let unauthorizedHandler = null;
export function setUnauthorizedHandler(handler) {
  unauthorizedHandler = handler;
}

async function request(url, options = {}) {
  const { method = 'GET', body, contentType, signal } = options;
  const headers = { Accept: 'application/json' };
  try {
    await refreshSession(); // odświeża token tuż przed wygaśnięciem
  } catch {
    /* brak sesji lub Identity niedostępne — serwer odpowie 401 */
  }

  let payload;
  if (body instanceof FormData) {
    payload = body; // przeglądarka sama ustawi Content-Type z separatorem multipart
  } else if (typeof body === 'string' && contentType) {
    headers['Content-Type'] = contentType;
    payload = body;
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }

  let response;
  try {
    response = await fetch(url, { method, headers, body: payload, signal, credentials: 'same-origin' });
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    throw new ApiError('Brak połączenia z serwerem. Sprawdź internet i spróbuj ponownie.', { code: 'network' });
  }

  if (response.ok) return response;

  let error = null;
  try {
    error = (await response.json())?.error ?? null;
  } catch {
    /* odpowiedź nie jest JSON-em */
  }

  const apiError = new ApiError(error?.message || `Wystąpił błąd (${response.status}). Spróbuj ponownie.`, {
    status: response.status,
    code: error?.code,
    fields: error?.fields ?? null,
  });

  if (response.status === 401 && (apiError.code === 'invalid_token' || apiError.code === 'unauthorized')) {
    unauthorizedHandler?.();
  }

  throw apiError;
}

/** Zapytanie do API (`path` bez przedrostka /api). Zwraca zdekodowany JSON albo `null` dla odpowiedzi 204. */
export async function api(path, options) {
  const response = await request(`/api${path}`, options);
  if (response.status === 204) return null;
  return response.json();
}

/** Pobiera plik binarny (np. obrazek fiszki) z nagłówkiem Authorization. */
export async function apiBlob(url, options) {
  const response = await request(url, options);
  return response.blob();
}

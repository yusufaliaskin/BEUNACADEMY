'use strict';

const http = require('node:http');
const { Buffer } = require('node:buffer');

const API_PREFIX = '/api';
const DEFAULT_TIMEOUT_MS = 15_000;
const MAX_BODY_BYTES = 16 * 1024;
const MAX_COOKIE_BYTES = 4 * 1024;
const SESSION_COOKIE = 'beun_local_session';
const ALLOWED_RESPONSE_HEADERS = [
  'cache-control',
  'content-length',
  'content-security-policy',
  'content-type',
  'referrer-policy',
  'set-cookie',
  'x-content-type-options',
];

function isLoopbackOrigin(value) {
  if (typeof value !== 'string') return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') &&
      parsed.port !== '' &&
      parsed.origin === value &&
      parsed.username === '' &&
      parsed.password === '';
  } catch {
    return false;
  }
}

function parseLocalAuthorityProxyConfig(environment) {
  if (environment.BEUN_LOCAL_AUTHORITY_PROXY !== '1') return null;
  if (environment.NODE_ENV !== 'development') {
    throw new Error('The local-authority Metro proxy is available only with Expo development mode.');
  }

  const portText = environment.BEUN_LOCAL_AUTHORITY_PORT;
  const port = typeof portText === 'string' && /^\d{1,5}$/.test(portText) ? Number(portText) : NaN;
  const webOrigin = environment.BEUN_LOCAL_AUTHORITY_WEB_ORIGIN || 'http://localhost:8081';
  if (!Number.isInteger(port) || port < 1024 || port > 65535 || port === 8081) {
    throw new Error('BEUN_LOCAL_AUTHORITY_PORT must be an explicit dedicated TCP port from 1024 to 65535, other than Metro 8081.');
  }
  if (!isLoopbackOrigin(webOrigin)) {
    throw new Error('BEUN_LOCAL_AUTHORITY_WEB_ORIGIN must be one exact http://localhost:<port> or http://127.0.0.1:<port> origin.');
  }
  if (new URL(webOrigin).port === String(port)) {
    throw new Error('The local-authority port must differ from the configured Expo Web origin port.');
  }
  return { authorityPort: port, webOrigin };
}

function routeTarget(requestTarget, requestMethod) {
  if (typeof requestTarget !== 'string') return { kind: 'pass' };
  if (requestTarget !== API_PREFIX &&
      !requestTarget.startsWith(`${API_PREFIX}/`) &&
      !requestTarget.startsWith(`${API_PREFIX}?`) &&
      !requestTarget.startsWith(`${API_PREFIX}#`)) {
    return { kind: 'pass' };
  }
  if (requestTarget.length > 2048) return { kind: 'invalid', status: 414, code: 'URI_TOO_LONG', message: 'Request URL is too long.' };
  if (!requestTarget.startsWith('/') || requestTarget.startsWith('//')) {
    return { kind: 'invalid', status: 400, code: 'INVALID_URL', message: 'Origin-form request target required.' };
  }
  if (requestTarget.includes('?') || requestTarget.includes('#')) {
    return { kind: 'invalid', status: 400, code: 'INVALID_URL', message: 'Query strings and fragments are not accepted.' };
  }

  if (requestTarget === '/api/public/catalog') return { kind: 'route', path: requestTarget, method: 'GET', body: false, cookie: false };
  if (/^\/api\/public\/courses\/[a-z0-9-]{1,100}$/.test(requestTarget)) {
    return { kind: 'route', path: requestTarget, method: 'GET', body: false, cookie: false };
  }
  if (/^\/api\/public\/courses\/[a-z0-9-]{1,100}\/preview$/.test(requestTarget)) {
    return { kind: 'route', path: requestTarget, method: 'GET', body: false, cookie: false };
  }
  if (requestTarget === '/api/public/learning-paths') {
    return { kind: 'route', path: requestTarget, method: 'GET', body: false, cookie: true };
  }
  if (/^\/api\/public\/learning-paths\/[a-z0-9-]{1,100}$/.test(requestTarget)) {
    return { kind: 'route', path: requestTarget, method: 'GET', body: false, cookie: true };
  }
  if (requestTarget === '/api/me/learning-paths') {
    return { kind: 'route', path: requestTarget, method: 'GET', body: false, cookie: true };
  }
  if (/^\/api\/public\/courses\/[a-z0-9-]{1,100}\/projects$/.test(requestTarget)) {
    return { kind: 'route', path: requestTarget, method: 'GET', body: false, cookie: true };
  }
  if (/^\/api\/public\/projects\/[a-z0-9-]{1,100}$/.test(requestTarget)) {
    return { kind: 'route', path: requestTarget, method: 'GET', body: false, cookie: true };
  }
  if (requestTarget === '/api/me/projects') {
    return { kind: 'route', path: requestTarget, method: 'GET', body: false, cookie: true };
  }
  if (/^\/api\/projects\/[A-Za-z0-9_-]{1,150}\/progress$/.test(requestTarget)) {
    return { kind: 'route', path: requestTarget, method: 'PUT', body: true, cookie: true };
  }
  if (requestTarget === '/api/me/quiz-attempts') {
    return { kind: 'route', path: requestTarget, method: 'GET', body: false, cookie: true };
  }
  if (requestTarget === '/api/content-reports') {
    return { kind: 'route', path: requestTarget, method: 'POST', body: true, cookie: true };
  }
  if (/^\/api\/learning-paths\/[A-Za-z0-9_-]{1,150}\/enroll$/.test(requestTarget)) {
    return { kind: 'route', path: requestTarget, method: 'POST', body: true, cookie: true };
  }
  if (requestTarget === '/api/me/enrollments') return { kind: 'route', path: requestTarget, method: 'GET', body: false, cookie: true };
  if (requestTarget === '/api/auth/session') return { kind: 'route', path: requestTarget, method: 'GET', body: false, cookie: true };
  if (requestTarget === '/api/auth/logout') return { kind: 'route', path: requestTarget, method: 'POST', body: false, cookie: true };
  if (requestTarget === '/api/auth/register' || requestTarget === '/api/auth/login') {
    return { kind: 'route', path: requestTarget, method: 'POST', body: true, cookie: false };
  }
  if (requestTarget === '/api/auth/recovery/request' || requestTarget === '/api/auth/recovery/complete') {
    return { kind: 'route', path: requestTarget, method: 'POST', body: true, cookie: false };
  }
  if (requestTarget === '/api/me/password') {
    return { kind: 'route', path: requestTarget, method: 'POST', body: true, cookie: true };
  }
  if (requestTarget === '/api/me/notifications') {
    return { kind: 'route', path: requestTarget, method: 'GET', body: false, cookie: true };
  }
  if (requestTarget === '/api/me/notifications/read-all') {
    return { kind: 'route', path: requestTarget, method: 'PUT', body: false, cookie: true };
  }
  if (/^\/api\/me\/notifications\/[A-Za-z0-9._:-]{1,150}\/read$/.test(requestTarget)) {
    return { kind: 'route', path: requestTarget, method: 'PUT', body: false, cookie: true };
  }
  if (requestTarget === '/api/me/bookmarks') {
    return { kind: 'route', path: requestTarget, method: 'GET', body: false, cookie: true };
  }
  if (requestTarget === '/api/admin/studio') {
    return { kind: 'route', path: requestTarget, method: 'POST', body: true, cookie: true };
  }
  if (requestTarget === '/api/me/preferences' || requestTarget === '/api/me/profile') {
    return requestMethod === 'PUT'
      ? { kind: 'route', path: requestTarget, method: 'PUT', body: true, cookie: true }
      : { kind: 'route', path: requestTarget, method: 'GET', body: false, cookie: true };
  }
  if (/^\/api\/courses\/[A-Za-z0-9_-]{1,150}\/bookmark$/.test(requestTarget)) {
    return { kind: 'route', path: requestTarget, method: 'PUT', body: true, cookie: true };
  }
  if (/^\/api\/courses\/[A-Za-z0-9_-]{1,150}\/enroll$/.test(requestTarget)) {
    return { kind: 'route', path: requestTarget, method: 'POST', body: true, cookie: true };
  }
  if (/^\/api\/courses\/[A-Za-z0-9_-]{1,150}\/progress$/.test(requestTarget)) {
    return { kind: 'route', path: requestTarget, method: 'GET', body: false, cookie: true };
  }
  if (/^\/api\/courses\/[A-Za-z0-9_-]{1,150}\/lessons\/[A-Za-z0-9_-]{1,150}\/progress$/.test(requestTarget)) {
    return { kind: 'route', path: requestTarget, method: 'PUT', body: true, cookie: true };
  }
  if (/^\/api\/courses\/[A-Za-z0-9_-]{1,150}\/lessons\/[A-Za-z0-9_-]{1,150}$/.test(requestTarget)) {
    return { kind: 'route', path: requestTarget, method: 'GET', body: false, cookie: true };
  }
  // Quiz paths stay narrowly pinned to the upstream route grammar (no encoded or traversal escapes).
  if (/^\/api\/quizzes\/[A-Za-z0-9_-]{1,150}$/.test(requestTarget)) {
    return { kind: 'route', path: requestTarget, method: 'GET', body: false, cookie: true };
  }
  if (/^\/api\/quizzes\/[A-Za-z0-9_-]{1,150}\/practice-attempts$/.test(requestTarget)) {
    return { kind: 'route', path: requestTarget, method: 'POST', body: true, cookie: true };
  }
  if (/^\/api\/quizzes\/[A-Za-z0-9_-]{1,150}\/attempts$/.test(requestTarget)) {
    return { kind: 'route', path: requestTarget, method: 'POST', body: true, cookie: true };
  }
  if (/^\/api\/quiz-attempts\/[A-Za-z0-9._:-]{8,128}$/.test(requestTarget)) {
    return { kind: 'route', path: requestTarget, method: 'GET', body: false, cookie: true };
  }
  if (/^\/api\/courses\/[A-Za-z0-9_-]{1,150}\/completion$/.test(requestTarget)) {
    return { kind: 'route', path: requestTarget, method: 'GET', body: false, cookie: true };
  }
  if (/^\/api\/courses\/[A-Za-z0-9_-]{1,150}\/final$/.test(requestTarget)) {
    return { kind: 'route', path: requestTarget, method: 'GET', body: false, cookie: true };
  }
  if (/^\/api\/finals\/[A-Za-z0-9_-]{1,150}\/attempts$/.test(requestTarget)) {
    return { kind: 'route', path: requestTarget, method: 'POST', body: true, cookie: true };
  }
  if (/^\/api\/finals\/[A-Za-z0-9_-]{1,150}$/.test(requestTarget)) {
    return { kind: 'route', path: requestTarget, method: 'GET', body: false, cookie: true };
  }
  if (/^\/api\/final-attempts\/[A-Za-z0-9._:-]{8,128}$/.test(requestTarget)) {
    return { kind: 'route', path: requestTarget, method: 'GET', body: false, cookie: true };
  }
  if (requestTarget === '/api/me/final-attempts') {
    return { kind: 'route', path: requestTarget, method: 'GET', body: false, cookie: true };
  }
  return { kind: 'not-found' };
}

function sendJson(response, status, errorCode, message, headers = {}) {
  if (response.destroyed || response.headersSent) return;
  const body = JSON.stringify({ error: { code: errorCode, message } });
  response.writeHead(status, {
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    ...headers,
  });
  response.end(body);
}

function rejectAndDrain(request, response, status, code, message, headers) {
  request.resume();
  sendJson(response, status, code, message, headers);
}

function readBoundedBody(request, response, timeoutMs) {
  return new Promise((resolve) => {
    const declaredLength = request.headers['content-length'];
    if (declaredLength !== undefined && !/^\d+$/.test(declaredLength)) {
      rejectAndDrain(request, response, 400, 'INVALID_CONTENT_LENGTH', 'Invalid request length.');
      resolve(null);
      return;
    }
    if (declaredLength !== undefined && Number(declaredLength) > MAX_BODY_BYTES) {
      rejectAndDrain(request, response, 413, 'BODY_TOO_LARGE', 'Request body exceeds the allowed size.');
      resolve(null);
      return;
    }
    if (declaredLength !== undefined && request.headers['transfer-encoding'] !== undefined) {
      rejectAndDrain(request, response, 400, 'INVALID_CONTENT_LENGTH', 'Conflicting request length headers.');
      resolve(null);
      return;
    }

    const chunks = [];
    let size = 0;
    let settled = false;
    const timeout = setTimeout(() => {
      if (settled) return;
      settled = true;
      request.resume();
      sendJson(response, 408, 'REQUEST_TIMEOUT', 'Request body timed out.');
      resolve(null);
    }, timeoutMs);
    request.on('data', (chunk) => {
      if (settled) return;
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += bytes.length;
      if (size > MAX_BODY_BYTES) {
        settled = true;
        clearTimeout(timeout);
        chunks.length = 0;
        rejectAndDrain(request, response, 413, 'BODY_TOO_LARGE', 'Request body exceeds the allowed size.');
        resolve(null);
        return;
      }
      chunks.push(bytes);
    });
    request.once('end', () => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      resolve(Buffer.concat(chunks));
    });
    request.once('error', () => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      sendJson(response, 400, 'INVALID_BODY', 'Request body could not be read.');
      resolve(null);
    });
  });
}

function isJsonContentType(value) {
  return typeof value === 'string' && /^application\/json(?:\s*;|$)/i.test(value);
}

function sessionCookieHeader(value) {
  if (value === undefined) return { ok: true, value: undefined };
  if (typeof value !== 'string' || Buffer.byteLength(value) > MAX_COOKIE_BYTES) return { ok: false };
  const selected = value.split(';').map((part) => part.trim()).filter((part) => part.startsWith(`${SESSION_COOKIE}=`));
  // The upstream authority rejects duplicate session cookies. Reject them here too,
  // rather than creating an ambiguous Cookie header at the trust boundary.
  if (selected.length > 1) return { ok: false };
  if (selected.length === 1 && !new RegExp(`^${SESSION_COOKIE}=[A-Za-z0-9_-]{32,256}$`).test(selected[0])) {
    return { ok: false };
  }
  return { ok: true, value: selected[0] };
}

function allowedSessionSetCookies(value) {
  const values = Array.isArray(value) ? value : typeof value === 'string' ? [value] : [];
  return values.filter((cookie) => {
    if (typeof cookie !== 'string' || Buffer.byteLength(cookie) > MAX_COOKIE_BYTES) return false;
    const parts = cookie.split(';').map((part) => part.trim());
    const match = new RegExp(`^${SESSION_COOKIE}=([A-Za-z0-9_-]{32,256}|)$`).exec(parts.shift() || '');
    if (!match) return false;
    const seen = new Set();
    let hasPath = false;
    let hasHttpOnly = false;
    let hasSameSite = false;
    for (const attribute of parts) {
      const separator = attribute.indexOf('=');
      const name = (separator < 0 ? attribute : attribute.slice(0, separator)).toLowerCase();
      const attributeValue = separator < 0 ? '' : attribute.slice(separator + 1);
      if (seen.has(name)) return false;
      seen.add(name);
      if (name === 'path' && attributeValue === '/') hasPath = true;
      else if (name === 'httponly' && separator < 0) hasHttpOnly = true;
      else if (name === 'samesite' && attributeValue.toLowerCase() === 'strict') hasSameSite = true;
      else if (name === 'secure' && separator < 0) continue;
      else if (name === 'max-age' && /^-?\d+$/.test(attributeValue)) continue;
      else if (name === 'expires' && !Number.isNaN(Date.parse(attributeValue))) continue;
      else return false;
    }
    return hasPath && hasHttpOnly && hasSameSite;
  });
}

/** Create a same-origin bridge to a fixed, local authority with explicit route and header allowlists. */
function createLocalAuthorityProxyMiddleware(options) {
  const authorityPort = options && options.authorityPort;
  const webOrigin = options && options.webOrigin;
  const timeoutMs = options && options.timeoutMs ? options.timeoutMs : DEFAULT_TIMEOUT_MS;
  if (!Number.isInteger(authorityPort) || authorityPort < 1024 || authorityPort > 65535 || authorityPort === 8081) {
    throw new Error('A dedicated local-authority port is required.');
  }
  if (!isLoopbackOrigin(webOrigin)) throw new Error('A single exact loopback web origin is required.');
  if (new URL(webOrigin).port === String(authorityPort)) throw new Error('The local-authority port must differ from the web origin port.');
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30_000) throw new Error('Proxy timeout must be between 1 and 30000 milliseconds.');
  const expectedBrowserHost = new URL(webOrigin).host;

  return (request, response, next) => {
    const route = routeTarget(request.url, request.method);
    if (route.kind === 'pass') {
      if (typeof next === 'function') next();
      else sendJson(response, 404, 'NOT_FOUND', 'Route not found.');
      return;
    }
    if (route.kind === 'invalid') {
      sendJson(response, route.status, route.code, route.message);
      return;
    }
    if (route.kind === 'not-found') {
      sendJson(response, 404, 'NOT_FOUND', 'Route not found.');
      return;
    }

    if (request.headers.host !== expectedBrowserHost) {
      rejectAndDrain(request, response, 400, 'INVALID_HOST', 'Request host is not allowed.');
      return;
    }

    const browserOrigin = request.headers.origin;
    const fetchSite = request.headers['sec-fetch-site'];
    const isWrite = route.method !== 'GET';
    if ((browserOrigin !== undefined && browserOrigin !== webOrigin) ||
        (fetchSite !== undefined && fetchSite !== 'same-origin') ||
        (browserOrigin === undefined && fetchSite !== 'same-origin') ||
        (isWrite && (browserOrigin !== webOrigin || fetchSite !== 'same-origin'))) {
      rejectAndDrain(request, response, 403, 'ORIGIN_DENIED', 'Same-origin request metadata is required.');
      return;
    }

    if (request.method !== route.method) {
      rejectAndDrain(request, response, 405, 'METHOD_NOT_ALLOWED', `Only ${route.method} is allowed.`, { Allow: route.method });
      return;
    }

    const cookie = route.cookie ? sessionCookieHeader(request.headers.cookie) : { ok: true, value: undefined };
    if (!cookie.ok) {
      rejectAndDrain(request, response, 431, 'COOKIE_TOO_LARGE', 'Request headers exceed the allowed size.');
      return;
    }

    const contentType = request.headers['content-type'];
    const hasTransferEncoding = request.headers['transfer-encoding'] !== undefined;
    const contentLength = request.headers['content-length'];
    const declaredBody = hasTransferEncoding || (contentLength !== undefined && contentLength !== '0');
    if (!route.body && declaredBody) {
      rejectAndDrain(request, response, 400, 'UNEXPECTED_BODY', 'Request bodies are not accepted.');
      return;
    }
    if (route.body && !isJsonContentType(contentType)) {
      rejectAndDrain(request, response, 415, 'UNSUPPORTED_MEDIA_TYPE', 'Content-Type must be application/json.');
      return;
    }
    if (route.body && contentLength === '0') {
      rejectAndDrain(request, response, 400, 'INVALID_JSON', 'A JSON request body is required.');
      return;
    }

    const bodyPromise = route.body ? readBoundedBody(request, response, timeoutMs) : Promise.resolve(Buffer.alloc(0));
    void bodyPromise.then((body) => {
      if (body === null || response.destroyed || response.writableEnded) return;
      if (route.body && body.length === 0) {
        sendJson(response, 400, 'INVALID_JSON', 'A JSON request body is required.');
        return;
      }

      const headers = {
        Accept: 'application/json',
        Host: `127.0.0.1:${authorityPort}`,
        Origin: webOrigin,
        'Sec-Fetch-Site': 'same-origin',
      };
      if (cookie.value !== undefined) headers.Cookie = cookie.value;
      if (route.body) {
        headers['Content-Type'] = 'application/json';
        headers['Content-Length'] = String(body.length);
      }

      const upstreamRequest = http.request({
        hostname: '127.0.0.1',
        family: 4,
        port: authorityPort,
        path: route.path,
        method: route.method,
        agent: false,
        headers,
      }, (upstreamResponse) => {
        const responseHeaders = {};
        for (const name of ALLOWED_RESPONSE_HEADERS) {
          const value = upstreamResponse.headers[name];
          if (value !== undefined) {
            if (name === 'set-cookie') {
              const cookies = allowedSessionSetCookies(value);
              if (cookies.length) responseHeaders[name] = cookies;
            } else {
              responseHeaders[name] = value;
            }
          }
        }
        response.writeHead(upstreamResponse.statusCode || 502, responseHeaders);
        upstreamResponse.on('error', () => response.destroy());
        upstreamResponse.pipe(response);
      });

      upstreamRequest.setTimeout(timeoutMs, () => upstreamRequest.destroy(new Error('timeout')));
      upstreamRequest.on('error', () => {
        if (!response.headersSent && !response.destroyed) {
          sendJson(response, 503, 'LOCAL_AUTHORITY_UNAVAILABLE', 'Local course data is temporarily unavailable.', { 'Retry-After': '3' });
        } else if (!response.destroyed) {
          response.destroy();
        }
      });
      response.on('close', () => {
        if (!upstreamRequest.destroyed && !upstreamRequest.writableEnded) upstreamRequest.destroy();
      });
      upstreamRequest.end(body.length ? body : undefined);
    }).catch(() => {
      sendJson(response, 400, 'INVALID_BODY', 'Request body could not be read.');
    });
  };
}

module.exports = {
  createLocalAuthorityProxyMiddleware,
  parseLocalAuthorityProxyConfig,
};

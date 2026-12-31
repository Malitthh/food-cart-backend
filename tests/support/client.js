import { checkAnswer } from './contract.js';

/** A browser in small: it keeps its cookie, and it checks every answer against docs/openapi.yaml. */
export function createClient(baseUrl) {
  const jar = { cookie: '' };

  async function send(method, path, { body, text = body && JSON.stringify(body), headers = {} } = {}) {
    const response = await fetch(`${baseUrl}/api/v1${path}`, {
      method: method.toUpperCase(),
      headers: {
        ...(text !== undefined && { 'Content-Type': 'application/json' }),
        ...(jar.cookie && { Cookie: jar.cookie }),
        ...headers,
      },
      body: text,
    });
    const [setCookie] = response.headers.getSetCookie();
    if (setCookie) jar.cookie = setCookie.split(';')[0];
    const content = await response.text();
    const answer = { status: response.status, body: content ? JSON.parse(content) : null };
    checkAnswer({ method, pathname: path.split('?')[0], ...answer });
    const { data, error } = answer.body ?? {};
    return { ...answer, headers: response.headers, setCookie, data, error };
  }

  return {
    jar,
    send,
    get: (path) => send('get', path),
    post: (path, body, headers) => send('post', path, { body, headers }),
    put: (path, body) => send('put', path, { body }),
    patch: (path, body) => send('patch', path, { body }),
    delete: (path) => send('delete', path),
  };
}

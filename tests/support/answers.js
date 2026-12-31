import { createRoutes } from '../../src/routes/index.js';
import { checkAnswer } from './contract.js';
import { answerOf, nameOf } from './routes.js';

const sessions = { start: async () => undefined, end: async () => undefined };

/**
 * Asks endpoints of this shop without a server: calls the function behind one, and compares what it would send
 * with docs/openapi.yaml. Who may come in, limits and cookies are not part of it.
 */
export function createAsk({ store, services }) {
  const list = createRoutes({ store, services, sessions, limits: {} });
  const byName = new Map(list.map((route) => [nameOf(route), route]));

  async function ask(name, user, { id, recipe = 'baked-salmon', query = {}, body, key } = {}) {
    const route = byName.get(name);
    const params = { name: recipe, ...(route.path.includes(':id') && { id: String(id) }) };
    const answer = await answerOf(route, { user, params, query, body, get: () => key });
    if (Buffer.isBuffer(answer.body)) return answer;
    // Dates and ids become text on their way out.
    const sent = answer.body === undefined ? null : JSON.parse(JSON.stringify(answer.body));
    const [method, pathname] = name.split(' ');
    checkAnswer({ method, pathname, status: answer.status, body: sent });
    return { status: answer.status, body: sent };
  }
  return { ask, list };
}

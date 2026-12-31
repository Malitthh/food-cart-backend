import { PUBLIC } from '../access.js';
import { userView } from '../http/views.js';
import * as input from '../schemas/input.js';

export const accountRoutes = ({ accounts, sessions, limits }) => [
  {
    method: 'post',
    path: '/auth/signup',
    access: PUBLIC,
    limits: limits.signup,
    body: input.signup,
    status: 201,
    view: userView,
    async handle({ body, res }) {
      const user = await accounts.signup(body);
      await sessions.start(res, user);
      return user;
    },
  },
  {
    method: 'post',
    path: '/auth/login',
    access: PUBLIC,
    limits: limits.login,
    body: input.login,
    view: userView,
    async handle({ body, res }) {
      const user = await accounts.login(body);
      await sessions.start(res, user);
      return user;
    },
  },
  {
    method: 'post',
    path: '/auth/logout',
    access: PUBLIC,
    status: 204,
    handle: async ({ res }) => sessions.end(res),
  },
  { method: 'get', path: '/me', access: 'profile:own', view: userView, handle: async ({ user }) => user },
  {
    method: 'patch',
    path: '/me',
    access: 'profile:own',
    body: input.profile,
    view: userView,
    handle: ({ user, body }) => accounts.updateProfile(user, body),
  },
  {
    method: 'post',
    path: '/me/password',
    access: 'profile:own',
    limits: limits.password,
    body: input.passwordChange,
    status: 204,
    async handle({ user, body, res }) {
      await sessions.start(res, await accounts.changePassword(user, body));
    },
  },
];

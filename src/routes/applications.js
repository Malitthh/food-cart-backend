import { applicationInsideView, applicationView } from '../http/application-views.js';
import { PHOTO_TYPES } from '../rules/photos.js';
import * as input from '../schemas/applications.js';

const FORMS = Object.freeze({
  restaurant: input.restaurantDetails,
  farmer: input.farmDetails,
  store: input.storeDetails,
  driver: input.driverDetails,
});

const own = ({ applications, limits }) => [
  {
    method: 'get',
    path: '/application',
    access: 'application:own',
    view: applicationView,
    handle: ({ user }) => applications.getOwn(user),
  },
  ...Object.entries(FORMS).map(([role, body]) => ({
    method: 'put',
    path: `/application/${role}`,
    access: 'application:own',
    body,
    view: applicationView,
    handle: (request) => applications.saveDetails(request.user, role, request.body),
  })),
  {
    method: 'post',
    path: '/application/documents',
    access: 'application:own',
    limits: limits.photo,
    query: input.newDocument,
    upload: PHOTO_TYPES,
    status: 201,
    view: applicationView,
    handle: ({ user, query, req }) => applications.addDocument(user, query, req.body),
  },
  {
    method: 'get',
    path: '/application/documents/:id',
    access: 'application:own',
    sends: 'image/webp',
    handle: ({ user, id }) => applications.readOwnFile(user, id),
  },
  {
    method: 'patch',
    path: '/application/documents/:id',
    access: 'application:own',
    body: input.documentChange,
    view: applicationView,
    handle: ({ user, id, body }) => applications.setExpiry(user, id, body.expires),
  },
  {
    method: 'delete',
    path: '/application/documents/:id',
    access: 'application:own',
    view: applicationView,
    handle: ({ user, id }) => applications.removeDocument(user, id),
  },
  {
    method: 'post',
    path: '/application/send',
    access: 'application:own',
    view: applicationView,
    handle: ({ user }) => applications.send(user),
  },
  {
    method: 'post',
    path: '/application/take-back',
    access: 'application:own',
    view: applicationView,
    handle: ({ user }) => applications.takeBack(user),
  },
];

const admin = ({ applications }) => [
  {
    method: 'get',
    path: '/admin/applications',
    access: 'application:review',
    query: input.applicationsQuery,
    pageOf: applicationInsideView,
    handle: ({ query }) => applications.list(query),
  },
  {
    method: 'get',
    path: '/admin/applications/:id',
    access: 'application:review',
    view: applicationInsideView,
    handle: ({ id }) => applications.get(id),
  },
  {
    method: 'get',
    path: '/admin/documents/:id',
    access: 'application:review',
    sends: 'image/webp',
    handle: ({ id }) => applications.readAnyFile(id),
  },
  {
    method: 'post',
    path: '/admin/applications/:id/approve',
    access: 'application:review',
    body: input.approval,
    view: applicationInsideView,
    handle: ({ user, id, body }) => applications.approve(user, id, body.version),
  },
  {
    method: 'post',
    path: '/admin/applications/:id/return',
    access: 'application:review',
    body: input.returned,
    view: applicationInsideView,
    handle: ({ user, id, body }) => applications.giveBack(user, id, body),
  },
];

export const applicationRoutes = (parts) => [...own(parts), ...admin(parts)];

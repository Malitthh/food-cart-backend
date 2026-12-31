import { calendarView } from '../http/calendar-views.js';
import * as input from '../schemas/input.js';

export const calendarRoutes = ({ calendar }) => [
  {
    method: 'get',
    path: '/calendar',
    access: 'calendar:own',
    query: input.calendarQuery,
    view: calendarView,
    handle: ({ user, query }) => calendar.read(user, query),
  },
];

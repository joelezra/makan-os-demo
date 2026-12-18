import { bindPages, canIssue, canList } from '@makan/command-center/kit';
import { routes } from '../domain/values.ts';
import { office } from './office.strings.ts';

/**
 * roster's ui surface entry: the staff app on a crew member's phone, and
 * the managers' roster pages in the sidebar.
 */
export const ui = bindPages(
  routes,
  {
    staffApp: () => import('./staff-app.tsx'),
    rosterPlan: () => import('./plan.tsx'),
    rosterAttendance: () => import('./attendance.tsx'),
    rosterRequests: () => import('./requests.tsx'),
    rosterSettings: () => import('./settings.tsx'),
  },
  {
    nav: {
      rosterPlan: { label: office.plan.title, icon: 'calendar', rank: 13, shows: (staff) => canList(staff, 'roster', 'duties') },
      rosterAttendance: { label: office.attendance.title, icon: 'clock', rank: 14, shows: (staff) => canList(staff, 'roster', 'attendance') },
      rosterRequests: { label: office.requests.title, icon: 'airplane', rank: 15, shows: (staff) => canList(staff, 'roster', 'leave-requests') },
      rosterSettings: { label: office.settings.title, icon: 'timer', rank: 16, shows: (staff) => canIssue(staff, 'roster', 'set-roster-settings') },
    },
  },
);

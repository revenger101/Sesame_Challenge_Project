import type { Routes } from '@angular/router';

import { authGuard, guestGuard, roleGuard, roleMatch, staffHomeGuard, STAFF } from './core/session/guards';
import { unsavedChangesGuard } from './core/ui/unsaved-changes';

export const routes: Routes = [
  { path: '', redirectTo: 'app/home', pathMatch: 'full' },
  {
    path: 'auth',
    children: [
      { path: '', redirectTo: 'login', pathMatch: 'full' },
      {
        path: 'login',
        canActivate: [guestGuard],
        loadComponent: () => import('./features/auth/login.page').then((m) => m.LoginPage),
      },
      {
        path: 'register',
        canActivate: [guestGuard],
        loadComponent: () => import('./features/auth/register.page').then((m) => m.RegisterPage),
      },
      { path: 'forgot', loadComponent: () => import('./features/auth/forgot.page').then((m) => m.ForgotPage) },
      { path: 'verify', loadComponent: () => import('./features/auth/verify.page').then((m) => m.VerifyPage) },
      // Links of the account e-mails (action URL of the templates in the Firebase console).
      { path: 'action', loadComponent: () => import('./features/auth/action.page').then((m) => m.AuthActionPage) },
      {
        path: 'not-allowed',
        loadComponent: () => import('./features/auth/not-allowed.page').then((m) => m.NotAllowedPage),
      },
    ],
  },
  // Public help page: how to put the app on the home screen. Short address, for posters and e-mails.
  { path: 'installer', loadComponent: () => import('./features/install/install.page').then((m) => m.InstallPage) },
  // Public: what the app does with personal data. Also the address given to app stores.
  {
    path: 'confidentialite',
    loadComponent: () => import('./features/legal/privacy.page').then((m) => m.PrivacyPage),
  },
  // Public: the user guides. Also reachable before signing in, to help with creating an account.
  { path: 'aide', loadComponent: () => import('./features/help/help.page').then((m) => m.HelpPage) },
  {
    path: 'app',
    canActivate: [authGuard],
    loadComponent: () => import('./features/shell/shell.page').then((m) => m.ShellPage),
    children: [
      { path: '', redirectTo: 'home', pathMatch: 'full' },
      {
        path: 'home',
        canActivate: [staffHomeGuard],
        loadComponent: () => import('./features/home/home.page').then((m) => m.HomePage),
      },
      {
        path: 'calendar',
        loadComponent: () => import('./features/calendar/calendar.page').then((m) => m.CalendarPage),
      },
      { path: 'inbox', loadComponent: () => import('./features/inbox/inbox.page').then((m) => m.InboxPage) },
      { path: 'profile', loadComponent: () => import('./features/profile/profile.page').then((m) => m.ProfilePage) },
      // « Plus »: the backoffice tools as tiles, the fourth phone tab of the coordination.
      {
        path: 'more',
        canActivate: [roleGuard(...STAFF)],
        loadComponent: () => import('./features/more/more.page').then((m) => m.MorePage),
      },

      // Student
      {
        path: 'team',
        canActivate: [roleGuard('student')],
        loadComponent: () => import('./features/student/team.page').then((m) => m.TeamPage),
      },
      // `slots` is the booking page for students and the slot manager for experts.
      {
        path: 'slots',
        canMatch: [roleMatch('expert')],
        loadComponent: () => import('./features/expert/expert-slots.page').then((m) => m.ExpertSlotsPage),
      },
      {
        path: 'slots',
        canMatch: [roleMatch('student')],
        loadComponent: () => import('./features/student/booking.page').then((m) => m.BookingPage),
      },
      { path: 'slots', redirectTo: 'admin/slots' },

      // Supervisor
      {
        path: 'supervision',
        canActivate: [roleGuard('supervisor', ...STAFF)],
        loadComponent: () => import('./features/supervisor/supervision.page').then((m) => m.SupervisionPage),
      },
      {
        path: 'supervision/:teamId',
        canActivate: [roleGuard('supervisor', 'evaluator', ...STAFF)],
        loadComponent: () => import('./features/supervisor/team-view.page').then((m) => m.TeamViewPage),
      },

      // Evaluator
      {
        path: 'evaluations',
        canActivate: [roleGuard('evaluator', ...STAFF)],
        loadComponent: () => import('./features/evaluator/my-evaluations.page').then((m) => m.MyEvaluationsPage),
      },
      {
        path: 'evaluations/:evaluationId',
        canActivate: [roleGuard('evaluator', ...STAFF)],
        loadComponent: () => import('./features/evaluator/grading.page').then((m) => m.GradingPage),
      },

      // Backoffice (coordinator and admin)
      {
        path: 'admin',
        canActivate: [roleGuard(...STAFF)],
        children: [
          { path: '', redirectTo: 'dashboard', pathMatch: 'full' },
          {
            path: 'dashboard',
            loadComponent: () => import('./features/admin/dashboard/dashboard.page').then((m) => m.DashboardPage),
          },
          {
            path: 'people',
            loadComponent: () => import('./features/admin/people/people.page').then((m) => m.PeoplePage),
          },
          {
            path: 'people/import',
            loadComponent: () => import('./features/admin/people/import.page').then((m) => m.ImportPage),
          },
          {
            path: 'teams',
            loadComponent: () => import('./features/admin/teams/teams.page').then((m) => m.TeamsAdminPage),
          },
          {
            path: 'teams/auto',
            loadComponent: () => import('./features/admin/teams/auto-assign.page').then((m) => m.AutoAssignPage),
          },
          {
            path: 'teams/:teamId',
            canDeactivate: [unsavedChangesGuard],
            loadComponent: () => import('./features/admin/teams/team-detail.page').then((m) => m.TeamDetailPage),
          },
          {
            path: 'workshops',
            loadComponent: () => import('./features/admin/workshops/workshops.page').then((m) => m.WorkshopsAdminPage),
          },
          {
            path: 'attendance',
            loadComponent: () => import('./features/admin/attendance/attendance.page').then((m) => m.AttendancePage),
          },
          {
            path: 'attendance/:activityType/:activityId',
            canDeactivate: [unsavedChangesGuard],
            loadComponent: () =>
              import('./features/admin/attendance/attendance-sheet.page').then((m) => m.AttendanceSheetPage),
          },
          {
            path: 'slots',
            loadComponent: () => import('./features/admin/slots/slots-admin.page').then((m) => m.SlotsAdminPage),
          },
          {
            path: 'evaluations',
            loadComponent: () =>
              import('./features/admin/evaluations/evaluations-admin.page').then((m) => m.EvaluationsAdminPage),
          },
          {
            path: 'results',
            loadComponent: () => import('./features/admin/results/results.page').then((m) => m.ResultsPage),
          },
          {
            path: 'settings',
            canDeactivate: [unsavedChangesGuard],
            loadComponent: () => import('./features/admin/settings/settings.page').then((m) => m.SettingsPage),
          },
          {
            path: 'broadcast',
            loadComponent: () => import('./features/admin/broadcast/broadcast.page').then((m) => m.BroadcastPage),
          },
          {
            path: 'exports',
            loadComponent: () => import('./features/admin/exports/exports.page').then((m) => m.ExportsPage),
          },
          { path: 'audit', loadComponent: () => import('./features/admin/audit/audit.page').then((m) => m.AuditPage) },
          {
            path: 'editions',
            canActivate: [roleGuard('admin')],
            loadComponent: () => import('./features/admin/editions/editions.page').then((m) => m.EditionsPage),
          },
          {
            path: 'errors',
            canActivate: [roleGuard('admin')],
            loadComponent: () => import('./features/admin/errors/errors.page').then((m) => m.ErrorsPage),
          },
          {
            path: 'admins',
            canActivate: [roleGuard('admin')],
            loadComponent: () => import('./features/admin/admins/admins.page').then((m) => m.AdminsPage),
          },
        ],
      },
    ],
  },
  { path: '**', redirectTo: 'app/home' },
];

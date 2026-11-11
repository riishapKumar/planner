import { generateId } from './helpers';
import { getMemberColor, defaultPriorities } from './colors';
import { format, addDays } from 'date-fns';

function d(offset) {
  return format(addDays(new Date(), offset), 'yyyy-MM-dd');
}

export function generateSeedData() {
  const planId = generateId();
  const plan2Id = generateId();

  const b1 = generateId(), b2 = generateId(), b3 = generateId();
  const b4 = generateId(), b5 = generateId();

  const m1 = generateId(), m2 = generateId(), m3 = generateId();

  const l1 = generateId(), l2 = generateId(), l3 = generateId();

  const t1 = generateId(), t2 = generateId(), t3 = generateId(), t4 = generateId(), t5 = generateId();
  const t6 = generateId(), t7 = generateId();

  const now = new Date().toISOString();

  return {
    firstPlanId: planId,
    state: {
      plans: {
        [planId]: {
          id: planId, name: 'Product Roadmap Q1 2026', description: 'Key features and improvements for Q1', color: '#6366f1', createdAt: now,
        },
        [plan2Id]: {
          id: plan2Id, name: 'Website Redesign', description: 'Revamp the marketing site', color: '#22c55e', createdAt: now,
        },
      },
      buckets: {
        [b1]: { id: b1, planId, name: 'Backlog', color: '#64748b', order: 0 },
        [b2]: { id: b2, planId, name: 'In Progress', color: '#6366f1', order: 1 },
        [b3]: { id: b3, planId, name: 'Review', color: '#f97316', order: 2 },
        [b4]: { id: b4, planId, name: 'Done', color: '#22c55e', order: 3 },
        [b5]: { id: b5, planId: plan2Id, name: 'To Do', color: '#3b82f6', order: 0 },
      },
      tasks: {
        [t1]: {
          id: t1, planId, bucketId: b2, title: 'Design new onboarding flow', description: 'Create a streamlined onboarding experience for new users with interactive tooltips and progress tracking.',
          priority: 'urgent', startDate: d(-2), dueDate: d(3), assigneeIds: [m1, m2], labelIds: [l1, l2],
          checklist: [
            { id: generateId(), text: 'User research interviews', completed: true },
            { id: generateId(), text: 'Wireframe v1', completed: true },
            { id: generateId(), text: 'High-fidelity mockups', completed: false },
            { id: generateId(), text: 'Prototype and test', completed: false },
            { id: generateId(), text: 'Developer handoff', completed: false },
          ],
          notes: '', recurrenceProcessed: false, completed: false, order: 0, createdAt: now, updatedAt: now,
        },
        [t2]: {
          id: t2, planId, bucketId: b2, title: 'Implement search indexing', description: 'Add full-text search capabilities using Elasticsearch. Index all user content and provide real-time results.',
          priority: 'important', startDate: d(-1), dueDate: d(7), assigneeIds: [m2], labelIds: [l2],
          checklist: [
            { id: generateId(), text: 'Set up Elasticsearch cluster', completed: true },
            { id: generateId(), text: 'Define index schema', completed: false },
            { id: generateId(), text: 'Implement indexing pipeline', completed: false },
            { id: generateId(), text: 'Build search UI', completed: false },
          ],
          notes: '', recurrenceProcessed: false, completed: false, order: 1, createdAt: now, updatedAt: now,
        },
        [t3]: {
          id: t3, planId, bucketId: b1, title: 'Refactor authentication module', description: 'Migrate from JWT to OAuth2 with refresh token rotation and improve session management.',
          priority: 'medium', startDate: d(5), dueDate: d(14), assigneeIds: [m3], labelIds: [l3],
          checklist: [
            { id: generateId(), text: 'Audit current auth flow', completed: false },
            { id: generateId(), text: 'Implement OAuth2 provider', completed: false },
            { id: generateId(), text: 'Update all API endpoints', completed: false },
          ],
          notes: '', recurrenceProcessed: false, completed: false, order: 0, createdAt: now, updatedAt: now,
        },
        [t4]: {
          id: t4, planId, bucketId: b3, title: 'API rate limiting & throttling', description: 'Add per-user rate limiting to prevent abuse. Implement sliding window algorithm with Redis.',
          priority: 'important', startDate: d(-5), dueDate: d(-1), assigneeIds: [m1], labelIds: [l2, l3],
          checklist: [
            { id: generateId(), text: 'Design rate limit strategy', completed: true },
            { id: generateId(), text: 'Redis integration', completed: true },
            { id: generateId(), text: 'Add middleware', completed: true },
            { id: generateId(), text: 'Write tests', completed: false },
          ],
          notes: 'Needs review from the security team before merging.', recurrenceProcessed: false, completed: false, order: 0, createdAt: now, updatedAt: now,
        },
        [t5]: {
          id: t5, planId, bucketId: b4, title: 'Set up CI/CD pipeline', description: 'Automated testing and deployment using GitHub Actions. Deploy to staging on PR merge, production on release tag.',
          priority: 'medium', startDate: d(-10), dueDate: d(-3), assigneeIds: [m2], labelIds: [l1],
          checklist: [
            { id: generateId(), text: 'Configure GitHub Actions', completed: true },
            { id: generateId(), text: 'Add test runners', completed: true },
            { id: generateId(), text: 'Set up staging environment', completed: true },
            { id: generateId(), text: 'Configure production deploy', completed: true },
          ],
          notes: '', recurrenceProcessed: false, completed: true, order: 0, createdAt: now, updatedAt: now,
        },
        [t6]: {
          id: t6, planId, bucketId: b1, title: 'Mobile responsive layouts', description: 'Ensure all pages work correctly on mobile devices. Focus on breakpoints at 375px, 768px, and 1024px.',
          priority: 'low', startDate: d(10), dueDate: d(20), assigneeIds: [m3], labelIds: [l1],
          checklist: [
            { id: generateId(), text: 'Audit desktop layouts', completed: false },
            { id: generateId(), text: 'Implement mobile nav', completed: false },
            { id: generateId(), text: 'Test on real devices', completed: false },
          ],
          notes: '', recurrenceProcessed: false, completed: false, order: 1, createdAt: now, updatedAt: now,
        },
        [t7]: {
          id: t7, planId: plan2Id, bucketId: b5, title: 'Hero section redesign', description: 'Create an impactful hero with animated gradient and clear CTA.',
          priority: 'urgent', startDate: d(0), dueDate: d(5), assigneeIds: [m1], labelIds: [l1],
          checklist: [
            { id: generateId(), text: 'Gather inspiration', completed: true },
            { id: generateId(), text: 'Design 3 concepts', completed: false },
          ],
          notes: '', recurrenceProcessed: false, completed: false, order: 0, createdAt: now, updatedAt: now,
        },
      },
      members: {
        [m1]: { id: m1, name: 'Alex Chen', email: 'alex@company.com', color: getMemberColor(0) },
        [m2]: { id: m2, name: 'Jordan Lee', email: 'jordan@company.com', color: getMemberColor(1) },
        [m3]: { id: m3, name: 'Sam Rivera', email: 'sam@company.com', color: getMemberColor(2) },
      },
      labels: {
        [l1]: { id: l1, name: 'Frontend', color: '#3b82f6' },
        [l2]: { id: l2, name: 'Backend', color: '#8b5cf6' },
        [l3]: { id: l3, name: 'Security', color: '#ef4444' },
      },
      priorities: defaultPriorities(),
      currentPlanId: planId,
      currentView: 'board',
      filters: { search: '', priorities: [], assigneeIds: [], labelIds: [], dueDateStart: null, dueDateEnd: null, completionStatus: 'all' },
      darkMode: false,
      sidebarCollapsed: false,
    },
  };
}

process.env.JWT_SECRET = 'unit-test-secret';
delete process.env.SUPABASE_URL;

const mockPrisma = {
  groupMember: { findMany: jest.fn() },
  votingSession: { findMany: jest.fn() },
  menuProposal: { findMany: jest.fn() },
  groupInvitation: { findMany: jest.fn() },
  userBadge: { findMany: jest.fn() },
  groupChallenge: { findMany: jest.fn() },
  consumption: { findMany: jest.fn() },
  meal: { findMany: jest.fn() },
  food: { findMany: jest.fn() },
};

jest.mock('../lib/prisma', () => mockPrisma);

const jwt = require('jsonwebtoken');
const request = require('./helpers/inject');
const app = require('../index');

const USER_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_ID = '22222222-2222-4222-8222-222222222222';

function makeToken(sub = USER_ID) {
  return `Bearer ${jwt.sign(
    { aud: 'authenticated', sub, role: 'authenticated' },
    process.env.JWT_SECRET,
    { algorithm: 'HS256' },
  )}`;
}

describe('GET /notifications inbox', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('rejects unauthenticated requests with 401', async () => {
    await request(app).get('/notifications').expect(401);
  });

  test('returns all 8 DB-backed notification types sorted newest-first with counts', async () => {
    const now = Date.now();
    const ago = (mins) => new Date(now - mins * 60 * 1000);

    mockPrisma.groupMember.findMany.mockResolvedValue([{ groupId: 7 }]);
    mockPrisma.votingSession.findMany.mockResolvedValue([
      {
        VotingSessionID: 10,
        groupId: 7,
        status: 'voting_phase',
        proposalEndsAt: new Date(now + 10 * 60 * 1000),
        votingEndsAt: new Date(now + 20 * 60 * 1000),
        createdAt: ago(12),
        group: { GroupID: 7, name: 'Pitlane' },
        initiator: { id: OTHER_ID, username: 'Ana' },
      },
    ]);
    mockPrisma.menuProposal.findMany.mockResolvedValue([
      {
        ProposalID: 20,
        proposedById: OTHER_ID,
        alternativeText: 'Empanadas',
        createdAt: ago(10),
        proposedBy: { id: OTHER_ID, username: 'Ana' },
        proposedMeal: null,
        menuEntry: {
          MenuEntryID: 3,
          groupId: 7,
          date: new Date('2026-11-29T00:00:00Z'),
          moment: 'dinner',
          group: { GroupID: 7, name: 'Pitlane' },
        },
      },
    ]);
    mockPrisma.groupInvitation.findMany.mockResolvedValue([
      {
        InvitationID: 30,
        groupId: 9,
        createdAt: ago(8),
        group: { GroupID: 9, name: 'Friends' },
        invitedBy: { id: OTHER_ID, username: 'Ana' },
      },
    ]);
    mockPrisma.userBadge.findMany.mockResolvedValue([
      {
        UserBadgeID: 40,
        badgeId: 2,
        earnedAt: ago(6),
        badge: {
          BadgeID: 2,
          name: 'Chef',
          description: 'Created and shared meals',
          badgeType: 'meal_creation',
        },
      },
    ]);
    mockPrisma.groupChallenge.findMany.mockResolvedValue([
      {
        ChallengeID: 50,
        groupId: 7,
        name: 'No Soda Week',
        createdById: OTHER_ID,
        createdAt: ago(5),
        group: { GroupID: 7, name: 'Pitlane' },
        createdBy: { id: OTHER_ID, username: 'Ana' },
      },
    ]);
    mockPrisma.consumption.findMany.mockResolvedValue([
      {
        ConsumptionID: 60,
        name: 'Chicken Bowl',
        type: 'individual',
        profileId: USER_ID,
        groupId: null,
        totalKcal: 520,
        recordedAt: ago(4),
        profile: { id: USER_ID, username: 'Ludmi' },
        group: null,
      },
    ]);
    mockPrisma.meal.findMany.mockResolvedValue([
      {
        MealID: 70,
        name: 'Pasta Primavera',
        description: 'Fresh vegetables pasta',
        createdAt: ago(2),
      },
    ]);
    mockPrisma.food.findMany.mockResolvedValue([
      {
        FoodID: 80,
        name: 'Quinoa',
        kCal: 120,
        createdAt: ago(1),
      },
    ]);

    const res = await request(app)
      .get('/notifications')
      .set('Authorization', makeToken())
      .expect(200);

    // Ensure menuProposal query excludes past-day menu entries (cannot be reviewed anymore)
    expect(mockPrisma.menuProposal.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: 'pending',
          menuEntry: expect.objectContaining({
            isActive: true,
            date: expect.objectContaining({ gte: expect.any(Date) }),
          }),
        }),
      }),
    );

    // Ensure food query filters by authenticated profileId, isActive, and createdAt window
    expect(mockPrisma.food.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          profileId: USER_ID,
          isActive: true,
          createdAt: expect.objectContaining({ gte: expect.any(Date) }),
        }),
      }),
    );

    const types = res.body.notifications.map((n) => n.type);
    expect(types).toEqual([
      'food_created',
      'meal_created',
      'consumption_logged',
      'challenge_created',
      'badge_unlocked',
      'group_invitation',
      'menu_proposal',
      'voting',
    ]);
    expect(res.body.counts).toEqual({
      total: 8,
      voting: 1,
      menuProposals: 1,
      invitations: 1,
      badges: 1,
      challenges: 1,
      consumptions: 1,
      meals: 1,
      foods: 1,
    });
  });

  test('notifies group members when a challenge is updated or removed', async () => {
    const now = Date.now();
    const ago = (mins) => new Date(now - mins * 60 * 1000);

    mockPrisma.groupMember.findMany.mockResolvedValue([{ groupId: 7 }]);
    mockPrisma.votingSession.findMany.mockResolvedValue([]);
    mockPrisma.menuProposal.findMany.mockResolvedValue([]);
    mockPrisma.groupInvitation.findMany.mockResolvedValue([]);
    mockPrisma.userBadge.findMany.mockResolvedValue([]);
    mockPrisma.consumption.findMany.mockResolvedValue([]);
    mockPrisma.meal.findMany.mockResolvedValue([]);
    mockPrisma.food.findMany.mockResolvedValue([]);
    mockPrisma.groupChallenge.findMany.mockResolvedValue([
      {
        ChallengeID: 51,
        groupId: 7,
        name: 'Semana sin harinas',
        isActive: true,
        targetPercentage: 75,
        createdById: OTHER_ID,
        createdAt: ago(180),
        updatedAt: ago(3),
        group: { GroupID: 7, name: 'Casa' },
        createdBy: { id: OTHER_ID, username: 'Ana' },
      },
      {
        ChallengeID: 52,
        groupId: 7,
        name: 'Old Challenge',
        isActive: false,
        targetPercentage: 100,
        createdById: OTHER_ID,
        createdAt: ago(240),
        updatedAt: ago(1),
        group: { GroupID: 7, name: 'Casa' },
        createdBy: { id: OTHER_ID, username: 'Ana' },
      },
    ]);

    const res = await request(app)
      .get('/notifications')
      .set('Authorization', makeToken())
      .expect(200);

    expect(res.body.counts.challenges).toBe(2);
    expect(res.body.notifications.map((n) => n.type)).toEqual([
      'challenge_deleted',
      'challenge_updated',
    ]);
    expect(res.body.notifications[0].href).toBe('/protected/groups/7/challenges');
    expect(res.body.notifications[1].href).toBe('/protected/groups/7/challenges?challengeId=51');
  });
});

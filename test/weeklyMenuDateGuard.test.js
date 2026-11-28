process.env.JWT_SECRET = 'unit-test-secret';
delete process.env.SUPABASE_URL;

const mockPrisma = {
  groupMember: { findUnique: jest.fn() },
  group: { findUnique: jest.fn() },
  meal: { findUnique: jest.fn() },
  groupMenuEntry: {
    upsert: jest.fn(),
    findUnique: jest.fn(),
    update: jest.fn(),
  },
  groupChallenge: {
    create: jest.fn(),
    findUnique: jest.fn(),
    update: jest.fn(),
  },
  groupChallengeCompletion: {
    groupBy: jest.fn(),
  },
  menuProposal: {
    create: jest.fn(),
    findUnique: jest.fn(),
  },
  $transaction: jest.fn(),
};

jest.mock('../lib/prisma', () => mockPrisma);

const jwt = require('jsonwebtoken');
const request = require('./helpers/inject');
const app = require('../index');
const { getArgentinaYMD } = require('../lib/timezone');

const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const adminToken = `Bearer ${jwt.sign(
  { aud: 'authenticated', sub: ADMIN_ID, role: 'authenticated' },
  process.env.JWT_SECRET,
  { algorithm: 'HS256' },
)}`;

function shiftYMD(ymd, deltaDays) {
  const dt = new Date(`${ymd}T00:00:00.000Z`);
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

describe('Weekly menu & challenge past-date guards + readable errors', () => {
  const todayYMD = getArgentinaYMD(new Date());
  const yesterdayYMD = shiftYMD(todayYMD, -1);
  const tomorrowYMD = shiftYMD(todayYMD, 1);

  beforeEach(() => {
    jest.clearAllMocks();
    mockPrisma.groupMember.findUnique.mockResolvedValue({ role: 'admin', isActive: true });
    mockPrisma.group.findUnique.mockResolvedValue({ GroupID: 1, createdBy: ADMIN_ID });
    mockPrisma.meal.findUnique.mockResolvedValue({ MealID: 5, name: 'Salad' });
    mockPrisma.groupChallengeCompletion.groupBy.mockResolvedValue([]);
  });

  test('POST /groups/:id/menu rejects past dates with 400 and readable message', async () => {
    const res = await request(app)
      .post('/groups/1/menu')
      .set('Authorization', adminToken)
      .send({ date: yesterdayYMD, moment: 'lunch', mealId: 5 })
      .expect(400);

    expect(res.body.code).toBe('PAST_MENU_DATE');
    expect(res.body.error).toBe('Past menu days cannot be modified');
    expect(mockPrisma.groupMenuEntry.upsert).not.toHaveBeenCalled();
  });

  test('POST /groups/:id/menu allows today and future dates', async () => {
    mockPrisma.groupMenuEntry.upsert.mockResolvedValue({
      MenuEntryID: 10,
      groupId: 1,
      date: new Date(`${todayYMD}T00:00:00.000Z`),
      moment: 'lunch',
      mealId: 5,
    });

    await request(app)
      .post('/groups/1/menu')
      .set('Authorization', adminToken)
      .send({ date: todayYMD, moment: 'lunch', mealId: 5 })
      .expect(201);

    await request(app)
      .post('/groups/1/menu')
      .set('Authorization', adminToken)
      .send({ date: tomorrowYMD, moment: 'dinner', mealId: 5 })
      .expect(201);

    expect(mockPrisma.groupMenuEntry.upsert).toHaveBeenCalledTimes(2);
  });

  test('PUT /menu/:entryId rejects modifying a past entry or moving an entry into the past', async () => {
    mockPrisma.groupMenuEntry.findUnique.mockResolvedValueOnce({
      MenuEntryID: 11,
      groupId: 1,
      date: new Date(`${yesterdayYMD}T00:00:00.000Z`),
      moment: 'lunch',
      mealId: 5,
    });
    const resPast = await request(app)
      .put('/menu/11')
      .set('Authorization', adminToken)
      .send({ mealId: 5 })
      .expect(400);
    expect(resPast.body.code).toBe('PAST_MENU_DATE');

    mockPrisma.groupMenuEntry.findUnique.mockResolvedValueOnce({
      MenuEntryID: 12,
      groupId: 1,
      date: new Date(`${tomorrowYMD}T00:00:00.000Z`),
      moment: 'lunch',
      mealId: 5,
    });
    const resMove = await request(app)
      .put('/menu/12')
      .set('Authorization', adminToken)
      .send({ date: yesterdayYMD })
      .expect(400);
    expect(resMove.body.code).toBe('PAST_MENU_DATE');
    expect(mockPrisma.groupMenuEntry.update).not.toHaveBeenCalled();
  });

  test('DELETE /menu/:entryId rejects deleting a past entry', async () => {
    mockPrisma.groupMenuEntry.findUnique.mockResolvedValue({
      MenuEntryID: 13,
      groupId: 1,
      date: new Date(`${yesterdayYMD}T00:00:00.000Z`),
      moment: 'dinner',
      mealId: 5,
    });

    const res = await request(app)
      .delete('/menu/13')
      .set('Authorization', adminToken)
      .expect(400);
    expect(res.body.code).toBe('PAST_MENU_DATE');
    expect(mockPrisma.groupMenuEntry.update).not.toHaveBeenCalled();
  });

  test('POST /menu/:entryId/proposals rejects proposals on past days', async () => {
    mockPrisma.groupMenuEntry.findUnique.mockResolvedValue({
      MenuEntryID: 14,
      groupId: 1,
      date: new Date(`${yesterdayYMD}T00:00:00.000Z`),
      moment: 'breakfast',
      mealId: 5,
    });

    const res = await request(app)
      .post('/menu/14/proposals')
      .set('Authorization', adminToken)
      .send({ proposedMealId: 5 })
      .expect(400);
    expect(res.body.code).toBe('PAST_MENU_DATE');
    expect(mockPrisma.menuProposal.create).not.toHaveBeenCalled();
  });

  test('PUT /menu-proposals/:proposalId/respond rejects responding to proposals on past days', async () => {
    mockPrisma.menuProposal.findUnique.mockResolvedValue({
      ProposalID: 20,
      menuEntryId: 14,
      status: 'pending',
      proposedMealId: 5,
      menuEntry: {
        MenuEntryID: 14,
        groupId: 1,
        date: new Date(`${yesterdayYMD}T00:00:00.000Z`),
      },
    });

    const res = await request(app)
      .put('/menu-proposals/20/respond')
      .set('Authorization', adminToken)
      .send({ status: 'accepted' })
      .expect(400);
    expect(res.body.code).toBe('PAST_MENU_DATE');
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
  });

  test('POST /groups/:id/challenges rejects past startDate and allows today onward', async () => {
    const pastRes = await request(app)
      .post('/groups/1/challenges')
      .set('Authorization', adminToken)
      .send({ name: 'Old challenge', startDate: yesterdayYMD, endDate: tomorrowYMD })
      .expect(400);

    expect(pastRes.body.code).toBe('PAST_CHALLENGE_DATE');
    expect(pastRes.body.error).toBe('Challenge dates cannot be in the past');
    expect(mockPrisma.groupChallenge.create).not.toHaveBeenCalled();

    mockPrisma.groupChallenge.create.mockResolvedValue({
      ChallengeID: 99,
      name: 'Fresh challenge',
      startDate: new Date(`${todayYMD}T00:00:00.000Z`),
      endDate: new Date(`${tomorrowYMD}T00:00:00.000Z`),
    });

    await request(app)
      .post('/groups/1/challenges')
      .set('Authorization', adminToken)
      .send({ name: 'Fresh challenge', startDate: todayYMD, endDate: tomorrowYMD })
      .expect(201);
  });

  test('PUT /challenges/:id allows editing active challenge metadata while blocking moving dates to the past', async () => {
    mockPrisma.groupChallenge.findUnique.mockResolvedValue({
      ChallengeID: 55,
      groupId: 1,
      name: 'Ongoing',
      description: null,
      pausedFoods: [],
      targetPercentage: 75,
      startDate: new Date(`${yesterdayYMD}T00:00:00.000Z`),
      endDate: new Date(`${tomorrowYMD}T00:00:00.000Z`),
    });
    mockPrisma.groupChallenge.update.mockResolvedValue({ ChallengeID: 55, name: 'Ongoing v2' });

    // Preserving original startDate while updating name is allowed
    await request(app)
      .put('/challenges/55')
      .set('Authorization', adminToken)
      .send({ name: 'Ongoing v2', startDate: yesterdayYMD, endDate: tomorrowYMD })
      .expect(200);

    // Moving endDate into the past is blocked
    const badEnd = await request(app)
      .put('/challenges/55')
      .set('Authorization', adminToken)
      .send({ endDate: yesterdayYMD })
      .expect(400);
    expect(badEnd.body.code).toBe('PAST_CHALLENGE_DATE');
  });
});

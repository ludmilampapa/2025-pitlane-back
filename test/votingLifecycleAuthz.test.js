process.env.JWT_SECRET = 'unit-test-secret';
delete process.env.SUPABASE_URL;

const mockPrisma = {
  profile: { findUnique: jest.fn() },
  group: { findFirst: jest.fn() },
  votingSession: { findUnique: jest.fn() },
};

jest.mock('../lib/prisma', () => mockPrisma);
jest.mock('../controllers/votingLib', () => ({
  startVotingPhase: jest.fn().mockResolvedValue({ VotingSessionID: 1, status: 'voting_phase' }),
  completeVotingSession: jest.fn().mockResolvedValue({ session: { VotingSessionID: 1, status: 'completed' } }),
  cleanupVotingSession: jest.fn().mockResolvedValue({ cleaned: true }),
  startVotingSession: jest.fn(),
  proposeMeal: jest.fn(),
  castVote: jest.fn(),
  undoVote: jest.fn(),
  forceCloseVotingSession: jest.fn(),
  getVotingSession: jest.fn(),
  getGroupActiveVotingSessions: jest.fn(),
  checkAndTransitionVotingSessions: jest.fn(),
  createGroupConsumptionFromVote: jest.fn(),
  confirmReadyForVoting: jest.fn(),
  confirmVotes: jest.fn(),
  getConfirmationStatus: jest.fn(),
}));

const jwt = require('jsonwebtoken');
const request = require('./helpers/inject');
const app = require('../index');

const HOST_ID = '11111111-1111-4111-8111-111111111111';
const MEMBER_ID = '22222222-2222-4222-8222-222222222222';
const GROUP_ADMIN_ID = '33333333-3333-4333-8333-333333333333';

const tokenFor = (sub) =>
  `Bearer ${jwt.sign(
    { aud: 'authenticated', sub, role: 'authenticated' },
    process.env.JWT_SECRET,
    { algorithm: 'HS256' },
  )}`;

describe('Voting lifecycle controller authorization (start-voting / complete / cleanup)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPrisma.profile.findUnique.mockResolvedValue({ role: 'user' });
  });

  function mockMembership(userId, role = 'member') {
    mockPrisma.group.findFirst.mockResolvedValue({
      createdBy: GROUP_ADMIN_ID,
      members: [{ role }],
    });
  }

  test('regular member cannot advance, complete, or clean up an active unexpired session', async () => {
    const future = new Date(Date.now() + 10 * 60 * 1000);
    mockMembership(MEMBER_ID, 'member');

    mockPrisma.votingSession.findUnique.mockResolvedValue({
      groupId: 1,
      initiatorId: HOST_ID,
      status: 'proposal_phase',
      proposalEndsAt: future,
      votingEndsAt: future,
    });
    await request(app)
      .post('/voting/sessions/1/start-voting')
      .set('Authorization', tokenFor(MEMBER_ID))
      .expect(403);

    mockPrisma.votingSession.findUnique.mockResolvedValue({
      groupId: 1,
      initiatorId: HOST_ID,
      status: 'voting_phase',
      proposalEndsAt: new Date(Date.now() - 60000),
      votingEndsAt: future,
    });
    await request(app)
      .post('/voting/sessions/1/complete')
      .set('Authorization', tokenFor(MEMBER_ID))
      .expect(403);

    await request(app)
      .post('/voting/sessions/1/cleanup')
      .set('Authorization', tokenFor(MEMBER_ID))
      .expect(403);
  });

  test('session host and group admin CAN advance, complete, and clean up early', async () => {
    const future = new Date(Date.now() + 10 * 60 * 1000);
    mockPrisma.votingSession.findUnique.mockResolvedValue({
      groupId: 1,
      initiatorId: HOST_ID,
      status: 'voting_phase',
      proposalEndsAt: future,
      votingEndsAt: future,
    });

    mockMembership(HOST_ID, 'member');
    await request(app)
      .post('/voting/sessions/1/complete')
      .set('Authorization', tokenFor(HOST_ID))
      .expect(200);

    mockMembership(GROUP_ADMIN_ID, 'admin');
    await request(app)
      .post('/voting/sessions/1/start-voting')
      .set('Authorization', tokenFor(GROUP_ADMIN_ID))
      .expect(200);

    await request(app)
      .post('/voting/sessions/1/cleanup')
      .set('Authorization', tokenFor(GROUP_ADMIN_ID))
      .expect(200);
  });

  test('regular member CAN trigger transition once timer has expired or cleanup once completed', async () => {
    const past = new Date(Date.now() - 5 * 60 * 1000);
    mockMembership(MEMBER_ID, 'member');

    mockPrisma.votingSession.findUnique.mockResolvedValue({
      groupId: 1,
      initiatorId: HOST_ID,
      status: 'voting_phase',
      proposalEndsAt: past,
      votingEndsAt: past,
    });
    await request(app)
      .post('/voting/sessions/1/complete')
      .set('Authorization', tokenFor(MEMBER_ID))
      .expect(200);

    mockPrisma.votingSession.findUnique.mockResolvedValue({
      groupId: 1,
      initiatorId: HOST_ID,
      status: 'completed',
      proposalEndsAt: past,
      votingEndsAt: past,
    });
    await request(app)
      .post('/voting/sessions/1/cleanup')
      .set('Authorization', tokenFor(MEMBER_ID))
      .expect(200);
  });
});

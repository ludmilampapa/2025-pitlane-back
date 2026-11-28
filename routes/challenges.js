const express = require('express');
const router = express.Router();
const lib = require('../controllers/groupChallengesLib');
const { requireIntParam } = require('../middleware/authz');
const { validateBody, str, oneOf } = require('../middleware/validate');

const challengeBodyRule = validateBody({
  name: str({ min: 1, max: 120 }),
  description: str({ max: 500 }),
  ruleText: str({ max: 300 }),
  targetPercentage: oneOf([50, 75, 100]),
});

const menuEntryBodyRule = validateBody({
  moment: oneOf(['breakfast', 'lunch', 'snack', 'dinner']),
  customMeal: str({ max: 120 }),
});

const proposalBodyRule = validateBody({
  alternativeText: str({ max: 200 }),
  reason: str({ max: 500 }),
});

const respondProposalBodyRule = validateBody({
  status: oneOf(['accepted', 'rejected'], { required: true }),
});

const ERROR_MESSAGES = {
  FORBIDDEN_MEMBERSHIP: 'You are not a member of this group',
  FORBIDDEN_ADMIN: 'Group admin permissions required',
  CHALLENGE_NOT_FOUND: 'Challenge not found',
  MENU_ENTRY_NOT_FOUND: 'Menu entry not found',
  PROPOSAL_NOT_FOUND: 'Proposal not found',
  MEAL_NOT_FOUND: 'Meal not found',
  CHALLENGE_LOCKED: 'Completed or finished challenges cannot be modified',
  INVALID_CHALLENGE_DATA: 'Invalid challenge data',
  INVALID_CHALLENGE_DATES: 'End date must be on or after start date',
  INVALID_CHALLENGE_TARGET: 'Target percentage must be 50, 75, or 100',
  INVALID_TARGET_PERCENTAGE: 'Target percentage must be 50, 75, or 100',
  INVALID_AUTO_TRACKED_CHALLENGE: 'This challenge is tracked automatically from your logged meals',
  INVALID_DATE: 'Invalid calendar date',
  INVALID_MENU_DATA: 'Date and meal moment are required',
  INVALID_MENU_MOMENT: 'Invalid meal moment',
  INVALID_MENU_MEAL: 'A valid meal is required',
  INVALID_PROPOSAL: 'A valid proposed meal is required',
  INVALID_PROPOSAL_STATUS: 'Status must be accepted or rejected',
  DATE_OUT_OF_CHALLENGE: 'Date is outside the challenge period',
  PROPOSAL_ALREADY_RESOLVED: 'This proposal has already been resolved',
  PAST_MENU_DATE: 'Past menu days cannot be modified',
  PAST_CHALLENGE_DATE: 'Challenge dates cannot be in the past',
};

function errorStatus(error) {
  if (['FORBIDDEN_MEMBERSHIP', 'FORBIDDEN_ADMIN'].includes(error.message)) return 403;
  if (['CHALLENGE_NOT_FOUND', 'MENU_ENTRY_NOT_FOUND', 'PROPOSAL_NOT_FOUND', 'MEAL_NOT_FOUND'].includes(error.message)) return 404;
  if (error.message === 'CHALLENGE_LOCKED') return 409;
  if (
    error.message.startsWith('INVALID') ||
    error.message === 'DATE_OUT_OF_CHALLENGE' ||
    error.message === 'PROPOSAL_ALREADY_RESOLVED' ||
    error.message === 'PAST_MENU_DATE' ||
    error.message === 'PAST_CHALLENGE_DATE'
  ) return 400;
  return 500;
}

function sendError(res, error) {
  const status = errorStatus(error);
  const code = error?.message || 'INTERNAL_ERROR';
  const message = ERROR_MESSAGES[code] || code;
  return res.status(status).json({ error: message, code });
}

// Always derive the acting user from the verified JWT payload (req.user.sub)
function actorId(req) {
  return req.user?.sub;
}

router.get('/challenges/active-paused', async (req, res) => {
  try { res.json(await lib.listActivePausedChallenges(actorId(req), req.query.date)); }
  catch (error) { sendError(res, error); }
});

router.get('/groups/:groupId/challenges', requireIntParam('groupId'), async (req, res) => {
  try { res.json(await lib.listChallenges(req.params.groupId, actorId(req))); }
  catch (error) { sendError(res, error); }
});

router.post('/groups/:groupId/challenges', requireIntParam('groupId'), challengeBodyRule, async (req, res) => {
  try { res.status(201).json(await lib.createChallenge(req.params.groupId, actorId(req), req.body)); }
  catch (error) { sendError(res, error); }
});

router.put('/challenges/:challengeId', requireIntParam('challengeId'), challengeBodyRule, async (req, res) => {
  try { res.json(await lib.updateChallenge(req.params.challengeId, actorId(req), req.body)); }
  catch (error) { sendError(res, error); }
});

router.delete('/challenges/:challengeId', requireIntParam('challengeId'), async (req, res) => {
  try { res.json(await lib.deleteChallenge(req.params.challengeId, actorId(req))); }
  catch (error) { sendError(res, error); }
});

router.post('/challenges/:challengeId/completions', requireIntParam('challengeId'), async (req, res) => {
  try { res.json(await lib.setCompletion(req.params.challengeId, actorId(req), req.body.date, req.body.completed)); }
  catch (error) { sendError(res, error); }
});

router.get('/challenges/:challengeId/progress/:profileId', requireIntParam('challengeId'), async (req, res) => {
  try { res.json(await lib.getChallengeProgress(req.params.challengeId, actorId(req), req.query.date)); }
  catch (error) { sendError(res, error); }
});

router.get('/challenges/:challengeId/ranking/:requesterId', requireIntParam('challengeId'), async (req, res) => {
  try { res.json(await lib.getChallengeRanking(req.params.challengeId, actorId(req))); }
  catch (error) { sendError(res, error); }
});

router.get('/groups/:groupId/menu', requireIntParam('groupId'), async (req, res) => {
  try { res.json(await lib.listMenu(req.params.groupId, actorId(req), req.query.weekStart)); }
  catch (error) { sendError(res, error); }
});

router.post('/groups/:groupId/menu', requireIntParam('groupId'), menuEntryBodyRule, async (req, res) => {
  try { res.status(201).json(await lib.createMenuEntry(req.params.groupId, actorId(req), req.body)); }
  catch (error) { sendError(res, error); }
});

router.put('/menu/:entryId', requireIntParam('entryId'), menuEntryBodyRule, async (req, res) => {
  try { res.json(await lib.updateMenuEntry(req.params.entryId, actorId(req), req.body)); }
  catch (error) { sendError(res, error); }
});

router.delete('/menu/:entryId', requireIntParam('entryId'), async (req, res) => {
  try { res.json(await lib.deleteMenuEntry(req.params.entryId, actorId(req))); }
  catch (error) { sendError(res, error); }
});

router.get('/menu/:entryId/proposals', requireIntParam('entryId'), async (req, res) => {
  try { res.json(await lib.listProposals(req.params.entryId, actorId(req))); }
  catch (error) { sendError(res, error); }
});

router.post('/menu/:entryId/proposals', requireIntParam('entryId'), proposalBodyRule, async (req, res) => {
  try { res.status(201).json(await lib.createProposal(req.params.entryId, actorId(req), req.body)); }
  catch (error) { sendError(res, error); }
});

router.put('/menu-proposals/:proposalId/respond', requireIntParam('proposalId'), respondProposalBodyRule, async (req, res) => {
  try { res.json(await lib.respondProposal(req.params.proposalId, actorId(req), req.body.status)); }
  catch (error) { sendError(res, error); }
});

module.exports = router;

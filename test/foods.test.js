process.env.JWT_SECRET = 'unit-test-secret';
delete process.env.SUPABASE_URL;

jest.mock('../lib/prisma', () => ({
  profile: { findUnique: jest.fn() },
  food: { findUnique: jest.fn() },
}));
jest.mock('../controllers/foodsLib');

const express = require('express');
const jwt = require('jsonwebtoken');
const request = require('./helpers/inject');
const prisma = require('../lib/prisma');
const foodsLib = require('../controllers/foodsLib');
const routes = require('../routes');

const USER_ID = '11111111-1111-4111-8111-111111111111';
const userToken = `Bearer ${jwt.sign(
  { aud: 'authenticated', sub: USER_ID, role: 'authenticated' },
  process.env.JWT_SECRET,
  { algorithm: 'HS256' }
)}`;

const app = express();
app.use(express.json());
app.use('/', routes);

beforeEach(() => {
  jest.clearAllMocks();
  prisma.profile.findUnique.mockResolvedValue({ role: 'user' });
});

describe('Foods API', () => {
  it('GET /foods requires auth and returns an array for authenticated users', async () => {
    const unauth = await request(app).get('/foods');
    expect(unauth.statusCode).toBe(401);

    foodsLib.getAllFoods.mockResolvedValue([{ FoodID: 1, name: 'Apple', kCal: 95 }]);
    const res = await request(app).get('/foods').set('Authorization', userToken);
    expect(res.statusCode).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
  });

  it('POST /foods/by-preference-and-restriction returns an array', async () => {
    foodsLib.getFoodsByPreferenceAndRestriction.mockResolvedValue([{ FoodID: 2, name: 'Quinoa', kCal: 120 }]);
    const res = await request(app)
      .post('/foods/by-preference-and-restriction')
      .set('Authorization', userToken)
      .send({ preferenceId: 1, restrictionId: 1 });
    expect(res.statusCode).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
  });

  it('GET /foods/recommended/:profileId returns array for self', async () => {
    foodsLib.getRecommendedFoodsForProfile.mockResolvedValue([{ FoodID: 3, name: 'Avocado', kCal: 160 }]);
    const res = await request(app)
      .get(`/foods/recommended/${USER_ID}`)
      .set('Authorization', userToken);
    expect(res.statusCode).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
  });

  it('POST /foods rejects client-supplied createdAt and creates food cleanly otherwise', async () => {
    const forged = await request(app)
      .post('/foods')
      .set('Authorization', userToken)
      .send({ name: 'Oats', kCal: 150, createdAt: '2020-01-01T00:00:00Z' });
    expect(forged.statusCode).toBe(400);
    expect(forged.body.error).toMatch(/createdAt/i);
    expect(foodsLib.createFood).not.toHaveBeenCalled();

    foodsLib.createFood.mockResolvedValue({
      FoodID: 10,
      name: 'Oats',
      kCal: 150,
      profileId: USER_ID,
      createdAt: new Date().toISOString(),
    });
    const ok = await request(app)
      .post('/foods')
      .set('Authorization', userToken)
      .send({ name: 'Oats', kCal: 150, preferences: [1], dietaryRestrictions: [2] });
    expect(ok.statusCode).toBe(201);
    expect(ok.body.createdAt).toBeDefined();
  });

  it('PUT /foods/:id rejects client-supplied createdAt', async () => {
    prisma.food.findUnique.mockResolvedValue({ profileId: USER_ID });
    const res = await request(app)
      .put('/foods/10')
      .set('Authorization', userToken)
      .send({ name: 'Rolled Oats', createdAt: '2020-01-01T00:00:00Z' });
    expect(res.statusCode).toBe(400);
    expect(res.body.error).toMatch(/createdAt/i);
    expect(foodsLib.updateFood).not.toHaveBeenCalled();
  });

  it('PUT /foods/:id accepts uploaded data:image icon and hasNoRestrictions while rejecting unsafe URLs', async () => {
    prisma.food.findUnique.mockResolvedValue({ profileId: USER_ID });

    const unsafe = await request(app)
      .put('/foods/10')
      .set('Authorization', userToken)
      .send({ name: 'Cola', kCal: 150, svgLink: 'javascript:alert(1)' });
    expect(unsafe.statusCode).toBe(400);
    expect(foodsLib.updateFood).not.toHaveBeenCalled();

    const dataUri = `data:image/webp;base64,${'A'.repeat(1200)}`;
    foodsLib.updateFood.mockResolvedValue({
      FoodID: 10,
      name: 'Cola',
      kCal: 150,
      svgLink: dataUri,
    });
    const ok = await request(app)
      .put('/foods/10')
      .set('Authorization', userToken)
      .send({ name: 'Cola', kCal: 150, svgLink: dataUri, hasNoRestrictions: true, dietaryRestrictions: [] });
    expect(ok.statusCode).toBe(200);
    expect(foodsLib.updateFood).toHaveBeenCalledWith(
      '10',
      expect.objectContaining({
        name: 'Cola',
        kCal: 150,
        svgLink: dataUri,
        hasNoRestrictions: true,
      })
    );
  });
});

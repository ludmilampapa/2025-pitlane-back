const { resolveTieBreaker } = require('../controllers/votingLib');

describe('Voting deterministic tie-breaker (restrictions > preferences > first proposed)', () => {
  const glutenFree = { DietaryRestrictionID: 1, name: 'Gluten Free' };
  const vegan = { DietaryRestrictionID: 2, name: 'Vegan' };
  const everyone = { DietaryRestrictionID: 0, name: 'For Everyone' };

  const prefItalian = { PreferenceID: 10, name: 'Italian' };
  const prefHealthy = { PreferenceID: 20, name: 'Healthy' };
  const prefFastFood = { PreferenceID: 30, name: 'Fast Food' };

  function makeProposal(id, name, proposedAt, { restrictions = [everyone], preferences = [] } = {}) {
    return {
      MealProposalID: id,
      mealId: id * 100,
      proposedAt,
      voteCount: 3,
      meal: {
        MealID: id * 100,
        name,
        mealFoods: [
          {
            food: {
              name,
              dietaryRestrictions: restrictions,
              preferences,
            },
          },
        ],
      },
    };
  }

  test('1. Dietary restrictions outrank group preferences and proposal order', () => {
    const members = [
      { id: 'u1', DietaryRestriction: [glutenFree], Preference: [prefItalian, prefFastFood] },
      { id: 'u2', DietaryRestriction: [], Preference: [prefItalian, prefFastFood] },
    ];

    // Proposal 1 was loaded FIRST and matches ALL preferences of both members, but contains gluten
    const p1 = makeProposal(1, 'Wheat Pizza', '2026-11-28T12:00:00Z', {
      restrictions: [],
      preferences: [prefItalian, prefFastFood],
    });
    // Proposal 2 was loaded SECOND and matches 0 preferences, but respects Gluten Free
    const p2 = makeProposal(2, 'Quinoa Salad', '2026-11-28T12:05:00Z', {
      restrictions: [glutenFree],
      preferences: [],
    });

    const result = resolveTieBreaker([p1, p2], members);
    expect(result.winnerProposal.MealProposalID).toBe(2);
    expect(result.tieBreakerReason).toBe('dietary_restrictions');
  });

  test('2. When none is 100% compatible with all group restrictions, wins the one satisfying more restricted members', () => {
    const members = [
      { id: 'u1', DietaryRestriction: [glutenFree], Preference: [] },
      { id: 'u2', DietaryRestriction: [glutenFree], Preference: [] },
      { id: 'u3', DietaryRestriction: [vegan], Preference: [prefItalian] },
    ];

    // Satisfies u3 (1 restricted member) + preference
    const p1 = makeProposal(1, 'Vegan Pasta', '2026-11-28T12:00:00Z', {
      restrictions: [vegan],
      preferences: [prefItalian],
    });
    // Satisfies u1 and u2 (2 restricted members)
    const p2 = makeProposal(2, 'Grilled Chicken', '2026-11-28T12:05:00Z', {
      restrictions: [glutenFree],
      preferences: [],
    });

    const result = resolveTieBreaker([p1, p2], members);
    expect(result.winnerProposal.MealProposalID).toBe(2);
    expect(result.tieBreakerReason).toBe('dietary_restrictions');
  });

  test('3. When restrictions are tied, wins the meal matching more distinct group members preferences', () => {
    const members = [
      { id: 'u1', DietaryRestriction: [glutenFree], Preference: [prefHealthy, prefItalian] },
      { id: 'u2', DietaryRestriction: [], Preference: [prefHealthy] },
      { id: 'u3', DietaryRestriction: [], Preference: [prefFastFood] },
    ];

    // Loaded first, matches 2 prefs of u1 only (1 distinct member)
    const p1 = makeProposal(1, 'Gluten-Free Risotto', '2026-11-28T12:00:00Z', {
      restrictions: [glutenFree],
      preferences: [prefItalian],
    });
    // Loaded second, matches u1 + u2 (2 distinct members)
    const p2 = makeProposal(2, 'Fresh Bowl', '2026-11-28T12:04:00Z', {
      restrictions: [glutenFree],
      preferences: [prefHealthy],
    });

    const result = resolveTieBreaker([p1, p2], members);
    expect(result.winnerProposal.MealProposalID).toBe(2);
    expect(result.tieBreakerReason).toBe('group_preferences');
  });

  test('4. When distinct matched members tie, total preference hits across the group breaks the tie', () => {
    const members = [
      { id: 'u1', DietaryRestriction: [], Preference: [prefHealthy, prefItalian] },
      { id: 'u2', DietaryRestriction: [], Preference: [prefHealthy] },
    ];

    // Matches 2 members (u1 + u2), total 2 hits
    const p1 = makeProposal(1, 'Green Salad', '2026-11-28T12:00:00Z', {
      preferences: [prefHealthy],
    });
    // Matches 2 members (u1 x2 + u2 x1), total 3 hits
    const p2 = makeProposal(2, 'Caprese Bowl', '2026-11-28T12:03:00Z', {
      preferences: [prefHealthy, prefItalian],
    });

    const result = resolveTieBreaker([p1, p2], members);
    expect(result.winnerProposal.MealProposalID).toBe(2);
    expect(result.tieBreakerReason).toBe('group_preferences');
  });

  test('5. When restrictions and preferences are completely tied, the first proposal loaded wins', () => {
    const members = [
      { id: 'u1', DietaryRestriction: [glutenFree], Preference: [prefHealthy] },
      { id: 'u2', DietaryRestriction: [], Preference: [prefHealthy] },
    ];

    const pLater = makeProposal(10, 'Bowl B', '2026-11-28T12:08:00Z', {
      restrictions: [glutenFree],
      preferences: [prefHealthy],
    });
    const pEarlier = makeProposal(11, 'Bowl A', '2026-11-28T12:02:00Z', {
      restrictions: [glutenFree],
      preferences: [prefHealthy],
    });

    const result = resolveTieBreaker([pLater, pEarlier], members);
    expect(result.winnerProposal.MealProposalID).toBe(11);
    expect(result.tieBreakerReason).toBe('first_proposed');
  });

  test('6. Single proposal returns immediately without tieBreakerReason', () => {
    const p1 = makeProposal(1, 'Tacos', '2026-11-28T12:00:00Z');
    const result = resolveTieBreaker([p1], []);
    expect(result.winnerProposal.MealProposalID).toBe(1);
    expect(result.tieBreakerReason).toBeNull();
  });
});

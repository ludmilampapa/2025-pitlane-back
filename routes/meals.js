const express = require('express');
const router = express.Router();
const mealsLib = require('../controllers/mealsLib');
const BadgesLibrary = require('../controllers/badgesLib');

// GET /meals/all - Get all meals from all users with profile information
router.get('/all', async (req, res) => {
    try {
        const meals = await mealsLib.getAllMealsWithProfiles();
        res.json(meals);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// GET /meals/user - Get all meals created by a specific user (using profileId from query)
router.get('/user', async (req, res) => {
    try {
        const { profileId } = req.query;
        
        if (!profileId) {
            return res.status(400).json({ error: 'profileId query parameter is required' });
        }

        // profileId should be a UUID string, no conversion needed
        if (typeof profileId !== 'string' || profileId.trim() === '') {
            return res.status(400).json({ error: 'Invalid profileId format' });
        }
        
        const meals = await mealsLib.getMeals(profileId);
        
        res.json(meals || []);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// GET /meals - Get all meals or filter by profile
router.get('/', async (req, res) => {
    try {
        const { profileId } = req.query;
        const meals = await mealsLib.getMeals(profileId);
        res.json(meals);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// GET /meals/recommended/:profileId - Get recommended meals for a profile
router.get('/recommended/:profileId', async (req, res) => {
    try {
        const meals = await mealsLib.getRecommendedMealsForProfile(req.params.profileId);
        if (meals === null) return res.status(404).json({ error: 'Profile not found' });
        res.json(meals);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// GET /meals/:id - Get a specific meal by ID
router.get('/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const meal = await mealsLib.getMealById(parseInt(id));
        if (!meal) {
            return res.status(404).json({ error: 'Meal not found' });
        }
        res.json(meal);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// POST /meals - Create a new meal
router.post('/', async (req, res) => {
    try {
        
        const { name, description, profileId, foodIds, mealFoods, svgLink } = req.body;
        
        
        // Support both new format (mealFoods with quantities) and old format (foodIds)
        const mealData = mealFoods || foodIds;
        
        
        if (!name || typeof name !== 'string' || !name.trim() || !profileId || !mealData || !Array.isArray(mealData) || mealData.length === 0) {
            
            return res.status(400).json({ 
                error: 'Name, profileId, and at least one food item are required. Use either "mealFoods" (with quantities) or "foodIds" (legacy format).' 
            });
        }

        if (Array.isArray(mealFoods)) {
            const hasInvalidItem = mealFoods.some(
                (item) => !item || !Number.isInteger(Number(item.foodId)) || Number(item.foodId) <= 0 ||
                    (item.quantity !== undefined && (!Number.isFinite(Number(item.quantity)) || Number(item.quantity) <= 0))
            );
            if (hasInvalidItem) {
                return res.status(400).json({ error: 'Each mealFood must have a valid foodId and a positive quantity' });
            }
        }

        const meal = await mealsLib.createMeal(name.trim(), description, profileId, mealData, svgLink);
        
        // Award badge for creating a meal
        try {
            const badgeResult = await BadgesLibrary.checkAndAwardBadges(profileId, 'meal_created');
            if (badgeResult.success && badgeResult.newlyEarnedBadges.length > 0) {
                meal.newBadges = badgeResult.newlyEarnedBadges;
            }
        } catch (badgeError) {
            console.error('Error awarding meal creation badge:', badgeError);
            // Don't fail the meal creation if badge awarding fails
        }
        
        res.status(201).json(meal);
    } catch (error) {
        console.error('Error in meal creation:', error);
        res.status(500).json({ error: error.message });
    }
});

// PUT /meals/:id - Update a meal
router.put('/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const { name, description, foodIds, mealFoods } = req.body;
        
        // Use mealFoods if provided (new format with quantities), otherwise fallback to foodIds
        const updateData = mealFoods || foodIds;
        
        const meal = await mealsLib.updateMeal(parseInt(id), name, description, updateData);
        if (!meal) {
            return res.status(404).json({ error: 'Meal not found' });
        }
        res.json(meal);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// DELETE /meals/:id - Delete a meal
router.delete('/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const deleted = await mealsLib.deleteMeal(parseInt(id));
        if (!deleted) {
            return res.status(404).json({ error: 'Meal not found' });
        }
        res.status(204).send();
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

module.exports = router;
const express = require('express');
const router = express.Router();
const prisma = require('../lib/prisma');
const { argentinaDateToUtcMidnight, getArgentinaYMD } = require('../lib/timezone');

/**
 * GET /notifications
 * Returns live inbox notifications for the authenticated user (last 60 minutes):
 *  - Active group voting sessions (proposal_phase / voting_phase)
 *  - Pending weekly menu change proposals in the user's groups
 *  - Pending group invitations for the user
 *  - Newly unlocked badges for the user
 *  - Newly created group challenges in the user's groups
 *  - Recently logged consumptions (individual or in the user's groups)
 *  - Newly created meals by the user
 *  - Newly created foods by the user
 */
router.get('/', async (req, res) => {
  try {
    const userId = req.user?.sub;
    if (!userId) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const memberships = await prisma.groupMember.findMany({
      where: { profileId: userId, isActive: true },
      select: { groupId: true },
    });
    const groupIds = memberships.map((m) => m.groupId);
    const now = new Date();
    const oneHourAgo = new Date(now.getTime() - 60 * 60 * 1000);
    const todayStartUtc = argentinaDateToUtcMidnight(getArgentinaYMD(now));

    const [
      activeVotes,
      pendingMenuProposals,
      pendingInvitations,
      unlockedBadges,
      recentChallenges,
      recentConsumptions,
      recentMeals,
      recentFoods,
    ] = await Promise.all([
      groupIds.length > 0
        ? prisma.votingSession.findMany({
            where: {
              groupId: { in: groupIds },
              status: { in: ['proposal_phase', 'voting_phase'] },
              createdAt: { gte: oneHourAgo },
            },
            include: {
              group: { select: { GroupID: true, name: true } },
              initiator: { select: { id: true, username: true } },
            },
            orderBy: { createdAt: 'desc' },
            take: 15,
          })
        : Promise.resolve([]),

      groupIds.length > 0
        ? prisma.menuProposal.findMany({
            where: {
              status: 'pending',
              createdAt: { gte: oneHourAgo },
              menuEntry: {
                groupId: { in: groupIds },
                isActive: true,
                date: { gte: todayStartUtc },
              },
            },
            include: {
              proposedBy: { select: { id: true, username: true } },
              proposedMeal: { select: { MealID: true, name: true } },
              menuEntry: {
                select: {
                  MenuEntryID: true,
                  groupId: true,
                  date: true,
                  moment: true,
                  group: { select: { GroupID: true, name: true } },
                },
              },
            },
            orderBy: { createdAt: 'desc' },
            take: 20,
          })
        : Promise.resolve([]),

      prisma.groupInvitation.findMany({
        where: {
          invitedUserId: userId,
          status: 'pending',
          createdAt: { gte: oneHourAgo },
        },
        include: {
          group: { select: { GroupID: true, name: true } },
          invitedBy: { select: { id: true, username: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 15,
      }),

      prisma.userBadge.findMany({
        where: {
          profileId: userId,
          isCompleted: true,
          earnedAt: { gte: oneHourAgo },
        },
        include: {
          badge: {
            select: {
              BadgeID: true,
              name: true,
              description: true,
              badgeType: true,
            },
          },
        },
        orderBy: { earnedAt: 'desc' },
        take: 15,
      }),

      groupIds.length > 0
        ? prisma.groupChallenge.findMany({
            where: {
              groupId: { in: groupIds },
              OR: [
                { isActive: true, createdAt: { gte: oneHourAgo } },
                { updatedAt: { gte: oneHourAgo } },
              ],
            },
            include: {
              group: { select: { GroupID: true, name: true } },
              createdBy: { select: { id: true, username: true } },
            },
            orderBy: { updatedAt: 'desc' },
            take: 15,
          })
        : Promise.resolve([]),

      prisma.consumption.findMany({
        where: {
          isActive: true,
          recordedAt: { gte: oneHourAgo },
          OR: [
            { profileId: userId },
            ...(groupIds.length > 0 ? [{ groupId: { in: groupIds } }] : []),
          ],
        },
        include: {
          profile: { select: { id: true, username: true } },
          group: { select: { GroupID: true, name: true } },
        },
        orderBy: { recordedAt: 'desc' },
        take: 15,
      }),

      prisma.meal.findMany({
        where: {
          profileId: userId,
          createdAt: { gte: oneHourAgo },
        },
        select: {
          MealID: true,
          name: true,
          description: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'desc' },
        take: 15,
      }),

      prisma.food.findMany({
        where: {
          profileId: userId,
          isActive: true,
          createdAt: { gte: oneHourAgo },
        },
        select: {
          FoodID: true,
          name: true,
          kCal: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'desc' },
        take: 15,
      }),
    ]);

    const notifications = [];

    for (const session of activeVotes) {
      const endRef =
        session.status === 'proposal_phase' ? session.proposalEndsAt : session.votingEndsAt;
      if (endRef && now.getTime() > new Date(endRef).getTime()) {
        continue;
      }

      const phaseLabel =
        session.status === 'proposal_phase' ? 'Proposal phase' : 'Voting phase';
      notifications.push({
        id: `voting-${session.VotingSessionID}-${session.status}`,
        type: 'voting',
        groupId: session.groupId,
        groupName: session.group?.name || 'Group',
        title: `Live vote in ${session.group?.name || 'your group'}`,
        description: `${session.initiator?.username || 'A member'} started a voting session (${phaseLabel}).`,
        href: `/protected/groups/${session.groupId}/voting`,
        createdAt: session.createdAt,
        meta: {
          votingSessionId: session.VotingSessionID,
          status: session.status,
        },
      });
    }

    for (const proposal of pendingMenuProposals) {
      const groupName = proposal.menuEntry?.group?.name || 'your group';
      const mealName =
        proposal.proposedMeal?.name || proposal.alternativeText || 'a menu change';
      const dateStr = proposal.menuEntry?.date
        ? new Date(proposal.menuEntry.date).toLocaleDateString('en-US', {
            weekday: 'short',
            month: 'short',
            day: 'numeric',
            timeZone: 'UTC',
          })
        : '';
      const momentLabel = proposal.menuEntry?.moment || 'meal';

      notifications.push({
        id: `menu-proposal-${proposal.ProposalID}`,
        type: 'menu_proposal',
        groupId: proposal.menuEntry?.groupId,
        groupName,
        title: `Menu change proposal in ${groupName}`,
        description: `${proposal.proposedBy?.username || 'A member'} proposed "${mealName}" for ${dateStr} (${momentLabel}).`,
        href: `/protected/groups/${proposal.menuEntry?.groupId}/menu`,
        createdAt: proposal.createdAt,
        meta: {
          proposalId: proposal.ProposalID,
          proposedById: proposal.proposedById,
        },
      });
    }

    for (const inv of pendingInvitations) {
      const groupName = inv.group?.name || 'a group';
      notifications.push({
        id: `invitation-${inv.InvitationID}`,
        type: 'group_invitation',
        groupId: inv.groupId,
        groupName,
        title: `Invitation to join ${groupName}`,
        description: `${inv.invitedBy?.username || 'Someone'} invited you to join ${groupName}.`,
        href: '/protected/groups',
        createdAt: inv.createdAt,
        meta: {
          invitationId: inv.InvitationID,
        },
      });
    }

    for (const ub of unlockedBadges) {
      const badgeName = ub.badge?.name || 'New Badge';
      notifications.push({
        id: `badge-${ub.UserBadgeID}`,
        type: 'badge_unlocked',
        groupName: 'Achievements',
        title: `Badge unlocked: ${badgeName}`,
        description: ub.badge?.description || 'You earned a new achievement badge!',
        href: '/protected/history',
        createdAt: ub.earnedAt,
        meta: {
          badgeId: ub.badgeId,
          badgeType: ub.badge?.badgeType,
        },
      });
    }

    for (const challenge of recentChallenges) {
      const groupName = challenge.group?.name || 'your group';
      const createdMs = new Date(challenge.createdAt).getTime();
      const updatedMs = challenge.updatedAt ? new Date(challenge.updatedAt).getTime() : createdMs;
      const isDeleted = challenge.isActive === false;
      const isUpdated = !isDeleted && Number.isFinite(updatedMs) && Number.isFinite(createdMs) && updatedMs - createdMs > 5000;

      if (isDeleted) {
        notifications.push({
          id: `challenge-deleted-${challenge.ChallengeID}-${updatedMs}`,
          type: 'challenge_deleted',
          groupId: challenge.groupId,
          groupName,
          title: `Challenge removed in ${groupName}`,
          description: `"${challenge.name}" was removed from ${groupName}.`,
          href: `/protected/groups/${challenge.groupId}/challenges`,
          createdAt: challenge.updatedAt || challenge.createdAt,
          meta: {
            challengeId: challenge.ChallengeID,
          },
        });
      } else if (isUpdated) {
        const goalLabel = challenge.targetPercentage ? ` (Goal: ${challenge.targetPercentage}%)` : '';
        notifications.push({
          id: `challenge-updated-${challenge.ChallengeID}-${updatedMs}`,
          type: 'challenge_updated',
          groupId: challenge.groupId,
          groupName,
          title: `Challenge updated in ${groupName}`,
          description: `"${challenge.name}" was updated in ${groupName}${goalLabel}.`,
          href: `/protected/groups/${challenge.groupId}/challenges?challengeId=${challenge.ChallengeID}`,
          createdAt: challenge.updatedAt,
          meta: {
            challengeId: challenge.ChallengeID,
          },
        });
      } else {
        const creatorName =
          challenge.createdById === userId
            ? 'You'
            : challenge.createdBy?.username || 'A member';
        notifications.push({
          id: `challenge-${challenge.ChallengeID}`,
          type: 'challenge_created',
          groupId: challenge.groupId,
          groupName,
          title: `New challenge in ${groupName}`,
          description: `${creatorName} created "${challenge.name}".`,
          href: `/protected/groups/${challenge.groupId}/challenges?challengeId=${challenge.ChallengeID}`,
          createdAt: challenge.createdAt,
          meta: {
            challengeId: challenge.ChallengeID,
          },
        });
      }
    }

    for (const c of recentConsumptions) {
      const isGroup = Boolean(c.groupId);
      const groupName = c.group?.name || (isGroup ? 'Group' : 'Personal');
      const actor = c.profileId === userId ? 'You' : c.profile?.username || 'A member';
      const kcalSuffix = c.totalKcal > 0 ? ` (${c.totalKcal} kcal)` : '';
      notifications.push({
        id: `consumption-${c.ConsumptionID}`,
        type: 'consumption_logged',
        groupId: c.groupId || undefined,
        groupName,
        title: isGroup ? `Group consumption in ${groupName}` : 'Consumption logged',
        description: `${actor} logged "${c.name}"${kcalSuffix}.`,
        href: isGroup ? `/protected/groups/${c.groupId}/history` : '/protected/history',
        createdAt: c.recordedAt,
        meta: {
          consumptionId: c.ConsumptionID,
          totalKcal: c.totalKcal,
          consumptionType: c.type,
        },
      });
    }

    for (const meal of recentMeals) {
      notifications.push({
        id: `meal-${meal.MealID}`,
        type: 'meal_created',
        groupName: 'Meals',
        title: `Meal created: ${meal.name}`,
        description:
          meal.description || 'Your new meal is now available to log or propose in groups.',
        href: '/protected/meals',
        createdAt: meal.createdAt,
        meta: {
          mealId: meal.MealID,
        },
      });
    }

    for (const food of recentFoods) {
      const kcalSuffix = food.kCal > 0 ? ` (${food.kCal} kcal)` : '';
      notifications.push({
        id: `food-${food.FoodID}`,
        type: 'food_created',
        groupName: 'Foods',
        title: `Food created: ${food.name}`,
        description: `Added "${food.name}"${kcalSuffix} to the food catalog.`,
        href: '/protected/foods',
        createdAt: food.createdAt,
        meta: {
          foodId: food.FoodID,
          kCal: food.kCal,
        },
      });
    }

    notifications.sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );

    const counts = {
      total: notifications.length,
      voting: notifications.filter((n) => n.type === 'voting').length,
      menuProposals: notifications.filter((n) => n.type === 'menu_proposal').length,
      invitations: notifications.filter((n) => n.type === 'group_invitation').length,
      badges: notifications.filter((n) => n.type === 'badge_unlocked').length,
      challenges: notifications.filter(
        (n) =>
          n.type === 'challenge_created' ||
          n.type === 'challenge_updated' ||
          n.type === 'challenge_deleted',
      ).length,
      consumptions: notifications.filter((n) => n.type === 'consumption_logged').length,
      meals: notifications.filter((n) => n.type === 'meal_created').length,
      foods: notifications.filter((n) => n.type === 'food_created').length,
    };

    return res.json({ notifications, counts });
  } catch (err) {
    console.error('Error fetching notifications:', err);
    return res.status(500).json({ error: 'Failed to load notifications' });
  }
});

module.exports = router;

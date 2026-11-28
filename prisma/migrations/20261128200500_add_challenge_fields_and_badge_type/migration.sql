-- Add challenge_completed value to BadgeType enum
ALTER TYPE "public"."BadgeType" ADD VALUE IF NOT EXISTS 'challenge_completed';

-- Ensure pausedFoods and targetPercentage columns exist on groupchallenge
ALTER TABLE "public"."groupchallenge"
ADD COLUMN IF NOT EXISTS "pausedFoods" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
ADD COLUMN IF NOT EXISTS "targetPercentage" INTEGER NOT NULL DEFAULT 100;

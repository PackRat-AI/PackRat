import { Elysia } from 'elysia';
import { adminRoutes } from './admin';
import { aiRoutes } from './ai';
import { alltrailsRoutes } from './alltrails';
import { catalogRoutes } from './catalog';
import { chatRoutes } from './chat';
import { featureAccessRoutes } from './featureAccess';
import { featureFlagsRoutes } from './featureFlags';
import { feedRoutes } from './feed';
import { gearRoutes } from './gear';
import { guidesRoutes } from './guides';
import { knowledgeBaseRoutes } from './knowledgeBase';
import { packsRoutes } from './packs';
import { packTemplatesRoutes } from './packTemplates';
import { passwordResetRoutes } from './passwordReset';
import { revenuecatWebhookRoutes } from './revenuecatWebhook';
import {
  emergencyContactsRoutes,
  safetyCheckInPublicRoutes,
  safetyCheckInRoutes,
} from './safetyCheckIn';
import { seasonSuggestionsRoutes } from './seasonSuggestions';
import { packSharingRoutes, sharedPacksRoutes } from './sharedPacks';
import { shoppingListRoutes } from './shoppingList';
import { trailConditionsRoutes } from './trailConditions';
import { trailsRoutes } from './trails';
import { tripStatsRoutes } from './tripStats';
import { tripsRoutes } from './trips';
import { uploadRoutes } from './upload';
import { userRoutes } from './user';
import { weatherRoutes } from './weather';
import { weatherMonitoringRoutes } from './weatherMonitoring';
import { wildlifeRoutes } from './wildlife';

/**
 * Aggregated `/api` routes – a single Elysia instance that composes every
 * route group. The exported instance carries the full type graph used by the
 * Eden Treaty client for end-to-end type safety.
 */
export const routes = new Elysia({ prefix: '/api' })
  .use(adminRoutes)
  .use(catalogRoutes)
  .use(guidesRoutes)
  .use(feedRoutes)
  .use(packsRoutes)
  .use(packSharingRoutes)
  .use(sharedPacksRoutes)
  .use(tripsRoutes)
  .use(gearRoutes)
  .use(shoppingListRoutes)
  .use(tripStatsRoutes)
  .use(aiRoutes)
  .use(chatRoutes)
  .use(weatherRoutes)
  .use(weatherMonitoringRoutes)
  .use(emergencyContactsRoutes)
  .use(safetyCheckInRoutes)
  .use(safetyCheckInPublicRoutes)
  .use(packTemplatesRoutes)
  .use(seasonSuggestionsRoutes)
  .use(passwordResetRoutes)
  .use(userRoutes)
  .use(uploadRoutes)
  .use(trailConditionsRoutes)
  .use(trailsRoutes)
  .use(wildlifeRoutes)
  .use(knowledgeBaseRoutes)
  .use(alltrailsRoutes)
  .use(featureAccessRoutes)
  .use(featureFlagsRoutes)
  .use(revenuecatWebhookRoutes);

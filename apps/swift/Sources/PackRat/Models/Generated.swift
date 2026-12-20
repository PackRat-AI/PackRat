// @generated — DO NOT EDIT
// Run `bun swift:models` to regenerate from openapi.yaml
// Request body types and computed extensions live in the per-feature model files.

import Foundation

enum WeightUnit: String, Codable, CaseIterable, Sendable {
    case g
    case oz
    case kg
    case lb
}

enum PackCategory: String, Codable, CaseIterable, Sendable {
    case hiking
    case backpacking
    case camping
    case climbing
    case winter
    case desert
    case custom
    case waterSports = "water sports"
    case skiing
}

struct PackItem: Codable, Identifiable, Sendable {
    let id: String
    let packId: String?
    let name: String
    let description: String?
    let weight: Double
    let weightUnit: WeightUnit
    let quantity: Int
    let category: String?
    let consumable: Bool
    let worn: Bool
    let image: String?
    let notes: String?
    let catalogItemId: Int?
    // Better Auth migrated users.id to text/UUID — every user-FK column on the
    // DB side is `text` now. See packages/db/src/schema.ts.
    let userId: String?
    let deleted: Bool
    let isAIGenerated: Bool?
    let templateItemId: String?
    let createdAt: String?
    let updatedAt: String?
    /// The owned Gear Inventory item this entry draws from, when linked.
    var gearItemId: String? = nil
}

struct Pack: Codable, Identifiable, Sendable {
    let id: String
    let userId: String?
    let name: String
    let description: String?
    let category: PackCategory?
    let isPublic: Bool
    let image: String?
    let tags: [String]?
    let templateId: String?
    let deleted: Bool
    let isAIGenerated: Bool?
    let items: [PackItem]?
    let totalWeight: Double?
    let baseWeight: Double?
    let wornWeight: Double?
    let consumableWeight: Double?
    let createdAt: String?
    let updatedAt: String?
}

struct TripLocation: Codable, Sendable {
    let latitude: Double
    let longitude: Double
    let name: String?
}

struct Trip: Codable, Identifiable, Sendable {
    let id: String
    let name: String
    let description: String?
    let notes: String?
    let location: TripLocation?
    let startDate: String?
    let endDate: String?
    let userId: String?
    let packId: String?
    var checklist: [TripChecklistItem]? = nil
    let deleted: Bool
    let createdAt: String?
    let updatedAt: String?
    var status: TripStatus? = nil
    var startedAt: String? = nil
    var completedAt: String? = nil
    var plannedRoute: [TripRoutePoint]? = nil
    /// What happened on the trip, once it's over. See `TripLog`.
    var log: TripLog? = nil
    var excludedFromStats: Bool? = nil
    var weatherAlerts: Bool? = nil
    /// The trail the trip is for (trail-conditions/trails id), and its name.
    var trailId: String? = nil
    var trailName: String? = nil
    /// What the trip is planned for, a `TripActivity` raw value. Kept as a
    /// string so a value from a newer server doesn't fail the trip decode.
    var activity: String? = nil
}

struct TripChecklistItem: Codable, Identifiable, Hashable, Sendable {
    let id: String
    let title: String
    let done: Bool
}

struct User: Codable, Identifiable, Sendable {
    // Better Auth issues UUID-formatted text ids.
    let id: String
    let email: String
    // Better Auth requires a `name` column; firstName/lastName are exposed via
    // the auth config's `additionalFields` and stay optional for legacy users.
    let name: String?
    let firstName: String?
    let lastName: String?
    let role: String?
    let emailVerified: Bool?
    let avatarUrl: String?
    let createdAt: String?
    let updatedAt: String?
}

struct PostAuthor: Codable, Identifiable, Hashable, Sendable {
    // Authors are users — string UUID id post-better-auth migration.
    let id: String
    let firstName: String?
    let lastName: String?
    // R2 key or absolute URL; resolve with APIClient.resolvedImageURL.
    var avatarUrl: String? = nil
}

struct Post: Codable, Identifiable, Sendable {
    // posts table still uses a serial integer id.
    let id: Int
    // posts.userId is a text FK → users.id after the better-auth migration.
    let userId: String
    var caption: String?
    // R2 object keys, not URLs.
    let images: [String]
    let createdAt: String
    var updatedAt: String
    let author: PostAuthor?
    var likeCount: Int
    var commentCount: Int
    var likedByMe: Bool
    // Photo sharing (#1821). Always sent by the API; optional so older
    // payloads and sample data still decode.
    var publicId: String? = nil
    var captionEditedAt: String? = nil
    var savedByMe: Bool? = nil
    var tags: [PostAuthor]? = nil
}

struct FeedResponse: Codable, Sendable {
    let items: [Post]
    let page: Int
    let limit: Int
    let total: Int
    let totalPages: Int
}

struct Comment: Codable, Identifiable, Sendable {
    // post_comments still uses serial Int for id, postId, and parentCommentId.
    let id: Int
    let postId: Int
    // post_comments.userId is text post-better-auth migration.
    let userId: String
    var content: String
    let parentCommentId: Int?
    let createdAt: String
    var updatedAt: String
    let author: PostAuthor?
    var likeCount: Int
    var likedByMe: Bool
    var editedAt: String? = nil
}

struct CommentsResponse: Codable, Sendable {
    let items: [Comment]
    let page: Int
    let limit: Int
    let total: Int
    let totalPages: Int
}

struct LikeToggleResponse: Codable, Sendable {
    let liked: Bool
    let likeCount: Int
}

struct CatalogItem: Codable, Identifiable, Sendable {
    let id: Int
    let name: String
    let productUrl: String
    let sku: String
    let weight: Double?
    let weightUnit: WeightUnit?
    let description: String?
    let categories: [String]?
    let images: [String]?
    let brand: String?
    let model: String?
    let ratingValue: Double?
    let color: String?
    let size: String?
    let price: Double?
    let availability: String?
    let seller: String?
    let reviewCount: Int?
}

struct TrailConditionReport: Codable, Identifiable, Sendable {
    let id: String
    let trailId: String?
    let trailName: String
    let trailRegion: String?
    let latitude: Double?
    let longitude: Double?
    let surface: String
    let overallCondition: String
    let hazards: [String]
    let waterCrossings: Int
    let waterCrossingDifficulty: String?
    let notes: String?
    let photos: [String]
    let userId: String?
    let tripId: String?
    let deleted: Bool
    let createdAt: String?
    let updatedAt: String?
    /// When the hiker wrote it, which can be well before `createdAt` for a
    /// report sent after a stretch with no signal.
    var localCreatedAt: String? = nil
}

struct SeasonSuggestionItem: Codable, Sendable {
    let name: String
    let description: String?
    let weight: Double?
    let weightUnit: String?
    let quantity: Int?
    let category: String?
    let consumable: Bool?
    let worn: Bool?
    let image: String?
    let notes: String?
    let catalogItemId: Int?
}

struct SeasonSuggestion: Codable, Sendable {
    let name: String
    let description: String?
    let category: String?
    let tags: [String]?
    let items: [SeasonSuggestionItem]?
}

struct SeasonSuggestionsResponse: Codable, Sendable {
    let suggestions: [SeasonSuggestion]
    let totalInventoryItems: Int
    let location: String
    let season: String
}

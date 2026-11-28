import Testing
import Foundation
@testable import PackRat

// MARK: - User

@Suite("User model")
struct UserModelTests {
    @Test("displayName joins first and last name")
    func displayNameJoinsNames() {
        let user = User(id: "u1", email: "a@b.com", name: nil, firstName: "Jane", lastName: "Doe",
                        role: "USER", emailVerified: true, avatarUrl: nil,
                        createdAt: nil, updatedAt: nil)
        #expect(user.displayName == "Jane Doe")
    }

    @Test("displayName falls back to email when names are empty")
    func displayNameFallback() {
        let user = User(id: "u1", email: "a@b.com", name: nil, firstName: nil, lastName: nil,
                        role: "USER", emailVerified: true, avatarUrl: nil,
                        createdAt: nil, updatedAt: nil)
        #expect(user.displayName == "a@b.com")
    }

    @Test("displayName ignores blank first name")
    func displayNameIgnoresBlank() {
        let user = User(id: "u1", email: "a@b.com", name: nil, firstName: "", lastName: "Doe",
                        role: "USER", emailVerified: true, avatarUrl: nil,
                        createdAt: nil, updatedAt: nil)
        #expect(user.displayName == "Doe")
    }

    @Test("initials are uppercased first letters")
    func initials() {
        let user = User(id: "u1", email: "a@b.com", name: nil, firstName: "Jane", lastName: "Doe",
                        role: "USER", emailVerified: true, avatarUrl: nil,
                        createdAt: nil, updatedAt: nil)
        #expect(user.initials == "JD")
    }

    @Test("isAdmin true for ADMIN role")
    func isAdmin() {
        let admin = User(id: "u1", email: "a@b.com", name: nil, firstName: nil, lastName: nil,
                         role: "ADMIN", emailVerified: true, avatarUrl: nil,
                         createdAt: nil, updatedAt: nil)
        let user = User(id: "u2", email: "b@b.com", name: nil, firstName: nil, lastName: nil,
                        role: "USER", emailVerified: true, avatarUrl: nil,
                        createdAt: nil, updatedAt: nil)
        #expect(admin.isAdmin == true)
        #expect(user.isAdmin == false)
    }
}

// MARK: - Pack

@Suite("Pack model")
struct PackModelTests {
    private func makePack(items: [PackItem] = []) -> Pack {
        Pack(id: "p1", userId: "u1", name: "Test Pack", description: nil, category: .hiking,
             isPublic: false, image: nil, tags: nil, templateId: nil, deleted: false,
             isAIGenerated: nil, items: items, totalWeight: 2000, baseWeight: 1500,
             wornWeight: 300, consumableWeight: 200, createdAt: nil, updatedAt: nil)
    }

    private func makeItem(id: String, deleted: Bool = false) -> PackItem {
        PackItem(id: id, packId: "p1", name: "Item \(id)", description: nil,
                 weight: 100, weightUnit: .g, quantity: 1, category: "shelter",
                 consumable: false, worn: false, image: nil, notes: nil,
                 catalogItemId: nil, userId: nil, deleted: deleted,
                 isAIGenerated: nil, templateItemId: nil, createdAt: nil, updatedAt: nil)
    }

    @Test("activeItems excludes deleted items")
    func activeItemsExcludesDeleted() {
        let pack = makePack(items: [makeItem(id: "1"), makeItem(id: "2", deleted: true)])
        #expect(pack.activeItems.count == 1)
        #expect(pack.activeItems.first?.id == "1")
    }

    @Test("itemCount reflects only active items")
    func itemCount() {
        let pack = makePack(items: [makeItem(id: "1"), makeItem(id: "2"), makeItem(id: "3", deleted: true)])
        #expect(pack.itemCount == 2)
    }

    @Test("formattedWeight shows grams when under 1kg")
    func formattedWeightGrams() {
        let pack = makePack()
        #expect(pack.formattedWeight(500) == "500 g")
    }

    @Test("formattedWeight shows kg when 1000g or more")
    func formattedWeightKg() {
        let pack = makePack()
        #expect(pack.formattedWeight(1500) == "1.50 kg")
    }

    @Test("formattedWeight returns 0 g for nil")
    func formattedWeightNil() {
        let pack = makePack()
        #expect(pack.formattedWeight(nil) == "0 g")
    }
}

// MARK: - PackItem

@Suite("PackItem model")
struct PackItemModelTests {
    @Test("displayWeight formats correctly")
    func displayWeight() {
        let item = PackItem(id: "1", packId: "p1", name: "Tent", description: nil,
                            weight: 1200, weightUnit: .g, quantity: 1, category: nil,
                            consumable: false, worn: false, image: nil, notes: nil,
                            catalogItemId: nil, userId: nil, deleted: false,
                            isAIGenerated: nil, templateItemId: nil, createdAt: nil, updatedAt: nil)
        #expect(item.displayWeight == "1200 g")
    }

    @Test("displayWeight is empty when weight is zero")
    func displayWeightEmpty() {
        let item = PackItem(id: "1", packId: "p1", name: "Tent", description: nil,
                            weight: 0, weightUnit: .g, quantity: 1, category: nil,
                            consumable: false, worn: false, image: nil, notes: nil,
                            catalogItemId: nil, userId: nil, deleted: false,
                            isAIGenerated: nil, templateItemId: nil, createdAt: nil, updatedAt: nil)
        #expect(item.displayWeight == "")
    }

    @Test("effectiveQuantity returns quantity")
    func effectiveQuantity() {
        let item = PackItem(id: "1", packId: "p1", name: "Tent", description: nil,
                            weight: 100, weightUnit: .oz, quantity: 3, category: nil,
                            consumable: false, worn: false, image: nil, notes: nil,
                            catalogItemId: nil, userId: nil, deleted: false,
                            isAIGenerated: nil, templateItemId: nil, createdAt: nil, updatedAt: nil)
        #expect(item.effectiveQuantity == 3)
    }
}

// MARK: - Trip

@Suite("Trip model")
struct TripModelTests {
    @Test("dateRange produces readable string")
    func dateRange() {
        let trip = Trip(id: "1", name: "PCT", description: nil,
                        notes: nil, location: nil,
                        startDate: "2025-06-01T00:00:00Z", endDate: "2025-06-07T00:00:00Z",
                        userId: "u1", packId: nil, checklist: nil, deleted: false, createdAt: nil, updatedAt: nil)
        #expect(!trip.dateRange.isEmpty)
        #expect(trip.dateRange.contains("–"))
    }

    @Test("dateRange is empty when no dates")
    func dateRangeEmpty() {
        let trip = Trip(id: "1", name: "PCT", description: nil,
                        notes: nil, location: nil,
                        startDate: nil, endDate: nil,
                        userId: nil, packId: nil, checklist: nil, deleted: false, createdAt: nil, updatedAt: nil)
        #expect(trip.dateRange.isEmpty)
    }
}

// MARK: - WeatherLocation

@Suite("WeatherLocation model")
struct WeatherLocationTests {
    @Test("displayName joins name and region")
    func displayNameJoinsFields() {
        let loc = WeatherLocation(id: 1, name: "Denver", region: "Colorado", country: "USA",
                                  lat: 39.7, lon: -104.9)
        #expect(loc.displayName == "Denver, Colorado")
    }

    @Test("displayName skips empty fields")
    func displayNameSkipsEmpty() {
        let loc = WeatherLocation(id: 1, name: "Tokyo", region: nil, country: "Japan",
                                  lat: nil, lon: nil)
        #expect(loc.displayName == "Tokyo, Japan")
    }
}

// MARK: - CatalogItem

@Suite("CatalogItem model")
struct CatalogItemTests {
    @Test("displayPrice formats USD correctly")
    func displayPriceUSD() {
        let item = CatalogItem(id: 1, name: "Tent", productUrl: "https://example.com",
                               sku: "MSR-TENT-001", weight: 1200, weightUnit: .g,
                               description: nil, categories: nil, images: nil,
                               brand: "MSR", model: nil, ratingValue: nil,
                               color: nil, size: nil, price: 499.99,
                               availability: "in_stock", seller: nil, reviewCount: nil)
        #expect(item.displayPrice == "$499.99")
    }

    @Test("displayPrice is nil when price is zero or nil")
    func displayPriceZero() {
        let item = CatalogItem(id: 1, name: "Tent", productUrl: "https://example.com",
                               sku: "TEST-001", weight: 100, weightUnit: .g,
                               description: nil, categories: nil, images: nil,
                               brand: nil, model: nil, ratingValue: nil,
                               color: nil, size: nil, price: nil,
                               availability: "in_stock", seller: nil, reviewCount: nil)
        #expect(item.displayPrice == nil)
    }

    @Test("isInStock false for out_of_stock")
    func isInStock() {
        let inStock = CatalogItem(id: 1, name: "T", productUrl: "https://example.com",
                                  sku: "A", weight: 100, weightUnit: .g,
                                  description: nil, categories: nil, images: nil,
                                  brand: nil, model: nil, ratingValue: nil,
                                  color: nil, size: nil, price: nil,
                                  availability: "in_stock", seller: nil, reviewCount: nil)
        let outOfStock = CatalogItem(id: 2, name: "T", productUrl: "https://example.com",
                                     sku: "B", weight: 100, weightUnit: .g,
                                     description: nil, categories: nil, images: nil,
                                     brand: nil, model: nil, ratingValue: nil,
                                     color: nil, size: nil, price: nil,
                                     availability: "out_of_stock", seller: nil, reviewCount: nil)
        #expect(inStock.isInStock == true)
        #expect(outOfStock.isInStock == false)
    }

    @Test("decodes Expo catalog rows with unknown weight")
    func decodesNullableWeightFromSharedSchema() throws {
        let json = """
        {
          "id": 42,
          "name": "Imported Gear",
          "productUrl": "https://example.com/imported",
          "sku": "SCRAPY-42",
          "weight": null,
          "weightUnit": null,
          "description": null,
          "categories": ["Shelter"],
          "images": null,
          "brand": "PackRat",
          "model": null,
          "ratingValue": null,
          "color": null,
          "size": null,
          "price": null,
          "availability": "in_stock",
          "seller": null,
          "reviewCount": null,
          "createdAt": "2026-08-07T00:00:00.000Z",
          "updatedAt": "2026-08-07T00:00:00.000Z"
        }
        """.data(using: .utf8)!

        let decoder = JSONDecoder()
        decoder.keyDecodingStrategy = .convertFromSnakeCase
        let item = try decoder.decode(CatalogItem.self, from: json)

        #expect(item.weight == nil)
        #expect(item.weightUnit == nil)
        #expect(item.displayWeight == "")
    }

    @Test("catalog search response accepts shared API totalCount")
    func catalogSearchResponseAcceptsTotalCount() throws {
        let json = """
        {
          "items": [],
          "totalCount": 12,
          "page": 1,
          "limit": 20,
          "totalPages": 1
        }
        """.data(using: .utf8)!

        let response = try JSONDecoder().decode(CatalogSearchResponse.self, from: json)

        #expect(response.items.isEmpty)
        #expect(response.total == 12)
        #expect(response.page == 1)
        #expect(response.limit == 20)
    }
}

// MARK: - Expo/shared API compatibility

@Suite("Expo shared API payload compatibility")
struct ExpoSharedPayloadCompatibilityTests {
    private var decoder: JSONDecoder {
        let decoder = JSONDecoder()
        decoder.keyDecodingStrategy = .convertFromSnakeCase
        return decoder
    }

    @Test("decodes representative Expo-era user data used by the Swift update")
    func decodesRepresentativeExpoUserData() throws {
        let payload = """
        {
          "user": {
            "id": "019f7b5f-e2e0-7000-9000-packrat000001",
            "email": "tester@example.com",
            "name": "Taylor Hiker",
            "firstName": "Taylor",
            "lastName": "Hiker",
            "role": "USER",
            "emailVerified": true,
            "avatarUrl": null,
            "createdAt": "2026-08-08T00:00:00.000Z",
            "updatedAt": "2026-08-08T00:00:00.000Z"
          },
          "pack": {
            "id": "pack-expo-1",
            "userId": "019f7b5f-e2e0-7000-9000-packrat000001",
            "name": "Expo Weekend Pack",
            "description": "Existing mobile user pack",
            "category": "backpacking",
            "isPublic": false,
            "image": null,
            "tags": ["weekend", "qa"],
            "templateId": null,
            "deleted": false,
            "isAIGenerated": false,
            "totalWeight": 2380,
            "baseWeight": 1920,
            "wornWeight": 300,
            "consumableWeight": 160,
            "createdAt": "2026-08-08T00:00:00.000Z",
            "updatedAt": "2026-08-08T00:00:00.000Z",
            "items": [
              {
                "id": "item-expo-1",
                "packId": "pack-expo-1",
                "name": "Rain Shell",
                "description": null,
                "weight": 210,
                "weightUnit": "g",
                "quantity": 1,
                "category": "clothing",
                "consumable": false,
                "worn": true,
                "image": null,
                "notes": "Existing Expo item",
                "catalogItemId": 7001,
                "userId": "019f7b5f-e2e0-7000-9000-packrat000001",
                "deleted": false,
                "isAIGenerated": false,
                "templateItemId": null,
                "createdAt": "2026-08-08T00:00:00.000Z",
                "updatedAt": "2026-08-08T00:00:00.000Z"
              }
            ]
          },
          "trip": {
            "id": "trip-expo-1",
            "name": "Indian Peaks Loop",
            "description": "Synced from existing mobile data",
            "notes": "Watch weather before Pawnee Pass",
            "location": {
              "latitude": 40.083,
              "longitude": -105.585,
              "name": "Brainard Lake Recreation Area"
            },
            "startDate": "2026-09-05T00:00:00.000Z",
            "endDate": "2026-09-07T00:00:00.000Z",
            "userId": "019f7b5f-e2e0-7000-9000-packrat000001",
            "packId": "pack-expo-1",
            "deleted": false,
            "createdAt": "2026-08-08T00:00:00.000Z",
            "updatedAt": "2026-08-08T00:00:00.000Z"
          },
          "template": {
            "id": "template-expo-1",
            "userId": "019f7b5f-e2e0-7000-9000-packrat000001",
            "name": "Weekend Backpacking",
            "description": "Saved template",
            "category": "backpacking",
            "image": null,
            "tags": ["saved"],
            "isAppTemplate": false,
            "contentSource": "user",
            "createdAt": "2026-08-08T00:00:00.000Z",
            "updatedAt": "2026-08-08T00:00:00.000Z",
            "items": [
              {
                "id": "template-item-expo-1",
                "packTemplateId": "template-expo-1",
                "name": "Headlamp",
                "weight": 85,
                "weightUnit": "g",
                "quantity": 1,
                "category": "lighting",
                "consumable": false,
                "worn": false,
                "notes": null
              }
            ]
          },
          "catalog": {
            "items": [
              {
                "id": 9001,
                "name": "Imported Catalog Item",
                "productUrl": "https://example.com/catalog/imported",
                "sku": "EXPO-CATALOG-1",
                "weight": null,
                "weightUnit": null,
                "description": "ETL row without weight metadata",
                "categories": ["Shelter"],
                "images": null,
                "brand": "PackRat",
                "model": null,
                "ratingValue": null,
                "color": null,
                "size": null,
                "price": null,
                "availability": "in_stock",
                "seller": null,
                "reviewCount": null
              }
            ],
            "totalCount": 1,
            "page": 1,
            "limit": 20
          },
          "weather": {
            "location": { "id": 5582371, "name": "Boulder", "region": "Colorado", "country": "United States", "lat": 40.02, "lon": -105.27 },
            "current": {
              "temp_f": 72,
              "temp_c": 22.2,
              "feelslike_f": 72,
              "feelslike_c": 22.2,
              "humidity": 35,
              "wind_mph": 8,
              "wind_kph": 12.9,
              "condition": { "text": "Sunny", "icon": null, "code": 1000 }
            },
            "forecast": { "forecastday": [] },
            "alerts": { "alert": [] }
          },
          "trailReport": {
            "id": "trail-expo-1",
            "trailName": "Pawnee Pass",
            "trailRegion": "Indian Peaks Wilderness",
            "surface": "mixed",
            "overallCondition": "good",
            "hazards": ["afternoon storms"],
            "waterCrossings": 2,
            "waterCrossingDifficulty": "moderate",
            "notes": "Snow lingering above treeline",
            "photos": [],
            "userId": "019f7b5f-e2e0-7000-9000-packrat000001",
            "tripId": "trip-expo-1",
            "deleted": false,
            "createdAt": "2026-08-08T00:00:00.000Z",
            "updatedAt": "2026-08-08T00:00:00.000Z"
          },
          "season": {
            "suggestions": [
              {
                "name": "Windy Alpine Add-ons",
                "description": "Extra warmth and weather protection",
                "category": "backpacking",
                "tags": ["alpine"],
                "items": [
                  {
                    "name": "Warm hat",
                    "description": null,
                    "weight": 55,
                    "weightUnit": "g",
                    "quantity": 1,
                    "category": "clothing",
                    "consumable": false,
                    "worn": true,
                    "image": null,
                    "notes": null,
                    "catalogItemId": null
                  }
                ]
              }
            ],
            "totalInventoryItems": 1,
            "location": "Boulder, CO",
            "season": "fall"
          }
        }
        """.data(using: .utf8)!

        let snapshot = try decoder.decode(ExpoPayloadSnapshot.self, from: payload)

        #expect(snapshot.user.id == snapshot.pack.userId)
        #expect(snapshot.user.displayName == "Taylor Hiker")
        #expect(snapshot.pack.activeItems.count == 1)
        #expect(snapshot.pack.activeItems.first?.catalogItemId == 7001)
        #expect(snapshot.trip.packId == snapshot.pack.id)
        #expect(snapshot.trip.location?.name == "Brainard Lake Recreation Area")
        #expect(snapshot.template.itemCount == 1)
        #expect(snapshot.catalog.items.first?.displayWeight == "")
        #expect(snapshot.catalog.total == 1)
        #expect(snapshot.weather.current?.condition?.sfSymbol == "sun.max")
        #expect(snapshot.trailReport.hazards == ["afternoon storms"])
        #expect(snapshot.season.suggestions.first?.items?.first?.name == "Warm hat")
    }

    private struct ExpoPayloadSnapshot: Decodable {
        let user: User
        let pack: Pack
        let trip: Trip
        let template: PackTemplate
        let catalog: CatalogSearchResponse
        let weather: WeatherForecastResponse
        let trailReport: TrailConditionReport
        let season: SeasonSuggestionsResponse
    }
}

// MARK: - Enum decoding

@Suite("Enum graceful decoding")
struct EnumDecodingTests {
    @Test("PackCategory decodes known value")
    func packCategoryKnown() throws {
        let data = #"{"category":"hiking"}"#.data(using: .utf8)!
        let result = try JSONDecoder().decode(WrappedCategory.self, from: data)
        #expect(result.category == .hiking)
    }

    @Test("PackCategory falls back to .custom for unknown values")
    func packCategoryUnknown() throws {
        let data = #"{"category":"travel"}"#.data(using: .utf8)!
        let result = try JSONDecoder().decode(WrappedCategory.self, from: data)
        #expect(result.category == .custom)
    }

    @Test("WeightUnit decodes known value")
    func weightUnitKnown() throws {
        let data = #"{"unit":"oz"}"#.data(using: .utf8)!
        let result = try JSONDecoder().decode(WrappedUnit.self, from: data)
        #expect(result.unit == .oz)
    }

    @Test("WeightUnit maps legacy lbs to lb")
    func weightUnitLegacyLbs() throws {
        let data = #"{"unit":"lbs"}"#.data(using: .utf8)!
        let result = try JSONDecoder().decode(WrappedUnit.self, from: data)
        #expect(result.unit == .lb)
    }

    @Test("WeightUnit falls back to .g for completely unknown values")
    func weightUnitUnknown() throws {
        let data = #"{"unit":"stones"}"#.data(using: .utf8)!
        let result = try JSONDecoder().decode(WrappedUnit.self, from: data)
        #expect(result.unit == .g)
    }

    private struct WrappedCategory: Decodable { let category: PackCategory }
    private struct WrappedUnit: Decodable { let unit: WeightUnit }
}

// MARK: - WeatherAlert

@Suite("WeatherAlert model")
struct WeatherAlertTests {
    private func makeAlert(severity: String?) -> WeatherAlert {
        WeatherAlert(headline: nil, event: nil, severity: severity,
                     urgency: nil, areas: nil, effective: nil, expires: nil,
                     desc: nil, instruction: nil)
    }

    @Test("extreme severity maps to red")
    func extremeIsRed() {
        #expect(makeAlert(severity: "Extreme").severityColor == "red")
    }

    @Test("severe severity maps to orange")
    func severeIsOrange() {
        #expect(makeAlert(severity: "Severe").severityColor == "orange")
    }

    @Test("moderate severity maps to yellow")
    func moderateIsYellow() {
        #expect(makeAlert(severity: "Moderate").severityColor == "yellow")
    }

    @Test("nil or unknown severity maps to blue")
    func nilIsBlue() {
        #expect(makeAlert(severity: nil).severityColor == "blue")
        #expect(makeAlert(severity: "Minor").severityColor == "blue")
    }

    @Test("severity matching is case-insensitive")
    func caseInsensitive() {
        #expect(makeAlert(severity: "EXTREME").severityColor == "red")
        #expect(makeAlert(severity: "severe").severityColor == "orange")
    }
}

// MARK: - PackTemplateItem

@Suite("PackTemplateItem model")
struct PackTemplateItemTests {
    private func makeItem(weight: Double?, unit: String?, quantity: Int? = 1) -> PackTemplateItem {
        PackTemplateItem(id: "1", packTemplateId: nil, name: "Item",
                         weight: weight, weightUnit: unit, quantity: quantity,
                         category: nil, consumable: nil, worn: nil, notes: nil)
    }

    @Test("weightInGrams is 0 when no weight")
    func noWeight() {
        #expect(makeItem(weight: nil, unit: nil).weightInGrams == 0)
    }

    @Test("weightInGrams uses grams directly")
    func gramsUnit() {
        #expect(makeItem(weight: 500, unit: "g").weightInGrams == 500)
    }

    @Test("weightInGrams converts kg to g")
    func kgUnit() {
        #expect(makeItem(weight: 2, unit: "kg").weightInGrams == 2000)
    }

    @Test("weightInGrams converts oz to g")
    func ozUnit() {
        let result = makeItem(weight: 1, unit: "oz").weightInGrams
        #expect(abs(result - 28.3495) < 0.001)
    }

    @Test("weightInGrams converts lb to g")
    func lbUnit() {
        let result = makeItem(weight: 1, unit: "lb").weightInGrams
        #expect(abs(result - 453.592) < 0.001)
    }

    @Test("weightInGrams multiplies by quantity")
    func quantityMultiplier() {
        #expect(makeItem(weight: 10, unit: "g", quantity: 8).weightInGrams == 80)
    }

    @Test("quantity defaults to 1 when nil")
    func nilQuantityDefaultsToOne() {
        #expect(makeItem(weight: 100, unit: "g", quantity: nil).weightInGrams == 100)
    }
}

// MARK: - PackTemplate totals

@Suite("PackTemplate totals")
struct PackTemplateTotalsTests {
    private func makeItem(weight: Double, unit: String, quantity: Int = 1) -> PackTemplateItem {
        PackTemplateItem(id: UUID().uuidString, packTemplateId: "t1", name: "Item",
                         weight: weight, weightUnit: unit, quantity: quantity,
                         category: nil, consumable: nil, worn: nil, notes: nil)
    }

    private func makeTemplate(items: [PackTemplateItem]) -> PackTemplate {
        PackTemplate(id: "1", userId: nil, name: "T", description: nil,
                     category: nil, image: nil, tags: nil, isAppTemplate: false,
                     contentSource: nil, items: items, createdAt: nil, updatedAt: nil)
    }

    @Test("formattedTotalWeight returns 'No weight data' for empty items")
    func emptyItems() {
        #expect(makeTemplate(items: []).formattedTotalWeight() == "No weight data")
    }

    @Test("formattedTotalWeight shows grams when under 1000g")
    func showsGrams() {
        let t = makeTemplate(items: [makeItem(weight: 800, unit: "g")])
        #expect(t.formattedTotalWeight() == "800 g")
    }

    @Test("formattedTotalWeight shows kg when 1000g or more")
    func showsKg() {
        let t = makeTemplate(items: [makeItem(weight: 1.5, unit: "kg")])
        #expect(t.formattedTotalWeight() == "1.50 kg")
    }

    @Test("totalWeightGrams sums all items")
    func sumsItems() {
        let t = makeTemplate(items: [makeItem(weight: 300, unit: "g"), makeItem(weight: 200, unit: "g")])
        #expect(t.totalWeightGrams == 500)
    }
}

// MARK: - PackRatError

@Suite("PackRatError")
struct PackRatErrorTests {
    @Test("unauthorized asks to sign in, without naming the mechanism")
    func unauthorizedDescription() {
        let description = PackRatError.unauthorized.errorDescription ?? ""
        #expect(description.localizedCaseInsensitiveContains("sign in"))
        #expect(!description.localizedCaseInsensitiveContains("session"))
        // Still lands in the account-required bucket that offers sign-in.
        #expect(FriendlyErrorPresentation(description).accessibilityIdentifier == "account_required_error_state")
    }

    @Test("httpError includes message")
    func httpErrorWithMessage() {
        let err = PackRatError.httpError(statusCode: 422, message: "Validation failed")
        #expect(err.errorDescription == "Validation failed")
    }

    @Test("httpError uses fallback when message nil")
    func httpErrorNilMessage() {
        let err = PackRatError.httpError(statusCode: 500, message: nil)
        #expect(err.errorDescription == "An error occurred")
    }
}

import Foundation
import Testing
@testable import PackRat

private func gear(
    _ name: String,
    id: String? = nil,
    category: String? = nil,
    brand: String? = nil,
    grams: Double = 0,
    quantity: Int = 1,
    status: GearItemStatus = .active,
    catalogItemId: Int? = nil,
    notes: String? = nil,
    createdAt: String? = nil,
    packIds: [String] = []
) -> GearItem {
    GearItem(
        id: id ?? name.lowercased(), name: name, category: category, brand: brand, weight: grams,
        weightUnit: .g, quantity: quantity, notes: notes, status: status, catalogItemId: catalogItemId,
        packIds: packIds, createdAt: createdAt
    )
}

private func packItem(
    _ name: String, id: String = UUID().uuidString, gearItemId: String? = nil, catalogItemId: Int? = nil
) -> PackItem {
    PackItem(
        id: id, packId: "p", name: name, description: nil, weight: 0, weightUnit: .g, quantity: 1,
        category: nil, consumable: false, worn: false, image: nil, notes: nil,
        catalogItemId: catalogItemId, userId: nil, deleted: false, isAIGenerated: false,
        templateItemId: nil, createdAt: nil, updatedAt: nil, gearItemId: gearItemId
    )
}

private func pack(_ id: String, items: [PackItem]) -> Pack {
    Pack(
        id: id, userId: nil, name: id, description: nil, category: nil, isPublic: false, image: nil,
        tags: nil, templateId: nil, deleted: false, isAIGenerated: false, items: items,
        totalWeight: 0, baseWeight: 0, wornWeight: 0, consumableWeight: 0, createdAt: nil, updatedAt: nil
    )
}

@Suite("Gear Inventory query")
struct GearInventoryQueryTests {
    let items = [
        gear("Tent", category: "Shelter", brand: "Big Agnes", grams: 1200, createdAt: "2026-01-01T00:00:00Z"),
        gear("Stove", category: "Kitchen", brand: "MSR", grams: 80, createdAt: "2026-03-01T00:00:00Z"),
        gear("Tarp", category: "Shelter", grams: 300, createdAt: "2026-02-01T00:00:00Z"),
        gear("Old Pack", category: "Packs", grams: 2000, status: .retired),
        gear("Spork", grams: 15, notes: "titanium"),
    ]

    @Test("retired gear is hidden unless the Retired filter is on, and then only it shows")
    func retiredFilter() {
        var query = GearInventoryQuery()
        #expect(!query.apply(items).contains { $0.name == "Old Pack" })
        query.showsRetired = true
        #expect(query.apply(items).map(\.name) == ["Old Pack"])
    }

    @Test("search matches name, brand, category and notes")
    func search() {
        var query = GearInventoryQuery()
        query.searchText = "msr"
        #expect(query.apply(items).map(\.name) == ["Stove"])
        query.searchText = "shelter"
        #expect(Set(query.apply(items).map(\.name)) == ["Tent", "Tarp"])
        query.searchText = "TITAN"
        #expect(query.apply(items).map(\.name) == ["Spork"])
    }

    @Test("category chips narrow to the chosen categories")
    func categoryFilter() {
        var query = GearInventoryQuery()
        query.categories = ["Kitchen", GearItem.uncategorized]
        #expect(Set(query.apply(items).map(\.name)) == ["Stove", "Spork"])
    }

    @Test("weight sorts heaviest first by default; date added newest first")
    func sorting() {
        var query = GearInventoryQuery()
        query.sort = .weight
        query.ascending = GearSort.weight.defaultAscending
        #expect(query.apply(items).map(\.name) == ["Tent", "Tarp", "Stove", "Spork"])
        query.sort = .dateAdded
        query.ascending = GearSort.dateAdded.defaultAscending
        #expect(query.apply(items).prefix(3).map(\.name) == ["Stove", "Tarp", "Tent"])
    }

    @Test("brand sort keeps unbranded gear last in both directions")
    func brandSort() {
        var query = GearInventoryQuery()
        query.sort = .brand
        #expect(query.apply(items).map(\.name).suffix(2) == ["Spork", "Tarp"])
        query.ascending = false
        #expect(query.apply(items).first?.name == "Stove")
        #expect(query.apply(items).map(\.name).suffix(2) == ["Spork", "Tarp"])
    }

    @Test("sections are alphabetical with Uncategorized last, each with count and weight")
    func sections() {
        let sections = GearInventoryQuery().sections(items)
        #expect(sections.map(\.category) == ["Kitchen", "Shelter", GearItem.uncategorized])
        let shelter = sections.first { $0.category == "Shelter" }
        #expect(shelter?.count == 2)
        #expect(shelter?.totalGrams == 1500)
    }

    @Test("turning grouping off gives one flat section")
    func flat() {
        var query = GearInventoryQuery()
        query.groupByCategory = false
        let sections = query.sections(items)
        #expect(sections.count == 1)
        #expect(sections[0].items.count == 4)
    }

    @Test("summary counts active gear and its weight times quantity")
    func summary() {
        let summary = GearInventoryLogic.summary(of: items + [gear("Stakes", grams: 10, quantity: 6)])
        #expect(summary.count == 5)
        #expect(summary.totalGrams == 1200 + 80 + 300 + 15 + 60)
    }
}

@Suite("Gear Inventory matching")
struct GearMatchingTests {
    @Test("owned matches the catalog product first, then the name for hand-entered gear")
    func owned() {
        let items = [
            gear("Tent", id: "a", catalogItemId: 7),
            gear("  headlamp ", id: "b"),
        ]
        #expect(GearInventoryLogic.owned(catalogItemId: 7, name: "Anything", in: items)?.id == "a")
        #expect(GearInventoryLogic.owned(catalogItemId: 99, name: "Headlamp", in: items)?.id == "b")
        #expect(GearInventoryLogic.owned(catalogItemId: nil, name: "Tent", in: items) == nil)
    }

    @Test("a pack holds gear when linked by id, by product, or by name for unlinked entries")
    func inPack() {
        let tent = gear("Tent", id: "g1", catalogItemId: 7)
        #expect(GearInventoryLogic.isInPack(tent, items: [packItem("Other", gearItemId: "g1")]))
        #expect(GearInventoryLogic.isInPack(tent, items: [packItem("Shelter", catalogItemId: 7)]))
        #expect(GearInventoryLogic.isInPack(tent, items: [packItem("tent")]))
        // Linked to a different gear item: not this one, whatever the name.
        #expect(!GearInventoryLogic.isInPack(tent, items: [packItem("Tent", gearItemId: "g2")]))
    }

    @Test("pack ids combine the server's list with local links, dropping packs that are gone")
    func packIds() {
        let tent = gear("Tent", id: "g1", packIds: ["p1", "gone"])
        let packs = [pack("p1", items: []), pack("p2", items: [packItem("Tent", gearItemId: "g1")])]
        #expect(GearInventoryLogic.packIds(for: tent, packs: packs) == ["p1", "p2"])
    }

    @Test("drag payload round-trips ids and ignores other text")
    func dragPayload() {
        let encoded = GearDragPayload.encode(["a", "b"])
        #expect(GearDragPayload.decode(encoded) == ["a", "b"])
        #expect(GearDragPayload.decode("hello").isEmpty)
    }

    @Test("reconcile keeps queued creates, drops queued deletes, and prefers queued edits")
    func reconcile() {
        let server = [gear("Tent", id: "a", packIds: ["p1"]), gear("Stove", id: "b")]
        var edited = gear("Tent Renamed", id: "a")
        edited.packIds = []
        let local = [edited, gear("New", id: "c")]
        let pending = OutboxPending(upserts: ["a", "c"], deletes: ["b"])
        let result = GearInventoryViewModel.reconcile(server: server, local: local, pending: pending)
        #expect(result.map(\.id) == ["a", "c"])
        #expect(result[0].name == "Tent Renamed")
        #expect(result[0].packIds == ["p1"])
    }
}

@Suite("Gear and shopping payloads")
struct GearPayloadTests {
    private func json(_ value: some Encodable) throws -> [String: Any] {
        let data = try JSONEncoder().encode(value)
        return try #require(JSONSerialization.jsonObject(with: data) as? [String: Any])
    }

    @Test("gear updates write cleared fields as null so the server clears them")
    func explicitNulls() throws {
        let body = try json(gear("Tent").payload)
        #expect(body["notes"] is NSNull)
        #expect(body["brand"] is NSNull)
        #expect(body["deleted"] == nil)
    }

    @Test("a gear create carries the client id and never `deleted`")
    func createBody() throws {
        var fields = gear("Tent", id: "abc").payload
        fields.deleted = false
        let body = try json(CreateGearItemRequest(id: "abc", fields: fields))
        #expect(body["id"] as? String == "abc")
        #expect(body["name"] as? String == "Tent")
        #expect(body["deleted"] == nil)
    }

    @Test("a shopping create leaves out the purchase fields")
    func shoppingCreate() throws {
        var item = ShoppingListItem(id: "s1", name: "Filter")
        item.purchasedAt = "2026-01-01T00:00:00Z"
        item.gearItemId = "g1"
        let body = try json(CreateShoppingListItemRequest(id: item.id, fields: item.payload))
        #expect(body["purchasedAt"] == nil)
        #expect(body["gearItemId"] == nil)
        #expect(body["id"] as? String == "s1")
    }

    @Test("a purchase update sends purchasedAt with the gear id; an untick sends null")
    func purchaseUpdate() throws {
        var item = ShoppingListItem(id: "s1", name: "Filter")
        item.purchasedAt = "2026-01-01T00:00:00Z"
        item.gearItemId = "g1"
        let bought = try json(item.payload)
        #expect(bought["gearItemId"] as? String == "g1")
        item.purchasedAt = nil
        item.gearItemId = nil
        let unticked = try json(item.payload)
        #expect(unticked["purchasedAt"] is NSNull)
        #expect(unticked["gearItemId"] == nil)
    }

    @Test("purchased gear copies the list entry, with the estimate as the price paid")
    func purchasedGear() {
        let item = ShoppingListItem(name: "Filter", category: "Water", quantity: 2, weight: 85,
                                    weightUnit: .g, estimatedPrice: 40, catalogItemId: 3, packId: "p1")
        let owned = item.purchasedGear(id: "g1", at: "2026-01-01T00:00:00Z")
        #expect(owned.id == "g1")
        #expect(owned.purchasePrice == 40)
        #expect(owned.quantity == 2)
        #expect(owned.catalogItemId == 3)
        #expect(owned.packIds == ["p1"])
    }

    @Test("gear decodes with missing optional fields and unknown statuses")
    func lenientGearDecode() throws {
        let data = Data(#"{"id":"a","name":"Tent","weight":1.2,"weightUnit":"kg","status":"lost"}"#.utf8)
        let item = try JSONDecoder().decode(GearItem.self, from: data)
        #expect(item.status == .active)
        #expect(item.quantity == 1)
        #expect(item.weightUnit == .kg)
        #expect(item.packIds.isEmpty)
    }
}

@Suite("Shopping List logic")
struct ShoppingListLogicTests {
    let items = [
        ShoppingListItem(id: "1", name: "Stove", category: "Kitchen", quantity: 1, estimatedPrice: 50,
                         createdAt: "2026-01-02T00:00:00Z"),
        ShoppingListItem(id: "2", name: "Pot", category: "Kitchen", quantity: 2, estimatedPrice: 30,
                         createdAt: "2026-01-03T00:00:00Z"),
        ShoppingListItem(id: "3", name: "Bivy", quantity: 1, createdAt: "2026-01-01T00:00:00Z"),
        ShoppingListItem(id: "4", name: "Filter", category: "Water", estimatedPrice: 40,
                         catalogItemId: 9, purchasedAt: "2026-02-01T00:00:00Z"),
        ShoppingListItem(id: "5", name: "Bottle", category: "Water", purchasedAt: "2026-03-01T00:00:00Z"),
    ]

    @Test("to-buy items group by category, Uncategorized last, names within")
    func categorySections() {
        let sections = ShoppingListQuery().toBuySections(items)
        #expect(sections.map(\.title) == ["Kitchen", GearItem.uncategorized])
        #expect(sections[0].items.map(\.name) == ["Pot", "Stove"])
    }

    @Test("price sort puts the biggest line total first and unpriced last")
    func priceSort() {
        var query = ShoppingListQuery()
        query.sort = .price
        #expect(query.toBuySections(items).first?.items.map(\.name) == ["Pot", "Stove", "Bivy"])
    }

    @Test("purchased items are newest first")
    func purchasedOrder() {
        #expect(ShoppingListQuery().purchased(items).map(\.name) == ["Bottle", "Filter"])
    }

    @Test("the total adds up what is still to buy, times quantity")
    func total() {
        #expect(ShoppingListLogic.estimatedTotal(of: items) == 110)
        #expect(ShoppingListLogic.remainingCount(of: items) == 3)
    }

    @Test("an existing entry is found only while it is still to buy")
    func existing() {
        #expect(ShoppingListLogic.existing(catalogItemId: 9, in: items) == nil)
        var list = items
        list[3].purchasedAt = nil
        #expect(ShoppingListLogic.existing(catalogItemId: 9, in: list)?.id == "4")
    }

    @Test("search matches name, brand and notes")
    func search() {
        var query = ShoppingListQuery()
        query.searchText = "bivy"
        #expect(query.toBuySections(items).flatMap(\.items).map(\.id) == ["3"])
    }
}

@Suite("Catalog product details decoding")
struct CatalogItemDetailsTests {
    @Test("rich fields decode leniently, and a bad element is skipped rather than failing the page")
    func lenient() throws {
        let json = """
        {"id":1,"name":"Tent","productUrl":"https://x.test/t","sku":"T1","weight":1200,"weightUnit":"g",
         "description":null,"categories":["tents"],"images":[],"brand":"B","model":null,"ratingValue":4.5,
         "color":null,"size":null,"price":399,"availability":"in_stock","seller":"REI","reviewCount":2,
         "currency":"USD","material":"Nylon","condition":null,"usageCount":12,
         "techs":{"Capacity":"2 person","Poles":2,"Freestanding":true},
         "links":[{"title":"Size chart","url":"https://x.test/s"},{"bad":1}],
         "reviews":[{"user_name":"Ann","rating":5,"title":"Great","text":"Dry all night"},{"rating":"x"}],
         "qas":[{"question":"Fits two?","date":"2026-01-01","answers":[{"a":"Yes","date":"2026-01-02"}]}],
         "variants":[{"attribute":"color","values":["Green","Grey"]},{"attribute":"size","values":[]}],
         "createdAt":"2026-01-01T00:00:00Z","updatedAt":"2026-01-01T00:00:00Z"}
        """
        let decoder = JSONDecoder()
        decoder.keyDecodingStrategy = .convertFromSnakeCase
        let details = try decoder.decode(CatalogItemDetails.self, from: Data(json.utf8))
        #expect(details.item.name == "Tent")
        #expect(details.usageCount == 12)
        #expect(details.specs.map(\.name) == ["Capacity", "Freestanding", "Poles"])
        #expect(details.specs.first { $0.name == "Freestanding" }?.value == "Yes")
        #expect(details.links.count == 1)
        #expect(details.reviews.count == 1)
        #expect(details.reviews.first?.userName == "Ann")
        #expect(details.questions.first?.answers.first?.a == "Yes")
        #expect(details.variants.map(\.attribute) == ["color"])
    }
}

@Suite("Sign-out confirmation copy")
struct SignOutConfirmationTests {
    @Test("the message warns about unsaved changes only when there are some")
    @MainActor
    func message() {
        #expect(!SignOutConfirmation.message(unsynced: 0).contains("lost"))
        #expect(SignOutConfirmation.message(unsynced: 1).hasPrefix("1 change"))
        #expect(SignOutConfirmation.message(unsynced: 3).hasPrefix("3 changes"))
    }
}

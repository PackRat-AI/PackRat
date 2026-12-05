import Foundation
import Testing
@testable import PackRat

@Suite("WeightAnalysis")
struct WeightAnalysisTests {
    private func item(
        _ id: String, grams: Double, category: String? = "Shelter", quantity: Int = 1,
        worn: Bool = false, consumable: Bool = false, unit: WeightUnit = .g
    ) -> PackItem {
        PackItem(id: id, packId: "p1", name: "Item \(id)", description: nil, weight: grams, weightUnit: unit,
                 quantity: quantity, category: category, consumable: consumable, worn: worn, image: nil,
                 notes: nil, catalogItemId: nil, userId: nil, deleted: false, isAIGenerated: nil,
                 templateItemId: nil, createdAt: nil, updatedAt: nil)
    }

    @Test("base weight classes break at 5, 10 and 20 lb")
    func baseClasses() {
        let lb = WeightAnalysis.BaseClass.gramsPerPound
        #expect(WeightAnalysis.BaseClass(baseGrams: 0) == .superUltralight)
        #expect(WeightAnalysis.BaseClass(baseGrams: 5 * lb - 1) == .superUltralight)
        #expect(WeightAnalysis.BaseClass(baseGrams: 5 * lb) == .ultralight)
        #expect(WeightAnalysis.BaseClass(baseGrams: 10 * lb) == .lightweight)
        #expect(WeightAnalysis.BaseClass(baseGrams: 20 * lb - 1) == .lightweight)
        #expect(WeightAnalysis.BaseClass(baseGrams: 20 * lb) == .traditional)
    }

    @Test("splits base, worn and consumable; worn and consumable counts as worn")
    func splitsWeights() {
        let analysis = WeightAnalysis(items: [
            item("a", grams: 1000),
            item("b", grams: 200, worn: true),
            item("c", grams: 300, consumable: true),
            item("d", grams: 50, worn: true, consumable: true),
            item("e", grams: 100, quantity: 3),
        ], includeWornAndConsumable: false)
        #expect(analysis.baseGrams == 1300)
        #expect(analysis.wornGrams == 250)
        #expect(analysis.consumableGrams == 300)
        #expect(analysis.totalGrams == 1850)
        #expect(analysis.analysedGrams == 1300)
    }

    @Test("the toggle adds worn and consumable items to the breakdown")
    func toggleIncludesEverything() {
        let items = [item("a", grams: 1000), item("b", grams: 500, category: "Clothing", worn: true)]
        let baseOnly = WeightAnalysis(items: items, includeWornAndConsumable: false)
        #expect(baseOnly.categories.map(\.name) == ["Shelter"])
        let all = WeightAnalysis(items: items, includeWornAndConsumable: true)
        #expect(all.categories.map(\.name) == ["Shelter", "Clothing"])
        #expect(all.analysedGrams == 1500)
        #expect(all.heaviestItems.map(\.item.id) == ["a", "b"])
    }

    @Test("categories run heaviest first with shares; blank categories are Uncategorized")
    func categoriesRanked() {
        let analysis = WeightAnalysis(items: [
            item("a", grams: 100, category: "Kitchen"),
            item("b", grams: 300, category: "Shelter"),
            item("c", grams: 100, category: "  "),
            item("d", grams: 500, category: nil),
        ], includeWornAndConsumable: false)
        #expect(analysis.categories.map(\.name) == ["Uncategorized", "Shelter", "Kitchen"])
        #expect(analysis.categories.first?.grams == 600)
        #expect(analysis.categories.first?.share == 0.6)
        #expect(analysis.categories.first?.items.map(\.item.id) == ["d", "c"])
        #expect(analysis.categories.first?.items.first?.shareOfCategory == 500.0 / 600.0)
    }

    @Test("past six categories, the smallest fold into one grey Other slice")
    func otherSlice() {
        let six = (1...6).map { item("\($0)", grams: Double($0) * 100, category: "C\($0)") }
        #expect(WeightAnalysis(items: six, includeWornAndConsumable: false).slices.allSatisfy { !$0.isOther })

        let seven = (1...7).map { item("\($0)", grams: Double($0) * 100, category: "C\($0)") }
        let slices = WeightAnalysis(items: seven, includeWornAndConsumable: false).slices
        #expect(slices.map(\.name) == ["C7", "C6", "C5", "C4", "C3", "Other"])
        #expect(slices.last?.grams == 300)
        #expect(slices.last?.isOther == true)
    }

    @Test("heaviest items are the top five across categories, counting quantity")
    func heaviestItems() {
        let analysis = WeightAnalysis(items: [
            item("a", grams: 100), item("b", grams: 700, category: "Kitchen"), item("c", grams: 300),
            item("d", grams: 200, quantity: 4), item("e", grams: 50), item("f", grams: 400),
            item("g", grams: 10),
        ], includeWornAndConsumable: false)
        #expect(analysis.heaviestItems.map(\.item.id) == ["d", "b", "f", "c", "a"])
        #expect(analysis.heaviestItems.first?.shareOfTotal == 800.0 / 2360.0)
    }

    @Test("weights in other units convert to grams")
    func convertsUnits() {
        let analysis = WeightAnalysis(items: [item("a", grams: 1, unit: .kg)], includeWornAndConsumable: false)
        #expect(analysis.baseGrams == 1000)
    }

    @Test("shares read as whole percents, with <1% for a sliver")
    func formatShare() {
        #expect(WeightAnalysis.formatShare(0) == "0%")
        #expect(WeightAnalysis.formatShare(0.004) == "<1%")
        #expect(WeightAnalysis.formatShare(0.256) == "26%")
        #expect(WeightAnalysis.formatShare(1) == "100%")
    }

    @Test("an empty pack analyses to zero without dividing by zero")
    func emptyPack() {
        let analysis = WeightAnalysis(items: [], includeWornAndConsumable: true)
        #expect(analysis.totalGrams == 0)
        #expect(analysis.categories.isEmpty)
        #expect(analysis.slices.isEmpty)
        #expect(analysis.heaviestItems.isEmpty)
    }
}

import Foundation
import SwiftData

/// Puts owned gear into a pack, linked to its inventory item.
@MainActor
enum GearPacking {
    struct Result {
        var added: [PackItem] = []
        var alreadyInPack = 0
        var failed = 0
    }

    /// Adds each item with quantity one under its inventory category. Gear the
    /// pack already carries is skipped rather than added twice.
    static func add(
        _ gear: [GearItem],
        to packId: String,
        packs: PacksViewModel,
        inventory: GearInventoryViewModel,
        context: ModelContext?
    ) async -> Result {
        var result = Result()
        for item in gear {
            let current = packs.pack(withId: packId)?.activeItems ?? []
            if GearInventoryLogic.isInPack(item, items: current) {
                result.alreadyInPack += 1
                continue
            }
            do {
                let added = try await packs.addItem(
                    to: packId,
                    name: item.name,
                    weight: item.weight,
                    weightUnit: item.weightUnit.rawValue,
                    quantity: 1,
                    category: item.category,
                    consumable: false,
                    worn: false,
                    notes: nil,
                    catalogItemId: item.catalogItemId,
                    image: item.image,
                    gearItemId: item.id,
                    context: context
                )
                inventory.noteLinked(gearId: item.id, packId: packId)
                result.added.append(added)
            } catch {
                result.failed += 1
            }
        }
        return result
    }

    /// Takes back an add: removes the pack entries it made.
    static func undo(_ result: Result, packId: String, packs: PacksViewModel,
                     inventory: GearInventoryViewModel, context: ModelContext?) async {
        for item in result.added {
            try? await packs.deleteItem(item.id, from: packId, context: context)
            if let gearId = item.gearItemId { inventory.noteUnlinked(gearId: gearId, packId: packId) }
        }
    }

    /// Confirms an undone add, so ⌘Z shows what it took back.
    static func undoneBanner(for result: Result, packName: String) -> ActionBanner {
        let noun = result.added.count == 1 ? (result.added.first?.name ?? "1 item") : "\(result.added.count) items"
        return ActionBanner(
            message: "Removed \(noun) from \(packName).",
            systemImage: "arrow.uturn.backward.circle.fill"
        )
    }

    static func message(for result: Result, packName: String) -> String {
        let count = result.added.count
        if count == 0 {
            return result.alreadyInPack > 0
                ? "That gear is already in \(packName)."
                : "That gear couldn’t be added to \(packName). Try again."
        }
        let noun = count == 1 ? "1 item" : "\(count) items"
        var text = "Added \(noun) to \(packName)."
        if result.failed > 0 { text += " \(result.failed) couldn’t be added." }
        return text
    }
}

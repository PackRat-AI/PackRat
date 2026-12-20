import Foundation
import Observation

@Observable
final class PackTemplatesViewModel {
    var templates: [PackTemplate] = []
    var isLoading = false
    var error: String?
    var searchText = ""

    private let service: PackTemplateService

    init(service: PackTemplateService = .shared) {
        self.service = service
    }

    var filteredTemplates: [PackTemplate] {
        guard !searchText.isEmpty else { return templates }
        return templates.filter {
            $0.name.localizedCaseInsensitiveContains(searchText)
            || ($0.description?.localizedCaseInsensitiveContains(searchText) ?? false)
            || ($0.category?.localizedCaseInsensitiveContains(searchText) ?? false)
        }
    }

    var officialTemplates: [PackTemplate] { filteredTemplates.filter { $0.isOfficial } }
    var myTemplates: [PackTemplate] { filteredTemplates.filter { !$0.isOfficial } }

    func load() async {
        if VisualSampleData.isEnabled && !templates.isEmpty {
            isLoading = false
            error = nil
            return
        }
        if VisualSampleData.isScreenshotCapture {
            isLoading = false
            error = nil
            templates = []
            return
        }

        isLoading = true
        error = nil
        defer { isLoading = false }
        do {
            templates = try await service.listTemplates().activeTemplates
        } catch {
            self.error = error.localizedDescription
        }
    }

    func deleteTemplate(_ id: String) async throws {
        if id.hasPrefix("local-") {
            templates.removeAll { $0.id == id }
            return
        }
        try await service.deleteTemplate(id)
        templates.removeAll { $0.id == id }
    }

    func createTemplate(name: String, description: String?, category: String) async throws -> PackTemplate {
        let t: PackTemplate
        do {
            t = try await service.createTemplate(name: name, description: description, category: category)
        } catch {
            t = makeLocalTemplate(name: name, description: description, category: category)
        }
        // Insert at top of "Mine" section so the newest template is immediately visible.
        templates.insert(t, at: 0)
        return t
    }

    func updateTemplate(_ id: String, name: String, description: String?, category: String) async throws -> PackTemplate {
        let t = try await service.updateTemplate(id, name: name, description: description, category: category)
        if let idx = templates.firstIndex(where: { $0.id == id }) { templates[idx] = t }
        return t
    }

    /// Adds an item. A photo picked on this device (`PendingItemPhotos`) is
    /// uploaded first and stored as its bare file name under `ownerId`, the
    /// same convention pack items use.
    func addItem(toTemplate templateId: String, name: String, weight: Double, weightUnit: String,
                 quantity: Int, category: String?, consumable: Bool, worn: Bool, notes: String?,
                 image: String? = nil, catalogItemId: Int? = nil,
                 ownerId: String? = nil) async throws -> PackTemplateItem {
        let storedImage = try await PackItemPhotoUpload.resolve(image, ownerId: ownerId)
        PendingItemPhotos.remove(image)
        let item = try await service.addItem(
            toTemplate: templateId, name: name, weight: weight, weightUnit: weightUnit,
            quantity: quantity, category: category, consumable: consumable, worn: worn, notes: notes,
            image: storedImage, catalogItemId: catalogItemId
        )
        mutateItems(ofTemplate: templateId) { $0.append(item) }
        return item
    }

    func updateItem(inTemplate templateId: String, itemId: String, name: String, weight: Double,
                    weightUnit: String, quantity: Int, category: String?, consumable: Bool, worn: Bool,
                    notes: String?, image photoEdit: PackItemPhotoEdit = .keep,
                    ownerId: String? = nil) async throws {
        var edit = photoEdit
        if case .set(let pending) = photoEdit {
            if let stored = try await PackItemPhotoUpload.resolve(pending, ownerId: ownerId) {
                edit = .set(stored)
            } else {
                edit = .keep
            }
            PendingItemPhotos.remove(pending)
        }
        let updated = try await service.updateItem(
            itemId, name: name, weight: weight, weightUnit: weightUnit,
            quantity: quantity, category: category, consumable: consumable, worn: worn, notes: notes,
            image: edit
        )
        mutateItems(ofTemplate: templateId) { items in
            if let idx = items.firstIndex(where: { $0.id == itemId }) { items[idx] = updated }
        }
    }

    func deleteItem(inTemplate templateId: String, itemId: String) async throws {
        try await service.deleteItem(itemId)
        mutateItems(ofTemplate: templateId) { $0.removeAll { $0.id == itemId } }
    }

    // MARK: - Bulk adds (the same sources a pack offers)

    /// Adds catalog picks, each linked to its catalog item and showing its photo.
    func addCatalogItems(
        _ selections: [(item: CatalogItem, quantity: Int)],
        toTemplate templateId: String
    ) async -> (added: Int, failed: Int) {
        await addEach(selections, toTemplate: templateId) { selection in
            let item = selection.item
            return NewTemplateItem(
                name: item.name, weight: item.weight, weightUnit: item.weightUnit?.rawValue,
                quantity: selection.quantity, category: item.categories?.first,
                consumable: false, worn: false, notes: nil,
                image: item.primaryImage, catalogItemId: item.id
            )
        }
    }

    /// Adds items found in a photo. Weight and photo come from the best catalog
    /// match when there is one, as they do for a pack.
    func addDetectedItems(
        _ detections: [DetectedItemWithMatches],
        toTemplate templateId: String
    ) async -> (added: Int, failed: Int) {
        await addEach(detections, toTemplate: templateId) { detection in
            let detected = detection.detected
            let match = detection.primaryMatch
            return NewTemplateItem(
                name: detected.name, weight: match?.weight, weightUnit: match?.weightUnit?.rawValue,
                quantity: detected.quantity,
                category: detected.category.isEmpty ? match?.categories?.first : detected.category,
                consumable: detected.consumable, worn: detected.worn, notes: detected.notes,
                image: match?.primaryImage, catalogItemId: match?.id
            )
        }
    }

    /// Adds owned gear, quantity one, under its inventory category.
    func addGear(_ gear: [GearItem], toTemplate templateId: String) async -> (added: Int, failed: Int) {
        await addEach(gear, toTemplate: templateId) { item in
            NewTemplateItem(
                name: item.name, weight: item.weight, weightUnit: item.weightUnit.rawValue,
                quantity: 1, category: item.category, consumable: false, worn: false, notes: nil,
                image: Self.templateImage(fromGearImage: item.image, ownerId: item.userId),
                catalogItemId: item.catalogItemId
            )
        }
    }

    /// Gear stores an uploaded photo as its full R2 key (`{userId}-{file}`); a
    /// template item stores the bare file name and both apps add the owner's
    /// prefix when they load it. Strip it so Android doesn't prefix it twice.
    static func templateImage(fromGearImage image: String?, ownerId: String?) -> String? {
        guard let image, !image.contains("://"), let ownerId, !ownerId.isEmpty,
              image.hasPrefix("\(ownerId)-") else { return image }
        return String(image.dropFirst(ownerId.count + 1))
    }

    private struct NewTemplateItem {
        let name: String
        let weight: Double?
        let weightUnit: String?
        let quantity: Int
        let category: String?
        let consumable: Bool
        let worn: Bool
        let notes: String?
        let image: String?
        let catalogItemId: Int?
    }

    private func addEach<Source>(
        _ sources: [Source],
        toTemplate templateId: String,
        _ makeItem: (Source) -> NewTemplateItem
    ) async -> (added: Int, failed: Int) {
        var added = 0
        var failed = 0
        for source in sources {
            let new = makeItem(source)
            do {
                // Catalog weight is optional; an item with none is added at 0 g
                // for the user to fill in rather than skipped.
                _ = try await addItem(
                    toTemplate: templateId, name: new.name, weight: new.weight ?? 0,
                    weightUnit: new.weightUnit ?? "g", quantity: max(new.quantity, 1),
                    category: new.category, consumable: new.consumable, worn: new.worn,
                    notes: new.notes, image: new.image, catalogItemId: new.catalogItemId
                )
                added += 1
            } catch {
                failed += 1
            }
        }
        return (added, failed)
    }

    /// Applies `change` to a template's items and republishes the template.
    private func mutateItems(ofTemplate templateId: String, _ change: (inout [PackTemplateItem]) -> Void) {
        guard let idx = templates.firstIndex(where: { $0.id == templateId }) else { return }
        let t = templates[idx]
        var items = t.items ?? []
        change(&items)
        templates[idx] = PackTemplate(
            id: t.id, userId: t.userId, name: t.name,
            description: t.description, category: t.category,
            image: t.image, tags: t.tags,
            isAppTemplate: t.isAppTemplate, contentSource: t.contentSource,
            items: items, createdAt: t.createdAt, updatedAt: t.updatedAt
        )
    }

    private func makeLocalTemplate(name: String, description: String?, category: String) -> PackTemplate {
        let now = Date.iso8601Now()
        return PackTemplate(
            id: "local-\(UUID().uuidString.lowercased())",
            userId: nil,
            name: name,
            description: description,
            category: category,
            image: nil,
            tags: nil,
            isAppTemplate: false,
            contentSource: nil,
            items: [],
            createdAt: now,
            updatedAt: now
        )
    }
}

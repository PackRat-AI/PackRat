import SwiftUI
import SwiftData

// MARK: - Model

@Model
final class ShoppingItem {
    var id: String
    var name: String
    var notes: String?
    var category: String?
    var estimatedPrice: Double?
    var isPurchased: Bool
    var addedAt: Date

    init(name: String, notes: String? = nil, category: String? = nil, estimatedPrice: Double? = nil) {
        self.id = UUID().uuidString
        self.name = name
        self.notes = notes
        self.category = category
        self.estimatedPrice = estimatedPrice
        self.isPurchased = false
        self.addedAt = Date()
    }
}

// MARK: - View

struct ShoppingListView: View {
    @Environment(\.modelContext) private var modelContext
    @Environment(\.dismiss) private var dismiss
    @Query(sort: \ShoppingItem.addedAt, order: .reverse) private var items: [ShoppingItem]

    @State private var searchText = ""
    @State private var quickAddText = ""
    @State private var showingPurchased = true
    @State private var showingAddSheet = false
    @State private var editingItem: ShoppingItem?
    @State private var pendingDeletion: ShoppingItem?
    @State private var selection: String?
    @FocusState private var quickAddFocused: Bool

    private func matches(_ item: ShoppingItem) -> Bool {
        searchText.isEmpty ||
            item.name.localizedCaseInsensitiveContains(searchText) ||
            (item.category?.localizedCaseInsensitiveContains(searchText) == true) ||
            (item.notes?.localizedCaseInsensitiveContains(searchText) == true)
    }

    private var toBuy: [ShoppingItem] { items.filter { !$0.isPurchased && matches($0) } }
    private var purchased: [ShoppingItem] { items.filter { $0.isPurchased && matches($0) } }
    private var remainingCount: Int { items.filter { !$0.isPurchased }.count }
    private var remainingTotal: Double {
        items.filter { !$0.isPurchased }.compactMap(\.estimatedPrice).reduce(0, +)
    }

    var body: some View {
        NavigationStack {
            List(selection: $selection) {
                Section {
                    quickAddRow
                } footer: {
                    if remainingCount > 0 {
                        Text(summaryText)
                    }
                }

                if items.isEmpty {
                    Section {
                        ContentUnavailableView(
                            "Nothing to Buy",
                            systemImage: "cart",
                            description: Text("Add gear you want to buy, and tick it off once it's yours.")
                        )
                        .frame(maxWidth: .infinity)
                        .listRowBackground(Color.clear)
                    }
                } else if toBuy.isEmpty && purchased.isEmpty {
                    Section {
                        ContentUnavailableView.search(text: searchText)
                            .listRowBackground(Color.clear)
                    }
                } else {
                    if !toBuy.isEmpty {
                        Section("To Buy") {
                            ForEach(toBuy) { row(for: $0) }
                        }
                    }
                    if !purchased.isEmpty {
                        Section(isExpanded: $showingPurchased) {
                            ForEach(purchased) { row(for: $0) }
                        } header: {
                            HStack {
                                Text("Purchased (\(purchased.count))")
                                Spacer()
                                Button("Clear", role: .destructive) { clearPurchased() }
                                    .buttonStyle(.borderless)
                                    .font(.caption)
                                    .padding(.trailing, 12)
                                    .accessibilityIdentifier("shopping_clear_purchased")
                            }
                        }
                    }
                }
            }
            #if os(iOS)
            .listStyle(.insetGrouped)
            #else
            .listStyle(.sidebar)
            #endif
            .contextMenu(forSelectionType: String.self) { ids in
                if let item = item(ids.first) {
                    Button("Edit", systemImage: "pencil") { editingItem = item }
                    Button(
                        item.isPurchased ? "Mark as Not Bought" : "Mark as Bought",
                        systemImage: item.isPurchased ? "arrow.uturn.backward" : "checkmark"
                    ) {
                        withAnimation { item.isPurchased.toggle() }
                    }
                    Divider()
                    Button("Delete", systemImage: "trash", role: .destructive) { pendingDeletion = item }
                }
            } primaryAction: { ids in
                if let item = item(ids.first) { editingItem = item }
            }
            #if os(macOS)
            .onDeleteCommand {
                if let item = item(selection) { pendingDeletion = item }
            }
            #endif
            .navigationTitle("Shopping List")
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            #if os(macOS)
            .sheetSearchField(text: $searchText, prompt: "Search items")
            #else
            .searchable(text: $searchText, prompt: "Search items")
            #endif
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Done") { dismiss() }
                }
                ToolbarItem(placement: .primaryAction) {
                    Button("Add Item", systemImage: "plus") { showingAddSheet = true }
                        .accessibilityIdentifier("shopping_add_item_button")
                }
            }
            .sheet(isPresented: $showingAddSheet) {
                ShoppingItemSheet(item: nil)
            }
            .sheet(item: $editingItem) { item in
                ShoppingItemSheet(item: item)
            }
            .alert(
                "Delete \(pendingDeletion?.name ?? "Item")?",
                isPresented: Binding(
                    get: { pendingDeletion != nil },
                    set: { if !$0 { pendingDeletion = nil } }
                ),
                presenting: pendingDeletion
            ) { item in
                Button("Delete", role: .destructive) { delete(item) }
                Button("Cancel", role: .cancel) {}
            } message: { item in
                Text("\"\(item.name)\" will be removed from your shopping list.")
            }
        }
        #if os(macOS)
        .formSheetSize(minWidth: 480, minHeight: 560)
        #endif
    }

    private var quickAddRow: some View {
        HStack(spacing: 10) {
            Image(systemName: "plus.circle.fill")
                .font(.title3)
                .foregroundStyle(Color.accentColor)
            TextField("Add an item", text: $quickAddText)
                .textFieldStyle(.plain)
                .focused($quickAddFocused)
                .submitLabel(.done)
                .onSubmit(quickAdd)
                .accessibilityIdentifier("shopping_quick_add_field")
        }
        .padding(.vertical, 4)
        .selectionDisabled()
    }

    private var summaryText: String {
        let count = remainingCount == 1 ? "1 item to buy" : "\(remainingCount) items to buy"
        guard remainingTotal > 0 else { return "\(count)." }
        return "\(count), about \(ShoppingItem.priceText(remainingTotal)) in total."
    }

    private func row(for item: ShoppingItem) -> some View {
        ShoppingItemRow(item: item, isSelected: selection == item.id) { editingItem = item }
            .tag(item.id)
            .swipeActions(edge: .trailing) {
                Button("Delete", systemImage: "trash", role: .destructive) { pendingDeletion = item }
            }
            .swipeActions(edge: .leading) {
                Button(item.isPurchased ? "Not Bought" : "Bought", systemImage: "checkmark") {
                    withAnimation { item.isPurchased.toggle() }
                }
                .tint(.green)
            }
    }

    private func item(_ id: String?) -> ShoppingItem? {
        guard let id else { return nil }
        return items.first { $0.id == id }
    }

    private func quickAdd() {
        let trimmed = quickAddText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        withAnimation { modelContext.insert(ShoppingItem(name: trimmed)) }
        quickAddText = ""
        quickAddFocused = true
    }

    private func delete(_ item: ShoppingItem) {
        pendingDeletion = nil
        if selection == item.id { selection = nil }
        withAnimation { modelContext.delete(item) }
    }

    private func clearPurchased() {
        withAnimation {
            items.filter(\.isPurchased).forEach { modelContext.delete($0) }
        }
    }
}

extension ShoppingItem {
    static func priceText(_ value: Double) -> String {
        value.formatted(.currency(code: Locale.current.currency?.identifier ?? "USD"))
    }
}

// MARK: - Row

private struct ShoppingItemRow: View {
    @Bindable var item: ShoppingItem
    var isSelected = false
    let onEdit: () -> Void

    @State private var isHovering = false

    /// Category and notes on one quiet line under the name.
    private var detailLine: String? {
        let parts = [item.category, item.notes?.trimmingCharacters(in: .whitespacesAndNewlines)]
            .compactMap { $0 }
            .filter { !$0.isEmpty }
        return parts.isEmpty ? nil : parts.joined(separator: " · ")
    }

    var body: some View {
        HStack(spacing: 12) {
            Button {
                withAnimation { item.isPurchased.toggle() }
            } label: {
                Image(systemName: item.isPurchased ? "checkmark.circle.fill" : "circle")
                    .font(.title3)
                    .foregroundStyle(item.isPurchased ? Color.green : Color.secondary)
                    .contentTransition(.symbolEffect(.replace))
            }
            .buttonStyle(.plain)
            .accessibilityLabel(item.isPurchased ? "Mark as not bought" : "Mark as bought")

            VStack(alignment: .leading, spacing: 3) {
                Text(item.name)
                    .strikethrough(item.isPurchased)
                    .foregroundStyle(item.isPurchased ? .secondary : .primary)
                    .lineLimit(2)
                if let detailLine {
                    Text(detailLine)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .lineLimit(2)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)

            if let price = item.estimatedPrice {
                Text(ShoppingItem.priceText(price))
                    .font(.callout.monospacedDigit())
                    .foregroundStyle(.secondary)
            }

            // The way in to edit, shown the way Reminders shows its info
            // button: on hover or selection on a Mac, always on a phone.
            Button(action: onEdit) {
                Image(systemName: "info.circle")
                    .font(.title3)
                    .foregroundStyle(isSelected ? Color.primary : Color.accentColor)
            }
            .buttonStyle(.plain)
            .help("Edit item")
            .accessibilityLabel("Edit \(item.name)")
            #if os(macOS)
            .opacity(isHovering || isSelected ? 1 : 0)
            #endif
        }
        .padding(.vertical, 4)
        .contentShape(Rectangle())
        .onHover { isHovering = $0 }
    }
}

// MARK: - Add / Edit Sheet

private struct ShoppingItemSheet: View {
    let item: ShoppingItem?

    @Environment(\.modelContext) private var modelContext
    @Environment(\.dismiss) private var dismiss

    @State private var name = ""
    @State private var category = ""
    @State private var notes = ""
    @State private var price: Double?
    @State private var isPurchased = false
    @FocusState private var isInputFocused: Bool

    private let categories = ["Shelter", "Sleep", "Clothing", "Navigation", "Food", "Water", "Safety", "Tools", "Electronics", "Other"]

    private var isEditing: Bool { item != nil }
    private var trimmedName: String { name.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("Name", text: $name, prompt: Text("Item name"))
                        .focused($isInputFocused)
                        .submitLabel(.done)
                        .onSubmit(save)
                    Picker("Category", selection: $category) {
                        Text("None").tag("")
                        ForEach(categories, id: \.self) { Text($0).tag($0) }
                    }
                    LabeledContent("Estimated Price") {
                        TextField(
                            "Estimated Price",
                            value: $price,
                            format: .currency(code: Locale.current.currency?.identifier ?? "USD"),
                            prompt: Text("Optional")
                        )
                        .labelsHidden()
                        .multilineTextAlignment(.trailing)
                        .frame(maxWidth: 140)
                        #if os(iOS)
                        .keyboardType(.decimalPad)
                        #endif
                        .focused($isInputFocused)
                    }
                    if isEditing {
                        Toggle("Bought", isOn: $isPurchased)
                    }
                }
                Section("Notes") {
                    TextField("Notes", text: $notes, prompt: Text("Size, colour, where to buy"), axis: .vertical)
                        .lineLimit(3, reservesSpace: true)
                        .labelsHidden()
                        .formMultilineField()
                        .focused($isInputFocused)
                }
            }
            .packRatFormStyle()
            .dismissesKeyboardOnScroll()
            .keyboardDoneButton(isFocused: $isInputFocused)
            .navigationTitle(isEditing ? "Edit Item" : "Add Item")
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(isEditing ? "Save" : "Add", action: save)
                        .disabled(trimmedName.isEmpty)
                }
            }
            .onAppear(perform: load)
        }
        .formSheetSize(minWidth: 460, minHeight: 420)
    }

    private func load() {
        guard let item else { return }
        name = item.name
        category = item.category ?? ""
        notes = item.notes ?? ""
        price = item.estimatedPrice
        isPurchased = item.isPurchased
    }

    private func save() {
        guard !trimmedName.isEmpty else { return }
        let cleanNotes = notes.trimmingCharacters(in: .whitespacesAndNewlines)
        if let item {
            item.name = trimmedName
            item.category = category.isEmpty ? nil : category
            item.notes = cleanNotes.isEmpty ? nil : cleanNotes
            item.estimatedPrice = price
            item.isPurchased = isPurchased
        } else {
            modelContext.insert(ShoppingItem(
                name: trimmedName,
                notes: cleanNotes.isEmpty ? nil : cleanNotes,
                category: category.isEmpty ? nil : category,
                estimatedPrice: price
            ))
        }
        dismiss()
    }
}

import SwiftUI

// MARK: - Result row

/// One missing-gear suggestion. Tapping anywhere on the row ticks it; the info
/// button and Swap are separate targets. A ticked row looks like any other
/// apart from its checkmark.
struct GapRow: View {
    let gap: GapSuggestion
    let match: CatalogItem?
    let isLoadingMatch: Bool
    let hasAlternatives: Bool
    let isSelected: Bool
    let onToggle: () -> Void
    let onSwap: () -> Void
    let onInfo: () -> Void

    @Environment(\.weightUnit) private var weightUnit

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            GapProductTile(item: match, size: 56)

            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 4) {
                    Text(gap.suggestion)
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(Color.accentColor)
                        .lineLimit(1)
                    Button(action: onInfo) {
                        Image(systemName: "info.circle")
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                            .frame(width: 24, height: 24)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.borderless)
                    .accessibilityLabel("Why \(gap.suggestion) matters")
                    .accessibilityIdentifier("gap_info_\(gap.id)")
                }
                if let match {
                    Text(match.displayName)
                        .font(.body)
                        .lineLimit(2)
                    let line = details(match)
                    if !line.isEmpty {
                        Text(line)
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                            .lineLimit(1)
                    }
                    if hasAlternatives {
                        Button("Swap", action: onSwap)
                            .buttonStyle(.borderless)
                            .font(.subheadline.weight(.medium))
                            .padding(.top, 2)
                            .accessibilityIdentifier("gap_swap_\(gap.id)")
                    }
                } else {
                    Text(isLoadingMatch ? "Finding a match…" : "No matching product found.")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)

            if match != nil {
                Image(systemName: isSelected ? "checkmark.circle.fill" : "circle")
                    .font(.title2)
                    .foregroundStyle(isSelected ? Color.accentColor : Color.secondary)
                    .padding(.top, 14)
                    .accessibilityHidden(true)
            }
        }
        .padding(.vertical, 4)
        .contentShape(Rectangle())
        .onTapGesture { if match != nil { onToggle() } }
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(match != nil ? [.isButton] : [])
        .accessibilityAddTraits(isSelected ? .isSelected : [])
        .accessibilityAction { if match != nil { onToggle() } }
        .accessibilityIdentifier("gap_row_\(gap.id)")
    }

    /// Brand and weight, e.g. "Petzl · 75 g".
    private func details(_ item: CatalogItem) -> String {
        [item.displayBrand, item.displayWeight(in: weightUnit).nilIfEmpty]
            .compactMap { $0 }
            .joined(separator: " · ")
    }
}

/// The product photo, or a rounded gear tile when there is none.
struct GapProductTile: View {
    let item: CatalogItem?
    var size: CGFloat = 56

    var body: some View {
        RemoteImage(url: item?.primaryImage, contentMode: .fill, cornerRadius: 12) {
            placeholder
        }
        .frame(width: size, height: size)
        .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
    }

    private var placeholder: some View {
        RoundedRectangle(cornerRadius: 12, style: .continuous)
            .fill(.fill.secondary)
            .overlay {
                Image(systemName: "backpack")
                    .font(.title3)
                    .foregroundStyle(.secondary)
            }
    }
}

/// A row in the shape of a result, shown while the check runs.
struct GapPlaceholderRow: View {
    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            RoundedRectangle(cornerRadius: 12, style: .continuous)
                .fill(.fill.secondary)
                .frame(width: 56, height: 56)
            VStack(alignment: .leading, spacing: 4) {
                Text("Suggested gear")
                    .font(.caption)
                Text("A product from the catalog")
                Text("Brand · weight")
                    .font(.subheadline)
            }
            .redacted(reason: .placeholder)
            Spacer(minLength: 0)
        }
        .padding(.vertical, 4)
        .phaseAnimator([1.0, 0.5]) { view, opacity in
            view.opacity(opacity)
        } animation: { _ in .easeInOut(duration: 0.8) }
        .accessibilityHidden(true)
    }
}

// MARK: - Why it matters

struct GapInfoSheet: View {
    let gap: GapSuggestion
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    Text("Why It Matters")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(Color.accentColor)
                    Text(gap.reason)
                    if gap.worn || gap.consumable {
                        HStack(spacing: 8) {
                            if gap.worn { tag("Worn", symbol: "tshirt") }
                            if gap.consumable { tag("Consumable", symbol: "fork.knife") }
                        }
                        .padding(.top, 4)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding()
            }
            .navigationTitle(gap.suggestion)
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                }
            }
        }
        .accessibilityIdentifier("gap_info_sheet")
        .presentationDetents([.medium, .large])
        .formSheetSize(minWidth: 420, minHeight: 280)
    }

    private func tag(_ title: String, symbol: String) -> some View {
        Label(title, systemImage: symbol)
            .font(.caption.weight(.medium))
            .padding(.horizontal, 10)
            .padding(.vertical, 5)
            .background(.fill.secondary, in: Capsule())
    }
}

// MARK: - Swap

/// The other catalog matches for a suggestion, best first.
struct GapSwapSheet: View {
    let suggestion: String
    let matches: [CatalogItem]
    let chosenId: Int?
    let onChoose: (CatalogItem) -> Void

    @Environment(\.dismiss) private var dismiss
    @Environment(\.weightUnit) private var weightUnit

    var body: some View {
        NavigationStack {
            List {
                Section {
                    ForEach(matches) { item in
                        Button {
                            onChoose(item)
                            dismiss()
                        } label: {
                            HStack(spacing: 12) {
                                GapProductTile(item: item, size: 48)
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(item.displayName)
                                        .foregroundStyle(.primary)
                                        .lineLimit(2)
                                    let line = details(item)
                                    if !line.isEmpty {
                                        Text(line)
                                            .font(.subheadline)
                                            .foregroundStyle(.secondary)
                                            .lineLimit(1)
                                    }
                                }
                                Spacer(minLength: 0)
                                if item.id == chosenId {
                                    Image(systemName: "checkmark")
                                        .font(.body.weight(.semibold))
                                        .foregroundStyle(Color.accentColor)
                                }
                            }
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .accessibilityAddTraits(item.id == chosenId ? .isSelected : [])
                        .accessibilityIdentifier("gap_swap_option_\(item.id)")
                    }
                } footer: {
                    Text("Choose the one you want to add.")
                }
            }
            .macReadableList()
            .navigationTitle(suggestion)
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
            }
        }
        .presentationDetents([.medium, .large])
        .formSheetSize(minWidth: 460, minHeight: 420)
    }

    /// Brand, weight and price where known.
    private func details(_ item: CatalogItem) -> String {
        let parts: [String?] = [item.displayBrand, item.displayWeight(in: weightUnit).nilIfEmpty, item.displayPrice]
        return parts.compactMap { $0 }.joined(separator: " · ")
    }
}

// MARK: - Confirmation with Undo

extension View {
    /// The confirmation shown after gap analysis adds items: how many went into
    /// which pack, with Undo removing the whole addition.
    func gapAdditionConfirmation(_ addition: Binding<GapAddition?>, packsViewModel: PacksViewModel) -> some View {
        modifier(GapAdditionConfirmation(addition: addition, packsViewModel: packsViewModel))
    }
}

private struct GapAdditionConfirmation: ViewModifier {
    @Binding var addition: GapAddition?
    let packsViewModel: PacksViewModel
    @Environment(\.modelContext) private var modelContext
    @State private var undoFailed = false

    func body(content: Content) -> some View {
        content
            .overlay(alignment: .bottom) {
                if let shown = addition {
                    HStack(spacing: 16) {
                        Text(shown.message)
                            .font(.callout.weight(.medium))
                            .lineLimit(2)
                        Button("Undo") { undo(shown) }
                            .font(.callout.weight(.semibold))
                            .buttonStyle(.borderless)
                            .accessibilityIdentifier("gap_undo")
                    }
                    .padding(.horizontal, 18)
                    .padding(.vertical, 12)
                    .background(.regularMaterial, in: Capsule())
                    .shadow(radius: 8, y: 2)
                    .padding(.bottom, 24)
                    .padding(.horizontal)
                    .transition(.move(edge: .bottom).combined(with: .opacity))
                    .accessibilityIdentifier("gap_added_toast")
                    .task(id: shown.id) {
                        do {
                            try await Task.sleep(for: .seconds(5))
                        } catch {
                            return
                        }
                        if addition?.id == shown.id {
                            withAnimation { addition = nil }
                        }
                    }
                }
            }
            .animation(.spring(duration: 0.3), value: addition)
            .alert("Couldn't Undo", isPresented: $undoFailed) {
                Button("OK", role: .cancel) {}
            } message: {
                Text("Remove the items from the pack instead.")
            }
    }

    private func undo(_ shown: GapAddition) {
        withAnimation { addition = nil }
        UserAction.start {
            do {
                for id in shown.itemIds {
                    try await packsViewModel.deleteItem(id, from: shown.packId, context: modelContext)
                }
            } catch {
                undoFailed = true
            }
        }
    }
}

private extension String {
    var nilIfEmpty: String? { isEmpty ? nil : self }
}

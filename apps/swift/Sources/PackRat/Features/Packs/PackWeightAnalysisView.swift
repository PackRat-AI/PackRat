import SwiftUI

/// A pack's weight explained: base weight and its class, the split by category
/// with a drill-down into each, and the heaviest items.
struct PackWeightAnalysisView: View {
    let pack: Pack
    @Bindable var viewModel: PacksViewModel

    @Environment(\.weightUnit) private var weightUnit
    @State private var includeWornAndConsumable = false
    @State private var showingClassInfo = false
    @State private var showingAddItem = false
    @State private var detailItem: PackItem?
    @State private var openCategory: String?

    /// Live from the view model, so edits made from here show straight away.
    private var currentPack: Pack { viewModel.packs.first { $0.id == pack.id } ?? pack }
    private var items: [PackItem] { currentPack.activeItems }
    private var analysis: WeightAnalysis {
        WeightAnalysis(items: items, includeWornAndConsumable: includeWornAndConsumable)
    }

    var body: some View {
        Group {
            if items.isEmpty {
                EmptyStateView(
                    "No items yet",
                    subtitle: "Add items to this pack to see where its weight comes from.",
                    systemImage: "scalemass",
                    actionLabel: "Add Item",
                    accessibilityIdentifier: "weight_analysis_empty",
                    action: { showingAddItem = true }
                )
            } else {
                content(analysis)
            }
        }
        .navigationTitle("Weight Analysis")
        #if os(iOS)
        .navigationBarTitleDisplayMode(.large)
        #endif
        .sheet(isPresented: $showingAddItem) {
            PackItemFormView(packId: currentPack.id, viewModel: viewModel)
        }
        .sheet(item: $detailItem) { item in
            PackItemDetailView(item: item, packId: currentPack.id, viewModel: viewModel)
        }
        .navigationDestination(item: $openCategory) { name in
            WeightAnalysisCategoryView(
                pack: currentPack, viewModel: viewModel, categoryName: name,
                includeWornAndConsumable: includeWornAndConsumable
            )
        }
        .alert("Base weight classes", isPresented: $showingClassInfo) {
            Button("Got It", role: .cancel) {}
        } message: {
            Text(WeightAnalysis.BaseClass.explanation(metric: weightUnit.isMetric))
        }
    }

    private func content(_ analysis: WeightAnalysis) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                baseWeightCard(analysis)
                categorySection(analysis)
                if !analysis.heaviestItems.isEmpty {
                    heaviestSection(analysis)
                }
            }
            .padding()
            .frame(maxWidth: 700)
            .frame(maxWidth: .infinity)
        }
        .accessibilityIdentifier("weight_analysis_screen")
    }

    private func weight(_ grams: Double) -> String {
        weightUnit.display(grams: grams)
    }

    // MARK: Base weight

    private func baseWeightCard(_ analysis: WeightAnalysis) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text("Base weight")
                .font(.subheadline)
                .foregroundStyle(.secondary)
            HStack(alignment: .firstTextBaseline, spacing: 12) {
                Text(weight(analysis.baseGrams))
                    .font(.largeTitle.bold().monospacedDigit())
                    .accessibilityIdentifier("weight_analysis_base_weight")
                Button {
                    showingClassInfo = true
                } label: {
                    Label(analysis.baseClass.label, systemImage: "info.circle")
                        .labelStyle(TrailingIconLabelStyle())
                        .font(.footnote.weight(.semibold))
                        .padding(.horizontal, 10)
                        .padding(.vertical, 5)
                        .background(.tint.opacity(0.12), in: Capsule())
                }
                .buttonStyle(.plain)
                .foregroundStyle(.tint)
                .accessibilityHint("Explains the base weight classes.")
                .accessibilityIdentifier("weight_analysis_class_chip")
            }
            Divider().padding(.vertical, 10)
            HStack(alignment: .top) {
                stat("Worn", grams: analysis.wornGrams, total: analysis.totalGrams)
                stat("Consumable", grams: analysis.consumableGrams, total: analysis.totalGrams)
                stat("Total", grams: analysis.totalGrams, total: nil)
            }
        }
        .padding()
        .background(.background.secondary, in: RoundedRectangle(cornerRadius: 14))
    }

    private func stat(_ label: String, grams: Double, total: Double?) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(label)
                .font(.footnote)
                .foregroundStyle(.secondary)
            Text(weight(grams))
                .font(.callout.weight(.semibold).monospacedDigit())
            if let total {
                Text(WeightAnalysis.formatShare(WeightAnalysis.share(grams, of: total)))
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    // MARK: By category

    private func categorySection(_ analysis: WeightAnalysis) -> some View {
        let colors = WeightAnalysisPalette.colors(for: analysis.slices)
        return VStack(alignment: .leading, spacing: 8) {
            sectionTitle("By category")
            VStack(spacing: 0) {
                Toggle("Include worn and consumable items", isOn: $includeWornAndConsumable)
                    .padding(.horizontal)
                    .padding(.vertical, 12)
                    .accessibilityIdentifier("weight_analysis_include_toggle")
                if analysis.categories.isEmpty {
                    Text("Every item in this pack is worn or consumable. Turn on Include worn and consumable items to see them.")
                        .font(.callout)
                        .foregroundStyle(.secondary)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding([.horizontal, .bottom])
                } else {
                    categoryBar(analysis.slices, colors: colors)
                        .padding([.horizontal, .bottom])
                    ForEach(analysis.categories) { category in
                        Divider()
                        Button { openCategory = category.name } label: {
                            categoryRow(category, color: colors.color(for: category.name))
                        }
                        .buttonStyle(.plain)
                        .accessibilityIdentifier("weight_analysis_category_\(category.name)")
                    }
                }
            }
            .background(.background.secondary, in: RoundedRectangle(cornerRadius: 14))
        }
    }

    private func categoryBar(_ slices: [WeightAnalysis.Slice], colors: WeightAnalysisPalette) -> some View {
        GeometryReader { geo in
            let gaps = CGFloat(max(slices.count - 1, 0)) * 2
            let total = slices.reduce(0) { $0 + $1.grams }
            HStack(spacing: 2) {
                ForEach(slices) { slice in
                    Rectangle()
                        .fill(slice.isOther ? WeightAnalysisPalette.other : colors.color(for: slice.name))
                        .frame(width: max(0, (geo.size.width - gaps) * slice.grams / max(total, 1)))
                        .contentShape(Rectangle())
                        .onTapGesture {
                            if !slice.isOther { openCategory = slice.name }
                        }
                }
            }
        }
        .frame(height: 16)
        .clipShape(Capsule())
        .accessibilityElement()
        .accessibilityLabel(
            slices.map { "\($0.name) \(WeightAnalysis.formatShare($0.share))" }.joined(separator: ", ")
        )
    }

    private func categoryRow(_ category: WeightAnalysis.Category, color: Color) -> some View {
        HStack(spacing: 12) {
            Circle().fill(color).frame(width: 12, height: 12)
            VStack(alignment: .leading, spacing: 2) {
                Text(category.name).lineLimit(1)
                Text(category.items.count == 1 ? "1 item" : "\(category.items.count) items")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
            Spacer()
            VStack(alignment: .trailing, spacing: 2) {
                Text(weight(category.grams)).fontWeight(.medium).monospacedDigit()
                Text(WeightAnalysis.formatShare(category.share))
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
            Image(systemName: "chevron.right")
                .font(.footnote.weight(.semibold))
                .foregroundStyle(.tertiary)
        }
        .padding(.horizontal)
        .padding(.vertical, 12)
        .contentShape(Rectangle())
    }

    // MARK: Heaviest items

    private func heaviestSection(_ analysis: WeightAnalysis) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            sectionTitle("Heaviest items")
            VStack(spacing: 0) {
                ForEach(Array(analysis.heaviestItems.enumerated()), id: \.element.id) { index, entry in
                    if index > 0 { Divider() }
                    Button { detailItem = entry.item } label: {
                        WeightedItemRow(entry: entry, rank: index + 1, share: entry.shareOfTotal, showsCategory: true)
                    }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("weight_analysis_heaviest_\(entry.item.id)")
                }
            }
            .background(.background.secondary, in: RoundedRectangle(cornerRadius: 14))
        }
    }

    private func sectionTitle(_ title: String) -> some View {
        Text(title)
            .font(.subheadline.weight(.semibold))
            .foregroundStyle(.tint)
            .padding(.horizontal, 4)
    }
}

/// One category's items, heaviest first, each with its share of the category.
struct WeightAnalysisCategoryView: View {
    let pack: Pack
    @Bindable var viewModel: PacksViewModel
    let categoryName: String
    let includeWornAndConsumable: Bool

    @State private var detailItem: PackItem?
    @Environment(\.weightUnit) private var weightUnit

    private var currentPack: Pack { viewModel.packs.first { $0.id == pack.id } ?? pack }
    private var category: WeightAnalysis.Category? {
        WeightAnalysis(items: currentPack.activeItems, includeWornAndConsumable: includeWornAndConsumable)
            .categories.first { $0.name == categoryName }
    }

    var body: some View {
        Group {
            if let category, !category.items.isEmpty {
                List {
                    Section {
                        ForEach(category.items) { entry in
                            Button { detailItem = entry.item } label: {
                                WeightedItemRow(entry: entry, rank: nil, share: entry.shareOfCategory, showsCategory: false)
                            }
                            .buttonStyle(.plain)
                            .listRowInsets(EdgeInsets())
                        }
                    } header: {
                        Text("\(weightUnit.display(grams: category.grams)) · \(category.items.count == 1 ? "1 item" : "\(category.items.count) items")")
                    }
                }
            } else {
                ContentUnavailableView("This category has no items.", systemImage: "archivebox")
            }
        }
        .navigationTitle(categoryName)
        .sheet(item: $detailItem) { item in
            PackItemDetailView(item: item, packId: currentPack.id, viewModel: viewModel)
        }
    }
}

private struct WeightedItemRow: View {
    let entry: WeightAnalysis.WeightedItem
    let rank: Int?
    let share: Double
    let showsCategory: Bool

    @Environment(\.weightUnit) private var weightUnit

    private var subtitle: String? {
        let category = entry.item.category.flatMap { $0.isEmpty ? nil : $0 } ?? WeightAnalysis.uncategorized
        let quantity = entry.item.quantity > 1 ? "×\(entry.item.quantity)" : nil
        let parts = [quantity, showsCategory ? category : nil].compactMap { $0 }
        return parts.isEmpty ? nil : parts.joined(separator: " · ")
    }

    var body: some View {
        HStack(spacing: 12) {
            if let rank {
                Text("\(rank)")
                    .font(.footnote.monospacedDigit())
                    .foregroundStyle(.secondary)
                    .frame(width: 18, alignment: .leading)
            }
            VStack(alignment: .leading, spacing: 2) {
                Text(entry.item.name).lineLimit(1)
                if let subtitle {
                    Text(subtitle)
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                }
            }
            Spacer()
            VStack(alignment: .trailing, spacing: 2) {
                Text(weightUnit.display(grams: entry.grams)).fontWeight(.medium).monospacedDigit()
                Text(WeightAnalysis.formatShare(share))
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
            Image(systemName: "chevron.right")
                .font(.footnote.weight(.semibold))
                .foregroundStyle(.tertiary)
        }
        .padding(.horizontal)
        .padding(.vertical, 12)
        .contentShape(Rectangle())
    }
}

/// Category colours in slice order, matching Android's palette. Distinct in hue
/// and lightness so neighbouring segments separate in light and dark; Other is
/// always neutral grey.
struct WeightAnalysisPalette {
    static let named: [Color] = [
        Color(red: 0x25 / 255, green: 0x63 / 255, blue: 0xEB / 255),
        Color(red: 0x0D / 255, green: 0x94 / 255, blue: 0x88 / 255),
        Color(red: 0xD9 / 255, green: 0x77 / 255, blue: 0x06 / 255),
        Color(red: 0x93 / 255, green: 0x33 / 255, blue: 0xEA / 255),
        Color(red: 0xE1 / 255, green: 0x1D / 255, blue: 0x48 / 255),
        Color(red: 0x65 / 255, green: 0xA3 / 255, blue: 0x0D / 255),
    ]
    static let other = Color(red: 0x9C / 255, green: 0xA3 / 255, blue: 0xAF / 255)

    private let byName: [String: Color]

    static func colors(for slices: [WeightAnalysis.Slice]) -> WeightAnalysisPalette {
        let named = slices.filter { !$0.isOther }.enumerated().map { index, slice in
            (slice.name, Self.named[index % Self.named.count])
        }
        return WeightAnalysisPalette(byName: Dictionary(named, uniquingKeysWith: { first, _ in first }))
    }

    /// Categories folded into Other share its grey.
    func color(for category: String) -> Color { byName[category] ?? Self.other }
}

private struct TrailingIconLabelStyle: LabelStyle {
    func makeBody(configuration: Configuration) -> some View {
        HStack(spacing: 4) {
            configuration.title
            configuration.icon
        }
    }
}

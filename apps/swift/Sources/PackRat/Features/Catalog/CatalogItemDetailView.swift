import SwiftUI
import NukeUI

struct CatalogItemDetailView: View {
    let item: CatalogItem
    let packsViewModel: PacksViewModel
    /// Pushed onto the catalog's stack rather than presented as a sheet, so it
    /// brings no stack or Done button of its own.
    var isPushed = false
    @State private var showingAddToPack = false
    @State private var selectedImageIndex = 0
    @Environment(\.dismiss) private var dismiss
    @Environment(\.weightUnit) private var weightUnit

    var body: some View {
        if isPushed {
            content
        } else {
            NavigationStack {
                content
                    .toolbar {
                        ToolbarItem(placement: .cancellationAction) {
                            Button("Done") { dismiss() }
                        }
                    }
            }
            #if os(macOS)
            .frame(minWidth: 480, minHeight: 560)
            #endif
        }
    }

    private var content: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                imageCarousel
                infoSection
                if let desc = item.description, !desc.isEmpty {
                    descriptionSection(desc)
                }
                detailsGrid
            }
            .padding(.bottom, 20)
            .readableWidth()
        }
        .navigationTitle(item.displayName)
        #if os(iOS)
        .navigationBarTitleDisplayMode(.inline)
        #endif
        .sheet(isPresented: $showingAddToPack) {
            AddCatalogItemToPackSheet(item: item, packsViewModel: packsViewModel)
        }
    }

    @ViewBuilder
    private var imageCarousel: some View {
        let images = item.images ?? []
        if images.isEmpty {
            CatalogArtwork(item: item, iconSize: 48)
                .frame(height: 260)
                .clipShape(Rectangle())
        } else {
            #if os(iOS)
            TabView(selection: $selectedImageIndex) {
                ForEach(Array(images.enumerated()), id: \.offset) { index, url in
                    RemoteImage(url: url, contentMode: .fit) {
                        CatalogArtwork(item: item, iconSize: 48)
                    }
                    .frame(height: 260)
                    .tag(index)
                }
            }
            .frame(height: 260)
            .tabViewStyle(.page(indexDisplayMode: images.count > 1 ? .always : .never))
            #else
            // A Mac TabView has no page style and draws a tab strip, so the
            // photos step with arrow buttons instead.
            let index = min(selectedImageIndex, images.count - 1)
            RemoteImage(url: images[index], contentMode: .fit) {
                CatalogArtwork(item: item, iconSize: 48)
            }
            .id(index)
            .frame(maxWidth: .infinity)
            .frame(height: 260)
            .overlay {
                if images.count > 1 {
                    HStack {
                        imageStepButton("chevron.left", label: "Previous Photo", offset: -1, count: images.count)
                        Spacer()
                        imageStepButton("chevron.right", label: "Next Photo", offset: 1, count: images.count)
                    }
                    .padding(.horizontal, 12)
                }
            }
            .overlay(alignment: .bottom) {
                if images.count > 1 {
                    PageDots(count: images.count, selection: index)
                        .padding(.bottom, 8)
                }
            }
            #endif
        }
    }

    #if os(macOS)
    private func imageStepButton(_ symbol: String, label: String, offset: Int, count: Int) -> some View {
        Button {
            selectedImageIndex = (selectedImageIndex + offset + count) % count
        } label: {
            Image(systemName: symbol)
                .font(.title3.weight(.semibold))
                .frame(width: 32, height: 32)
                .background(.regularMaterial, in: Circle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
    }
    #endif

    private var infoSection: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 4) {
                    Text(item.displayName).font(.title2.bold()).lineLimit(3)
                    if let brand = item.displayBrand {
                        Text(brand).font(.callout).foregroundStyle(.tint)
                    }
                    if let model = item.model {
                        Text(model).font(.caption).foregroundStyle(.secondary)
                    }
                }
                Spacer()
                VStack(alignment: .trailing, spacing: 4) {
                    if let price = item.displayPrice {
                        Text(price).font(.title3.bold()).foregroundStyle(.green)
                    }
                    if !item.isInStock {
                        Text("Out of Stock")
                            .font(.caption).foregroundStyle(.red)
                            .padding(.horizontal, 8).padding(.vertical, 3)
                            .background(.red.opacity(0.1), in: Capsule())
                    }
                }
            }

            HStack(spacing: 12) {
                if !item.displayWeight.isEmpty {
                    Label(item.displayWeight(in: weightUnit), systemImage: "scalemass")
                        .font(.callout).foregroundStyle(.secondary)
                }
                if let rating = item.ratingValue, rating > 0 {
                    HStack(spacing: 3) {
                        Image(systemName: "star.fill").font(.callout).foregroundStyle(.yellow)
                        Text(String(format: "%.1f", rating)).font(.callout.monospacedDigit())
                        if let count = item.reviewCount, count > 0 {
                            Text("(\(count))").font(.caption).foregroundStyle(.secondary)
                        }
                    }
                }
            }

            if let cats = item.categories, !cats.isEmpty {
                ScrollView(.horizontal, showsIndicators: stripShowsIndicators) {
                    HStack(spacing: 6) {
                        ForEach(cats, id: \.self) { cat in
                            Text(cat)
                                .font(.caption)
                                .padding(.horizontal, 10).padding(.vertical, 4)
                                .background(.tint.opacity(0.1), in: Capsule())
                                .foregroundStyle(.tint)
                        }
                    }
                }
            }

            Button {
                showingAddToPack = true
            } label: {
                Label("Add to Pack", systemImage: "plus.circle")
                    .frame(maxWidth: .infinity)
            }
            .buttonStyle(.borderedProminent)
            .controlSize(.large)
            .padding(.top, 4)
            .accessibilityIdentifier("catalog_detail_add_to_pack_button")

            if !item.productUrl.isEmpty, let url = URL(string: item.productUrl) {
                Link(destination: url) {
                    Label("View Product Page", systemImage: "arrow.up.right.square")
                        .font(.callout)
                }
            }
        }
        .padding(.horizontal)
    }

    private func descriptionSection(_ desc: String) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Description")
                .font(.headline)
                .padding(.horizontal)
            Text(desc)
                .font(.body)
                .foregroundStyle(.secondary)
                .padding(.horizontal)
        }
    }

    private var detailsGrid: some View {
        let pairs: [(String, String)] = [
            item.color.map { ("Color", $0) },
            item.size.map { ("Size", $0) },
            item.seller.map { ("Seller", $0) },
        ].compactMap { $0 }

        guard !pairs.isEmpty else { return AnyView(EmptyView()) }

        return AnyView(
            VStack(alignment: .leading, spacing: 8) {
                Text("Details")
                    .font(.headline)
                    .padding(.horizontal)
                VStack(spacing: 0) {
                    ForEach(pairs, id: \.0) { label, value in
                        HStack {
                            Text(label).foregroundStyle(.secondary)
                            Spacer()
                            Text(value).fontWeight(.medium)
                        }
                        .padding(.horizontal, 16)
                        .padding(.vertical, 10)
                        .background(.background.secondary)
                        if pairs.last?.0 != label { Divider().padding(.leading, 16) }
                    }
                }
                .clipShape(RoundedRectangle(cornerRadius: 12))
                .padding(.horizontal)
            }
        )
    }
}

import SwiftUI

/// One retailer for a product: storefront icon, the seller's name with the price under it, and an
/// external-link arrow. The whole row opens the retailer's page.
struct RetailerRow: View {
    let seller: String
    let price: String?
    let url: URL
    @Environment(\.openURL) private var openURL

    var body: some View {
        Button { openURL(url) } label: {
            HStack(spacing: 12) {
                Image(systemName: "storefront")
                    .font(.title3)
                    .foregroundStyle(.secondary)
                    .frame(width: 28)
                VStack(alignment: .leading, spacing: 2) {
                    Text(seller)
                        .font(.body)
                        .foregroundStyle(.primary)
                        .lineLimit(2)
                    if let price {
                        Text(price)
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                            .monospacedDigit()
                    }
                }
                Spacer(minLength: 8)
                Image(systemName: "arrow.up.right.square")
                    .foregroundStyle(.secondary)
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isLink)
        .accessibilityHint("Opens the retailer's website.")
    }
}

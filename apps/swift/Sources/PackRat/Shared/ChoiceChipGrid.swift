import SwiftUI

/// A single choice picked from a grid of chips, styled like the trip log's
/// activity chips. With `allowsNone`, tapping the selected chip clears it.
struct ChoiceChipGrid<Option: Hashable>: View {
    let options: [Option]
    @Binding var selection: Option?
    var allowsNone = false
    var minimumWidth: CGFloat = 130
    let label: (Option) -> String
    var symbol: ((Option) -> String)? = nil
    let identifier: (Option) -> String

    var body: some View {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: minimumWidth), spacing: 8)], spacing: 8) {
            ForEach(options, id: \.self) { option in
                chip(option)
            }
        }
        .padding(.vertical, 4)
    }

    private func chip(_ option: Option) -> some View {
        let selected = selection == option
        return Button {
            if selected {
                if allowsNone { selection = nil }
            } else {
                selection = option
            }
        } label: {
            Group {
                if let symbol {
                    Label(label(option), systemImage: symbol(option))
                } else {
                    Text(label(option))
                }
            }
            .font(.subheadline.weight(.medium))
            .lineLimit(1)
            .frame(maxWidth: .infinity, minHeight: 36)
            .padding(.horizontal, 8)
            .background(
                selected ? Color.accentColor : Color.secondary.opacity(0.12),
                in: RoundedRectangle(cornerRadius: 10, style: .continuous)
            )
            .foregroundStyle(selected ? Color.white : Color.primary)
            .contentShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(selected ? .isSelected : [])
        .accessibilityIdentifier(identifier(option))
    }
}

extension TripActivity {
    /// Activities a trip can be planned for: every activity except "other".
    static var plannable: [TripActivity] { allCases.filter { $0 != .other } }
}

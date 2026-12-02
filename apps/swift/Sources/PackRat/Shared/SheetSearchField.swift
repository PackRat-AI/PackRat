import SwiftUI

#if os(macOS)
extension View {
    /// Search for a sheet on macOS.
    ///
    /// `.searchable` in a Mac sheet puts the field in the toolbar, which pushes
    /// the sheet's title down into a second, taller header row. A field pinned
    /// under the title keeps a single header, the way Mac pickers look.
    func sheetSearchField(
        text: Binding<String>,
        prompt: String,
        focusOnAppear: Bool = true,
        onSubmit: (() -> Void)? = nil
    ) -> some View {
        safeAreaInset(edge: .top, spacing: 0) {
            SheetSearchField(text: text, prompt: prompt, focusOnAppear: focusOnAppear, onSubmit: onSubmit)
        }
    }
}

private struct SheetSearchField: View {
    @Binding var text: String
    let prompt: String
    let focusOnAppear: Bool
    let onSubmit: (() -> Void)?

    @FocusState private var isFocused: Bool

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 6) {
                Image(systemName: "magnifyingglass")
                    .foregroundStyle(.secondary)
                    .accessibilityHidden(true)
                TextField(prompt, text: $text)
                    .textFieldStyle(.plain)
                    .focused($isFocused)
                    .onSubmit { onSubmit?() }
                    .accessibilityIdentifier("sheet_search_field")
                if !text.isEmpty {
                    Button {
                        text = ""
                    } label: {
                        Image(systemName: "xmark.circle.fill")
                            .foregroundStyle(.tertiary)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Clear search")
                }
            }
            .padding(.horizontal, 8)
            .frame(height: 28)
            .background(.quaternary.opacity(0.6), in: RoundedRectangle(cornerRadius: 7, style: .continuous))
            .overlay {
                RoundedRectangle(cornerRadius: 7, style: .continuous)
                    .strokeBorder(isFocused ? Color.accentColor.opacity(0.7) : Color.clear, lineWidth: 2)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 8)
            Divider()
        }
        .background(.bar)
        .onAppear {
            if focusOnAppear { isFocused = true }
        }
    }
}
#endif

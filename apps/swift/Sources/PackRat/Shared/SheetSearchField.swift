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
        onActivate: (() -> Void)? = nil,
        onSubmit: (() -> Void)? = nil
    ) -> some View {
        safeAreaInset(edge: .top, spacing: 0) {
            SheetSearchField(
                text: text,
                prompt: prompt,
                focusOnAppear: focusOnAppear,
                onActivate: onActivate,
                onSubmit: onSubmit
            )
        }
    }
}

extension View {
    /// The same field stacked above the content instead of inset into its
    /// safe area. A page pushed inside a Mac sheet counts a top inset twice,
    /// leaving a blank band between the field and the list.
    func pushedSheetSearchField(text: Binding<String>, prompt: String, focusOnAppear: Bool = true) -> some View {
        VStack(spacing: 0) {
            SheetSearchField(text: text, prompt: prompt, focusOnAppear: focusOnAppear, onActivate: nil, onSubmit: nil)
            self.frame(maxHeight: .infinity)
        }
    }
}

private struct SheetSearchField: View {
    @Binding var text: String
    let prompt: String
    let focusOnAppear: Bool
    let onActivate: (() -> Void)?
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
                    // A click into a field that already has focus changes no
                    // focus state, so the tap is reported too.
                    .simultaneousGesture(TapGesture().onEnded { onActivate?() })
                    .onChange(of: isFocused) { _, focused in
                        if focused { onActivate?() }
                    }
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

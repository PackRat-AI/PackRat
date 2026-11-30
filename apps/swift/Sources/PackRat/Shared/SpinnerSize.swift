import SwiftUI

extension View {
    /// For a spinner standing in for a toolbar button or its label. A Mac
    /// toolbar draws `.small` at full size, so it needs `.mini` to match the
    /// label it replaces.
    func toolbarSpinnerSize() -> some View {
        #if os(macOS)
        controlSize(.mini)
        #else
        controlSize(.small)
        #endif
    }

    /// For a spinner inside a row, card, button or beside text. A Mac draws a
    /// plain spinner at its full 32 pt; iPhone's default already fits.
    @ViewBuilder
    func inlineSpinnerSize() -> some View {
        #if os(macOS)
        controlSize(.small)
        #else
        self
        #endif
    }
}

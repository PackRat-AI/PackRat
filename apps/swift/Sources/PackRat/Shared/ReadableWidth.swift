import SwiftUI

extension View {
    /// Caps a scrolling page's content at a comfortable reading width and
    /// centres it, so wide Mac and iPad windows don't stretch text and buttons
    /// edge to edge. A no-op on iPhone, where the screen is narrower than the cap.
    func readableWidth(_ maxWidth: CGFloat = 720) -> some View {
        frame(maxWidth: maxWidth)
            .frame(maxWidth: .infinity)
    }
}

extension View {
    /// A drill-down list on Mac: a centred column of inset rows instead of rows
    /// and separators stretched across the whole window. iOS keeps its style.
    @ViewBuilder
    func macReadableList(_ maxWidth: CGFloat = 760) -> some View {
        #if os(macOS)
        self.listStyle(.inset).readableWidth(maxWidth)
        #else
        self
        #endif
    }
}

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

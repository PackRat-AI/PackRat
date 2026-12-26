import SwiftUI

// Horizontal strips (chips, shelves, photo rows) hide their scroller on touch
// screens, where a swipe moves them. A Mac mouse wheel has no horizontal
// swipe, so on Mac the scroller stays and follows the system setting.

#if os(macOS)
let stripShowsIndicators = true
#else
let stripShowsIndicators = false
#endif

extension View {
    func stripScrollIndicators() -> some View {
        scrollIndicators(stripShowsIndicators ? .automatic : .hidden)
    }
}

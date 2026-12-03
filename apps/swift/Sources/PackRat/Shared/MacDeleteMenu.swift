import SwiftUI

extension View {
    /// Gives a list row a right-click Delete on the Mac, where `.onDelete`
    /// has no swipe to trigger it. iOS keeps its swipe and gets nothing extra.
    @ViewBuilder
    func macDeleteMenu(_ title: String = "Delete", isEnabled: Bool = true, perform action: @escaping () -> Void) -> some View {
        #if os(macOS)
        if isEnabled {
            self.contextMenu {
                Button(role: .destructive, action: action) {
                    Label(title, systemImage: "trash")
                }
            }
        } else {
            self
        }
        #else
        self
        #endif
    }
}

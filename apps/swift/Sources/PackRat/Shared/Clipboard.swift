#if os(iOS)
import UIKit
#else
import AppKit
#endif

/// Puts plain text on the system clipboard on both iOS and macOS.
enum Clipboard {
    static func copy(_ text: String) {
        #if os(iOS)
        UIPasteboard.general.string = text
        #else
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(text, forType: .string)
        #endif
    }
}

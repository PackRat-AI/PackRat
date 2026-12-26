import Foundation

private final class UndoTarget: NSObject {
    static let shared = UndoTarget()
}

extension UndoManager {
    /// Registers a closure-based undo under `name` ("Delete Gear"), so ⌘Z and
    /// Edit ▸ Undo take back the action the banner's Undo also offers.
    @MainActor
    func registerAction(_ name: String, undo: @escaping @MainActor () -> Void) {
        registerUndo(withTarget: UndoTarget.shared) { _ in
            MainActor.assumeIsolated { undo() }
        }
        setActionName(name)
    }
}

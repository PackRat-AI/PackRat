import Foundation

/// Runs server sends one after another, off the user's path.
///
/// A view model applies a change locally and returns at once, so the screen
/// and any Undo banner update immediately; the send to the server joins this
/// lane. Sends stay in the order the user made them, so a delete can never
/// overtake the create it undoes.
@MainActor
final class SyncLane {
    private var tail: Task<Void, Never>?

    func run(_ work: @escaping @MainActor () async -> Void) {
        let previous = tail
        tail = Task { @MainActor in
            await previous?.value
            await work()
        }
    }

    /// Waits for every send queued so far.
    func drain() async {
        await tail?.value
    }
}

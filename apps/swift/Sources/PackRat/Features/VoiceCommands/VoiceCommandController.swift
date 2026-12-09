#if os(iOS)
import Foundation
import Observation
import Sentry
import SwiftData

/// Runs one spoken command at a time for the trip on screen: listen, work out
/// what was said, read anything that tells other people something back for a
/// spoken yes, act through the same stores the trip page's buttons use, and
/// answer out loud and in the banner.
@Observable
@MainActor
final class VoiceCommandController {
    static let shared = VoiceCommandController()

    enum Phase: Equatable {
        case idle
        case listening
        case working
        /// Waiting on a spoken yes or no.
        case confirming
        case answering
    }

    private(set) var phase: Phase = .idle
    /// What PackRat heard, what it's doing about it, then what it said, for
    /// the banner on the trip page.
    private(set) var heard = ""
    private(set) var status = ""
    private(set) var answer = ""
    /// True once an answer has been read aloud on this launch, so the trip
    /// page can suggest a more natural voice after the user has heard one.
    private(set) var hasSpokenAnswer = false

    private let listener = VoiceListener()
    private let speaker = VoiceSpeaker.shared
    private var run: Task<Void, Never>?
    /// "Finding where you are…", said once when a fix is slow, because with the
    /// phone locked the banner can't be seen.
    private var progressLine: Task<Void, Never>?
    private var sayingProgressLine = false
    /// Set while Siri runs a command: Siri asks the yes-or-no question and
    /// says the answer, so PackRat neither listens nor speaks.
    private var siri: SiriTurn?

    private struct SiriTurn {
        let confirm: @MainActor (String) async -> Bool
        var answer = ""
    }

    private var speaksAnswers: Bool { VoiceCommandSettings.speaksAnswers }

    private var metric: Bool {
        VoiceCommandSettings.metric
    }

    /// Everything a command needs from the trip page.
    struct Context {
        let trip: Trip
        let pack: Pack?
        let viewModel: TripsViewModel
        let modelContext: ModelContext
    }

    // MARK: - Push to talk

    /// The microphone button went down: start listening.
    func beginListening(_ context: Context) {
        guard phase == .idle || phase == .answering else { return }
        // The first press only asks for the microphone and speech recognition.
        // The alert takes the touch away, so listening starts on the next hold.
        // A refusal is said out loud: one permission can be refused while the
        // other is still unasked, and that press would otherwise do nothing.
        if VoiceListener.needsPermission {
            Task { [weak self] in
                do {
                    try await VoiceListener.requestPermissions()
                } catch {
                    await self?.respond((error as? LocalizedError)?.errorDescription ?? VoiceAnswers.notHeard)
                }
            }
            return
        }
        speaker.stop()
        run?.cancel()
        heard = ""
        status = ""
        answer = ""
        phase = .listening
        listener.onPartial = { [weak self] in self?.heard = $0 }
        VoiceTone.start()
        run = Task { [weak self] in
            guard let self else { return }
            // Let the start tone finish before the microphone opens, so it isn't heard.
            try? await Task.sleep(for: VoiceTone.startDuration)
            do {
                let transcript = try await self.listener.listen(.untilStopped)
                self.endTone()
                await self.handle(transcript, context)
            } catch {
                self.endTone()
                await self.respond((error as? LocalizedError)?.errorDescription ?? VoiceAnswers.notHeard)
            }
        }
    }

    /// The end tone, unless letting go of the button already played it.
    private func endTone() {
        if phase == .listening { VoiceTone.end() }
    }

    /// "Hey PackRat" was heard, with a command said in the same breath or on
    /// its own, in which case PackRat listens for one hands-free.
    func handleWake(command: String, _ context: Context) async {
        guard phase == .idle || phase == .answering else { return WakeWordListener.shared.resume() }
        speaker.stop()
        run?.cancel()
        heard = ""
        status = ""
        answer = ""
        if !command.isEmpty {
            run = Task { [weak self] in await self?.handle(command, context) }
            return
        }
        phase = .listening
        listener.onPartial = { [weak self] in self?.heard = $0 }
        VoiceTone.start()
        run = Task { [weak self] in
            guard let self else { return }
            do {
                let transcript = try await self.listener.listen(.untilSilence)
                VoiceTone.end()
                await self.handle(transcript, context)
            } catch {
                VoiceTone.end()
                await self.respond((error as? LocalizedError)?.errorDescription ?? VoiceAnswers.notHeard)
            }
        }
    }

    /// The microphone button came up: stop listening and act on what was
    /// heard. The bar moves on at once, so the wait for the recogniser's last
    /// words doesn't look like nothing happened.
    func endListening() {
        guard phase == .listening else { return }
        VoiceTone.end()
        phase = .working
        status = VoiceAnswers.working
        listener.stop()
    }

    func dismiss() {
        run?.cancel()
        progressLine?.cancel()
        progressLine = nil
        listener.cancel()
        speaker.stop()
        phase = .idle
        heard = ""
        status = ""
        answer = ""
        VoiceAudioSession.deactivate()
    }

    // MARK: - Siri

    /// Runs a command Siri heard, or a spoken request Siri passed on, and
    /// hands back what to say. `confirm` asks Siri's yes-or-no question.
    func runForSiri(_ request: SiriRequest, _ context: Context, confirm: @escaping @MainActor (String) async -> Bool) async -> String {
        guard phase == .idle || phase == .answering else { return VoiceAnswers.busy }
        let command: VoiceCommand
        switch request {
        case .command(let given):
            command = given
        case .spoken(let transcript):
            guard let parsed = VoiceCommandParser.parse(transcript) else { return VoiceAnswers.notHeard }
            command = parsed
        }
        let crumb = Breadcrumb(level: .info, category: "voiceCommands")
        crumb.message = "Siri command"
        crumb.data = ["command": command.logName, "tripId": context.trip.id]
        SentrySDK.addBreadcrumb(crumb)
        siri = SiriTurn(confirm: confirm)
        defer { siri = nil }
        await perform(command, context)
        return siri?.answer ?? ""
    }

    enum SiriRequest {
        case command(VoiceCommand)
        case spoken(String)
    }

    // MARK: - Commands

    func handle(_ transcript: String, _ context: Context) async {
        heard = transcript
        guard let command = VoiceCommandParser.parse(transcript) else {
            if transcript.isEmpty { return finishQuietly() }
            return await respond(VoiceAnswers.notHeard)
        }
        let crumb = Breadcrumb(level: .info, category: "voiceCommands")
        crumb.message = "Voice command"
        crumb.data = ["command": command.logName, "tripId": context.trip.id]
        SentrySDK.addBreadcrumb(crumb)
        phase = .working
        status = command.needsLocation ? VoiceAnswers.locating : VoiceAnswers.working
        if command.needsLocation { sayWhenSlow() }
        await perform(command, context)
    }

    private func perform(_ command: VoiceCommand, _ context: Context) async {
        let store = SafetyCheckInStore.shared
        let trip = context.trip
        let checkIn = store.checkIn(forTrip: trip.id)
        let now = Date()
        let online = NetworkMonitor.shared.isConnected

        switch command {
        case .startTrip:
            guard trip.lifecycle == .planned else { return await respond(VoiceAnswers.alreadyStarted) }
            context.viewModel.setLifecycle(trip.id, status: .inProgress, context: context.modelContext)
            guard SafetyCheckInStore.isEnabled, let contact = store.defaultContact, contact.canBeNotified else {
                return await respond(VoiceAnswers.tripStarted)
            }
            let expected = SafetyCheckInDefaults.expectedReturn(for: trip, now: now)
            guard await confirm(VoiceAnswers.confirmNotify(contact: contact.name, expectedReturn: expected, now: now)) else {
                return await respond(VoiceAnswers.tripStarted)
            }
            store.start(
                tripId: trip.id,
                tripName: trip.name,
                contacts: [contact],
                expectedReturnAt: expected,
                graceMinutes: SafetyGracePeriod.defaultMinutes,
                gear: SafetyCheckInDefaults.identifyingGear(from: context.pack?.items ?? []),
                trackingEnabled: false,
                now: now
            )
            await respond(VoiceAnswers.notified(contact: contact.name, online: online))

        case .checkIn:
            guard let checkIn else { return await respond(VoiceAnswers.noContactsTold) }
            guard let fix = await currentFix() else { return await respond(noFixAnswer) }
            guard await confirm(VoiceAnswers.confirmCheckIn(contacts: checkIn.contactSummary, placeName: fix.placeName)) else {
                return await respond(VoiceAnswers.cancelled)
            }
            store.recordCheckIn(tripId: trip.id, location: fix, note: nil)
            await respond(VoiceAnswers.checkedIn(online: online))

        case .imSafe:
            if checkIn != nil {
                guard await confirm(VoiceAnswers.confirmSafe(tripName: trip.name)) else {
                    return await respond(VoiceAnswers.cancelled)
                }
                store.end(tripId: trip.id, outcome: .safe)
                context.viewModel.setLifecycle(trip.id, status: .complete, context: context.modelContext)
                await respond(VoiceAnswers.markedSafe(online: online))
            } else {
                guard trip.lifecycle == .inProgress else { return await respond(VoiceAnswers.noTrip) }
                guard await confirm(VoiceAnswers.confirmFinish(tripName: trip.name)) else {
                    return await respond(VoiceAnswers.cancelled)
                }
                context.viewModel.setLifecycle(trip.id, status: .complete, context: context.modelContext)
                await respond(VoiceAnswers.finished)
            }

        case .extendBy, .extendUntil:
            guard let checkIn else { return await respond(VoiceAnswers.noCheckIn) }
            let target = Self.newReturn(for: command, current: checkIn.expectedReturnAt, now: now)
            guard await confirm(VoiceAnswers.confirmExtend(to: target, contacts: checkIn.contactSummary, now: now)) else {
                return await respond(VoiceAnswers.cancelled)
            }
            store.extend(tripId: trip.id, to: target)
            await respond(VoiceAnswers.extended(to: target, online: online, now: now))

        case .whereAmI:
            guard let fix = await currentFix() else { return await respond(noFixAnswer) }
            let progress = trip.plannedRoute.flatMap { RouteProgress(position: fix.point, route: $0) }
            await respond(VoiceAnswers.whereAmI(
                placeName: fix.placeName, progress: progress,
                latitude: fix.latitude, longitude: fix.longitude,
                altitudeMeters: fix.altitude, metric: metric
            ))

        case .howFarToGo, .amIOnRoute:
            if let session = TripGuide.shared.session, session.tripId == trip.id {
                if command == .howFarToGo {
                    return await respond(VoiceAnswers.guidanceRemaining(session.guide, toward: session.bearing, metric: metric))
                }
                if let progress = session.guide.progress { return await respond(VoiceAnswers.onRoute(progress, metric: metric)) }
            }
            guard let route = trip.plannedRoute, route.count >= 2 else { return await respond(VoiceAnswers.noRoute) }
            guard let fix = await currentFix(), let progress = RouteProgress(position: fix.point, route: route) else {
                return await respond(noFixAnswer)
            }
            await respond(command == .howFarToGo
                ? VoiceAnswers.remaining(progress, metric: metric)
                : VoiceAnswers.onRoute(progress, metric: metric))

        case .whenAmIDue:
            guard let checkIn else { return await respond(VoiceAnswers.noCheckIn) }
            await respond(VoiceAnswers.dueBack(expectedReturn: checkIn.expectedReturnAt, graceMinutes: checkIn.graceMinutes, now: now))

        case .weather:
            guard let conditions = TripConditionsStore.shared.conditions(for: trip.id) else {
                return await respond(VoiceAnswers.noForecast)
            }
            await respond(VoiceAnswers.weather(conditions, metric: metric, now: now))

        case .startTracking, .pauseTracking, .resumeTracking, .stopTracking, .trackSoFar:
            await performTracking(command, context)

        case .navigate(let spoken):
            await navigate(to: spoken, context)

        case .stopNavigating:
            guard TripGuide.shared.isGuiding(tripId: trip.id) else { return await respond(VoiceAnswers.notNavigating) }
            TripGuide.shared.stop()
            await respond(VoiceAnswers.navigationStopped(tracking: TrackRecorder.shared.isRecording(tripId: trip.id)))

        case .markWaypoint(let name):
            guard let fix = await waypointFix() else { return await respond(noFixAnswer) }
            let waypoint = TripWaypoint.named(name, latitude: fix.latitude, longitude: fix.longitude, elevation: fix.altitude)
            guard await context.viewModel.addWaypoint(waypoint, to: trip.id, context: context.modelContext) else {
                return await respond(VoiceAnswers.waypointLimit)
            }
            await respond(VoiceAnswers.waypointMarked(waypoint.name))

        case .note(let text):
            guard !text.isEmpty else { return await respond(VoiceAnswers.noteEmpty) }
            guard let fix = await waypointFix() else { return await respond(noFixAnswer) }
            let waypoint = TripWaypoint.named(nil, note: text, latitude: fix.latitude, longitude: fix.longitude, elevation: fix.altitude)
            guard await context.viewModel.addWaypoint(waypoint, to: trip.id, context: context.modelContext) else {
                return await respond(VoiceAnswers.waypointLimit)
            }
            await respond(VoiceAnswers.noteSaved)
        }
    }

    private func performTracking(_ command: VoiceCommand, _ context: Context) async {
        let recorder = TrackRecorder.shared
        let trip = context.trip
        if let track = recorder.track, track.tripId != trip.id {
            return await respond(VoiceAnswers.trackingOtherTrip(track.tripName))
        }
        switch command {
        case .startTracking:
            guard recorder.track == nil else { return await respond(VoiceAnswers.alreadyTracking) }
            guard trip.lifecycle != .complete else { return await respond(VoiceAnswers.tripEnded) }
            do {
                try await recorder.start(tripId: trip.id, tripName: trip.name)
            } catch {
                return await respond(VoiceAnswers.locationDenied)
            }
            // Tracking a trip that hasn't started starts it.
            if trip.lifecycle == .planned {
                context.viewModel.setLifecycle(trip.id, status: .inProgress, context: context.modelContext)
                return await respond(VoiceAnswers.tripStartedTracking)
            }
            await respond(VoiceAnswers.trackingStarted)

        case .pauseTracking:
            guard let track = recorder.track else { return await respond(VoiceAnswers.notTracking) }
            guard !track.isPaused else { return await respond(VoiceAnswers.alreadyPaused) }
            recorder.pause()
            await respond(VoiceAnswers.trackingPaused)

        case .resumeTracking:
            guard let track = recorder.track else { return await respond(VoiceAnswers.notTracking) }
            guard track.isPaused else { return await respond(VoiceAnswers.notPaused) }
            recorder.resume()
            await respond(VoiceAnswers.trackingResumed)

        case .stopTracking:
            guard let track = recorder.stop() else { return await respond(VoiceAnswers.notTracking) }
            await context.viewModel.saveRecording(track, context: context.modelContext)
            await respond(VoiceAnswers.trackingStopped(track, metric: metric))

        case .trackSoFar:
            guard let track = recorder.track else { return await respond(VoiceAnswers.notTracking) }
            await respond(VoiceAnswers.trackSoFar(track, metric: metric))

        default:
            break
        }
    }

    private func navigate(to spoken: String, _ context: Context) async {
        let trip = context.trip
        let guide = TripGuide.shared
        guard trip.lifecycle != .complete else { return await respond(VoiceAnswers.tripEnded) }
        if let other = guide.session, other.tripId != trip.id {
            return await respond(VoiceAnswers.navigatingOtherTrip(other.tripName))
        }
        let waypoints = trip.log?.waypoints ?? []
        guard let destination = GuidanceDestination.resolve(spoken, waypoints: waypoints, route: trip.plannedRoute) else {
            let options = GuidanceDestination.options(waypoints: waypoints, route: trip.plannedRoute)
            return await respond(options.isEmpty ? VoiceAnswers.noDestinations : VoiceAnswers.unknownDestination(spoken, options: options))
        }
        do {
            let (plan, position) = try await guide.start(tripId: trip.id, tripName: trip.name, to: destination, route: trip.plannedRoute)
            await respond(VoiceAnswers.navigating(plan, from: position, metric: metric))
        } catch TripGuide.StartError.denied {
            await respond(VoiceAnswers.locationDenied)
        } catch TripGuide.StartError.alreadyThere {
            await respond(VoiceAnswers.alreadyThere(destination.name))
        } catch {
            await respond(VoiceAnswers.noFix)
        }
    }

    /// The return time a command asks for. A time of day already past today
    /// means tomorrow.
    nonisolated static func newReturn(for command: VoiceCommand, current: Date, now: Date, calendar: Calendar = .current) -> Date {
        switch command {
        case .extendBy(let minutes):
            return max(current, now).addingTimeInterval(TimeInterval(minutes * 60))
        case .extendUntil(let hour, let minute):
            guard let today = calendar.date(bySettingHour: hour, minute: minute, second: 0, of: now) else { return current }
            return today > now ? today : calendar.date(byAdding: .day, value: 1, to: today) ?? today
        default:
            return current
        }
    }

    // MARK: - Speaking and confirming

    /// Asks a yes/no question and listens hands-free for the answer. Anything
    /// but a clear yes, including silence, is a no.
    private func confirm(_ question: String) async -> Bool {
        if let siri { return await siri.confirm(question) }
        phase = .confirming
        answer = question
        await settleProgressLine()
        if speaksAnswers { await speaker.say(question) }
        guard !Task.isCancelled else { return false }
        VoiceTone.start()
        let reply = (try? await listener.listen(.untilSilence)) ?? ""
        VoiceTone.end()
        heard = reply
        answer = ""
        status = VoiceAnswers.working
        phase = .working
        return VoiceCommandParser.parseConfirmation(reply) == .yes
    }

    private func respond(_ text: String) async {
        if siri != nil {
            siri?.answer = text
            return
        }
        guard !Task.isCancelled else { return }
        phase = .answering
        status = ""
        answer = text
        await settleProgressLine()
        if speaksAnswers {
            await speaker.say(text)
            hasSpokenAnswer = true
        }
        VoiceAudioSession.deactivate()
    }

    /// An answer within this long needs no word that PackRat is on it.
    private static let slowAnswer: Duration = .milliseconds(1200)

    private func sayWhenSlow() {
        progressLine?.cancel()
        progressLine = Task { [weak self] in
            try? await Task.sleep(for: Self.slowAnswer)
            guard let self, !Task.isCancelled, self.phase == .working, self.siri == nil, self.speaksAnswers else { return }
            self.sayingProgressLine = true
            await self.speaker.say(VoiceAnswers.locating)
            self.sayingProgressLine = false
        }
    }

    /// Lets the progress line finish rather than cut it off, and drops it if
    /// it isn't due yet.
    private func settleProgressLine() async {
        guard let line = progressLine else { return }
        progressLine = nil
        if !sayingProgressLine { line.cancel() }
        await line.value
    }

    private func finishQuietly() {
        phase = .idle
        status = ""
        VoiceAudioSession.deactivate()
    }

    private var locationDenied = false

    /// Why there's no fix: location turned off for PackRat, or no signal.
    private var noFixAnswer: String { locationDenied ? VoiceAnswers.locationDenied : VoiceAnswers.noFix }

    /// The recorder's latest point when it's fresh, so marking a waypoint
    /// while tracking is instant; otherwise a new fix.
    private func waypointFix() async -> SafetyLocationFix? {
        if let sample = TrackRecorder.shared.track?.lastSample, Date().timeIntervalSince(sample.time) < 30 {
            var fix = SafetyLocationFix(latitude: sample.latitude, longitude: sample.longitude, accuracy: TrackRecorder.worstAccuracy, recordedAt: sample.time)
            fix.altitude = sample.altitude
            return fix
        }
        return await currentFix()
    }

    /// A fix this recent answers straight away instead of waiting on the GPS.
    private static let recentFixAge: TimeInterval = 60

    private func currentFix() async -> SafetyLocationFix? {
        locationDenied = false
        do {
            return try await SafetyCheckInLocator().currentFix(timeout: .seconds(15), acceptRecent: Self.recentFixAge)
        } catch SafetyCheckInLocator.LocatorError.denied {
            locationDenied = true
            return nil
        } catch {
            return nil
        }
    }
}

private extension VoiceCommand {
    /// Finding the phone's position is the slow part of these.
    var needsLocation: Bool {
        switch self {
        case .checkIn, .whereAmI, .howFarToGo, .amIOnRoute, .markWaypoint, .note: true
        default: false
        }
    }
}

private extension SafetyLocationFix {
    var point: TripRoutePoint { TripRoutePoint(latitude: latitude, longitude: longitude) }
}
#endif

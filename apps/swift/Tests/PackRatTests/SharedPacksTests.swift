import Foundation
import Testing
@testable import PackRat

@Suite("Shared packs")
struct SharedPacksTests {
    // MARK: Links

    @Test("invite links on the web and the app scheme parse to a join")
    func joinLinks() {
        #expect(DeepLink.parse(URL(string: "https://packratai.com/packs/join/tok_123")!) == .joinSharedPack(token: "tok_123"))
        #expect(DeepLink.parse(URL(string: "https://www.packratai.com/packs/join/tok_123")!) == .joinSharedPack(token: "tok_123"))
        #expect(DeepLink.parse(URL(string: "packrat://packs/join/tok_123")!) == .joinSharedPack(token: "tok_123"))
        #expect(DeepLink.parse(URL(string: "packrat://shared-packs")!) == .sharedPacks)
    }

    @Test("a plain pack link still opens the pack")
    func packLinkUnchanged() {
        #expect(DeepLink.parse(URL(string: "https://packratai.com/packs/abc")!) == .pack(id: "abc"))
        let empty = URL(string: "https://packratai.com/packs/join/")!
        #expect(DeepLink.parse(empty) == .unknown(empty))
    }

    @Test("notifications route accepted to the pack and the rest to Shared Packs")
    func pushRoutes() {
        let accepted = PushNotificationRouter.route(for: ["packId": "p1", "sharedPackEvent": "accepted"])
        let invited = PushNotificationRouter.route(for: ["packId": "p1", "sharedPackEvent": "invited"])
        let removed = PushNotificationRouter.route(for: ["packId": "p1", "sharedPackEvent": "removed"])
        guard case .deepLink(.pack(let id)) = accepted else {
            Issue.record("accepted should open the pack, got \(String(describing: accepted))")
            return
        }
        #expect(id == "p1")
        guard case .deepLink(.sharedPacks) = invited, case .deepLink(.sharedPacks) = removed else {
            Issue.record("invited and removed should open Shared Packs")
            return
        }
    }

    // MARK: Permissions

    @Test("the owner manages everything and cannot leave")
    func ownerPermissions() {
        let p = SharedPackPermissions(myRole: .owner, editorsCanInvite: false)
        #expect(p.canInvite && p.canManageMembers && p.canManageLink && p.canStopSharing && p.canEditItems)
        #expect(!p.canLeave)
    }

    @Test("editors edit items and invite only when the owner allows it")
    func editorPermissions() {
        let closed = SharedPackPermissions(myRole: .editor, editorsCanInvite: false)
        let open = SharedPackPermissions(myRole: .editor, editorsCanInvite: true)
        #expect(closed.canEditItems && closed.canLeave && !closed.canInvite && !closed.canManageMembers)
        #expect(open.canInvite && !open.canManageLink && !open.canStopSharing)
    }

    @Test("viewers can only leave")
    func viewerPermissions() {
        let p = SharedPackPermissions(myRole: .viewer, editorsCanInvite: true)
        #expect(p.canLeave)
        #expect(!p.canEditItems && !p.canInvite && !p.canManageMembers)
    }

    // MARK: Formatting

    @Test("initials take the first and last word")
    func initials() {
        #expect(SharedPackFormat.initials("sam lee") == "SL")
        #expect(SharedPackFormat.initials("Ana Maria Ruiz") == "AR")
        #expect(SharedPackFormat.initials("cher") == "C")
        #expect(SharedPackFormat.initials("  ") == "?")
    }

    @Test("a full avatar row gives its last slot to the overflow bubble")
    func avatarStack() {
        let four = SharedPackFormat.avatarStack([1, 2, 3, 4], max: 4)
        #expect(four.visible == [1, 2, 3, 4] && four.overflow == 0)
        let five = SharedPackFormat.avatarStack([1, 2, 3, 4, 5], max: 4)
        #expect(five.visible == [1, 2, 3] && five.overflow == 2)
        let partial = SharedPackFormat.avatarStack([1, 2], max: 4, total: 9)
        #expect(partial.visible == [1, 2] && partial.overflow == 7)
    }

    @Test("invite emails are normalised like the API does")
    func inviteEmail() {
        #expect(SharedPackFormat.inviteEmail("  Sam@Example.COM ") == "sam@example.com")
        #expect(SharedPackFormat.inviteEmail("sam@example") == nil)
        #expect(SharedPackFormat.inviteEmail("") == nil)
    }

    @Test("the signed-in user reads as you, others by first name")
    func who() {
        #expect(SharedPackFormat.who(userId: "me", name: "Ibrahim Isa", myUserId: "me") == "you")
        #expect(SharedPackFormat.who(userId: "u2", name: "Sam Lee", myUserId: "me") == "Sam")
    }

    // MARK: Wire format

    @Test("members decode from the API shape")
    func decodeMembers() throws {
        let json = """
        {"owner":{"userId":"o","name":"Olu Ade","avatarUrl":null},
         "members":[{"userId":"e","name":"Eve","avatarUrl":"e.jpg","role":"editor"}],
         "pendingInvites":[{"id":"i1","email":"v@x.com","role":"viewer","createdAt":"2026-12-01T00:00:00.000Z"}],
         "inviteLink":{"url":"https://packratai.com/packs/join/t","role":"viewer"},
         "editorsCanInvite":true,"myRole":"editor"}
        """
        let members = try JSONDecoder().decode(PackMembers.self, from: Data(json.utf8))
        #expect(members.everyone.map(\.userId) == ["o", "e"])
        #expect(members.isShared)
        #expect(members.permissions.canInvite)
    }

    @Test("a coded refusal is worded by its code and not reported")
    func refusalError() {
        let refusal = SharedPackRequestError(status: 409, code: .alreadyMember, serverMessage: "x")
        #expect(refusal.isRefusal)
        #expect(refusal.errorDescription == "That person is already in this pack.")
        let fault = SharedPackRequestError(status: 500, code: nil, serverMessage: nil)
        #expect(!fault.isRefusal)
    }

    // MARK: Chat forecast

    @Test("forecast days read Today and Tomorrow, then the weekday")
    func forecastDayLabels() throws {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "America/Los_Angeles")!
        let now = try #require(calendar.date(from: DateComponents(year: 2026, month: 12, day: 10, hour: 20)))
        #expect(ChatForecastView.dayLabel("2026-12-10", now: now, calendar: calendar) == "Today")
        #expect(ChatForecastView.dayLabel("2026-12-11", now: now, calendar: calendar) == "Tomorrow")
        #expect(ChatForecastView.dayLabel("2026-12-13", now: now, calendar: calendar) != "Today")
    }

    @Test("weather units convert from the server's Fahrenheit and mph")
    func weatherUnits() {
        let metric = ChatWeatherUnits(temperatureUnit: .celsius, speed: .kmh)
        #expect(metric.temperature(fahrenheit: 50) == "10°")
        #expect(metric.wind(mph: 10) == "16 km/h")
        let imperial = ChatWeatherUnits(temperatureUnit: .fahrenheit, speed: .mph)
        #expect(imperial.temperature(fahrenheit: 50.4) == "50°")
        #expect(imperial.wind(mph: 10) == "10 mph")
    }
}

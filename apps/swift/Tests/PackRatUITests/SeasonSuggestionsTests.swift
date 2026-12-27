import XCTest

#if os(iOS)
// iOS-only suite — uses goToTab() (UITabBar) which doesnt exist on macOS.

/// E2E tests for Season Suggestions — opens from the Home tab.
final class SeasonSuggestionsTests: AppUITestCase {

    func testOpenSeasonSuggestionsFromHome() {
        goToHomeAction("Season Suggestions")

        XCTAssertTrue(
            app.navigationBars["Season Suggestions"].waitForExistence(timeout: 5)
            || app.staticTexts["Sign In for Season Suggestions"].waitForExistence(timeout: 5),
            "Season Suggestions screen must appear"
        )
    }

    func testDestinationSearchLeadsWithCurrentLocation() {
        goToHomeAction("Season Suggestions")

        let currentLocation = app.buttons["season_suggestions_current_location"]
        XCTAssertTrue(
            currentLocation.waitForExistence(timeout: 5)
            || app.staticTexts["Sign In for Season Suggestions"].waitForExistence(timeout: 3),
            "The destination search must offer Current Location"
        )
        if currentLocation.exists {
            XCTAssertTrue(app.searchFields["Where are you going?"].exists, "The destination search field must be visible")
        }
    }

    func testGetSuggestionsReturnsDeterministicResults() {
        goToHomeAction("Season Suggestions")

        let searchField = app.searchFields.firstMatch
        waitFor(searchField, timeout: 5, message: "Season Suggestions destination search must be visible")
        searchField.tap()
        searchField.typeText("Yosemite" + XCUIKeyboardKey.return.rawValue)

        XCTAssertTrue(
            app.descendants(matching: .any)["season_suggestions_results"].waitForExistence(timeout: 20)
            || app.staticTexts["Shoulder Season Overnight"].waitForExistence(timeout: 2),
            "Season Suggestions must render deterministic E2E results"
        )
    }

    func testSuggestionOpensDetailWithCreatePack() {
        goToHomeAction("Season Suggestions")

        let searchField = app.searchFields.firstMatch
        waitFor(searchField, timeout: 5, message: "Season Suggestions destination search must be visible")
        searchField.tap()
        searchField.typeText("Yosemite" + XCUIKeyboardKey.return.rawValue)

        let row = app.buttons["season_suggestion_row"].firstMatch
        waitFor(row, timeout: 20, message: "A suggestion row must appear")
        row.tap()

        XCTAssertTrue(
            app.buttons["season_suggestion_create_pack"].waitForExistence(timeout: 5),
            "A suggestion's own screen must offer Create Pack"
        )
    }
}
#endif
